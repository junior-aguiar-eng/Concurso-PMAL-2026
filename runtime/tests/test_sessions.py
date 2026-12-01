"""Testes unitários e de integração para o StudyService."""

from datetime import UTC, datetime, timedelta
import pytest

from pmal_study.sessions import DomainError, StudyService


def test_start_session_and_next_question(db_connection, frozen_now):
    service = StudyService(db_connection, clock=lambda: frozen_now)

    session = service.start_session(mode="timed", duration_minutes=30, disciplines=None)
    assert session.status == "open"
    assert session.mode == "timed"

    question = service.next_question(session.id)
    assert question.id
    assert question.statement
    assert question.discipline in (
        "direito_penal_militar",
        "direito_processual_penal_militar",
        "legislacao_pmal",
        "conhecimentos_alagoas",
    )
    # Zero-knowledge check: PublicQuestion não deve ter gabarito exposto
    assert not hasattr(question, "answer")
    assert not hasattr(question, "expected_answer")
    assert not hasattr(question, "rationale")


def test_submit_answer_and_idempotency(db_connection, frozen_now):
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session(mode="timed", duration_minutes=30, disciplines=None)
    question = service.next_question(session.id)

    attempt_id = "attempt-test-123"
    result1 = service.submit_answer(
        session_id=session.id,
        question_id=question.id,
        answer="C",
        confidence=2,
        attempt_id=attempt_id,
    )
    assert result1.expected_answer in ("C", "E")
    assert result1.rationale
    assert result1.source_label

    # Chamada idempotente com o mesmo attempt_id deve retornar o mesmo resultado
    result2 = service.submit_answer(
        session_id=session.id,
        question_id=question.id,
        answer="C",
        confidence=2,
        attempt_id=attempt_id,
    )
    assert result1.correct == result2.correct
    assert result1.expected_answer == result2.expected_answer
    assert result1.next_review_at == result2.next_review_at


def test_session_expiration(db_connection, frozen_now):
    current_time = frozen_now
    service = StudyService(db_connection, clock=lambda: current_time)
    session = service.start_session(mode="timed", duration_minutes=10, disciplines=None)

    # Avança o relógio em 11 minutos
    current_time = frozen_now + timedelta(minutes=11)

    with pytest.raises(DomainError) as exc:
        service.next_question(session.id)
    assert exc.value.code == "session_expired"


def test_dashboard_metrics(db_connection, frozen_now):
    service = StudyService(db_connection, clock=lambda: frozen_now)
    dashboard = service.get_dashboard()

    assert dashboard["study_bank"] == 23
    assert dashboard["attempts_total"] == 0
    assert len(dashboard["discipline_metrics"]) == 4
    assert dashboard["syllabus"]["topics_total"] == 109


def test_evidencia_ao_vivo_na_correcao_usa_url_do_snapshot(db_connection, frozen_now):
    """A URL da evidência ao vivo vem do snapshot web, não do documento local da questão."""

    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session(mode="timed", duration_minutes=30, disciplines=None)
    question = service.next_question(session.id)
    url = "https://www.al.gov.br/historia/penedo"
    with db_connection:
        db_connection.execute(
            """
            INSERT INTO live_source_snapshots(
                id, url, final_url, source_kind, locator, confirmed_excerpt, sha256,
                retrieved_at, authority, status
            ) VALUES ('snap-1', ?, ?, 'alagoas_governo', 'Penedo', 'trecho', ?, ?, 'official_web', 'verified')
            """,
            (url, url, "a" * 64, frozen_now.isoformat()),
        )
        db_connection.execute(
            """
            INSERT INTO question_evidence(
                question_id, claim_key, evidence_kind, live_snapshot_id, locator, excerpt,
                evidence_hash, authority
            ) VALUES (?, 'fundacao', 'live', 'snap-1', 'Penedo', 'trecho', ?, 'official_web')
            """,
            (question.id, "b" * 64),
        )

    result = service.submit_answer(
        session_id=session.id, question_id=question.id, answer="C", confidence=1,
        attempt_id="attempt-live-url",
    )

    live = [item for item in result.evidence if item.kind == "live"]
    assert [item.url for item in live] == [url]
    assert live[0].source == url
    assert live[0].retrieved_at == frozen_now.isoformat()


def test_markdown_didatico_recebe_topico_na_importacao(db_connection):
    """Sem tópico o trecho nunca é elegível para geração; a importação já classifica."""

    import tempfile
    from pathlib import Path

    from pmal_study.markdown_import import import_markdown

    with tempfile.TemporaryDirectory() as temporary:
        _import_palmares(Path(temporary), import_markdown, db_connection)

    topics = [row[0] for row in db_connection.execute(
        "SELECT topic_id FROM source_chunks WHERE discipline = 'conhecimentos_alagoas'"
    )]
    assert topics and all(topic and topic.startswith("al.") for topic in topics)


def _import_palmares(tmp_path, import_markdown, db_connection):
    folder = tmp_path / "Conhecimentos AL"
    folder.mkdir()
    document = folder / "palmares.md"
    document.write_text(
        "# Quilombo dos Palmares\n\n## Liderança de Zumbi dos Palmares\n\n"
        "O Quilombo dos Palmares resistiu à escravidão sob a liderança de Zumbi dos Palmares.\n",
        encoding="utf-8",
    )
    import_markdown(document, tmp_path, db_connection)


def test_brief_de_geracao_nunca_tem_localizador_vazio(db_connection, frozen_now):
    """Trecho sem localizador recebe a página, como na busca de evidências."""

    from pmal_study.generation import GenerationService

    with db_connection:
        db_connection.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('doc-x', 'Legislacao Oficial/L9099.pdf', 'pdf', ?, 3, 'usable')", ("e" * 64,),
        )
        db_connection.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('ver-x', 'doc-x', ?, 3, 'usable', ?, 1)", ("e" * 64, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('chunk-x', 'ver-x', 'doc-x', 2, 2, NULL, "
            "'Art. 61. Consideram-se infrações penais de menor potencial ofensivo as contravenções penais.', ?, "
            "'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')", ("f" * 64,),
        )
        session = StudyService(db_connection, clock=lambda: frozen_now).start_session(
            mode="discipline", duration_minutes=30, disciplines=["legislacao_pmal"],
        )
        db_connection.execute(
            "INSERT INTO generation_jobs(id, session_id, discipline, topic_id, concept_key, difficulty, "
            "pedagogical_reason, update_policy, status, prepared_at) VALUES ('job-x', ?, 'legislacao_pmal', "
            "'leg.15', 'legacy:leg.15', 3, 'teste', 'local_sufficient', 'prepared', ?)",
            (session.id, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO generation_evidence(job_id, evidence_kind, source_chunk_id, rank) VALUES ('job-x', 'local', 'chunk-x', 1)"
        )

    brief = GenerationService(db_connection, clock=lambda: frozen_now)._brief("job-x")
    assert brief.evidence[0].locator == "p. 2"


def _seed_chunks(connection, frozen_now, topics):
    with connection:
        connection.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('doc-lote', 'Legislacao Oficial/lote.pdf', 'pdf', ?, 9, 'usable')", ("a" * 64,),
        )
        connection.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('ver-lote', 'doc-lote', ?, 9, 'usable', ?, 1)", ("a" * 64, frozen_now.isoformat()),
        )
        for index, topic in enumerate(topics, start=1):
            title = connection.execute(
                "SELECT title FROM learning_targets WHERE topic_id = ? LIMIT 1", (topic,)
            ).fetchone()[0]
            connection.execute(
                "INSERT INTO source_pages(document_id, page_number, text, status) VALUES ('doc-lote', ?, ?, 'usable')",
                (index, f"{title}."),
            )
            connection.execute(
                "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
                "discipline, topic_id, authority, status) VALUES (?, 'ver-lote', 'doc-lote', ?, ?, ?, ?, ?, "
                "'legislacao_pmal', ?, 'local_official_copy', 'usable')",
                (f"chunk-lote-{index}", index, index, f"p. {index}", f"{title}. Disposição normativa número {index}.",
                 f"{index:064d}", topic),
            )


def _draft(chunk_id, index):
    return {
        "statement": f"Julgue o item {index}: a disposição normativa número {index} aplica-se integralmente ao policial militar.",
        "answer": "C", "rationale": "Fundamentação suficiente extraída da evidência preparada.",
        "construction_pattern": "afirmação direta", "difficulty": 4, "concept": f"conceito {index}",
        "decisive_expression": "integralmente", "trap": "generalização indevida",
        "distinction": "regra e exceção", "evidence_links": [{"evidence_id": chunk_id, "claim_key": "c1"}],
    }


def test_lote_de_geracao_atende_varias_questoes_em_um_turno(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1", "leg.2", "leg.3"])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session(mode="discipline", duration_minutes=30, disciplines=["legislacao_pmal"])

    first = GenerationService(db_connection, clock=lambda: frozen_now).prepare(session.id, 3)
    assert db_connection.execute(
        "SELECT count(DISTINCT concept_key) FROM generation_jobs WHERE session_id = ? AND status = 'prepared'",
        (session.id,),
    ).fetchone()[0] == 3

    request = service.request_generation_job(first.job_id)
    claimed = service.claim_host_job(request["request_id"])
    assert claimed["generation_brief"]["job_id"] == first.job_id
    extra = claimed["additional_jobs"]
    assert len(extra) == 2
    assert all(item["generation_brief"]["job_id"] != first.job_id for item in extra)
    assert service.get_host_job_status(extra[0]["request_id"])["status"] == "processing"

    briefs = [claimed, *extra]
    for index, item in enumerate(briefs, start=1):
        brief = item["generation_brief"]
        service.complete_generation_job(
            item["request_id"], _draft(brief["evidence"][0]["id"], index), model="teste",
        )

    # Sem novo prompt: os demais itens já estão no buffer da sessão.
    seen = []
    current = "inexistente"
    for _ in range(2):
        upcoming = service.prefetch_next_item(session.id, current)
        assert upcoming.question is not None
        seen.append(upcoming.question.id)
        current = upcoming.question.id
        service.submit_answer(session.id, current, "C", 2, attempt_id=f"att-{len(seen)}")
    assert len(set(seen)) == 2


def test_falha_de_item_do_lote_cancela_o_trabalho(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1", "leg.2"])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session(mode="discipline", duration_minutes=30, disciplines=["legislacao_pmal"])
    first = GenerationService(db_connection, clock=lambda: frozen_now).prepare(session.id, 2)
    request = service.request_generation_job(first.job_id)
    extra = service.claim_host_job(request["request_id"])["additional_jobs"][0]

    service.fail_host_job(extra["request_id"], "insufficient_evidence", "Evidência insuficiente.")
    assert db_connection.execute(
        "SELECT status FROM generation_jobs WHERE id = ?", (extra["generation_brief"]["job_id"],)
    ).fetchone()[0] == "cancelled"


def test_trabalho_em_processamento_parado_volta_para_a_fila(db_connection, frozen_now):
    from datetime import timedelta
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1"])
    clock = {"now": frozen_now}
    service = StudyService(db_connection, clock=lambda: clock["now"])
    session = service.start_session(mode="discipline", duration_minutes=30, disciplines=["legislacao_pmal"])
    first = GenerationService(db_connection, clock=lambda: clock["now"]).prepare(session.id)
    request = service.request_generation_job(first.job_id)
    service.claim_host_job(request["request_id"])

    assert service.request_generation_job(first.job_id)["status"] == "processing"
    clock["now"] = frozen_now + timedelta(minutes=11)
    assert service.request_generation_job(first.job_id)["status"] == "pending"

def test_evidencia_estranha_informa_ids_aceitos(db_connection, frozen_now):
    """O erro nomeia a evidência recusada e os identificadores válidos do trabalho."""

    from pmal_study.generation import GenerationError, GenerationService

    with db_connection:
        db_connection.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('doc-y', 'Legislacao Oficial/L9099.pdf', 'pdf', ?, 1, 'usable')", ("e" * 64,),
        )
        db_connection.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('ver-y', 'doc-y', ?, 1, 'usable', ?, 1)", ("e" * 64, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('chunk-y', 'ver-y', 'doc-y', 1, 1, 'Art. 61', "
            "'Art. 61. Consideram-se infrações de menor potencial ofensivo.', ?, 'legislacao_pmal', 'leg.15', "
            "'local_official_copy', 'usable')", ("f" * 64,),
        )
        session = StudyService(db_connection, clock=lambda: frozen_now).start_session(
            mode="discipline", duration_minutes=30, disciplines=["legislacao_pmal"],
        )
        db_connection.execute(
            "INSERT INTO generation_jobs(id, session_id, discipline, topic_id, concept_key, difficulty, "
            "pedagogical_reason, update_policy, status, prepared_at) VALUES ('job-y', ?, 'legislacao_pmal', "
            "'leg.15', 'legacy:leg.15', 3, 'teste', 'local_sufficient', 'prepared', ?)",
            (session.id, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO generation_evidence(job_id, evidence_kind, source_chunk_id, rank) VALUES ('job-y', 'local', 'chunk-y', 1)"
        )
    draft = {
        "statement": "Nos juizados especiais criminais, a contravenção penal não é infração de menor potencial ofensivo.",
        "answer": "E", "rationale": "O art. 61 inclui as contravenções penais entre as infrações de menor potencial.",
        "construction_pattern": "negação", "difficulty": 3, "concept": "menor potencial",
        "decisive_expression": "não é", "trap": "negação", "distinction": "contravenção x crime",
        "evidence_links": [{"evidence_id": "id-inventado", "claim_key": "art61"}],
    }
    with pytest.raises(GenerationError) as error:
        GenerationService(db_connection, clock=lambda: frozen_now).commit("job-y", draft)
    assert error.value.code == "foreign_evidence"
    assert "id-inventado" in str(error.value) and "chunk-y" in str(error.value)


def test_prefetch_em_modo_review_gera_nova_questao_e_nao_repete_oficial(db_connection, frozen_now):
    official = db_connection.execute(
        "SELECT id, topic_id FROM questions WHERE origin='official' AND discipline='legislacao_pmal' "
        "AND status='validated' AND relevance='direct' LIMIT 1"
    ).fetchone()
    _seed_chunks(db_connection, frozen_now, [official[1]])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    timed = service.start_session("timed", 30, ["legislacao_pmal"])
    service.submit_answer(timed.id, official[0], "E", 0, attempt_id="att-rev-seed")

    later = StudyService(db_connection, clock=lambda: frozen_now + timedelta(days=2))
    rev = later.start_session("review", 30, ["legislacao_pmal"])
    prefetched = later.prefetch_next_item(rev.id, "outro-item")
    assert prefetched.kind == "generation"
    assert prefetched.generation_brief is not None


def test_prefetch_mantem_cadencia_e_nao_drena_todas_as_oficiais(db_connection, frozen_now):
    _seed_chunks(db_connection, frozen_now, ["leg.1", "leg.2", "leg.3"])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("discipline", 30, ["legislacao_pmal"])
    first = service.prefetch_next_item(session.id, "atual-0")
    assert first.kind == "generation"


def test_grading_result_multiplas_evidencias_locais_preserva_fonte_e_pagina_de_cada_chunk(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    with db_connection:
        db_connection.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('d-m1', 'Legislacao Oficial/L9099.pdf', 'pdf', ?, 2, 'usable'), "
            "('d-m2', 'Legislacao Oficial/L10259.pdf', 'pdf', ?, 5, 'usable')",
            ("1" * 64, "2" * 64),
        )
        db_connection.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('v-m1', 'd-m1', ?, 2, 'usable', ?, 1), ('v-m2', 'd-m2', ?, 5, 'usable', ?, 1)",
            ("1" * 64, frozen_now.isoformat(), "2" * 64, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO source_pages(document_id, page_number, text, status, page_state) "
            "VALUES ('d-m1', 1, 'p1', 'usable', 'usable'), ('d-m2', 5, 'p5', 'usable', 'usable')"
        )
        db_connection.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES "
            "('cm1', 'v-m1', 'd-m1', 1, 1, 'Art. 61', 'Art. 61 da Lei 9099 juizados especiais criminais.', ?, 'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable'), "
            "('cm2', 'v-m2', 'd-m2', 5, 5, 'Art. 2', 'Art. 2 da Lei 10259 juizados especiais federais.', ?, 'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')",
            ("3" * 64, "4" * 64),
        )
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("discipline", 30, ["legislacao_pmal"])
    with db_connection:
        db_connection.execute(
            "INSERT INTO generation_jobs(id, session_id, discipline, topic_id, concept_key, difficulty, "
            "pedagogical_reason, update_policy, status, prepared_at) VALUES ('job-multi-local', ?, 'legislacao_pmal', "
            "'leg.15', 'multi:leg.15', 3, 'teste multi evidência', 'local_sufficient', 'prepared', ?)",
            (session.id, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO generation_evidence(job_id, evidence_kind, source_chunk_id, rank) VALUES "
            "('job-multi-local', 'local', 'cm1', 1), ('job-multi-local', 'local', 'cm2', 2)"
        )
    gen = GenerationService(db_connection, clock=lambda: frozen_now)
    q = gen.commit(
        "job-multi-local",
        {
            "statement": "Nos juizados especiais estaduais e federais, infrações de menor potencial ofensivo observam pena máxima de dois anos.",
            "answer": "C",
            "rationale": "Conforme art. 61 da Lei 9.099 e art. 2º da Lei 10.259, o limite é de dois anos.",
            "construction_pattern": "afirmação direta",
            "difficulty": 3,
            "concept": "menor potencial ofensivo",
            "decisive_expression": "dois anos",
            "trap": "troca do teto de pena",
            "distinction": "justiça estadual x federal",
            "evidence_links": [
                {"evidence_id": "cm1", "claim_key": "lei9099"},
                {"evidence_id": "cm2", "claim_key": "lei10259"},
            ],
        },
    )
    grading = service.submit_answer(session.id, q.id, "C", 2, attempt_id="att-multi-local")
    by_id = {ev.id: (ev.source, ev.page) for ev in grading.evidence}
    assert by_id["cm1"] == ("Legislacao Oficial/L9099.pdf", 1)
    assert by_id["cm2"] == ("Legislacao Oficial/L10259.pdf", 5)


def test_chute_com_confianca_zero_nao_gera_dominio_100_por_cento(db_connection, frozen_now):
    row = db_connection.execute(
        "SELECT id, answer FROM questions WHERE status='validated' AND relevance='direct' LIMIT 1"
    ).fetchone()
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("timed", 30, None)
    service.submit_answer(session.id, row[0], row[1], 0, attempt_id="att-chute")
    mastery = db_connection.execute(
        "SELECT mastery FROM review_state WHERE question_id = ?", (row[0],)
    ).fetchone()[0]
    assert mastery <= 0.3
    assert service.get_dashboard()["concepts"]["mastered"] == 0


def test_timer_expirado_permite_corrigir_questao_ja_atribuida_e_encerra_sessao(db_connection, frozen_now):
    clock = {"now": frozen_now}
    service = StudyService(db_connection, clock=lambda: clock["now"])
    session = service.start_session("timed", 10, None)
    assigned = service.next_question(session.id)
    assert assigned is not None

    clock["now"] = frozen_now + timedelta(minutes=11)
    result = service.submit_and_prepare(
        session.id, assigned.id, "C", 2, attempt_id="att-after-timer"
    )
    assert result["grading"]["expected_answer"] in ("C", "E")
    assert result["next_item"]["kind"] == "terminal"
    assert db_connection.execute(
        "SELECT status FROM study_sessions WHERE id = ?", (session.id,)
    ).fetchone()[0] == "completed"


def test_cobertura_edital_propaga_para_topicos_pai_quando_filhos_cobertos(db_connection, frozen_now):
    with db_connection:
        db_connection.execute(
            "INSERT INTO questions(id, origin, discipline, topic_id, statement, answer, rationale, status, relevance, delivery_policy) "
            "VALUES ('q-al61', 'adapted', 'conhecimentos_alagoas', 'al.6.1', 'Enunciado al 6.1 sobre manifestacoes culturais populares em Alagoas.', 'C', 'Fundamento valido.', 'validated', 'direct', 'replayable'), "
            "('q-al62', 'adapted', 'conhecimentos_alagoas', 'al.6.2', 'Enunciado al 6.2 sobre patrimonio historico cultural alagoano.', 'C', 'Fundamento valido.', 'validated', 'direct', 'replayable')"
        )
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("discipline", 30, ["conhecimentos_alagoas"])
    service.submit_answer(session.id, "q-al61", "C", 2, attempt_id="att-al61")
    assert db_connection.execute("SELECT covered FROM syllabus_topics WHERE id = 'al.6'").fetchone()[0] == 0
    service.submit_answer(session.id, "q-al62", "C", 2, attempt_id="att-al62")
    assert db_connection.execute("SELECT covered FROM syllabus_topics WHERE id = 'al.6'").fetchone()[0] == 1


def test_end_session_devolve_ended_at_persistido(db_connection, frozen_now):
    clock = {"now": frozen_now}
    service = StudyService(db_connection, clock=lambda: clock["now"])
    session = service.start_session("timed", 30, None)
    first_end = service.end_session(session.id, "op-end-1")
    clock["now"] = frozen_now + timedelta(minutes=5)
    second_end = service.end_session(session.id, "op-end-2")
    assert second_end["ended_at"] == first_end["ended_at"]


def test_get_host_job_status_reseta_processing_expirado_para_pending_em_geracao_e_dissecacao(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1"])
    clock = {"now": frozen_now}
    service = StudyService(db_connection, clock=lambda: clock["now"])
    session = service.start_session("discipline", 30, ["legislacao_pmal"])

    # 1. Geração
    brief = GenerationService(db_connection, clock=lambda: clock["now"]).prepare(session.id)
    gen_req = service.request_generation_job(brief.job_id)
    service.claim_host_job(gen_req["request_id"])
    assert service.get_host_job_status(gen_req["request_id"])["status"] == "processing"

    # 2. Dissecação
    q = db_connection.execute("SELECT id FROM questions WHERE status='validated' AND relevance='direct' LIMIT 1").fetchone()[0]
    timed = service.start_session("timed", 30, None)
    service.submit_answer(timed.id, q, "C", 2, attempt_id="att-diss-stale")
    diss_req = service.request_dissection_job("att-diss-stale", "Por quê?", "req-diss-stale")
    service.claim_host_job(diss_req["request_id"])
    assert service.get_host_job_status(diss_req["request_id"])["status"] == "processing"

    clock["now"] = frozen_now + timedelta(seconds=185)
    assert service.get_host_job_status(gen_req["request_id"])["status"] == "pending"
    assert service.get_host_job_status(diss_req["request_id"])["status"] == "pending"


def test_fail_host_job_nao_sobrescreve_trabalho_ja_concluido(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1"])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("discipline", 30, ["legislacao_pmal"])
    brief = GenerationService(db_connection, clock=lambda: frozen_now).prepare(session.id)
    req = service.request_generation_job(brief.job_id)
    service.claim_host_job(req["request_id"])
    service.complete_generation_job(req["request_id"], _draft(brief.evidence[0].id, 1), model="teste")

    with pytest.raises(DomainError) as exc:
        service.fail_host_job(req["request_id"], "erro", "não pode sobrescrever")
    assert exc.value.code == "host_job_closed"


def test_commit_deduplica_evidence_links_repetidos(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1"])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("discipline", 30, ["legislacao_pmal"])
    gen = GenerationService(db_connection, clock=lambda: frozen_now)
    brief = gen.prepare(session.id)
    draft = _draft(brief.evidence[0].id, 99)
    draft["evidence_links"] = [
        {"evidence_id": brief.evidence[0].id, "claim_key": "c1"},
        {"evidence_id": brief.evidence[0].id, "claim_key": "c1"},
    ]
    q = gen.commit(brief.job_id, draft)
    assert q.id


def test_prepare_nao_repesca_conceito_cancelado_na_mesma_sessao(db_connection, frozen_now):
    from pmal_study.generation import GenerationService

    _seed_chunks(db_connection, frozen_now, ["leg.1", "leg.2"])
    service = StudyService(db_connection, clock=lambda: frozen_now)
    session = service.start_session("discipline", 30, ["legislacao_pmal"])
    gen = GenerationService(db_connection, clock=lambda: frozen_now)
    first = gen.prepare(session.id, 1)
    req = service.request_generation_job(first.job_id)
    service.fail_host_job(req["request_id"], "insufficient_evidence", "Sem evidência suficiente.")

    second = gen.prepare(session.id, 1)
    assert second.concept_key != first.concept_key

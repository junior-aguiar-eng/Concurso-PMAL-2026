"""Testes de recuperação e ranqueamento FTS5 em evidence.py."""

import hashlib
import sqlite3

from pathlib import Path
import pytest

from pmal_study.db import open_database
from pmal_study.evidence import search_evidence
from pmal_study.syllabus import import_syllabus


@pytest.fixture
def isolated_db(project_root: Path, tmp_path: Path):
    conn = open_database(tmp_path / "evidence-only.db")
    import_syllabus(project_root / "config" / "syllabus_official.json", conn)
    try:
        yield conn
    finally:
        conn.close()


def _insert_doc(connection: sqlite3.Connection, doc_id: str, path: str) -> str:
    digest = hashlib.sha256(path.encode()).hexdigest()
    ver_id = f"v-{doc_id}"
    connection.execute(
        "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
        "VALUES (?, ?, 'pdf', ?, 1, 'usable')",
        (doc_id, path, digest),
    )
    connection.execute(
        "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
        "VALUES (?, ?, ?, 1, 'usable', '2026-09-27T00:00:00+00:00', 1)",
        (ver_id, doc_id, digest),
    )
    return ver_id


def test_bm25_favorece_match_mais_relevante_e_nao_inverte_sinal(isolated_db):
    with isolated_db:
        ver_id = _insert_doc(isolated_db, "doc-bm25", "Legislacao Oficial/L9099.pdf")
        for index in range(20):
            isolated_db.execute(
                "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
                "discipline, topic_id, authority, status) VALUES (?, ?, 'doc-bm25', 1, 1, 'Outro', ?, ?, "
                "'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')",
                (
                    f"noise-{index}",
                    ver_id,
                    f"Norma administrativa generica numero {index} sobre procedimentos rotineiros diversos.",
                    f"{index:064d}",
                ),
            )
        # Ambos os chunks contêm os mesmos termos únicos da consulta ("transacao", "proposta"),
        # mas o chunk focado é curto e concentra os termos (bm25 muito mais negativo = melhor).
        isolated_db.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('chunk-focused', ?, 'doc-bm25', 1, 1, 'p. 1', "
            "'Transacao penal: proposta de transacao penal imediata mediante proposta aceita.', ?, "
            "'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')",
            (ver_id, "a" * 64),
        )
        diluted = (
            "Disposicao extensa sobre custas, organizacao administrativa, formularios, expedientes, "
            "prazos internos, publicacoes oficiais, registros cartorarios, certidoes, arquivos fisicos "
            "e tramites burocraticos diversos sem foco central, apenas citando transacao e proposta ao final."
        )
        isolated_db.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('chunk-diluted', ?, 'doc-bm25', 1, 1, 'p. 1', ?, ?, "
            "'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')",
            (ver_id, diluted, "b" * 64),
        )

    results = search_evidence(
        isolated_db,
        discipline="legislacao_pmal",
        topic_id="leg.15",
        query="transacao proposta",
        limit=4,
    )
    assert [item.id for item in results[:2]] == ["chunk-focused", "chunk-diluted"]


def test_busca_prioriza_topico_alvo_sem_ser_expulsa_por_outros_topicos(isolated_db):
    with isolated_db:
        v1 = _insert_doc(isolated_db, "doc-leg1", "Legislacao Oficial/L5346.pdf")
        for index in range(70):
            isolated_db.execute(
                "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
                "discipline, topic_id, authority, status) VALUES (?, ?, 'doc-leg1', 1, 1, 'Art. 1', ?, ?, "
                "'legislacao_pmal', 'leg.1', 'local_official_copy', 'usable')",
                (
                    f"leg1-{index}",
                    v1,
                    f"Lei policial militar estatuto policial militar lei {index} policial militar.",
                    f"{100 + index:064d}",
                ),
            )
        v15 = _insert_doc(isolated_db, "doc-leg15", "Legislacao Oficial/L9099.pdf")
        isolated_db.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('leg15-target', ?, 'doc-leg15', 1, 1, 'Art. 61', "
            "'Aplica-se o procedimento sumario as infracoes de menor potencial ofensivo previstas em lei.', ?, "
            "'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')",
            (v15, "c" * 64),
        )

    results = search_evidence(
        isolated_db,
        discipline="legislacao_pmal",
        topic_id="leg.15",
        query="lei policial",
        limit=5,
    )
    assert results[0].id == "leg15-target"

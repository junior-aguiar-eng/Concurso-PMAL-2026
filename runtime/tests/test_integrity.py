"""Testes de integridade de banco, importadores, CLI e refresh_corpus."""

from pathlib import Path
import pytest

from pmal_study import cli, sources
from pmal_study.bootstrap import bootstrap_bundled_runtime
from pmal_study.db import open_database
from pmal_study.markdown_import import import_markdown
from pmal_study.scheduler import SessionFilters, rank_questions
from pmal_study.sessions import DomainError
from pmal_study.syllabus import import_syllabus


def test_bootstrap_suporta_source_documents_preexistente(project_root, tmp_path):
    conn = open_database(tmp_path / "preexisting.db")
    try:
        with conn:
            conn.execute(
                "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
                "VALUES ('pre-1', 'cespe-cebraspe-2017-pm-al-soldado-da-policia-militar-prova.pdf', 'pdf', ?, 10, 'usable')",
                ("a" * 64,),
            )
        assert bootstrap_bundled_runtime(project_root, conn) is True
        assert conn.execute("SELECT count(*) FROM questions").fetchone()[0] > 0
    finally:
        conn.close()


def test_questoes_empacotadas_recebem_concept_key_e_content_hash(db_connection):
    missing = db_connection.execute(
        "SELECT count(*) FROM questions WHERE status = 'validated' AND (concept_key IS NULL OR content_hash IS NULL)"
    ).fetchone()[0]
    assert missing == 0


def test_import_markdown_atribui_topic_id_e_fica_visivel_no_scheduler(db_connection, tmp_path, frozen_now):
    with db_connection:
        db_connection.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('d-md', 'Legislacao Oficial/L9099.pdf', 'pdf', ?, 1, 'usable')",
            ("b" * 64,),
        )
        db_connection.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('v-md', 'd-md', ?, 1, 'usable', ?, 1)",
            ("b" * 64, frozen_now.isoformat()),
        )
        db_connection.execute(
            "INSERT INTO source_pages(document_id, page_number, text, status, page_state) "
            "VALUES ('d-md', 1, 'Art. 61', 'usable', 'usable')"
        )
        db_connection.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('c-md', 'v-md', 'd-md', 1, 1, 'Art. 61', "
            "'Art. 61 da Lei 9099.', ?, 'legislacao_pmal', 'leg.15', 'local_official_copy', 'usable')",
            ("c" * 64,),
        )
    md = tmp_path / "questoes.md"
    md.write_text(
        "## Questão 1\n### Enunciado\nNos juizados especiais criminais, a pena máxima é de dois anos.\n"
        "### Disciplina\nLegislação PMAL\n### Cargo\nOficial PMAL\n### Gabarito\nCerto\n"
        "### Fundamentação\nArt. 61 da Lei 9.099/1995.\n### Fontes\n- Legislacao Oficial/L9099.pdf, p. 1, Art. 61\n",
        encoding="utf-8",
    )
    summary = import_markdown(md, tmp_path, db_connection)
    assert summary.applied_questions == 1
    row = db_connection.execute(
        "SELECT id, topic_id FROM questions WHERE id LIKE 'question:%'"
    ).fetchone()
    assert row is not None and row[1] == "leg.15"
    ranked_ids = {item.question_id for item in rank_questions(db_connection, frozen_now, SessionFilters())}
    assert row[0] in ranked_ids


def test_import_syllabus_reentrante_preserva_covered_e_nao_viola_fk(db_connection, project_root):
    with db_connection:
        db_connection.execute("UPDATE syllabus_topics SET covered = 1 WHERE id = 'leg.1'")
    count = import_syllabus(project_root / "config" / "syllabus_official.json", db_connection)
    assert count == 109
    assert db_connection.execute("SELECT covered FROM syllabus_topics WHERE id = 'leg.1'").fetchone()[0] == 1


def test_refresh_corpus_sem_pdfinfo_mantem_extraction_failed(db_connection, tmp_path, monkeypatch):
    pdf_dir = tmp_path / "pdfs"
    pdf_dir.mkdir()
    (pdf_dir / "Lei 9.099-1995.pdf").write_bytes(b"%PDF-1.4 fake")
    monkeypatch.setattr(sources, "_read_page_count", lambda path: (0, "pdfinfo indisponível"))
    report = sources.refresh_corpus(pdf_dir, db_connection)
    row = db_connection.execute(
        "SELECT status, page_count FROM source_documents WHERE relative_path = 'Lei 9.099-1995.pdf'"
    ).fetchone()
    assert row == ("extraction_failed", 0)
    assert report.failed_pages >= 1


def test_refresh_corpus_pdf_que_encolhe_remove_paginas_orfas(db_connection, tmp_path, monkeypatch):
    pdf_dir = tmp_path / "pdfs"
    pdf_dir.mkdir()
    pdf = pdf_dir / "Legislacao Oficial" / "Lei 9.099-1995.pdf"
    pdf.parent.mkdir()
    pdf.write_bytes(b"%PDF-1.4 v1")

    state = {"pages": 3}
    monkeypatch.setattr(sources, "_read_page_count", lambda path: (state["pages"], None))
    monkeypatch.setattr(
        sources,
        "_extract_all_text_pages",
        lambda path, count: [f"Art. {i}. Disposicao valida sobre juizados especiais criminais." for i in range(1, count + 1)],
    )
    sources.refresh_corpus(pdf_dir, db_connection)
    doc_id = db_connection.execute(
        "SELECT id FROM source_documents WHERE relative_path = 'Legislacao Oficial/Lei 9.099-1995.pdf'"
    ).fetchone()[0]
    assert db_connection.execute("SELECT count(*) FROM source_pages WHERE document_id = ?", (doc_id,)).fetchone()[0] == 3

    pdf.write_bytes(b"%PDF-1.4 v2 shorter")
    state["pages"] = 2
    sources.refresh_corpus(pdf_dir, db_connection)
    assert db_connection.execute("SELECT count(*) FROM source_pages WHERE document_id = ?", (doc_id,)).fetchone()[0] == 2
    second = sources.refresh_corpus(pdf_dir, db_connection)
    assert second.documents_processed == 0


def test_export_canvas_grava_junto_ao_banco_e_nao_em_project_root(project_root, tmp_path):
    user_db = tmp_path / "user-data" / "pmal-study.db"
    result = cli._dispatch("export-canvas", {}, project_root, user_db)
    assert "PMAL Oficial" in result["markdown"]
    expected = tmp_path / "user-data" / "exports" / "painel-pmal-oficial.md"
    assert expected.is_file()


def test_cli_refresh_corpus_avisa_quando_source_root_nao_configurado(project_root, tmp_path, monkeypatch):
    monkeypatch.delenv("PMAL_SOURCE_ROOT", raising=False)
    empty_root = tmp_path / "empty-runtime"
    empty_root.mkdir()
    with pytest.raises(DomainError) as exc:
        cli._dispatch("refresh-corpus", {}, empty_root, tmp_path / "data" / "pmal-study.db")
    assert exc.value.code == "source_root_not_configured"


def test_db_ativa_wal_e_busy_timeout_no_caminho_codex(tmp_path):
    codex_db = tmp_path / ".codex" / "state" / "treinador-pmal-oficial" / "pmal-study.db"
    conn = open_database(codex_db)
    try:
        assert conn.execute("PRAGMA journal_mode").fetchone()[0].lower() == "wal"
        assert conn.execute("PRAGMA busy_timeout").fetchone()[0] == 5000
    finally:
        conn.close()


def test_refresh_corpus_sem_pdftotext_marca_paginas_como_extraction_failed(db_connection, tmp_path, monkeypatch):
    pdf_dir = tmp_path / "pdfs"
    pdf_dir.mkdir()
    (pdf_dir / "Legislacao Oficial").mkdir()
    (pdf_dir / "Legislacao Oficial" / "Lei 9.099-1995.pdf").write_bytes(b"%PDF-1.4 fake")
    monkeypatch.setattr(sources, "_read_page_count", lambda path: (2, None))
    monkeypatch.setattr(sources, "_run_process", lambda *args, **kwargs: (_ for _ in ()).throw(FileNotFoundError("pdftotext")))
    monkeypatch.setattr(sources, "_ocr_page", lambda *args, **kwargs: "")
    report = sources.refresh_corpus(pdf_dir, db_connection)
    assert report.failed_pages >= 2
    states = [row[0] for row in db_connection.execute("SELECT page_state FROM source_pages WHERE page_state = 'extraction_failed'").fetchall()]
    assert len(states) == 2

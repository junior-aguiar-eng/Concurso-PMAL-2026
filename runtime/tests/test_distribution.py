"""Regressões para o acervo distribuído e a privacidade dos pacotes."""

import importlib.util
import sqlite3
from pathlib import Path

import pytest

from pmal_study.bootstrap import bootstrap_bundled_runtime
from pmal_study.db import open_database


ROOT = Path(__file__).resolve().parents[2]


def load_script(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_fresh_checkout_contains_official_evidence(tmp_path):
    connection = open_database(tmp_path / "study.db")
    try:
        bootstrap_bundled_runtime(ROOT / "runtime", connection)
        count = connection.execute("SELECT count(*) FROM source_chunks WHERE authority = 'official_legislation'").fetchone()[0]
        assert count > 0
        before = connection.execute("SELECT count(*) FROM source_chunks").fetchone()[0]
        bootstrap_bundled_runtime(ROOT / "runtime", connection)
        assert connection.execute("SELECT count(*) FROM source_chunks").fetchone()[0] == before
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
    finally:
        connection.close()


def test_seed_recognizes_official_snapshots():
    builder = load_script("public_seed", "scripts/build_public_seed.py")
    assert builder.is_public("Acervo embutido/Lei/documentos/lei.txt", {"official_legislation"})
    assert builder.is_public("Acervo embutido/Alagoas", {"official_institution"})
    assert not builder.is_public("Curso/apostila.pdf", {"didactic_material"})


def test_public_seed_removes_personal_sessions_without_touching_source(tmp_path, db_connection):
    builder = load_script("public_seed_private", "scripts/build_public_seed.py")
    source, target = tmp_path / "personal.db", tmp_path / "public.db"
    with sqlite3.connect(source) as destination:
        db_connection.backup(destination)
    with sqlite3.connect(source) as connection:
        connection.execute("INSERT INTO study_sessions(id, mode, started_at, duration_minutes, disciplines_json, status) VALUES ('private-session', 'diagnostic', '2026-11-30T12:00:00Z', 20, '[]', 'open')")
        question_id, answer = connection.execute("SELECT id, answer FROM questions WHERE answer IN ('C','E') LIMIT 1").fetchone()
        connection.execute("INSERT INTO attempt_events(id,session_id,question_id,answer,expected_answer,correct,confidence,created_at,payload_hash) VALUES ('private-attempt','private-session',?,?,?,1,2,'2026-11-30T12:00:00Z',?)", (question_id, answer, answer, "a" * 64))
        connection.execute("INSERT INTO questions(id,origin,discipline,statement,answer,rationale,status,relevance) VALUES ('private-question','original','direito_penal_militar','PRIVATE_SENTINEL: enunciado pessoal','C','PRIVATE_SENTINEL: fundamento pessoal','validated','direct')")
        for index, identity in enumerate((question_id, "private-question")):
            connection.execute("INSERT INTO exemplar_events(id,question_id,action,actor,reason,created_at) VALUES (?,?,'approve','PRIVATE_SENTINEL','PRIVATE_SENTINEL','2026-11-30T12:00:00Z')", (f"private-event-{index}", identity))
    builder.build(source, target)
    with sqlite3.connect(target) as connection:
        assert connection.execute("SELECT count(*) FROM study_sessions").fetchone()[0] == 0
        assert connection.execute("SELECT count(*) FROM attempt_events").fetchone()[0] == 0
        assert connection.execute("SELECT count(*) FROM exemplar_events").fetchone()[0] == 0
        assert connection.execute("SELECT count(*) FROM questions WHERE origin='original'").fetchone()[0] == 0
        assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    with sqlite3.connect(source) as connection:
        assert connection.execute("SELECT count(*) FROM study_sessions").fetchone()[0] == 1
        assert connection.execute("SELECT count(*) FROM attempt_events").fetchone()[0] == 1
    assert b"PRIVATE_SENTINEL" not in target.read_bytes()


def test_public_seed_rejects_same_source_and_destination(tmp_path):
    builder = load_script("public_seed_same", "scripts/build_public_seed.py")
    source = tmp_path / "personal.db"
    source.write_bytes(b"keep source")
    with pytest.raises(ValueError, match="distintos"):
        builder.build(source, source)
    assert source.read_bytes() == b"keep source"


@pytest.mark.parametrize("size", [0, -1, float("nan"), float("inf"), 4.01])
def test_chatgpt_builder_rejects_invalid_part_size(tmp_path, size):
    builder = load_script("chatgpt_builder", "clients/chatgpt/build_plugin.py")
    with pytest.raises(ValueError, match="parte"):
        builder.build(None, None, False, tmp_path, size)

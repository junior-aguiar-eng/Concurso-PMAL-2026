"""Testes E2E para o cliente ChatGPT (pmal.py e build_plugin.py)."""

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PMAL_SCRIPT = REPO_ROOT / "clients" / "chatgpt" / "skills" / "treinador-pmal-chatgpt" / "scripts" / "pmal.py"
BUILD_SCRIPT = REPO_ROOT / "clients" / "chatgpt" / "build_plugin.py"


def _setup_chatgpt_workdir(tmp_path: Path):
    work = tmp_path / "work"
    pmal_dir = work / "pmal"
    pmal_dir.mkdir(parents=True)
    db_path = pmal_dir / "pmal-progresso.db"
    from pmal_study.db import open_database
    from pmal_study.bootstrap import bootstrap_bundled_runtime

    conn = open_database(db_path)
    bootstrap_bundled_runtime(REPO_ROOT / "runtime", conn)
    with conn:
        conn.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('doc-cpm', 'Legislacao Oficial/CPM - DEL1001Compilado.pdf', 'pdf', ?, 1, 'usable')",
            ("a" * 64,),
        )
        conn.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('ver-cpm', 'doc-cpm', ?, 1, 'usable', '2026-09-22T12:00:00+00:00', 1)",
            ("a" * 64,),
        )
        conn.execute(
            "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
            "discipline, topic_id, authority, status) VALUES ('chk-art9', 'ver-cpm', 'doc-cpm', 1, 1, 'Art. 9º', "
            "'Art. 9º Consideram-se crimes militares, em tempo de paz, os crimes previstos neste Código.', ?, "
            "'direito_penal_militar', 'dpm.15', 'local_official_copy', 'usable')",
            ("b" * 64,),
        )
    conn.close()
    return work


def test_pmal_lei_encontra_artigo_curto_com_sigla_e_pontuacao(tmp_path):
    work = _setup_chatgpt_workdir(tmp_path)
    env = {**os.environ, "PMAL_WORK_DIR": str(work)}
    proc = subprocess.run(
        [sys.executable, str(PMAL_SCRIPT), "lei", "Art.", "9º", "(CPM)"],
        env=env,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 0, proc.stderr
    data = json.loads(proc.stdout)
    assert data["ok"] is True
    assert len(data["resultados"]) >= 1
    assert "Art. 9º" in data["resultados"][0]["texto"]


def test_pmal_call_json_invalido_retorna_envelope_json(tmp_path):
    work = _setup_chatgpt_workdir(tmp_path)
    env = {**os.environ, "PMAL_WORK_DIR": str(work)}
    proc = subprocess.run(
        [sys.executable, str(PMAL_SCRIPT), "call", "dashboard", "{quebrado"],
        env=env,
        capture_output=True,
        text=True,
    )
    assert proc.returncode == 2
    payload = json.loads(proc.stdout)
    assert payload["ok"] is False
    assert payload["error"]["code"] == "invalid_json"


def test_seed_report_nao_marca_topicos_conteiner_como_sem_norma(db_connection, tmp_path, frozen_now):
    # Semeia apenas folhas de dppm.12 (dppm.13 e dppm.14) e dppm.17 (dppm.17.1..17.4)
    db_file = tmp_path / "seed-report.db"
    from pmal_study.db import open_database
    from pmal_study.bootstrap import bootstrap_bundled_runtime

    conn = open_database(db_file)
    bootstrap_bundled_runtime(REPO_ROOT / "runtime", conn)
    with conn:
        conn.execute(
            "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status) "
            "VALUES ('d-cppm', 'Legislacao Oficial/CPPM - DEL1002Compilado.pdf', 'pdf', ?, 1, 'usable')",
            ("c" * 64,),
        )
        conn.execute(
            "INSERT INTO source_document_versions(id, document_id, sha256, page_count, status, processed_at, is_current) "
            "VALUES ('v-cppm', 'd-cppm', ?, 1, 'usable', ?, 1)",
            ("c" * 64, frozen_now.isoformat()),
        )
        for idx, tid in enumerate(["dppm.13", "dppm.14.1", "dppm.17.1", "dppm.17.3"], start=1):
            conn.execute(
                "INSERT INTO source_chunks(id, version_id, document_id, page_start, page_end, locator, text, sha256, "
                "discipline, topic_id, authority, status) VALUES (?, 'v-cppm', 'd-cppm', 1, 1, 'Art. 1', "
                "'Texto legal do CPPM.', ?, 'direito_processual_penal_militar', ?, 'local_official_copy', 'usable')",
                (f"chk-cppm-{idx}", f"{idx:064d}", tid),
            )
    conn.close()

    spec = importlib.util.spec_from_file_location("build_plugin_mod", BUILD_SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    report = mod._seed_report(db_file)
    assert "dppm.12" not in report["topicos_sem_norma"]
    assert "dppm.17" not in report["topicos_sem_norma"]

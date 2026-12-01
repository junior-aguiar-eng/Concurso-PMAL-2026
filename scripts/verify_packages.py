"""Smoke tests dos arquivos distribuídos em diretórios temporários isolados."""

import argparse
from contextlib import closing
import gzip
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
PRIVATE_TABLES = ("study_sessions", "attempt_events", "review_state", "concept_review_state", "approved_exemplars", "exemplar_events", "host_jobs", "dissection_exchanges", "operation_receipts", "generation_jobs")


def extract(archive, target):
    with ZipFile(archive) as bundle:
        for name in bundle.namelist():
            if not (target / name).resolve().is_relative_to(target.resolve()):
                raise ValueError("Caminho inválido no pacote.")
        assert not bundle.testzip()
        bundle.extractall(target)


def check_database(path):
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as connection:
        assert connection.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert not connection.execute("PRAGMA foreign_key_check").fetchall()
        for table in PRIVATE_TABLES:
            assert connection.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0, table
        assert connection.execute("SELECT count(*) FROM source_chunks WHERE authority='official_legislation'").fetchone()[0] > 4000


def verify(chatgpt, desktop):
    with tempfile.TemporaryDirectory(prefix="pmal-smoke-") as temporary:
        folder = Path(temporary)
        extracted = folder / "chatgpt"
        extract(chatgpt, extracted)
        skill = extracted / "skills/treinador-pmal-chatgpt"
        seed = folder / "chatgpt-seed.db"
        parts = sorted((skill / "runtime/corpus/acervo").glob("*.db"))
        seed.write_bytes(gzip.decompress(b"".join(p.read_bytes() for p in parts)))
        check_database(seed)
        script = skill / "scripts/pmal.py"
        env = {**os.environ, "PMAL_WORK_DIR": str(folder / "study"), "PYTHONUTF8": "1"}

        def call(*args):
            output = subprocess.run([sys.executable, "-X", "utf8", str(script), *args], env=env, capture_output=True, text=True, encoding="utf-8", check=True)
            result = json.loads(output.stdout)
            assert result["ok"], result
            return result

        initial = call("init")
        assert initial["normas_trechos"] > 4000 and initial["tentativas"] == 0
        assert call("fontes")["data_acervo"] == "2026-09-30"
        call("lei", "--norma", "del1001", "--artigo", "1")
        session = call("call", "start-session", '{"mode":"diagnostic","duration_minutes":20}')["data"]
        item = call("call", "next-question", json.dumps({"session_id": session["session_id"]}))["data"]
        assert item["kind"] == "generation" and item["generation_brief"]["evidence"]
        call("call", "end-session", json.dumps({"session_id": session["session_id"], "operation_id": "smoke-end"}))
        progress = call("salvar")["arquivo"]
        env["PMAL_WORK_DIR"] = str(folder / "restored")
        assert call("init", "--progresso", progress)["tentativas"] == 0
        print("ChatGPT: integridade, privacidade, init, fontes, artigo, geração, encerramento e restauração aprovados.")
        extracted = folder / "desktop"
        extract(desktop, extracted)
        check_database(extracted / "runtime/corpus/pmal-study-seed.db")
        assert not (extracted / "pmal").exists()
        assert not (extracted / "mcp/node_modules/vitest").exists()
        subprocess.run(["node", str(ROOT / "mcp/scripts/verify-package.mjs"), str(extracted), str(folder / "desktop-state"), sys.executable], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chatgpt", type=Path, required=True)
    parser.add_argument("--desktop", type=Path, required=True)
    args = parser.parse_args()
    verify(args.chatgpt, args.desktop)

"""Gera uma extensão MCPB a partir de uma lista explícita de arquivos públicos.

Não empacota a raiz do checkout nem modifica seu node_modules/banco pessoal.
Uso: python scripts/build_desktop_extension.py [--seed BANCO] [--output PASTA]
"""

from __future__ import annotations

import argparse
from contextlib import closing
import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]


def build(output: Path, seed: Path | None = None) -> Path:
    npm = shutil.which("npm.cmd" if sys.platform == "win32" else "npm")
    if not npm:
        raise RuntimeError("npm não encontrado; instale Node.js 22 ou superior.")
    if (ROOT / "ui" / "package.json").is_file():
        subprocess.run([npm, "run", "build"], cwd=ROOT / "ui", check=True)
    subprocess.run([npm, "run", "build"], cwd=ROOT / "mcp", check=True)
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    output = output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    archive = output / f"treinador-pmal-oficial-{manifest['version']}.mcpb"
    with tempfile.TemporaryDirectory(prefix="pmal-desktop-") as temporary:
        stage = Path(temporary)
        shutil.copyfile(ROOT / "manifest.json", stage / "manifest.json")
        for folder in ("mcp/dist", "ui/dist", "runtime/src", "runtime/config", "runtime/corpus/questions", "runtime/corpus/offline"):
            shutil.copytree(ROOT / folder, stage / folder,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.db"))
        for filename in ("mcp/package.json", "mcp/package-lock.json", "runtime/pyproject.toml", "runtime/uv.lock"):
            shutil.copyfile(ROOT / filename, stage / filename)
        sys.path.insert(0, str(ROOT / "runtime" / "src"))
        from pmal_study.bootstrap import bootstrap_bundled_runtime
        from pmal_study.db import open_database
        target = stage / "runtime/corpus/pmal-study-seed.db"
        if seed:
            from build_public_seed import build as public_seed
            public_seed(seed, target)
        with closing(open_database(target)) as connection:
            bootstrap_bundled_runtime(stage / "runtime", connection)
            if not connection.execute("SELECT count(*) FROM source_chunks WHERE authority='official_legislation'").fetchone()[0]:
                raise ValueError("Pacote incompleto: acervo oficial ausente.")
            if connection.execute("SELECT count(*) FROM attempt_events").fetchone()[0]:
                raise ValueError("Pacote contém histórico pessoal.")
        subprocess.run([npm, "ci", "--omit=dev", "--no-bin-links", "--ignore-scripts", "--no-audit", "--no-fund"], cwd=stage / "mcp", check=True)
        with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
            for path in sorted(stage.rglob("*")):
                if path.is_symlink():
                    raise ValueError(f"Link simbólico não suportado: {path}")
                if path.is_file():
                    info = ZipInfo(path.relative_to(stage).as_posix(), date_time=(2026, 1, 1, 0, 0, 0))
                    info.compress_type = ZIP_DEFLATED
                    info.external_attr = 0o100644 << 16
                    bundle.writestr(info, path.read_bytes())
    print(f"Pacote gerado: {archive} ({archive.stat().st_size / 2**20:.1f} MB)")
    return archive


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "dist")
    arguments = parser.parse_args()
    build(arguments.output, arguments.seed)

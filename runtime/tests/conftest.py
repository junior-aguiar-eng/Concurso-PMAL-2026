"""Fixtures comuns para a suíte de testes do motor PMAL."""

import shutil
import sqlite3
import tempfile
from datetime import UTC, datetime
from pathlib import Path
import pytest

from pmal_study.db import open_database
from pmal_study.bootstrap import bootstrap_bundled_runtime


@pytest.fixture(scope="session")
def project_root() -> Path:
    return Path(__file__).resolve().parent.parent


@pytest.fixture(scope="session")
def _bootstrapped_template_db(project_root: Path, tmp_path_factory: pytest.TempPathFactory) -> Path:
    template_path = tmp_path_factory.mktemp("pmal-template") / "template-pmal.db"
    conn = open_database(template_path)
    bootstrap_bundled_runtime(project_root, conn)
    conn.close()
    return template_path


@pytest.fixture
def db_connection(_bootstrapped_template_db: Path) -> sqlite3.Connection:
    with tempfile.TemporaryDirectory() as temp_dir:
        db_file = Path(temp_dir) / "test-pmal.db"
        shutil.copyfile(_bootstrapped_template_db, db_file)
        conn = open_database(db_file)
        try:
            yield conn
        finally:
            conn.close()


@pytest.fixture
def frozen_now() -> datetime:
    return datetime(2026, 9, 22, 12, 0, 0, tzinfo=UTC)
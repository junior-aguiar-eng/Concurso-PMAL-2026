"""Import an integrity-checked, self-contained official source snapshot."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import sqlite3
from urllib.parse import urlparse

from pmal_study.db import transaction


def _digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def import_bundled_corpus(root: Path, connection: sqlite3.Connection) -> int:
    folder = Path(root) / "corpus" / "offline"
    catalog_path = folder / "catalogo.json"
    if not catalog_path.is_file():
        return 0
    catalog = json.loads(catalog_path.read_text(encoding="utf-8"))
    if catalog.get("version") != 1:
        raise ValueError("Versão do acervo embutido não suportada.")
    documents = {item["id"]: item for item in catalog["documents"]}
    if len(documents) != len(catalog["documents"]):
        raise ValueError("Documento duplicado no acervo embutido.")
    contents: dict[str, str] = {}
    for identity, document in documents.items():
        path = (folder / document["path"]).resolve()
        if not path.is_relative_to(folder.resolve()):
            raise ValueError("Caminho inválido no acervo embutido.")
        data = path.read_bytes()
        if _digest(data) != document["sha256"]:
            raise ValueError(f"Falha de integridade no acervo: {identity}.")
        hostname = urlparse(document["url"]).hostname or ""
        if not (hostname.endswith(".gov.br") or hostname.endswith(".leg.br")):
            raise ValueError(f"Fonte sem origem oficial: {identity}.")
        if document["authority"] not in {"official_legislation", "official_institution"}:
            raise ValueError(f"Autoridade inválida: {identity}.")
        contents[identity] = data.decode("utf-8")
    chunk_data = (folder / "chunks.jsonl").read_bytes()
    if _digest(chunk_data) != catalog["chunks_sha256"]:
        raise ValueError("Falha de integridade nos trechos do acervo.")
    entries = [json.loads(line) for line in chunk_data.decode("utf-8").splitlines() if line.strip()]
    topics = dict(connection.execute("SELECT id, discipline FROM syllabus_topics"))
    for entry in entries:
        if entry["source_id"] not in documents or not entry["text"].strip():
            raise ValueError("Trecho inválido no acervo embutido.")
        if entry["text"] not in contents[entry["source_id"]]:
            raise ValueError("Falha de integridade: trecho diverge do documento.")
        if any(topic not in topics for topic in entry["topic_ids"]):
            raise ValueError("Tópico desconhecido no acervo embutido.")
        entry["page"] = int(entry.get("page") or 1)
        if entry["page"] <= 0:
            raise ValueError("Página inválida no acervo embutido.")
    created = 0
    with transaction(connection):
        for identity, document in documents.items():
            relative = f"Acervo embutido/{document['title']}/{document['path']}"
            document_id = _digest(relative.casefold().encode())
            version_id = f"{document_id}:{document['sha256'][:16]}"
            if connection.execute("SELECT 1 FROM source_document_versions WHERE id = ?", (version_id,)).fetchone():
                continue
            own_entries = [entry for entry in entries if entry["source_id"] == identity]
            pages = max((int(entry.get("page", 1)) for entry in own_entries), default=1)
            connection.execute(
                "INSERT INTO source_documents(id, relative_path, document_type, sha256, page_count, status, quality, processed_at, source_url, retrieved_at) "
                "VALUES (?, ?, 'official-snapshot', ?, ?, 'usable', 1, ?, ?, ?) "
                "ON CONFLICT(relative_path) DO UPDATE SET sha256=excluded.sha256, page_count=excluded.page_count, "
                "status='usable', source_url=excluded.source_url, retrieved_at=excluded.retrieved_at",
                (document_id, relative, document["sha256"], pages, document["retrieved_at"], document["url"], document["retrieved_at"]),
            )
            connection.execute("UPDATE source_document_versions SET is_current=0 WHERE document_id=?", (document_id,))
            connection.execute("UPDATE source_chunks SET status='superseded' WHERE document_id=?", (document_id,))
            connection.execute(
                "INSERT INTO source_document_versions(id,document_id,sha256,page_count,status,processed_at,is_current) VALUES (?,?,?,?, 'usable',?,1)",
                (version_id, document_id, document["sha256"], pages, document["retrieved_at"]),
            )
            # Pages are text-snapshot sections, not claims about pagination of an original PDF.
            connection.execute(
                "INSERT INTO source_pages(document_id,page_number,text,status,page_state,extraction_method,content_hash) "
                "VALUES (?,1,?,'usable','usable','text',?) ON CONFLICT(document_id,page_number) DO UPDATE SET "
                "text=excluded.text,content_hash=excluded.content_hash",
                (document_id, contents[identity], document["sha256"]),
            )
            for page in sorted({entry["page"] for entry in own_entries} - {1}):
                page_text = "\n\n".join(dict.fromkeys(entry["text"] for entry in own_entries if entry["page"] == page))
                connection.execute(
                    "INSERT INTO source_pages(document_id,page_number,text,status,page_state,extraction_method,content_hash) "
                    "VALUES (?, ?, ?, 'usable','usable','text',?) ON CONFLICT(document_id,page_number) DO UPDATE SET "
                    "text=excluded.text,content_hash=excluded.content_hash",
                    (document_id, page, page_text, _digest(page_text.encode())),
                )
            for ordinal, entry in enumerate(own_entries):
                for topic in dict.fromkeys(entry["topic_ids"] or [None]):
                    chunk_hash = _digest(entry["text"].encode())
                    locator = f"{entry['locator']} [{topic}]" if topic else entry["locator"]
                    chunk_id = _digest(f"{version_id}|{ordinal}|{topic}|{chunk_hash}".encode())
                    metadata = {"source_id": identity, "title": document["title"],
                                "snapshot_date": catalog["snapshot_date"],
                                "article": entry.get("article"), "original_locator": entry["locator"]}
                    connection.execute(
                        "INSERT INTO source_chunks(id,version_id,document_id,page_start,page_end,locator,text,sha256,discipline,topic_id,"
                        "source_kind,authority,status,metadata_json) VALUES (?,?,?,?,?,?,?,?,?,?,'official_snapshot',?,'usable',?)",
                        (chunk_id, version_id, document_id, int(entry.get("page", 1)), int(entry.get("page", 1)),
                         locator, entry["text"], chunk_hash, topics[topic] if topic else None, topic, document["authority"],
                         json.dumps(metadata, ensure_ascii=False)),
                    )
                    created += 1
    return created

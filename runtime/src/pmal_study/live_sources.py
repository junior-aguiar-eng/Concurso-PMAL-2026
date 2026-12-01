"""Consulta rastreável a fontes jurídicas oficiais permitidas."""

from __future__ import annotations

import hashlib
import html
import re
import sqlite3
import unicodedata
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Callable
from urllib.parse import urljoin, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from pmal_study.db import transaction


_MAX_BYTES = 2 * 1024 * 1024
_META_CHARSET = re.compile(rb"""charset\s*=\s*["']?([a-zA-Z0-9._-]+)""", re.IGNORECASE)
_SCRIPT_OR_STYLE = re.compile(r"(?is)<(script|style)\b[^>]*>.*?</\1>")
_INLINE_TAG = re.compile(r"(?is)</?(?:sup|sub|u|b|i|em|strong|span|small|a|font)\b[^>]*>")


class SourcePolicyError(ValueError):
    pass


@dataclass(frozen=True, slots=True)
class SourceCheckResult:
    id: str
    url: str
    source_kind: str
    retrieved_at: str
    sha256: str
    status: str
    citation: str
    bytes_read: int


@dataclass(frozen=True, slots=True)
class LiveEvidenceResult:
    id: str
    url: str
    source_kind: str
    author: str | None
    locator: str
    excerpt: str
    retrieved_at: str
    sha256: str
    authority: str
    status: str
    previous_snapshot_id: str | None
    untrusted_text: bool = True


def _source_kind(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").casefold()
    if parsed.scheme != "https":
        raise SourcePolicyError("Somente HTTPS é permitido para fonte em tempo real.")
    domains = {
        "planalto": "planalto.gov.br",
        "stf": "stf.jus.br",
        "stj": "stj.jus.br",
        "cebraspe": "cebraspe.org.br",
        "pmal": "pm.al.gov.br",
        # Abrange secretarias e autarquias estaduais (ex.: itec.al.gov.br) e municípios.
        "alagoas_governo": "al.gov.br",
        "aleal": "al.al.leg.br",
        "tjal": "tjal.jus.br",
        "ibge": "ibge.gov.br",
        "ufal": "ufal.br",
    }
    for kind, domain in domains.items():
        if host == domain or host.endswith(f".{domain}"):
            return kind
    if host.endswith(".edu.br") or host == "edu.br":
        return "academic"
    raise SourcePolicyError("Domínio fora da lista institucional permitida.")


def _authority(kind: str) -> str:
    if kind == "planalto":
        return "official_legislation"
    if kind in {"stf", "stj", "tjal"}:
        return "official_court"
    if kind == "cebraspe":
        return "exam_board"
    if kind in {"ufal", "academic"}:
        return "academic"
    return "official_institution"


def _decode_html(body: bytes, charset_hint: str | None = None) -> str:
    candidates: list[str] = []
    if charset_hint:
        candidates.append(charset_hint)
    meta = _META_CHARSET.search(body[:4096])
    if meta:
        candidates.append(meta.group(1).decode("ascii", errors="ignore"))
    candidates.extend(("utf-8", "cp1252", "latin-1"))
    seen: set[str] = set()
    for encoding in candidates:
        key = encoding.strip().lower()
        if not key or key in seen:
            continue
        seen.add(key)
        try:
            return body.decode(key)
        except (LookupError, UnicodeDecodeError):
            continue
    return body.decode("utf-8", errors="replace")


def _comparable_text(value: str) -> str:
    cleaned = _SCRIPT_OR_STYLE.sub(" ", value)
    cleaned = _INLINE_TAG.sub("", cleaned)
    cleaned = re.sub(r"<[^>]+>", " ", cleaned)
    normalized = unicodedata.normalize("NFKD", html.unescape(cleaned).casefold())
    normalized = "".join(character for character in normalized if not unicodedata.combining(character))
    return " ".join(normalized.split())


class _SafeRedirectHandler(HTTPRedirectHandler):
    """Impede que redirecionamentos saiam da lista institucional antes de efetuar a conexão."""

    def __init__(self, expected_kind: str) -> None:
        super().__init__()
        self.expected_kind = expected_kind

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        resolved = urljoin(req.full_url, newurl)
        try:
            next_kind = _source_kind(resolved)
        except SourcePolicyError as error:
            raise SourcePolicyError("O redirecionamento saiu do domínio institucional esperado.") from error
        if next_kind != self.expected_kind:
            raise SourcePolicyError("O redirecionamento saiu do domínio institucional esperado.")
        return super().redirect_request(req, fp, code, msg, headers, resolved)


def _fetch(url: str) -> tuple[str, bytes]:
    kind = _source_kind(url)
    opener = build_opener(_SafeRedirectHandler(kind))
    request = Request(url, headers={"User-Agent": "Treinador-PMAL-Oficial/0.3"})
    with opener.open(request, timeout=10) as response:  # noqa: S310 - allowlist + redirect handler
        body = response.read(_MAX_BYTES + 1)
        if len(body) > _MAX_BYTES:
            raise SourcePolicyError("Resposta oficial excede o limite de 2 MiB.")
        return response.geturl(), body


def register_live_evidence(
    url: str,
    locator: str,
    excerpt: str,
    connection: sqlite3.Connection,
    *,
    author: str | None = None,
    fetcher: Callable[[str], tuple[str, bytes]] | None = None,
    clock: Callable[[], datetime] | None = None,
) -> LiveEvidenceResult:
    """Confirma que o trecho existe e congela um snapshot auditável."""

    kind = _source_kind(url)
    clean_locator = locator.strip()
    clean_excerpt = excerpt.strip()
    if not clean_locator or len(_comparable_text(clean_excerpt)) < 8:
        raise SourcePolicyError("Localizador e trecho confirmado são obrigatórios.")
    try:
        final_url, body = (fetcher or _fetch)(url)
    except SourcePolicyError:
        raise
    except OSError as error:
        raise SourcePolicyError(f"Falha ao consultar a fonte oficial: {error}") from error
    final_kind = _source_kind(final_url)
    if final_kind != kind:
        raise SourcePolicyError("O redirecionamento saiu do domínio institucional esperado.")
    body_text = _decode_html(body)
    if _comparable_text(clean_excerpt) not in _comparable_text(body_text):
        raise SourcePolicyError("O trecho informado não foi localizado na fonte recuperada.")
    digest = hashlib.sha256(body).hexdigest()
    existing = connection.execute(
        """
        SELECT id, final_url, source_kind, author, locator, confirmed_excerpt,
               retrieved_at, sha256, authority, status, previous_snapshot_id
        FROM live_source_snapshots
        WHERE final_url = ? AND locator = ? AND sha256 = ?
        LIMIT 1
        """,
        (final_url, clean_locator, digest),
    ).fetchone()
    if existing is not None:
        return LiveEvidenceResult(
            id=str(existing[0]), url=str(existing[1]), source_kind=str(existing[2]),
            author=existing[3], locator=str(existing[4]), excerpt=str(existing[5]),
            retrieved_at=str(existing[6]), sha256=str(existing[7]), authority=str(existing[8]),
            status=str(existing[9]), previous_snapshot_id=existing[10],
        )
    previous = connection.execute(
        """
        SELECT id, sha256 FROM live_source_snapshots
        WHERE final_url = ? AND locator = ?
        ORDER BY retrieved_at DESC LIMIT 1
        """,
        (final_url, clean_locator),
    ).fetchone()
    status = "changed" if previous is not None and previous[1] != digest else "verified"
    now = (clock or (lambda: datetime.now(UTC)))()
    retrieved_at = (now.replace(tzinfo=UTC) if now.tzinfo is None else now.astimezone(UTC)).isoformat()
    identifier = str(uuid.uuid4())
    previous_id = str(previous[0]) if previous is not None else None
    with transaction(connection):
        connection.execute(
            """
            INSERT INTO live_source_snapshots(
                id, url, final_url, source_kind, author, locator,
                confirmed_excerpt, sha256, retrieved_at, authority,
                previous_snapshot_id, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                identifier, url, final_url, kind, author, clean_locator, clean_excerpt,
                digest, retrieved_at, _authority(kind), previous_id, status,
            ),
        )
    return LiveEvidenceResult(
        id=identifier, url=final_url, source_kind=kind, author=author,
        locator=clean_locator, excerpt=clean_excerpt, retrieved_at=retrieved_at,
        sha256=digest, authority=_authority(kind), status=status,
        previous_snapshot_id=previous_id,
    )


def verify_official_source(
    url: str,
    citation: str,
    connection: sqlite3.Connection,
    *,
    fetcher: Callable[[str], tuple[str, bytes]] | None = None,
    clock: Callable[[], datetime] | None = None,
) -> SourceCheckResult:
    """Busca fonte permitida, compara o hash anterior e registra a verificação."""

    kind = _source_kind(url)
    if not isinstance(citation, str) or not citation.strip():
        raise SourcePolicyError("A citação jurídica ou temática é obrigatória.")
    try:
        final_url, body = (fetcher or _fetch)(url)
    except SourcePolicyError:
        raise
    except OSError as error:
        raise SourcePolicyError(f"Falha ao consultar a fonte oficial: {error}") from error
    try:
        final_kind = _source_kind(final_url)
    except SourcePolicyError as error:
        raise SourcePolicyError(
            "O redirecionamento saiu do domínio oficial esperado."
        ) from error
    if final_kind != kind:
        raise SourcePolicyError("O redirecionamento saiu do domínio oficial esperado.")
    digest = hashlib.sha256(body).hexdigest()
    previous = connection.execute(
        "SELECT sha256 FROM source_checks WHERE url = ? ORDER BY retrieved_at DESC LIMIT 1",
        (url,),
    ).fetchone()
    status = "changed" if previous is not None and previous[0] != digest else "verified"
    now = (clock or (lambda: datetime.now(UTC)))()
    retrieved_at = (
        now.replace(tzinfo=UTC) if now.tzinfo is None else now.astimezone(UTC)
    ).isoformat()
    existing = connection.execute(
        "SELECT id, source_kind, sha256, status, citation FROM source_checks WHERE url = ? AND retrieved_at = ?",
        (url, retrieved_at),
    ).fetchone()
    if existing is not None:
        return SourceCheckResult(
            id=str(existing[0]), url=url, source_kind=str(existing[1]),
            retrieved_at=retrieved_at, sha256=str(existing[2]),
            status=str(existing[3]), citation=str(existing[4]), bytes_read=len(body),
        )
    identifier = str(uuid.uuid4())
    with transaction(connection):
        connection.execute(
            """
            INSERT INTO source_checks(
                id, url, source_kind, retrieved_at, sha256, status, citation
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                identifier,
                url,
                kind,
                retrieved_at,
                digest,
                status,
                citation.strip(),
            ),
        )
    return SourceCheckResult(
        id=identifier,
        url=url,
        source_kind=kind,
        retrieved_at=retrieved_at,
        sha256=digest,
        status=status,
        citation=citation.strip(),
        bytes_read=len(body),
    )

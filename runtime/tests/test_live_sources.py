import pytest

from pmal_study.live_sources import SourcePolicyError, _source_kind


@pytest.mark.parametrize(
    ("url", "kind"),
    [
        ("https://www.itec.al.gov.br/historia", "alagoas_governo"),
        ("https://alagoas.al.gov.br/", "alagoas_governo"),
        ("https://penedo.al.gov.br/historia", "alagoas_governo"),
        ("https://pm.al.gov.br/", "pmal"),
        ("https://www.al.al.leg.br/", "aleal"),
    ],
)
def test_dominios_institucionais_de_alagoas(url: str, kind: str) -> None:
    assert _source_kind(url) == kind


@pytest.mark.parametrize("url", ["https://fakeal.gov.br/", "https://al.gov.br.evil.com/"])
def test_dominios_parecidos_sao_recusados(url: str) -> None:
    with pytest.raises(SourcePolicyError):
        _source_kind(url)


def test_planalto_windows1252_e_ordinal_sup_sao_confirmados(db_connection, frozen_now):
    from pmal_study.live_sources import register_live_evidence

    html_bytes = (
        "<html><head><meta http-equiv='Content-Type' content='text/html; charset=windows-1252'></head>"
        "<body><script>var x = 'Art. 9';</script>"
        "<p>Art. 9<sup><u>o</u></sup> Consideram-se crimes militares, em tempo de paz, na legislação penal.</p>"
        "</body></html>"
    ).encode("cp1252")
    url = "https://www.planalto.gov.br/ccivil_03/decreto-lei/del1001compilado.htm"
    result = register_live_evidence(
        url,
        "Art. 9º",
        "Art. 9º Consideram-se crimes militares, em tempo de paz, na legislação penal.",
        db_connection,
        fetcher=lambda u: (u, html_bytes),
        clock=lambda: frozen_now,
    )
    assert result.status == "verified"
    assert result.source_kind == "planalto"


def test_register_live_evidence_idempotente_mesmo_snapshot(db_connection, frozen_now):
    from pmal_study.live_sources import register_live_evidence

    body = "<p>Consideram-se crimes militares em tempo de paz.</p>".encode("utf-8")
    url = "https://www.planalto.gov.br/ccivil_03/decreto-lei/del1001.htm"
    first = register_live_evidence(
        url, "Art. 9º", "Consideram-se crimes militares em tempo de paz.",
        db_connection, fetcher=lambda u: (u, body), clock=lambda: frozen_now,
    )
    second = register_live_evidence(
        url, "Art. 9º", "Consideram-se crimes militares em tempo de paz.",
        db_connection, fetcher=lambda u: (u, body), clock=lambda: frozen_now,
    )
    assert second.id == first.id
    assert second.status == "verified"


def test_verify_official_source_mesmo_timestamp_nao_quebra(db_connection, frozen_now):
    from pmal_study.live_sources import verify_official_source

    body = b"texto oficial"
    url = "https://www.planalto.gov.br/ccivil_03/leis/l8072.htm"
    r1 = verify_official_source(url, "Lei 8.072/1990", db_connection, fetcher=lambda u: (u, body), clock=lambda: frozen_now)
    r2 = verify_official_source(url, "Lei 8.072/1990", db_connection, fetcher=lambda u: (u, body), clock=lambda: frozen_now)
    assert r1.sha256 == r2.sha256


def test_redirect_handler_bloqueia_host_fora_da_allowlist_antes_do_fetch():
    from urllib.request import Request
    from pmal_study.live_sources import _SafeRedirectHandler

    handler = _SafeRedirectHandler("planalto")
    req = Request("https://www.planalto.gov.br/ccivil_03/leis/l8072.htm")
    with pytest.raises(SourcePolicyError):
        handler.redirect_request(req, None, 302, "Found", {}, "http://127.0.0.1/admin")
    with pytest.raises(SourcePolicyError):
        handler.redirect_request(req, None, 302, "Found", {}, "https://evil.com/phish")


def test_cli_register_live_evidence_valida_job_antes_de_buscar_rede(db_connection, project_root, tmp_path, monkeypatch):
    from pmal_study import cli
    from pmal_study.generation import GenerationError

    called = False

    def boom(*args, **kwargs):
        nonlocal called
        called = True
        raise AssertionError("não deveria consultar a rede para job inválido")

    monkeypatch.setattr(cli, "register_live_evidence", boom)
    with pytest.raises(GenerationError) as error:
        cli._dispatch(
            "register-live-evidence",
            {
                "job_id": "job-inexistente",
                "url": "https://www.planalto.gov.br/del1001.htm",
                "locator": "Art. 9º",
                "excerpt": "Consideram-se crimes militares.",
            },
            project_root,
            tmp_path / "unused.db",
            connection=db_connection,
        )
    assert error.value.code == "invalid_live_evidence"
    assert called is False

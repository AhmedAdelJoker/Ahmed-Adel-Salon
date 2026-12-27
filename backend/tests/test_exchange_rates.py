"""Live display exchange rates: parsing, caching, and safe fallbacks."""

import pytest

from app.services import exchange_rates
from tests.helpers import auth_headers, make_user


@pytest.fixture(autouse=True)
def _clean_cache():
    exchange_rates.reset_exchange_rate_cache()
    yield
    exchange_rates.reset_exchange_rate_cache()


def test_parse_live_rates_inverts_per_egp_quotes():
    parsed = exchange_rates.parse_live_rates(
        {"rates": {"USD": 0.02, "EUR": 0.025, "SAR": 0.075, "EGP": 1, "BAD": "x", "TOOLONG": 0.5}}
    )
    assert parsed["USD"] == pytest.approx(50.0)
    assert parsed["EUR"] == pytest.approx(40.0)
    assert parsed["SAR"] == pytest.approx(13.333333, abs=1e-5)
    assert "BAD" not in parsed and "TOOLONG" not in parsed


def test_parse_live_rates_rejects_garbage():
    assert exchange_rates.parse_live_rates(None) is None
    assert exchange_rates.parse_live_rates({"nope": {}}) is None
    assert exchange_rates.parse_live_rates({"rates": {"USD": -1}}) is None


def test_live_fetch_then_cache(monkeypatch):
    calls = {"count": 0}

    def fake_fetch():
        calls["count"] += 1
        return {"USD": 50.0}

    monkeypatch.setattr(exchange_rates, "_fetch_live_rates", fake_fetch)
    first = exchange_rates.get_display_exchange_rates()
    assert first["source"] == "live" and first["rates"] == {"USD": 50.0}
    second = exchange_rates.get_display_exchange_rates()
    assert second["source"] == "cache"
    assert calls["count"] == 1


def test_fetch_failure_falls_back_to_policy_defaults(monkeypatch):
    def boom():
        raise RuntimeError("network down")

    monkeypatch.setattr(exchange_rates, "_fetch_live_rates", boom)
    result = exchange_rates.get_display_exchange_rates()
    assert result["base"] == "EGP"
    assert result["source"] == "default"
    assert result["rates"]["USD"] == pytest.approx(50.5)


def test_stale_cache_survives_fetch_failure(monkeypatch):
    monkeypatch.setattr(exchange_rates, "_fetch_live_rates", lambda: {"USD": 51.0})
    exchange_rates.get_display_exchange_rates()

    def boom():
        raise RuntimeError("network down")

    monkeypatch.setattr(exchange_rates, "_fetch_live_rates", boom)
    result = exchange_rates.get_display_exchange_rates(force_refresh=True)
    assert result["source"] == "cache"
    assert result["rates"] == {"USD": 51.0}


def test_exchange_rates_endpoint_shape(client, db_session, monkeypatch):
    monkeypatch.setattr(exchange_rates, "_fetch_live_rates", lambda: {"USD": 50.25})
    make_user(db_session, username="fx-owner", role="owner")
    headers = auth_headers(client, username="fx-owner")

    response = client.get("/api/v1/payroll/exchange-rates", headers=headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["base"] == "EGP"
    assert body["rates"] == {"USD": 50.25}
    assert body["source"] == "live"

    # The login above left its session in this client's cookie jar, and the
    # staff API now accepts the session cookie as a credential. Drop it so the
    # request below is about "no credentials", not about the owner's role.
    client.cookies.clear()
    denied = client.get("/api/v1/payroll/exchange-rates")
    assert denied.status_code in (401, 403)

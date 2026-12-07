"""Phase 1 dashboard foundations: response contracts, short-TTL cache, rollup.

- The dashboard endpoints declare Pydantic `response_model`s, so the wire
  shape the five role pages render is pinned instead of drifting key by key.
- Payloads are served through `report_cache` with an ETag header; a second
  identical request is served from the cache entry (same body, ETag present).
- `operating-summary` reads closed days from `daily_rollup` (backfilling a
  missing day) and computes today live.
"""

from datetime import timedelta
from decimal import Decimal

from app.core.clock import salon_now, utc_now_naive
from app.models.daily_rollup import DailyRollup
from tests.test_dashboard_phase0_contracts import _customer, _headers, _invoice


def test_dashboard_responses_carry_etag_and_stable_body(client, db_session):
    headers = _headers(client, db_session, "mgr_p1", "manager")
    customer = _customer(db_session, "01091000001")
    _invoice(db_session, customer, "PH1-ETAG", 120)
    db_session.commit()

    first = client.get("/api/v1/dashboard/manager-summary", headers=headers)
    assert first.status_code == 200, first.text
    assert first.headers.get("ETag"), "manager-summary must carry an ETag"

    second = client.get("/api/v1/dashboard/manager-summary", headers=headers)
    assert second.status_code == 200
    assert second.headers.get("ETag") == first.headers.get("ETag")
    assert second.json() == first.json()

    # The pinned contract keys the manager page renders.
    body = first.json()
    for key in (
        "active_barbers",
        "today_appointments",
        "open_shifts",
        "operational_efficiency",
        "pending_approvals",
    ):
        assert key in body, key


def test_owner_stats_contract_keys_and_etag(client, db_session):
    headers = _headers(client, db_session, "acc_p1", "accountant")
    resp = client.get("/api/v1/owner/dashboard-stats", params={"period": "week"}, headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.headers.get("ETag")
    stats = resp.json()["stats"]
    for key in (
        "todayRevenue",
        "netProfit",
        "monthGoal",
        "monthlyGrowth",
        "unconfirmedRevenue",
        "collectionEfficiency",
        "occupancy",
    ):
        assert key in stats, key


def test_operating_summary_backfills_rollup_for_closed_days(client, db_session):
    headers = _headers(client, db_session, "own_p1", "owner")
    customer = _customer(db_session, "01091000011")
    now = salon_now().replace(hour=12, minute=0, second=0, microsecond=0)
    yesterday = now - timedelta(days=1)
    _invoice(
        db_session, customer, "PH1-YDAY",
        Decimal("250"), created_at=yesterday.replace(tzinfo=None),
    )
    _invoice(db_session, customer, "PH1-TODAY", Decimal("100"), created_at=utc_now_naive())
    db_session.commit()

    body = client.get("/api/v1/owner/operating-summary", headers=headers).json()
    daily = {row["date"]: row for row in body["daily"]}
    assert daily[yesterday.date().isoformat()]["revenue"] == 250.0
    assert daily[now.date().isoformat()]["revenue"] == 100.0

    # The closed day was served from (and persisted as) a rollup row, which is
    # what the scheduler refreshes hourly from then on.
    rollup = (
        db_session.query(DailyRollup)
        .filter(DailyRollup.rollup_date == yesterday.date())
        .first()
    )
    assert rollup is not None
    assert float(rollup.total_sales) == 250.0

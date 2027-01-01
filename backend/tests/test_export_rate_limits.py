"""Export routes carry explicit quotas, and the quota dependency works.

Every file-producing route on the exports router must be throttled: a bulk
export is the cheapest way to leave with the whole PII/financial database and
the most expensive request the server serves. The customer exports keep their
own, tighter bucket (CUSTOMERS_EXPORT_LIMIT) and must not be double-counted
against the shared heavy-export bucket.

The limiter's shared state is reset between tests (conftest), so these are
deterministic and do not accumulate across the suite.
"""

import asyncio

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.core.rate_limit import EXPORTS_FILE_LIMIT
from app.api.v1.endpoints.exports import router as exports_router

CUSTOMERS_QUOTA = "rate_limit[customers-export]"
EXPORTS_QUOTA = "rate_limit[exports-file]"


def _request(ip: str = "203.0.113.7") -> Request:
    return Request({"type": "http", "client": (ip, 1234), "headers": []})


def _dependency_names(route) -> list[str]:
    return [
        getattr(dependency.call, "__name__", "")
        for dependency in route.dependant.dependencies
    ]


def test_every_export_route_carries_exactly_one_quota():
    routes = [
        route
        for route in exports_router.routes
        if "GET" in getattr(route, "methods", set())
    ]
    assert routes, "exports router should expose GET routes"

    problems = []
    for route in routes:
        names = _dependency_names(route)
        quotas = [name for name in names if name.startswith("rate_limit[")]
        is_customers = route.path.startswith("/exports/customers/")
        expected = CUSTOMERS_QUOTA if is_customers else EXPORTS_QUOTA

        if not any(name.startswith(expected) for name in quotas):
            problems.append((route.path, f"missing {expected}", names))
        if len(quotas) != 1:
            problems.append((route.path, "expected exactly one quota", quotas))
        if is_customers and any(name.startswith(EXPORTS_QUOTA) for name in quotas):
            problems.append((route.path, "customer export double-counted", quotas))

    assert not problems, problems


def test_exports_quota_blocks_over_quota():
    """The real exported dependency enforces its 20-per-minute budget."""
    request = _request("198.51.100.9")

    for _ in range(20):
        asyncio.run(EXPORTS_FILE_LIMIT(request))

    with pytest.raises(HTTPException) as exc:
        asyncio.run(EXPORTS_FILE_LIMIT(request))

    assert exc.value.status_code == 429
    assert exc.value.headers["Retry-After"]

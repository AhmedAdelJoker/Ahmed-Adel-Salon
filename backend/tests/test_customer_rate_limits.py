"""Customer routes carry explicit quotas, and the quota dependency works.

The limiter's shared state is reset between tests (conftest), so these are
deterministic and do not accumulate across the suite.
"""

import asyncio

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.core.rate_limit import rate_limit
from app.api.v1.endpoints.customers import router as customers_router
from app.api.v1.endpoints.exports import router as exports_router


def _request(ip: str = "203.0.113.7") -> Request:
    return Request({"type": "http", "client": (ip, 1234), "headers": []})


def _dependency_names(router, path: str, method: str) -> list[str]:
    """Dependency names on the router's own route.

    Read from the router, not the assembled app: the app's route table is
    only complete after every import finishes, and this test must not depend
    on import order.
    """
    for route in router.routes:
        if getattr(route, "path", None) == path and method in getattr(route, "methods", set()):
            return [
                getattr(dependency.call, "__name__", "")
                for dependency in route.dependant.dependencies
            ]
    return []


def test_customer_routes_are_rate_limited():
    assert any(
        name.startswith("rate_limit[customers-read]")
        for name in _dependency_names(customers_router, "/customers", "GET")
    )
    assert any(
        name.startswith("rate_limit[customers-write]")
        for name in _dependency_names(customers_router, "/customers", "POST")
    )
    assert any(
        name.startswith("rate_limit[customers-export]")
        for name in _dependency_names(exports_router, "/exports/customers/csv", "GET")
    )


def test_rate_limit_dependency_blocks_over_quota():
    dependency = rate_limit("unit-quota", max_requests=2, window_seconds=60)
    request = _request()

    asyncio.run(dependency(request))
    asyncio.run(dependency(request))

    with pytest.raises(HTTPException) as exc:
        asyncio.run(dependency(request))
    assert exc.value.status_code == 429

"""Products/inventory API facade.

The implementation lives in focused sibling modules:

* ``products_catalog``   — list/detail/create/update/image
* ``products_analytics`` — summary/insights/facets/consumption
* ``products_logs``      — movement log lists/activity/per-product history
* ``products_stock``     — supply/price/issue/archive/adjust operations

This module keeps the historical import path and route order. Specific
routes (summary/logs/etc.) are included before the catalog's
``/{product_id}`` routes so FastAPI can never shadow them.
"""

from fastapi import APIRouter

from app.api.v1.endpoints.products_analytics import router as _analytics_router
from app.api.v1.endpoints.products_catalog import router as _catalog_router
from app.api.v1.endpoints.products_logs import router as _logs_router
from app.api.v1.endpoints.products_stock import router as _stock_router

router = APIRouter()
router.include_router(_analytics_router)
router.include_router(_logs_router)
router.include_router(_stock_router)
router.include_router(_catalog_router)

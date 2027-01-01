"""Backfill financial rules from the legacy runtime file into the DB.

Revision ID: b7e8f9a0c1d3
Revises: v3d4e5f6a7b8
Create Date: 2026-11-27

The engine now reads business_settings.financial_rules exclusively. Salons
that already saved rules before that migration would otherwise fall back to
defaults, silently losing their VAT rate and discount policy. This one-time
copy carries those values across; afterwards the JSON file is not consulted.
"""

import json
from pathlib import Path

from alembic import op
from sqlalchemy import JSON, bindparam, text

revision = "b7e8f9a0c1d3"
down_revision = "v3d4e5f6a7b8"
branch_labels = None
depends_on = None

_RUNTIME_FILE = (
    Path(__file__).resolve().parents[2] / "runtime_data" / "runtime_settings.json"
)


def _legacy_rules() -> dict | None:
    try:
        payload = json.loads(_RUNTIME_FILE.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    rules = payload.get("financial_rules") if isinstance(payload, dict) else None
    return rules if isinstance(rules, dict) and rules else None


def upgrade() -> None:
    rules = _legacy_rules()
    if rules is None:
        return
    op.execute(
        text("UPDATE business_settings SET financial_rules = :rules").bindparams(
            bindparam("rules", value=rules, type_=JSON())
        )
    )


def downgrade() -> None:
    # The column is dropped by its own migration; no data to restore here.
    pass

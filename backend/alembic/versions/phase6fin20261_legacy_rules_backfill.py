"""Re-run the legacy runtime-file backfill, guarded to never-saved rows.

The original backfill (b7e8f9a0c1d3) only looked beside the repo. Older
installs could also keep their legacy file under the external data
directory, so a salon whose rules never reached the DB column would
silently fall back to defaults. This pass checks both locations and
only fills rows where financial_rules is still NULL — existing DB
values are never overwritten.

Revision ID: phase6fin20261
Revises: e7c9a1b4d2f6
"""

import json
from pathlib import Path

from alembic import op
from sqlalchemy import JSON, bindparam, text


revision = "phase6fin20261"
down_revision = "e7c9a1b4d2f6"
branch_labels = None
depends_on = None


def _candidate_files() -> list[Path]:
    files = [
        Path(__file__).resolve().parents[2]
        / "runtime_data"
        / "runtime_settings.json"
    ]
    try:
        from app.core.paths import get_external_data_dir

        files.append(
            get_external_data_dir() / "runtime_data" / "runtime_settings.json"
        )
    except Exception:
        pass
    return files


def _legacy_rules() -> dict | None:
    for path in _candidate_files():
        try:
            payload = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        rules = payload.get("financial_rules") if isinstance(payload, dict) else None
        if isinstance(rules, dict) and rules:
            return rules
    return None


def upgrade() -> None:
    rules = _legacy_rules()
    if rules is None:
        return
    op.execute(
        text(
            "UPDATE business_settings SET financial_rules = :rules "
            "WHERE financial_rules IS NULL"
        ).bindparams(bindparam("rules", value=rules, type_=JSON()))
    )


def downgrade() -> None:
    # Data backfill only; nothing structural to undo.
    pass

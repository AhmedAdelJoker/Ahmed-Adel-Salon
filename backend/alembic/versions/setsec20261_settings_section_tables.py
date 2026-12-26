"""Normalized settings sections + revision timeline indexes.

Revision ID: setsec20261
Revises: payrollmv20261

`loyalty_config` and `print_config` split the two free-JSON documents on
`business_settings` into typed singleton tables (constraints enforceable,
no per-read blob parsing). The JSON columns stay as write-through mirrors
for older readers; `app/services/settings_sections.py` owns the sync and
the table-first fallback reads.

Also adds the two composite indexes the settings timeline reads need
(actor + newest, settings row + newest). Both are declared on the
`SettingsRevision` model for `create_all` installs; this migration adds
them to already-migrated databases.
"""

import json

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "setsec20261"
down_revision = "payrollmv20261"
branch_labels = None
depends_on = None


def _existing_indexes(inspector, table_name):
    try:
        return {idx["name"] for idx in inspector.get_indexes(table_name)}
    except Exception:
        return set()


def _parse_json(value, default):
    if value is None:
        return default
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except Exception:
        return default


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)

    if "loyalty_config" not in inspector.get_table_names():
        op.create_table(
            "loyalty_config",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("enabled", sa.Boolean(), nullable=False, server_default="0"),
            sa.Column("points_per_egp", sa.Numeric(8, 4), nullable=False, server_default="0.1"),
            sa.Column("redemption_rate", sa.Numeric(8, 4), nullable=False, server_default="0.5"),
            sa.Column("points_expiry_months", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("tiers", sa.JSON(), nullable=False, server_default="[]"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("id = 1", name="ck_loyalty_config_singleton"),
            sa.ForeignKeyConstraint(["id"], ["business_settings.id"]),
        )

    if "print_config" not in inspector.get_table_names():
        op.create_table(
            "print_config",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("paper_width", sa.Integer(), nullable=False, server_default="80"),
            sa.Column("show_logo", sa.Boolean(), nullable=False, server_default="1"),
            sa.Column("show_tax", sa.Boolean(), nullable=False, server_default="1"),
            sa.Column("auto_print", sa.Boolean(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("id = 1", name="ck_print_config_singleton"),
            sa.ForeignKeyConstraint(["id"], ["business_settings.id"]),
        )

    # --- Backfill from the JSON columns (singletons, id = 1) ----------------
    row = bind.execute(
        sa.text("SELECT loyalty_settings, print_settings FROM business_settings WHERE id = 1")
    ).first()
    if row is not None:
        loyalty_raw = _parse_json(row[0], None)
        if isinstance(loyalty_raw, dict) and loyalty_raw:
            def _num(*keys, default):
                for key in keys:
                    if loyalty_raw.get(key) is not None:
                        try:
                            return float(loyalty_raw[key])
                        except (TypeError, ValueError):
                            continue
                return default

            tiers = loyalty_raw.get("tiers") if isinstance(loyalty_raw.get("tiers"), list) else []
            bind.execute(
                sa.text(
                    "INSERT INTO loyalty_config "
                    "(id, enabled, points_per_egp, redemption_rate, points_expiry_months, tiers) "
                    "VALUES (1, :enabled, :ppe, :rr, :expiry, :tiers)"
                ),
                {
                    "enabled": 1 if loyalty_raw.get("enabled") is True or str(loyalty_raw.get("enabled")).lower() == "true" else 0,
                    "ppe": _num("points_per_egp", "pointsPerEgp", default=0.1),
                    "rr": _num("redemption_rate", "redemptionRate", default=0.5),
                    "expiry": int(_num("points_expiry_months", "pointsExpiryMonths", default=0) or 0),
                    "tiers": json.dumps(tiers),
                },
            )

        print_raw = _parse_json(row[1], None)
        if isinstance(print_raw, dict) and print_raw:
            def _flag(*keys, default):
                for key in keys:
                    if key in print_raw:
                        value = print_raw[key]
                        return value.strip().lower() == "true" if isinstance(value, str) else bool(value)
                return default

            try:
                width = int(print_raw.get("paper_width", print_raw.get("paperWidth", 80)))
            except (TypeError, ValueError):
                width = 80
            bind.execute(
                sa.text(
                    "INSERT INTO print_config "
                    "(id, paper_width, show_logo, show_tax, auto_print) "
                    "VALUES (1, :width, :logo, :tax, :auto)"
                ),
                {
                    "width": width if width in (58, 80) else 80,
                    "logo": 1 if _flag("show_logo", "showLogo", default=True) else 0,
                    "tax": 1 if _flag("show_tax", "showTax", default=True) else 0,
                    "auto": 1 if _flag("auto_print", "autoPrint", default=False) else 0,
                },
            )

    # --- Revision timeline indexes ------------------------------------------
    existing = _existing_indexes(inspector, "settings_revisions")
    if "ix_settings_revisions_actor_created" not in existing:
        op.create_index(
            "ix_settings_revisions_actor_created",
            "settings_revisions",
            ["actor_user_id", "created_at"],
        )
    if "ix_settings_revisions_bs_created" not in existing:
        op.create_index(
            "ix_settings_revisions_bs_created",
            "settings_revisions",
            ["business_settings_id", "created_at"],
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    existing = _existing_indexes(inspector, "settings_revisions")
    if "ix_settings_revisions_bs_created" in existing:
        op.drop_index("ix_settings_revisions_bs_created", table_name="settings_revisions")
    if "ix_settings_revisions_actor_created" in existing:
        op.drop_index("ix_settings_revisions_actor_created", table_name="settings_revisions")
    if "print_config" in inspector.get_table_names():
        op.drop_table("print_config")
    if "loyalty_config" in inspector.get_table_names():
        op.drop_table("loyalty_config")

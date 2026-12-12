"""Split public-site content out of business_settings into public_site_content.

The landing/social columns (53) move to their own singleton table so the
canonical settings row stays small and transactional. This is a pure data
move: values are copied verbatim, and the settings API contract is
unchanged (the endpoint merges both rows into one payload).

Revision ID: pgsplit20261
Revises: mergebr20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import Boolean, DateTime, Integer, JSON, String, Text, inspect

revision = "pgsplit20261"
down_revision = "mergebr20261"
branch_labels = None
depends_on = None

_FIELDS = (
    "landing_hero_title",
    "landing_hero_subtitle",
    "landing_about_title",
    "landing_about_content",
    "landing_hero_badge",
    "landing_services_eyebrow",
    "landing_services_title",
    "landing_services_subtitle",
    "landing_portfolio_eyebrow",
    "landing_portfolio_title",
    "landing_booking_eyebrow",
    "landing_booking_title",
    "landing_booking_subtitle",
    "landing_location_eyebrow",
    "landing_location_title",
    "landing_location_description",
    "landing_location_open_label",
    "landing_location_closed_label",
    "landing_location_status_text",
    "landing_contact_eyebrow",
    "landing_contact_title",
    "landing_contact_subtitle",
    "landing_quick_actions_eyebrow",
    "landing_quick_actions_title",
    "landing_quick_actions_subtitle",
    "landing_final_title",
    "landing_final_subtitle",
    "landing_final_button_label",
    "landing_hero_highlight_title",
    "landing_hero_highlight_subtitle",
    "landing_hero_highlight_badge",
    "landing_public_header_badge",
    "landing_testimonials_eyebrow",
    "landing_testimonials_title",
    "landing_testimonials_subtitle",
    "landing_cover_image_url",
    "landing_hero_video_url",
    "landing_video_poster_url",
    "landing_video_autoplay",
    "landing_video_muted",
    "landing_motion_enabled",
    "landing_theme_id",
    "landing_show_staff",
    "landing_show_staff_bio",
    "landing_stats",
    "landing_features",
    "landing_trust_badges",
    "landing_testimonials",
    "landing_portfolio",
    "social_facebook",
    "social_instagram",
    "social_tiktok",
    "social_youtube",
)


def _bind():
    return op.get_bind()


def _table_exists(name):
    return name in inspect(_bind()).get_table_names()


def _columns(table):
    return {c["name"] for c in inspect(_bind()).get_columns(table)}


def upgrade():
    bind = _bind()
    if not _table_exists("public_site_content"):
        op.create_table(
            "public_site_content",
            sa.Column("id", sa.Integer(), primary_key=True),
                    sa.Column("landing_hero_title", sa.String(500), nullable=True),
        sa.Column("landing_hero_subtitle", sa.Text, nullable=True),
        sa.Column("landing_about_title", sa.String(500), nullable=True),
        sa.Column("landing_about_content", sa.Text, nullable=True),
        sa.Column("landing_hero_badge", sa.String(255), nullable=True),
        sa.Column("landing_services_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_services_title", sa.String(500), nullable=True),
        sa.Column("landing_services_subtitle", sa.Text, nullable=True),
        sa.Column("landing_portfolio_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_portfolio_title", sa.String(500), nullable=True),
        sa.Column("landing_booking_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_booking_title", sa.String(500), nullable=True),
        sa.Column("landing_booking_subtitle", sa.Text, nullable=True),
        sa.Column("landing_location_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_location_title", sa.String(500), nullable=True),
        sa.Column("landing_location_description", sa.Text, nullable=True),
        sa.Column("landing_location_open_label", sa.String(255), nullable=True),
        sa.Column("landing_location_closed_label", sa.String(255), nullable=True),
        sa.Column("landing_location_status_text", sa.String(500), nullable=True),
        sa.Column("landing_contact_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_contact_title", sa.String(500), nullable=True),
        sa.Column("landing_contact_subtitle", sa.Text, nullable=True),
        sa.Column("landing_quick_actions_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_quick_actions_title", sa.String(500), nullable=True),
        sa.Column("landing_quick_actions_subtitle", sa.Text, nullable=True),
        sa.Column("landing_final_title", sa.String(500), nullable=True),
        sa.Column("landing_final_subtitle", sa.Text, nullable=True),
        sa.Column("landing_final_button_label", sa.String(255), nullable=True),
        sa.Column("landing_hero_highlight_title", sa.String(255), nullable=True),
        sa.Column("landing_hero_highlight_subtitle", sa.String(500), nullable=True),
        sa.Column("landing_hero_highlight_badge", sa.String(255), nullable=True),
        sa.Column("landing_public_header_badge", sa.String(255), nullable=True),
        sa.Column("landing_testimonials_eyebrow", sa.String(255), nullable=True),
        sa.Column("landing_testimonials_title", sa.String(500), nullable=True),
        sa.Column("landing_testimonials_subtitle", sa.Text, nullable=True),
        sa.Column("landing_cover_image_url", sa.String(500), nullable=True),
        sa.Column("landing_hero_video_url", sa.String(500), nullable=True),
        sa.Column("landing_video_poster_url", sa.String(500), nullable=True),
        sa.Column("landing_video_autoplay", sa.Boolean, nullable=True, default=True, server_default="1"),
        sa.Column("landing_video_muted", sa.Boolean, nullable=True, default=True, server_default="1"),
        sa.Column("landing_motion_enabled", sa.Boolean, nullable=True, default=True, server_default="1"),
        sa.Column("landing_theme_id", sa.String(50), nullable=True, default="gold"),
        sa.Column("landing_show_staff", sa.Boolean, nullable=True, default=True),
        sa.Column("landing_show_staff_bio", sa.Boolean, nullable=True, default=True),
        sa.Column("landing_stats", JSON, nullable=True),
        sa.Column("landing_features", JSON, nullable=True),
        sa.Column("landing_trust_badges", JSON, nullable=True),
        sa.Column("landing_testimonials", JSON, nullable=True),
        sa.Column("landing_portfolio", JSON, nullable=True),
        sa.Column("social_facebook", sa.String(500), nullable=True),
        sa.Column("social_instagram", sa.String(500), nullable=True),
        sa.Column("social_tiktok", sa.String(500), nullable=True),
        sa.Column("social_youtube", sa.String(500), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
            sa.CheckConstraint("id = 1", name="ck_public_site_content_singleton"),
        )
    # Copy the singleton row verbatim (only when landing columns still exist
    # on business_settings and the new table is still empty).
    existing = _columns("business_settings") if _table_exists("business_settings") else set()
    landing_present = [f for f in _FIELDS if f in existing]
    if landing_present and _table_exists("public_site_content"):
        count = bind.execute(sa.text("SELECT COUNT(*) FROM public_site_content")).scalar()
        if not count:
            cols = ", ".join(landing_present)
            bind.execute(
                sa.text(
                    f"INSERT INTO public_site_content (id, {cols}) "
                    f"SELECT 1, {cols} FROM business_settings WHERE id = 1"
                )
            )
    if _table_exists("public_site_content"):
        count = bind.execute(sa.text("SELECT COUNT(*) FROM public_site_content")).scalar()
        if not count:
            bind.execute(sa.text("INSERT INTO public_site_content (id) VALUES (1)"))
    if landing_present:
        with op.batch_alter_table("business_settings") as batch_op:
            for field in landing_present:
                batch_op.drop_column(field)


def downgrade():
    bind = _bind()
    if not _table_exists("business_settings"):
        return
    existing = _columns("business_settings")
    missing = [f for f in _FIELDS if f not in existing]
    if missing:
        with op.batch_alter_table("business_settings") as batch_op:
            for field in missing:
                batch_op.add_column(_column_for(field))
    if _table_exists("public_site_content") and missing:
        row = bind.execute(
            sa.text("SELECT " + ", ".join(_FIELDS) + " FROM public_site_content WHERE id = 1")
        ).mappings().first()
        if row:
            assignments = ", ".join(f"{f} = :{f}" for f in missing)
            bind.execute(
                sa.text(f"UPDATE business_settings SET {assignments} WHERE id = 1"),
                {f: row[f] for f in missing},
            )
    if _table_exists("public_site_content"):
        op.drop_table("public_site_content")


def _column_for(field):
    return _COLUMN_DEFS[field]()


_COLUMN_DEFS = {
    "landing_hero_title": lambda: sa.Column("landing_hero_title", sa.String(500), nullable=True), 
    "landing_hero_subtitle": lambda: sa.Column("landing_hero_subtitle", sa.Text, nullable=True), 
    "landing_about_title": lambda: sa.Column("landing_about_title", sa.String(500), nullable=True), 
    "landing_about_content": lambda: sa.Column("landing_about_content", sa.Text, nullable=True), 
    "landing_hero_badge": lambda: sa.Column("landing_hero_badge", sa.String(255), nullable=True), 
    "landing_services_eyebrow": lambda: sa.Column("landing_services_eyebrow", sa.String(255), nullable=True), 
    "landing_services_title": lambda: sa.Column("landing_services_title", sa.String(500), nullable=True), 
    "landing_services_subtitle": lambda: sa.Column("landing_services_subtitle", sa.Text, nullable=True), 
    "landing_portfolio_eyebrow": lambda: sa.Column("landing_portfolio_eyebrow", sa.String(255), nullable=True), 
    "landing_portfolio_title": lambda: sa.Column("landing_portfolio_title", sa.String(500), nullable=True), 
    "landing_booking_eyebrow": lambda: sa.Column("landing_booking_eyebrow", sa.String(255), nullable=True), 
    "landing_booking_title": lambda: sa.Column("landing_booking_title", sa.String(500), nullable=True), 
    "landing_booking_subtitle": lambda: sa.Column("landing_booking_subtitle", sa.Text, nullable=True), 
    "landing_location_eyebrow": lambda: sa.Column("landing_location_eyebrow", sa.String(255), nullable=True), 
    "landing_location_title": lambda: sa.Column("landing_location_title", sa.String(500), nullable=True), 
    "landing_location_description": lambda: sa.Column("landing_location_description", sa.Text, nullable=True), 
    "landing_location_open_label": lambda: sa.Column("landing_location_open_label", sa.String(255), nullable=True), 
    "landing_location_closed_label": lambda: sa.Column("landing_location_closed_label", sa.String(255), nullable=True), 
    "landing_location_status_text": lambda: sa.Column("landing_location_status_text", sa.String(500), nullable=True), 
    "landing_contact_eyebrow": lambda: sa.Column("landing_contact_eyebrow", sa.String(255), nullable=True), 
    "landing_contact_title": lambda: sa.Column("landing_contact_title", sa.String(500), nullable=True), 
    "landing_contact_subtitle": lambda: sa.Column("landing_contact_subtitle", sa.Text, nullable=True), 
    "landing_quick_actions_eyebrow": lambda: sa.Column("landing_quick_actions_eyebrow", sa.String(255), nullable=True), 
    "landing_quick_actions_title": lambda: sa.Column("landing_quick_actions_title", sa.String(500), nullable=True), 
    "landing_quick_actions_subtitle": lambda: sa.Column("landing_quick_actions_subtitle", sa.Text, nullable=True), 
    "landing_final_title": lambda: sa.Column("landing_final_title", sa.String(500), nullable=True), 
    "landing_final_subtitle": lambda: sa.Column("landing_final_subtitle", sa.Text, nullable=True), 
    "landing_final_button_label": lambda: sa.Column("landing_final_button_label", sa.String(255), nullable=True), 
    "landing_hero_highlight_title": lambda: sa.Column("landing_hero_highlight_title", sa.String(255), nullable=True), 
    "landing_hero_highlight_subtitle": lambda: sa.Column("landing_hero_highlight_subtitle", sa.String(500), nullable=True), 
    "landing_hero_highlight_badge": lambda: sa.Column("landing_hero_highlight_badge", sa.String(255), nullable=True), 
    "landing_public_header_badge": lambda: sa.Column("landing_public_header_badge", sa.String(255), nullable=True), 
    "landing_testimonials_eyebrow": lambda: sa.Column("landing_testimonials_eyebrow", sa.String(255), nullable=True), 
    "landing_testimonials_title": lambda: sa.Column("landing_testimonials_title", sa.String(500), nullable=True), 
    "landing_testimonials_subtitle": lambda: sa.Column("landing_testimonials_subtitle", sa.Text, nullable=True), 
    "landing_cover_image_url": lambda: sa.Column("landing_cover_image_url", sa.String(500), nullable=True), 
    "landing_hero_video_url": lambda: sa.Column("landing_hero_video_url", sa.String(500), nullable=True), 
    "landing_video_poster_url": lambda: sa.Column("landing_video_poster_url", sa.String(500), nullable=True), 
    "landing_video_autoplay": lambda: sa.Column("landing_video_autoplay", sa.Boolean, nullable=True, default=True, server_default="1"), 
    "landing_video_muted": lambda: sa.Column("landing_video_muted", sa.Boolean, nullable=True, default=True, server_default="1"), 
    "landing_motion_enabled": lambda: sa.Column("landing_motion_enabled", sa.Boolean, nullable=True, default=True, server_default="1"), 
    "landing_theme_id": lambda: sa.Column("landing_theme_id", sa.String(50), nullable=True, default="gold"), 
    "landing_show_staff": lambda: sa.Column("landing_show_staff", sa.Boolean, nullable=True, default=True), 
    "landing_show_staff_bio": lambda: sa.Column("landing_show_staff_bio", sa.Boolean, nullable=True, default=True), 
    "landing_stats": lambda: sa.Column("landing_stats", JSON, nullable=True), 
    "landing_features": lambda: sa.Column("landing_features", JSON, nullable=True), 
    "landing_trust_badges": lambda: sa.Column("landing_trust_badges", JSON, nullable=True), 
    "landing_testimonials": lambda: sa.Column("landing_testimonials", JSON, nullable=True), 
    "landing_portfolio": lambda: sa.Column("landing_portfolio", JSON, nullable=True), 
    "social_facebook": lambda: sa.Column("social_facebook", sa.String(500), nullable=True), 
    "social_instagram": lambda: sa.Column("social_instagram", sa.String(500), nullable=True), 
    "social_tiktok": lambda: sa.Column("social_tiktok", sa.String(500), nullable=True), 
    "social_youtube": lambda: sa.Column("social_youtube", sa.String(500), nullable=True), 
}
from sqlalchemy import CheckConstraint, Column, Integer, String, Text, DateTime, Boolean, JSON
from sqlalchemy.sql import func

from app.db.base_class import Base


# Every public-site content column that used to live on `business_settings`.
# The split keeps the canonical settings row small and transactional (identity,
# tax, hours, versioning) while the marketing content gets its own singleton
# row. The API contract is unchanged: GET /business-settings still returns one
# flat camelCase payload merged from both rows, and `public_site_snapshot`
# (still on business_settings) still captures the published combination.
LANDING_CONTENT_FIELDS: tuple[str, ...] = (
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


class PublicSiteContent(Base):
    __tablename__ = "public_site_content"

    # Singleton enforced by the database, mirroring business_settings: every
    # reader does `.first()`, so a stray second row would make the published
    # content depend on storage order.
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_public_site_content_singleton"),
    )

    id = Column(Integer, primary_key=True, index=True)
    landing_hero_title = Column(String(500), nullable=True)
    landing_hero_subtitle = Column(Text, nullable=True)
    landing_about_title = Column(String(500), nullable=True)
    landing_about_content = Column(Text, nullable=True)
    landing_hero_badge = Column(String(255), nullable=True)
    landing_services_eyebrow = Column(String(255), nullable=True)
    landing_services_title = Column(String(500), nullable=True)
    landing_services_subtitle = Column(Text, nullable=True)
    landing_portfolio_eyebrow = Column(String(255), nullable=True)
    landing_portfolio_title = Column(String(500), nullable=True)
    landing_booking_eyebrow = Column(String(255), nullable=True)
    landing_booking_title = Column(String(500), nullable=True)
    landing_booking_subtitle = Column(Text, nullable=True)
    landing_location_eyebrow = Column(String(255), nullable=True)
    landing_location_title = Column(String(500), nullable=True)
    landing_location_description = Column(Text, nullable=True)
    landing_location_open_label = Column(String(255), nullable=True)
    landing_location_closed_label = Column(String(255), nullable=True)
    landing_location_status_text = Column(String(500), nullable=True)
    landing_contact_eyebrow = Column(String(255), nullable=True)
    landing_contact_title = Column(String(500), nullable=True)
    landing_contact_subtitle = Column(Text, nullable=True)
    landing_quick_actions_eyebrow = Column(String(255), nullable=True)
    landing_quick_actions_title = Column(String(500), nullable=True)
    landing_quick_actions_subtitle = Column(Text, nullable=True)
    landing_final_title = Column(String(500), nullable=True)
    landing_final_subtitle = Column(Text, nullable=True)
    landing_final_button_label = Column(String(255), nullable=True)
    landing_hero_highlight_title = Column(String(255), nullable=True)
    landing_hero_highlight_subtitle = Column(String(500), nullable=True)
    landing_hero_highlight_badge = Column(String(255), nullable=True)
    landing_public_header_badge = Column(String(255), nullable=True)
    landing_testimonials_eyebrow = Column(String(255), nullable=True)
    landing_testimonials_title = Column(String(500), nullable=True)
    landing_testimonials_subtitle = Column(Text, nullable=True)
    landing_cover_image_url = Column(String(500), nullable=True)
    # Hero video. The poster is separate from the clip on purpose: it is what
    # renders before the video is ready, and the permanent fallback when the
    # clip is unsupported, blocked from autoplay, or suppressed because the
    # visitor asked for reduced motion. Browsers refuse autoplay on an unmuted
    # clip, hence the muted default — the clip is decoration, never content.
    landing_hero_video_url = Column(String(500), nullable=True)
    landing_video_poster_url = Column(String(500), nullable=True)
    landing_video_autoplay = Column(Boolean, nullable=True, default=True, server_default="1")
    landing_video_muted = Column(Boolean, nullable=True, default=True, server_default="1")
    # Master switch for scroll-reveal and hover motion on the public site.
    landing_motion_enabled = Column(Boolean, nullable=True, default=True, server_default="1")
    landing_theme_id = Column(String(50), nullable=True, default="gold")
    landing_show_staff = Column(Boolean, nullable=True, default=True)
    landing_show_staff_bio = Column(Boolean, nullable=True, default=True)
    landing_stats = Column(JSON, nullable=True)
    landing_features = Column(JSON, nullable=True)
    landing_trust_badges = Column(JSON, nullable=True)
    landing_testimonials = Column(JSON, nullable=True)
    landing_portfolio = Column(JSON, nullable=True)
    social_facebook = Column(String(500), nullable=True)
    social_instagram = Column(String(500), nullable=True)
    social_tiktok = Column(String(500), nullable=True)
    social_youtube = Column(String(500), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        onupdate=func.now(),
    )

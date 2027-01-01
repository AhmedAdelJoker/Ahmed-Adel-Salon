"""Sweep orphaned uploads left by the upload-then-save flow.

Every image endpoint stores the file first and returns its URL; the form
links it later. Replacing a photo now deletes the previous file at the
update transition, but a file uploaded and then abandoned (form closed,
validation failed, picked twice) never reaches any row and used to live
forever.

This service finds files in the image upload folders that no row references
anymore. Two safety rules keep it conservative:

* a grace period (default 7 days by mtime) — a just-uploaded file may not
  have been linked by its form yet;
* documents/expenses folders are out of scope — those files have their own
  retention semantics and are never swept here.

Run it via ``scripts/cleanup_orphan_uploads.py`` (dry-run by default).
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

from sqlalchemy.orm import Session

from app.core.paths import get_uploads_dir

# Image folders written by the upload endpoints. expenses/ and documents/
# are deliberately excluded (see module docstring).
SWEEP_FOLDERS = ("profiles", "offers", "products", "business")

_UPLOAD_URL_RE = re.compile(r"/uploads/[^\s\"'<>]+")

# (model, column) pairs whose values reference uploaded files directly.
def _referenced_urls(db: Session) -> set[str]:
    from app.models.business_settings import BusinessSettings
    from app.models.employee import Employee
    from app.models.offer import Offer
    from app.models.product import Product
    from app.models.public_site_content import PublicSiteContent
    from app.models.service import Service
    from app.models.user import User

    referenced: set[str] = set()

    def add(value: object) -> None:
        if isinstance(value, str) and value.startswith("/uploads/"):
            # Stored URLs sometimes carry a cache-busting query; the file
            # on disk never does.
            referenced.add(value.split("?", 1)[0])

    def scan_json(value: object, depth: int = 0) -> None:
        if depth > 6:
            return
        if isinstance(value, str):
            for match in _UPLOAD_URL_RE.findall(value):
                add(match.rstrip(".,;:)]"))
        elif isinstance(value, dict):
            for item in value.values():
                scan_json(item, depth + 1)
        elif isinstance(value, (list, tuple)):
            for item in value:
                scan_json(item, depth + 1)

    simple_columns = [
        (User, User.profile_image_url),
        (Employee, Employee.profile_image_url),
        (Offer, Offer.image_url),
        (Product, Product.image_url),
        (Service, Service.image_url),
        (BusinessSettings, BusinessSettings.logo_url),
    ]
    for model, column in simple_columns:
        for (value,) in db.query(column).filter(column.isnot(None)).all():
            add(value)

    # Landing content references media from plain columns (cover, hero
    # video, poster) and from inside JSON documents (portfolio entries,
    # testimonials). Scan every column of every row generically so a new
    # media column is covered without updating this list.
    for row in db.query(PublicSiteContent).all():
        for column in PublicSiteContent.__table__.columns:
            value = getattr(row, column.name, None)
            if isinstance(value, str):
                add(value)
            elif isinstance(value, (dict, list)):
                scan_json(value)

    return referenced


def find_orphan_uploads(
    db: Session,
    *,
    older_than_days: int = 7,
    now: datetime | None = None,
) -> list[Path]:
    """Unreferenced image files older than the grace period, oldest first."""
    referenced = _referenced_urls(db)
    cutoff = (now or datetime.now(timezone.utc)) - timedelta(days=older_than_days)
    root = get_uploads_dir().resolve()

    candidates: list[tuple[float, Path]] = []
    for folder in SWEEP_FOLDERS:
        directory = root / folder
        if not directory.is_dir():
            continue
        for path in directory.rglob("*"):
            if not path.is_file():
                continue
            try:
                rel = path.resolve().relative_to(root)
            except ValueError:
                continue
            if f"/uploads/{rel.as_posix()}" in referenced:
                continue
            mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
            if mtime <= cutoff:
                candidates.append((path.stat().st_mtime, path))

    candidates.sort(key=lambda item: item[0])
    return [path for _, path in candidates]


def sweep_orphan_uploads(
    db: Session,
    *,
    older_than_days: int = 7,
    apply: bool = False,
    now: datetime | None = None,
) -> dict:
    """List orphans, and delete them when ``apply`` is set.

    Returns relative ``/uploads/...`` URLs plus the deletion count, so the
    CLI can print exactly what would go (or went).
    """
    root = get_uploads_dir().resolve()
    paths = find_orphan_uploads(db, older_than_days=older_than_days, now=now)
    urls = [f"/uploads/{p.resolve().relative_to(root).as_posix()}" for p in paths]

    deleted = 0
    if apply:
        for path in paths:
            try:
                path.unlink()
                deleted += 1
            except OSError:
                continue

    return {"candidates": urls, "deleted": deleted, "dry_run": not apply}

"""Orphan upload sweep: unreferenced + aged files only.

Pins the two safety rules that make the sweep acceptable to run unattended:
referenced files survive at any age, and fresh files survive inside the
grace period (the upload-then-save form may not have linked them yet).
"""

import os
import time
from datetime import datetime, timedelta, timezone

from app.models.employee import Employee
from app.models.offer import Offer
from app.models.public_site_content import PublicSiteContent
from app.services.upload_cleanup_service import sweep_orphan_uploads
from app.utils.media import get_upload_path


def _file(folder: str, name: str, *, age_days: float = 0.0) -> str:
    path = get_upload_path(folder) / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"fake-image")
    if age_days:
        ts = time.time() - age_days * 86400
        os.utime(path, (ts, ts))
    return f"/uploads/{folder}/{name}"


def _path(url: str):
    return get_upload_path("profiles").parent / url.removeprefix("/uploads/")


def test_sweep_deletes_only_unreferenced_aged_files(db_session):
    referenced_url = _file("profiles", "referenced-old.jpg", age_days=30)
    employee = Employee(
        full_name="Kept Photo",
        phone_primary="01088880001",
        job_title="barber",
        profile_image_url=referenced_url,
    )
    db_session.add(employee)

    orphan_url = _file("offers", "orphan-old.jpg", age_days=30)
    fresh_url = _file("offers", "orphan-fresh.jpg", age_days=0)

    offer = Offer(name="Kept Offer", offer_price=10, image_url=referenced_url)
    db_session.add(offer)
    db_session.commit()

    result = sweep_orphan_uploads(db_session, older_than_days=7, apply=False)
    assert orphan_url in result["candidates"]
    assert referenced_url not in result["candidates"]
    assert fresh_url not in result["candidates"]
    # Dry run must not delete anything.
    assert _path(orphan_url).is_file()

    result = sweep_orphan_uploads(db_session, older_than_days=7, apply=True)
    # The shared test uploads dir accumulates files from earlier suites, so
    # the count is not exact — the per-file outcomes below are the contract.
    assert result["deleted"] >= 1
    assert not _path(orphan_url).exists()
    assert _path(referenced_url).is_file()
    assert _path(fresh_url).is_file()


def test_sweep_respects_landing_json_references(db_session):
    portfolio_url = _file("business", "portfolio-old.jpg", age_days=30)
    cover_url = _file("business", "cover-old.jpg", age_days=30)
    stray_url = _file("business", "stray-old.jpg", age_days=30)

    db_session.add(
        PublicSiteContent(
            id=1,
            landing_cover_image_url=cover_url,
            landing_portfolio=[{"image_url": portfolio_url, "title": "x"}],
        )
    )
    db_session.commit()

    result = sweep_orphan_uploads(db_session, older_than_days=7, apply=True)

    assert f"/uploads/business/{stray_url.split('/')[-1]}" in result["candidates"]
    assert _path(portfolio_url).is_file()
    assert _path(cover_url).is_file()
    assert not _path(stray_url).exists()


def test_sweep_age_boundary_uses_age_days(db_session):
    old_enough = _file("products", "boundary-old.jpg", age_days=8)
    too_fresh = _file("products", "boundary-fresh.jpg", age_days=6)

    now = datetime.now(timezone.utc)
    result = sweep_orphan_uploads(
        db_session, older_than_days=7, apply=True, now=now
    )

    assert not _path(old_enough).exists()
    assert _path(too_fresh).is_file()

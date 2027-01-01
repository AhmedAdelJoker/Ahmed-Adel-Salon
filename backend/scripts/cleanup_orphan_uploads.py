"""Delete orphaned uploads left by the upload-then-save flow.

Every image endpoint stores the file first and returns its URL; if the form
is then abandoned (closed, validation failed, picked twice), the file is
referenced by no row and used to live forever. Replacing a photo now cleans
up at the update transition, but abandoned uploads still accumulate.

This sweep deletes image files (profiles/offers/products/business) that no
database row references **and** that are older than a grace period
(default 7 days, so a just-uploaded file awaiting its form save is safe).
Expenses/documents folders are out of scope.

Usage (from backend/):
    python scripts/cleanup_orphan_uploads.py                 # dry run
    python scripts/cleanup_orphan_uploads.py --apply         # delete
    python scripts/cleanup_orphan_uploads.py --apply --older-than-days 30

Schedule the --apply form from your own task scheduler / cron.
"""

import argparse
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import app.db.base  # noqa: E402,F401  (registers every mapper)
from app.db.session import SessionLocal  # noqa: E402
from app.services.upload_cleanup_service import sweep_orphan_uploads  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="actually delete the orphaned files (default: dry run)",
    )
    parser.add_argument(
        "--older-than-days",
        type=int,
        default=7,
        help="only sweep files older than this many days (default: 7)",
    )
    args = parser.parse_args()

    db = SessionLocal()
    try:
        result = sweep_orphan_uploads(
            db,
            older_than_days=args.older_than_days,
            apply=args.apply,
        )
    finally:
        db.close()

    for url in result["candidates"]:
        print(url)
    mode = "deleted" if args.apply else "dry-run (nothing deleted)"
    print(
        f"{len(result['candidates'])} orphan(s) older than "
        f"{args.older_than_days}d — {mode}, deleted={result['deleted']}"
    )


if __name__ == "__main__":
    main()

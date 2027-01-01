#!/usr/bin/env python
"""Monthly archival job for activity logs.

Moves activity_logs rows older than 24 months into activity_logs_archive.
Designed to run as a scheduled job (cron/systemd timer) once per month.

Usage:
    python scripts/archive_activity_logs.py [--dry-run] [--retention-months 24]
"""

import argparse
import sys
from datetime import date, timedelta
from sqlalchemy import delete, insert, select

# Ensure models are registered
import app.models.activity_log  # noqa: F401
import app.models.activity_log_archive  # noqa: F401
from app.db.session import SessionLocal


def archive_activity_logs(retention_months: int = 24, dry_run: bool = False) -> tuple[int, int]:
    """Archive activity logs older than the retention period.

    Args:
        retention_months: Number of months to keep in the main table.
        dry_run: If True, only report counts without moving data.

    Returns:
        Tuple of (archived_count, deleted_count).
    """
    db = SessionLocal()
    try:
        cutoff_date = date.today() - timedelta(days=retention_months * 30)

        # Select old records from activity_logs
        from app.models.activity_log import ActivityLog
        from app.models.activity_log_archive import ActivityLogArchive

        old_records_q = select(ActivityLog).where(ActivityLog.created_at < cutoff_date)
        old_records = db.execute(old_records_q).scalars().all()

        if not old_records:
            print(f"No records older than {retention_months} months (cutoff: {cutoff_date}).")
            return 0, 0

        print(f"Found {len(old_records)} records older than {retention_months} months (before {cutoff_date}).")

        # Insert into archive table
        archived_count = 0
        for record in old_records:
            archive_record = ActivityLogArchive(
                id=record.id,
                user_id=record.user_id,
                action=record.action,
                entity_type=record.entity_type,
                entity_id=record.entity_id,
                description=record.description,
                created_at=record.created_at,
            )
            db.add(archive_record)
            archived_count += 1

        # Delete from main table
        deleted_count = 0
        if not dry_run:
            delete_q = delete(ActivityLog).where(ActivityLog.created_at < cutoff_date)
            result = db.execute(delete_q)
            deleted_count = result.rowcount
            db.commit()
            print(f"Archived {archived_count} records, deleted {deleted_count} from activity_logs.")
        else:
            print(f"[DRY RUN] Would archive {archived_count} records, delete {deleted_count} from activity_logs.")  # nosec B608
            db.rollback()

        return archived_count, deleted_count
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(description="Archive old activity logs")
    parser.add_argument(
        "--retention-months",
        type=int,
        default=24,
        help="Months to retain in activity_logs (default: 24)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Only report counts without moving data",
    )
    args = parser.parse_args()

    print(f"Activity log archival — retention: {args.retention_months} months, dry_run: {args.dry_run}")
    archived, deleted = archive_activity_logs(args.retention_months, args.dry_run)
    print(f"Done: archived={archived}, deleted={deleted}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
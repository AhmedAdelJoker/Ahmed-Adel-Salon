"""Dialect-aware row locking for money paths.

PostgreSQL/MySQL support ``SELECT ... FOR UPDATE``; SQLite does not. Every
financial state transition that does "read status -> decide -> write" must go
through here so it serialises on engines that can and degrades gracefully on
the one that cannot (SQLite still has a single writer + WAL, but no real row
locks -- production should use a locking engine).
"""

from __future__ import annotations

from sqlalchemy.orm import Session


def supports_row_lock(db: Session) -> bool:
    dialect = getattr(getattr(db, "bind", None), "dialect", None)
    name = getattr(dialect, "name", "") or ""
    return bool(name) and name != "sqlite"


def lock_one(db: Session, model, primary_key, *, id_column=None):
    """Fetch one row, locking it on engines that support FOR UPDATE."""
    column = id_column if id_column is not None else model.id
    query = db.query(model).filter(column == primary_key)
    if supports_row_lock(db):
        query = query.with_for_update()
    return query.first()


def lock_many(db: Session, model, ids, *, id_column=None):
    """Fetch several rows in a stable order to minimise deadlock risk."""
    column = id_column if id_column is not None else model.id
    query = db.query(model).filter(column.in_(ids))
    if supports_row_lock(db):
        query = query.with_for_update().order_by(column.asc())
    return query.all()

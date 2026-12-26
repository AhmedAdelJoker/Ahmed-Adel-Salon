"""Startup schema provisioning: Alembic is the single schema source.

Replaces ``ensure_runtime_schema`` (deleted in the runtime cutover).
Every boot path -- dev uvicorn, the frozen packaged build, CI -- now
provisions the database the same way a deployment does:

1. Resolve the Alembic config + script directory from the *actual* files
   (``<backend>/alembic.ini`` + ``<backend>/alembic/``), with the same
   ``_MEIPASS``/frozen fallbacks the old probe needed. ``Config()`` with
   no args defaults ``script_location`` to a CWD-relative ``alembic``
   directory, which does not exist when the packaged exe runs with an
   arbitrary working directory -- that is why this resolves explicitly
   instead of relying on the default.
2. Read the current revision:
   * **at head** -> nothing to do (log + return).
   * **stamped behind head** -> ``alembic upgrade head``.
   * **unstamped** -> the legacy packaged shape: the database was shaped
     by the old runtime repair and has no ``alembic_version`` row. Two
     sub-cases:
       - *empty* (no application tables): ``upgrade head`` from base.
       - *populated* (legacy): the old repair already brought the shape
         to (approximately) head, so stamp at the revision *before* the
         cutover repair and upgrade -- the repair revision is
         inspect-first/idempotent and applies the only pieces no earlier
         migration carried. Blind ``upgrade`` from base against live
         packaged data is NOT proven safe chain-wide and is never
         attempted here.
3. Verify ``current == head`` afterwards; raise on any mismatch so a
   half-provisioned database fails boot loudly instead of serving
   requests against a schema it does not have.

PostgreSQL deployments that bootstrap with ``create_all`` + stamp (see
``scripts/bootstrap_postgres.py``) hit the "at head" branch and pass
through untouched.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path

from sqlalchemy import inspect, text

from app.db import session as _session_module  # noqa: E402  (patched in tests)

logger = logging.getLogger("app.migrate_on_startup")

# The revision the legacy (unstamped, populated) route stamps at before
# upgrading: the head *before* the cutover repair. Keep in sync with
# rtcut20261's down_revision -- read dynamically below when possible, this
# is only the fallback for a resolution failure.
_FALLBACK_PRE_CUTOVER = "custtrgm20261"


def _backend_root() -> Path:
    """Directory that contains ``alembic.ini`` + the ``alembic/`` tree.

    Normal layout: ``<root>/app/db/migrate_on_startup.py`` -> parents[2].
    Frozen (PyInstaller): the spec bundles ``alembic/`` + ``alembic.ini``
    as data files, landing under ``sys._MEIPASS``.
    """
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidate = Path(meipass)
        if (candidate / "alembic.ini").exists():
            return candidate
    here = Path(__file__).resolve()
    for parent in here.parents:
        if (parent / "alembic.ini").exists() and (parent / "alembic" / "env.py").exists():
            return parent
    return here.parents[2]


def _alembic_config():
    from alembic.config import Config

    root = _backend_root()
    ini = root / "alembic.ini"
    config = Config(str(ini)) if ini.exists() else Config()
    config.set_main_option("script_location", str(root / "alembic"))
    # env.py resolves the URL itself (process env > settings > ini), so the
    # ini option must never shadow a DATABASE_URL the caller actually set.
    # settings.DATABASE_URL is the *import-time* value: tests and launchers
    # that set the env var after import would otherwise be migrated against
    # the wrong file. Prefer the live env var throughout.
    import os

    env_url = os.getenv("DATABASE_URL")
    if env_url:
        try:
            from app.core.paths import resolve_database_url

            config.set_main_option("sqlalchemy.url", resolve_database_url(env_url))
        except Exception:
            config.set_main_option("sqlalchemy.url", env_url)
        return config
    try:
        from app.core.config import settings
        from app.core.paths import resolve_database_url

        url = getattr(settings, "DATABASE_URL", None)
        if url:
            config.set_main_option("sqlalchemy.url", resolve_database_url(url))
    except Exception:
        pass
    return config


def _current_revision(connection) -> str | None:
    inspector = inspect(connection)
    if "alembic_version" not in inspector.get_table_names():
        return None
    row = connection.execute(text("SELECT version_num FROM alembic_version")).first()
    return row[0] if row else None


def _has_application_tables(connection) -> bool:
    """True when the database already holds salon tables (legacy shape).

    ``alembic_version`` itself does not count; neither do sqlite_sequence
    or other bookkeeping tables.
    """
    names = [
        n
        for n in inspect(connection).get_table_names()
        if n != "alembic_version" and not n.startswith("sqlite_")
    ]
    return bool(names)


def _head_and_pre_cutover(config) -> tuple[str, str]:
    from alembic.script import ScriptDirectory

    script = ScriptDirectory.from_config(config)
    head = script.get_current_head()
    if not head:
        raise RuntimeError("Alembic script directory reports no head revision")
    try:
        pre_cutover = script.get_revision(head).down_revision
        if isinstance(pre_cutover, (list, tuple)):
            pre_cutover = pre_cutover[0] if pre_cutover else _FALLBACK_PRE_CUTOVER
        pre_cutover = pre_cutover or _FALLBACK_PRE_CUTOVER
    except Exception:
        pre_cutover = _FALLBACK_PRE_CUTOVER
    return head, pre_cutover


def _resolve_url() -> str:
    """The single URL both the probe and Alembic must agree on.

    Precedence mirrors ``alembic/env.py``: live ``DATABASE_URL`` env var
    first (resolved relative -> canonical external path for SQLite), then
    the app settings value. Alembic's ini default is never used, so a
    process started with a different ``DATABASE_URL`` cannot migrate one
    file and serve another.
    """
    import os

    env_url = os.getenv("DATABASE_URL")
    if env_url:
        try:
            from app.core.paths import resolve_database_url

            return resolve_database_url(env_url)
        except Exception:
            return env_url
    from app.core.config import settings
    from app.core.paths import resolve_database_url

    url = getattr(settings, "DATABASE_URL", "")
    return resolve_database_url(url) if url else url


def _probe_engine(url: str):
    """A short-lived engine against *url* for the pre/post revision probes.

    The probe must look at the same file Alembic will migrate. The app's
    long-lived ``session.engine`` is bound at import time, so a
    ``DATABASE_URL`` set afterwards (tests, launchers) would be probed
    against the wrong database. Disposed immediately after use.
    """
    from sqlalchemy import create_engine

    kwargs: dict = {"future": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    return create_engine(url, **kwargs)


def migrate_on_startup() -> None:
    """Bring the configured database to Alembic head, or fail loudly."""
    from alembic import command

    url = _resolve_url()
    config = _alembic_config()
    # env.py re-resolves the URL itself (env > settings > ini); pinning the
    # option here to the same resolved value keeps probe and migration on
    # one file even if env.py's precedence ever changes.
    if url:
        config.set_main_option("sqlalchemy.url", url)
    head, pre_cutover = _head_and_pre_cutover(config)

    probe = _probe_engine(url)
    try:
        with probe.connect() as connection:
            current = _current_revision(connection)
    except Exception:
        probe.dispose()
        raise

    if current == head:
        probe.dispose()
        logger.info(
            "Database already at Alembic head (%s) — nothing to migrate.",
            head,
        )
        return

    if current is None:
        with probe.connect() as connection:
            populated = _has_application_tables(connection)
        if populated:
            logger.warning(
                "Unstamped populated database detected (legacy packaged "
                "shape). Stamping at %s and upgrading to %s; the cutover "
                "repair revision is inspect-first and idempotent.",
                pre_cutover,
                head,
            )
            command.stamp(config, pre_cutover)
        else:
            logger.info(
                "Empty database — provisioning to Alembic head (%s).",
                head,
            )
    else:
        logger.info(
            "Database at %s — upgrading to Alembic head (%s).",
            current,
            head,
        )

    command.upgrade(config, "head")

    with probe.connect() as connection:
        after = _current_revision(connection)
    probe.dispose()
    if after != head:
        raise RuntimeError(
            f"Startup migration finished at {after!r}, expected head {head!r}. "
            "Refusing to serve against a half-provisioned schema."
        )
    logger.info("Database migrated to Alembic head (%s).", head)

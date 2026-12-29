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
3. Copy the database aside **before** anything writes to it. A migration
   that drops or rebuilds a table is unrecoverable without that copy
   (SYS-034), and the app holds the file open in WAL mode -- so the copy
   is SQLite's own online-backup API, not a file copy (see
   ``_copy_sqlite``). The copy lands in the backups folder that belongs
   with the database: the installation's own ``<external>/backups`` for
   the live database, a ``backups`` folder beside the file for anything
   else (a test's temporary database). Only a file-backed SQLite
   database is copied: an in-memory database has no file, PostgreSQL has
   no file, and a database with no application tables has nothing to
   lose.
4. Verify ``current == head`` afterwards; raise on any mismatch so a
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


# ---------------------------------------------------------------------------
# Backup before the migration writes to the database
# ---------------------------------------------------------------------------

#: How many automatic migration backups are kept per database.
#:
#: The audit's fix for SYS-034 asks for "N copies" without naming N. A
#: backup is only taken when the database is actually behind head, so ten
#: copies is ten *schema changes* of history -- years of upgrade points
#: for a single installation -- while the directory stays bounded to a
#: handful of database files instead of growing once per boot.
_BACKUP_RETENTION = 10

#: Infix of the automatic backup file names, per database stem.
_BACKUP_INFIX = "-before-migrate-"

#: Escape hatch for an operator who has made their own copy: set to "1"
#: and the migration runs even when the automatic backup fails. Logged
#: loudly either way, because a migration without a backup is the state
#: this whole mechanism exists to prevent.
_SKIP_BACKUP_ENV = "SALON_SKIP_MIGRATION_BACKUP"


def _sqlite_file(url: str) -> Path | None:
    """The file a SQLite URL points at, or None when there is no file.

    PostgreSQL has no file to copy, and neither has an in-memory SQLite
    database (``sqlite://``, ``sqlite:///:memory:``, ``?mode=memory``).
    Both are "nothing to back up" -- the migration path must not treat
    them as a failure.
    """
    from sqlalchemy.engine import make_url

    try:
        parsed = make_url(url)
    except Exception:
        return None
    if parsed.get_backend_name() != "sqlite":
        return None
    database = parsed.database
    if not database or database == ":memory:":
        return None
    if (parsed.query.get("mode") or "") == "memory":
        return None
    path = Path(database)
    if not path.is_absolute():
        # SQLite resolves a relative database path against the working
        # directory; the URL is normally made absolute by
        # ``resolve_database_url`` long before this point.
        path = Path.cwd() / path
    return path


def _backups_dir(db_path: Path) -> Path:
    """The backups folder that belongs with *db_path*.

    The canonical one -- ``get_backups_dir()`` -- is the installation's
    own ``<external>/backups``: the folder the hand-made copies already
    live in, and the one the packaged shell creates
    (``electron-main.cjs``). It belongs to the installation whose
    database lives under the external data dir.

    A database that lives somewhere else -- a test's temporary file, a
    scratch copy -- does not belong to that installation, and writing its
    copy into the installation's backups folder would put a stranger's
    file in the user's own data. Such a database keeps its copy beside
    itself, in a ``backups`` folder next to it.
    """
    from app.core.paths import get_backups_dir, get_external_data_dir

    try:
        db_path.resolve().relative_to(get_external_data_dir().resolve())
    except ValueError:
        target = db_path.parent / "backups"
    else:
        target = get_backups_dir()
    target.mkdir(parents=True, exist_ok=True)
    return target


def _copy_sqlite(source: Path, dest: Path) -> None:
    """Copy a live SQLite database into ``dest`` as a consistent snapshot.

    Not ``shutil.copy2``: the app keeps the database open in WAL mode, so
    the file on disk can be missing every transaction that still lives in
    the ``-wal`` sidecar. Measured, not theorised -- a plain copy of a
    WAL database whose transactions were not checkpointed opens and
    reports "no such table" for the very tables it is supposed to hold,
    which is a backup that silently protects nothing.

    SQLite's own online-backup API copies the *logical* database, reading
    through the WAL, and restarts the copy if the source changes
    underneath it. That is the only copy of a database which is open at
    this moment that is guaranteed to be openable afterwards.

    The copy lands on a temporary name first and is renamed into place
    only once it is complete: a half-written file called ``.db`` would be
    indistinguishable from a good backup.
    """
    import os
    import sqlite3

    tmp = dest.with_name(dest.name + ".tmp")
    source_conn = sqlite3.connect(str(source), timeout=30)
    try:
        target_conn = sqlite3.connect(str(tmp))
        try:
            source_conn.backup(target_conn)
        finally:
            target_conn.close()
        os.replace(tmp, dest)
    except Exception:
        # Nothing usable is left behind: a half-written ``.db`` would be
        # indistinguishable from a good backup.
        try:
            tmp.unlink()
        except OSError:
            pass
        raise
    finally:
        source_conn.close()


def _backup_name(path: Path) -> str:
    """``salon_pro-before-migrate-20261229-072600.db``.

    The name carries the salon's wall-clock time, because the file is
    read by a human deciding which copy to restore -- and the salon's
    clock is the one the salon reasons in (``app.core.clock``).
    """
    from app.core.clock import salon_now

    stamp = salon_now().strftime("%Y%m%d-%H%M%S")
    return f"{path.stem}{_BACKUP_INFIX}{stamp}.db"


def _prune_backups(backups_dir: Path, stem: str) -> list[Path]:
    """Keep the newest ``_BACKUP_RETENTION`` backups of ``stem``.

    Only the automatic migration backups of *this* database are touched.
    The directory also holds the hand-made copies taken before a risky
    manual migration, and those are not ours to delete.

    The order is by modification time, not by name: the name carries the
    timestamp, but the mtime is what actually says when the copy was
    taken, and it also orders two copies made inside the same second.
    """
    prefix = f"{stem}{_BACKUP_INFIX}"
    try:
        copies = [
            p
            for p in backups_dir.iterdir()
            if p.is_file() and p.name.startswith(prefix) and p.name.endswith(".db")
        ]
        copies.sort(key=lambda p: (p.stat().st_mtime, p.name), reverse=True)
    except OSError as exc:
        logger.warning("Could not list backups in %s: %s", backups_dir, exc)
        return []
    removed: list[Path] = []
    for stale in copies[_BACKUP_RETENTION:]:
        try:
            stale.unlink()
            removed.append(stale)
        except OSError as exc:
            logger.warning("Could not prune old backup %s: %s", stale.name, exc)
    return removed


def _backup_before_migration(url: str, *, populated: bool) -> Path | None:
    """Copy the database aside before a migration writes to it.

    ``populated`` is the same answer the migration path needs to choose
    between the legacy stamp route and the from-base route: a database
    with no application tables has no rows to lose, so a fresh install
    does not need -- and must not fail on -- a backup.

    Returns the backup path, or ``None`` when there was nothing to copy.
    """
    import os

    path = _sqlite_file(url)
    if path is None:
        # PostgreSQL or an in-memory database: no file to copy.
        return None
    if not populated:
        # Nothing to lose (fresh install): the migration builds the
        # schema from scratch, so there is no state worth preserving.
        return None
    if not path.exists():
        return None

    try:
        backups_dir = _backups_dir(path)
        dest = backups_dir / _backup_name(path)
        if dest.exists():
            # Two migrations inside the same second -- the name carries
            # second resolution. Keep both copies.
            for n in range(2, 100):
                candidate = dest.with_name(f"{dest.stem}-{n}{dest.suffix}")
                if not candidate.exists():
                    dest = candidate
                    break
        _copy_sqlite(path, dest)
    except Exception as exc:
        if os.getenv(_SKIP_BACKUP_ENV):
            logger.error(
                "Backup of %s failed (%s) and %s is set -- migrating anyway.",
                path,
                exc,
                _SKIP_BACKUP_ENV,
            )
            return None
        raise RuntimeError(
            f"Refusing to migrate {path} without a backup: the copy failed "
            f"({exc}). The migration was NOT run -- the database is still at "
            f"its previous revision. Make the backups directory writable (or "
            f"copy the database aside by hand) and restart, or set "
            f"{_SKIP_BACKUP_ENV}=1 to migrate without a backup."
        ) from exc

    pruned = _prune_backups(backups_dir, path.stem)
    logger.info(
        "Database backup written to %s (%d older backup(s) pruned).",
        dest,
        len(pruned),
    )
    return dest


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
            # The same answer the legacy branch below needs, computed once:
            # a database with no application tables has nothing to back up
            # and nothing to lose.
            populated = _has_application_tables(connection)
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

    # Copy the database aside BEFORE anything writes to it -- the stamp of
    # the legacy route, the upgrade, the lot. A migration that drops or
    # rebuilds a table is unrecoverable without that copy, and the copy is
    # cheap: a file-level snapshot of a database this small takes
    # milliseconds.
    _backup_before_migration(url, populated=populated)

    if current is None:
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

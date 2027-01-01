from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker, Session
from sqlalchemy.pool import NullPool
import os
from pathlib import Path

from app.core.config import settings
from app.core.paths import resolve_database_url

# حلّ الـ URL قبل إنشاء الـ engine.
# القاعدة النسبية -> المجلد الخارجي، فيفضل التطوير والنسخة المجمّعة
# على نفس الملف بدل قاعدتين متفارقتين. التفاصيل في resolve_database_url.
try:
    _orig_url = settings.DATABASE_URL
    _resolved = resolve_database_url(_orig_url)
    if _resolved != _orig_url:
        # تجاوز القيمة في settings مؤقتاً
        object.__setattr__(settings, "DATABASE_URL", _resolved)
except Exception:
    pass


def _pool_kwargs() -> dict:
    """Connection pool sizing.

    Postgres/MySQL get a real pool (tuned in Phase 2). SQLite gets
    `NullPool`: a pooled connection is just a file handle here, and the
    QueuePool ceiling (5 + 10) was reached in production logs
    (`QueuePool limit of size 5 overflow 10 reached`) whenever the morning
    poll burst and POS traffic landed together -- every waiter then burned
    its full 30s timeout before answering. With NullPool each checkout opens
    its own connection and closes it on return, so there is no ceiling to
    exhaust; WAL + `busy_timeout` still serialize writers, which is the
    actual SQLite bottleneck. In-memory databases keep the default
    SingletonThreadPool (a NullPool would hand each checkout a fresh, empty
    database).
    """
    if settings.DATABASE_URL.startswith("sqlite"):
        if ":memory:" in settings.DATABASE_URL or "mode=memory" in settings.DATABASE_URL:
            return {}
        return {"poolclass": NullPool}
    return {
        "pool_size": int(os.getenv("DB_POOL_SIZE", "10")),
        "max_overflow": int(os.getenv("DB_MAX_OVERFLOW", "20")),
        "pool_timeout": int(os.getenv("DB_POOL_TIMEOUT", "30")),
        "pool_recycle": int(os.getenv("DB_POOL_RECYCLE", "1800")),
    }


engine = create_engine(
    settings.DATABASE_URL,
    pool_pre_ping=True,
    future=True,
    connect_args={"check_same_thread": False, "timeout": 30} if settings.DATABASE_URL.startswith("sqlite") else {},
    **_pool_kwargs(),
)

# READ COMMITTED as the engine default on PostgreSQL (see get_db below).
# NOTE: sessionmaker(isolation_level=...) is NOT accepted by SQLAlchemy 2.0
# Session construction — it crashed every PG boot (seed failed with
# "unexpected keyword argument 'isolation_level'"), found by actually
# booting the app against PostgreSQL. Engine execution_options is the
# supported spelling.
if settings.DATABASE_URL.startswith("postgresql"):
    engine = engine.execution_options(isolation_level="READ COMMITTED")

# SQLite pragmas. WAL lets readers run concurrently with the single writer,
# and `busy_timeout` is what turns "database is locked" into a bounded wait
# instead of an instant 500 during the booking rush.
_SQLITE_SYNCHRONOUS_MODES = frozenset({"OFF", "NORMAL", "FULL", "EXTRA"})


def sqlite_synchronous_mode() -> str:
    """Validated PRAGMA synchronous value from settings (POS-17).

    NORMAL is the historical default; deployments with unreliable power can set
    SQLITE_SYNCHRONOUS=FULL to fsync every commit. Anything unknown falls back
    to NORMAL rather than being interpolated into the PRAGMA.
    """
    mode = (settings.SQLITE_SYNCHRONOUS or "NORMAL").strip().upper()
    return mode if mode in _SQLITE_SYNCHRONOUS_MODES else "NORMAL"


if settings.DATABASE_URL.startswith("sqlite"):

    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA busy_timeout=10000")
            # NORMAL trades durability of the very last transaction for a large
            # write-speed win; WAL still survives process crashes, only a host
            # power loss can cost the final commit. FULL is available for hosts
            # where that loss matters more than throughput.
            cursor.execute(f"PRAGMA synchronous={sqlite_synchronous_mode()}")
            cursor.execute("PRAGMA cache_size=-64000")  # 64 MB page cache
            cursor.execute("PRAGMA temp_store=MEMORY")
            cursor.execute("PRAGMA mmap_size=268435456")  # 256 MB
        finally:
            cursor.close()

# PostgreSQL session defaults. The whole codebase stores naive-UTC
# timestamps and converts to salon-local in Python, so every PG session MUST
# interpret naive values as UTC: pin TimeZone=UTC per connection (the server
# default follows the host OS, which silently shifts func.date()/now()
# bucketing by the host offset). statement_timeout is env-driven
# (DB_STATEMENT_TIMEOUT_MS, 0 = off) so a runaway report query can be capped
# in production without a code change.
if settings.DATABASE_URL.startswith("postgresql"):

    @event.listens_for(engine, "connect")
    def _set_pg_session(dbapi_connection, connection_record):
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("SET TIME ZONE 'UTC'")
            statement_timeout = os.getenv("DB_STATEMENT_TIMEOUT_MS", "0")
            if statement_timeout and int(statement_timeout) > 0:
                cursor.execute(f"SET statement_timeout = {int(statement_timeout)}")
            lock_timeout = os.getenv("DB_LOCK_TIMEOUT_MS", "0")
            if lock_timeout and int(lock_timeout) > 0:
                cursor.execute(f"SET lock_timeout = {int(lock_timeout)}")
        finally:
            cursor.close()
        # The SETs above run inside psycopg2's implicit transaction. Without
        # this commit, SQLAlchemy's first transaction handling on the fresh
        # connection rolls that transaction back and the session silently
        # returns to the server-default zone (verified live on PG 18:
        # listener saw UTC, the first user query saw Africa/Cairo). Committing
        # at connect time makes the pin stick for the connection's lifetime.
        dbapi_connection.commit()


# Explicit isolation for engines that support row-level locking. READ COMMITTED
# keeps the "read status -> decide -> pay" paths honest: a waiter sees the
# status committed by the lock holder instead of a stale snapshot, while
# `SELECT ... FOR UPDATE` serialises the write itself. SQLite stays on its
# default (WAL + single writer) because it has no real FOR UPDATE support.
_session_kwargs = dict(autocommit=False, autoflush=False, bind=engine, future=True)

SessionLocal = sessionmaker(**_session_kwargs)


def get_db() -> Session:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def get_consistent_read_db() -> Session:
    """A repeatable snapshot for reports that read several related tables.

    SQLite keeps the test/development dependency path unchanged. PostgreSQL
    uses a separate session from authentication so the isolation level is set
    before the first report query starts a transaction.
    """
    if settings.DATABASE_URL.startswith("sqlite"):
        yield from get_db()
        return
    db = SessionLocal().execution_options(isolation_level="REPEATABLE READ")
    try:
        yield db
    finally:
        db.close()
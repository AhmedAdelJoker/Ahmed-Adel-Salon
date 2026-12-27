# PostgreSQL Migration-Chain Fix

Date: 2026-12-19
Scope: unblock the Alembic chain on PostgreSQL and make the chain test stop pinning a stale head. Only two project files were modified, plus this report.

## Cause

Two defects, both confirmed earlier in `postgres-temp-cluster-verification.md`:

1. **`cagg20261_cashbox_daily_aggregates.py` (line ~70)** filtered the backfill with `WHERE is_voided = 0`. `cash_transactions.is_voided` is a `BOOLEAN` column, so PostgreSQL rejects the comparison: `operator does not exist: boolean = integer`. SQLite accepts it because it stores booleans as `0`/`1`, which is why every SQLite-only test stayed green.
2. **`tests/test_postgres_migration_chain.py` pinned `HEAD = "custtrgm20261"`**, while the real head was much newer. The suite therefore replayed only a prefix of the history (46 revisions were never exercised), and the defect above sat exactly in the unexercised range.

## Fixes

### `backend/alembic/versions/cagg20261_cashbox_daily_aggregates.py`

```diff
             "SELECT transaction_date, direction, payment_method, type, amount "
             "FROM cash_transactions "
-            "WHERE is_voided = 0 AND transaction_date IS NOT NULL"
+            # is_voided is BOOLEAN: SQLite tolerates `= 0`, PostgreSQL rejects
+            # `boolean = integer`, so compare as a boolean instead.
+            "WHERE is_voided IS NOT TRUE AND transaction_date IS NOT NULL"
```

No other logic in the migration changed. Note on semantics: `is_voided` is nullable, so a `NULL` row was excluded by `= 0` but is included by `IS NOT TRUE`. That matches the model default (`False`) and the form already used by other revisions (`a1b2c3d4e5f6`, `v3d4e5f6a7b8`); rows written by the app always have a boolean value.

### `backend/tests/test_postgres_migration_chain.py`

The literal was replaced with a value derived from Alembic itself:

```python
from alembic.config import Config as AlembicConfig
from alembic.script import ScriptDirectory

BACKEND_ROOT = Path(__file__).resolve().parent.parent

# Derived from Alembic, not pinned: a hard-coded head goes stale as soon as a
# revision is added, and the suite then silently replays only a prefix of the
# history -- which is how cagg20261's PostgreSQL-only failure stayed hidden.
_ALEMBIC_CONFIG = AlembicConfig(str(BACKEND_ROOT / "alembic.ini"))
_ALEMBIC_CONFIG.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
HEAD = ScriptDirectory.from_config(_ALEMBIC_CONFIG).get_current_head()
```

`script_location` is set explicitly for the same reason `test_migrate_on_startup.py` does it: the value in `alembic.ini` is relative and must not depend on the pytest working directory. Resolved value in this tree: `HEAD = droptimeoff20261`. All other uses of `HEAD` in the file are unchanged and keep working.

## Verification

Environment (same recipe as the previous report):

- PostgreSQL 18.3 binaries from `C:\Program Files\PostgreSQL\18\bin`.
- Temp cluster: `C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-chain-fix\data`, `initdb -A trust -E UTF8 --no-locale`, port **55432** (55433 not needed), database `salon_chain_fix`.
- `TEST_POSTGRES_URL=postgresql://postgres@127.0.0.1:55432/salon_chain_fix`.
- Interpreter: `backend/.venv/Scripts/python.exe`.
- The real server on `127.0.0.1:5432` was never contacted; no `.env` was read or written; no packages were installed.
- Cleanup ran in a `finally` block: server stopped (`pg_ctl stop -m fast`) and the cluster directory deleted (`Test-Path` -> `False`).

### Before (from `postgres-temp-cluster-verification.md`)

- `test_postgres_migration_chain.py` at the pinned head: 10 passed, 1 failed (`test_the_result_matches_the_models`: 13 model tables never created), and `alembic upgrade` past the pin failed at `setsec20261 -> cagg20261` with `UndefinedFunction: operator does not exist: boolean = integer`. Everything after `cagg20261` was unverified.
- `test_postgres_concurrency.py`: 7 failed on an empty database, 10 passed once a schema existed.
- `test_sqlite_to_postgres_copy.py`: 9 passed.

### After (this run, one fresh empty database, full history)

| Suite | Result | Duration |
|---|---|---|
| `tests/test_postgres_migration_chain.py` | **11 passed** | 130.17s |
| `tests/test_postgres_concurrency.py` (on the migrated schema) | **10 passed** | 40.61s |
| `tests/test_sqlite_to_postgres_copy.py` | **9 passed** | 129.85s |

Total: 30 passed, 0 failed, 0 skipped. The chain now replays every revision up to the real head `droptimeoff20261`, and version/parity/idempotence/FK/trigram/boolean-default checks all pass. No further failing revision was found, so there is nothing additional to log.

Without `TEST_POSTGRES_URL` the file still collects cleanly (11 skipped, no import error), so the derived head does not break the default SQLite run.

## Rollback

- Revert the two source files (`git checkout -- backend/alembic/versions/cagg20261_cashbox_daily_aggregates.py backend/tests/test_postgres_migration_chain.py`) and restore the pinned head if a prefix-only run is wanted. No git operation was performed during this work.
- Database side: the migration's `downgrade()` simply drops `cashbox_daily_aggregates`; on PostgreSQL the revision could never have been applied before this fix, so there is nothing to undo there. A SQLite deployment that already ran it keeps correct data either way (`IS NOT TRUE` equals `= 0` for every non-NULL boolean).

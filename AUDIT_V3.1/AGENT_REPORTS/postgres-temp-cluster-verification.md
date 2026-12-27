# PostgreSQL Temp-Cluster Verification

Date: 2026-12-19
Scope: run the three PostgreSQL-facing test files against a **disposable, self-created PostgreSQL cluster**.
Constraints honoured: no credentials, no `.env` read or written, the real PostgreSQL service on `127.0.0.1:5432` was never contacted, no project file was modified (this report is the only new file), no packages installed.

## Environment

- PostgreSQL 18.3 (Windows x64) binaries from `C:\Program Files\PostgreSQL\18\bin` (`initdb`, `pg_ctl`, `psql`, `createdb`).
- Temp cluster: `C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-audit\data`, `trust` auth, UTF8, `--no-locale`, port **55432** (checked free; 55433 not needed).
- Server default timezone was `Africa/Cairo` (host default) — relevant to the UTC-pinning test below.
- Interpreter: `backend/.venv/Scripts/python.exe` (pytest 9.1.1, psycopg2-binary 2.9.11, SQLAlchemy 2.0.49).
- `TEST_POSTGRES_URL=postgresql://postgres@127.0.0.1:55432/salon_audit_test` (this is the variable all three files read).

## Setup and cleanup commands

```powershell
$base = "C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-audit"
Remove-Item -Recurse -Force $base -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $base | Out-Null
& "C:\Program Files\PostgreSQL\18\bin\initdb.exe" -D "$base\data" -U postgres -A trust -E UTF8 --no-locale
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "$base\data" -o "-p 55432" -l "$base\server.log" -w start
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres salon_audit_test
```

Cleanup (run after every scenario, success or failure):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "$base\data" stop -m fast
Remove-Item -Recurse -Force $base
```

Final state: server stopped, directory removed (`Test-Path` → `False`). The pre-existing service on port 5432 was left untouched.

## Run A — the exact requested command, fresh empty database

```powershell
$env:TEST_POSTGRES_URL="postgresql://postgres@127.0.0.1:55432/salon_audit_test"
.venv\Scripts\python.exe -m pytest tests/test_postgres_concurrency.py tests/test_postgres_migration_chain.py tests/test_sqlite_to_postgres_copy.py -q --no-header -p no:cacheprovider
```

Result: **8 failed, 22 passed, 0 skipped** in 419.70s.

| File | Passed | Failed | Notes |
|---|---|---|---|
| `tests/test_postgres_concurrency.py` | 3 | 7 | Needs an already-migrated schema; this run starts on an empty database. |
| `tests/test_postgres_migration_chain.py` | 10 | 1 | `test_the_result_matches_the_models` failed. |
| `tests/test_sqlite_to_postgres_copy.py` | 9 | 0 | SQLite-only by design. |

Concurrency details (empty DB):
- Failed with `psycopg2.errors.UndefinedTable: relation "inventory_logs" does not exist` at `_seed_minimum` (`TRUNCATE ...`): `test_concurrent_deductions_of_one_source_apply_once`, `test_two_concurrent_writers_both_commit_and_the_version_advances`, `test_concurrent_writes_do_not_corrupt_a_row`, `test_two_invoices_cannot_be_issued_for_one_appointment`, `test_invoice_number_cannot_be_handed_out_twice`.
- Failed as "constraint missing" only because no schema existed: `test_the_unique_constraint_actually_exists`, `test_the_one_invoice_per_appointment_constraint_exists`.
- Passed: `test_only_one_replica_acquires_a_job_lock`, `test_a_released_lock_can_be_taken_again`, `test_app_engine_pins_session_timezone_to_utc` (so the UTC pin works against a server whose default is `Africa/Cairo`).

Migration-chain details:
- The replay itself passed (`test_the_history_replays_on_postgres`), as did head/version, idempotence, legacy `barbers` FK checks, trigram extension/index/plan checks and boolean-default check.
- `test_the_result_matches_the_models` failed: `models declare tables the migrations never create: ['activity_logs_archive', 'appointment_tips', 'approval_events', 'attendance_idempotency_keys', 'cashbox_daily_aggregates', 'employee_compensations', 'employee_onboarding_steps', 'employment_contracts', 'expense_categories', 'loyalty_config', 'payroll_period_locks', 'print_config', 'public_site_content']` (67 public tables present at that point).

## Run B — concurrency suite against the migrated schema

```powershell
.venv\Scripts\python.exe -m pytest tests/test_postgres_concurrency.py -q --no-header -p no:cacheprovider
```

Result: **10 passed, 0 failed, 0 skipped** in 55.38s, on the database left at the pinned revision by Run A. This closes the "Needs Data" item from `postgres-runtime-verification.md`: under two real writers, the inventory unique constraint, optimistic-version behaviour (documented gap: no conflict check on write), advisory job locks, concurrent row updates, double invoice issuance and duplicate invoice numbers all behave as the tests describe. There are no concurrency defects hiding behind SQLite here.

## Findings

### F1 (High) — A fresh PostgreSQL database cannot reach the real head: `cagg20261` fails on `boolean = integer`

The true head of the revision chain is `droptimeoff20261`, but `test_postgres_migration_chain.py` pins `HEAD = "custtrgm20261"`, 46 revisions earlier. Upgrading past the pinned point on the temp cluster:

```powershell
$env:DATABASE_URL="postgresql://postgres@127.0.0.1:55432/salon_audit_test"; $env:ENVIRONMENT="development"
.venv\Scripts\python.exe -m alembic upgrade droptimeoff20261
```

failed at `setsec20261 -> cagg20261` with:

```
psycopg2.errors.UndefinedFunction: operator does not exist: boolean = integer
LINE 1: ...pe, amount FROM cash_transactions WHERE is_voided = 0 AND tr...
HINT:  No operator matches the given name and argument types. You might need to add explicit type casts.
[SQL: SELECT transaction_date, direction, payment_method, type, amount FROM cash_transactions WHERE is_voided = 0 AND transaction_date IS NOT NULL]
```

Cause: `backend/alembic/versions/cagg20261_cashbox_daily_aggregates.py:70` writes `WHERE is_voided = 0` for a boolean column. It works on SQLite (booleans stored as 0/1) and fails on PostgreSQL. `alembic_version` stayed at `setsec20261` (the revision rolled back). This matters operationally because `app/db/migrate_on_startup.py` is documented as running `alembic upgrade head` and raising on mismatch: any PostgreSQL deployment that is behind `cagg20261` will fail to boot, and a fresh deployment can never be provisioned by Alembic alone. Revisions after `cagg20261` remain unverified because the chain is blocked there.

### F2 (Medium) — The migration-chain test pins a stale HEAD, which is what hides F1

- `backend/tests/test_postgres_migration_chain.py:35` sets `HEAD = "custtrgm20261"`.
- Static graph of `backend/alembic/versions` (159 revisions): single real head is `droptimeoff20261` (`droptimeoff20261_drop_employee_time_off.py`); 46 revisions are not applied by `upgrade custtrgm20261`.
- The 13 "missing" model tables are all created by revisions in that unexercised range (for example `appointment_tips` by `apptips20261`, `approval_events` by `apprev20261`, `loyalty_config`/`print_config` by `setsec20261`), so the parity assertion fails by construction on a clean database while the stale constant keeps the suite green about the rest.
- Recommendation: derive the head (e.g. `ScriptDirectory.get_current_head()`) instead of hard-coding it, and fix `cagg20261` before re-enabling the full chain.

### F3 (Low) — Test ordering: the concurrency file assumes a migrated database

The documented command runs `test_postgres_concurrency.py` before the migration test that creates the schema, producing 7 spurious failures (Run A). On a migrated database the same file is 10/10 (Run B). Either the concurrency file should migrate/bootstrap its schema (or skip with a clear message when tables are absent), or the run order must be migration-first and documented.

## Bottom line

- Concurrency properties: **verified** on real PostgreSQL (10/10) once the schema exists.
- SQLite→PostgreSQL copy logic: **verified** on SQLite (9/9, dialect-agnostic half).
- Migration chain: **not verified at head**. The pinned prefix replays, but the real head is unreachable on PostgreSQL because `cagg20261` uses `is_voided = 0` against a boolean column. This is a genuine deployment-blocking defect, not a test artefact.

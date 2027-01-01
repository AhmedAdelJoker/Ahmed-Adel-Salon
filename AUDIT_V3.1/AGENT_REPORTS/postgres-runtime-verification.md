# PostgreSQL Runtime Verification

Date: 2026-12-19
Scope: items that need a real PostgreSQL server (concurrency, migration chain, FK behaviour on user delete).
No production code was modified. No `.env` file was opened, no secret printed, no database changed.

## Environment observed

- `TEST_POSTGRES_URL`: **not set** in the shell environment.
- `DATABASE_URL`: **not set** in the shell environment (and `backend/conftest.py:24-33` overwrites it with a per-process SQLite path anyway).
- A local PostgreSQL 18 Windows service (`postgresql-x64-18`) is running and listens on `127.0.0.1:5432`, but no test URL/credentials are configured in the environment, so it is not usable by the suite without them.
- `psycopg2` is installed in `backend/.venv` (so the driver is present; only the URL is missing).
- Interpreter used: `backend/.venv/Scripts/python.exe` (Python 3.14.3, pytest 9.1.1).

## Commands run

```
cd backend
.venv\Scripts\python.exe -m pytest tests/test_postgres_concurrency.py tests/test_postgres_migration_chain.py tests/test_sqlite_to_postgres_copy.py -q -rs
```

Result: **9 passed, 21 skipped** in 94.55s.

- `tests/test_postgres_concurrency.py`: 10 skipped (`TEST_POSTGRES_URL` is not set).
- `tests/test_postgres_migration_chain.py`: 11 skipped (no PostgreSQL server configured).
- `tests/test_sqlite_to_postgres_copy.py`: 9 passed (it deliberately runs the copy logic against SQLite, not PostgreSQL).

## Findings table

| Item | Verdict | Evidence | Needed later |
|---|---|---|---|
| Concurrency suite on real PostgreSQL (`test_postgres_concurrency.py`) | **Needs Data** | Whole module skips without a `postgres...` URL (`backend/tests/test_postgres_concurrency.py:38-44`). Everything it tests (unique constraint under two writers, advisory job locks, concurrent row updates, double invoice issuance) is meaningless on SQLite's single writer. | Set `TEST_POSTGRES_URL` to a **disposable** database (e.g. `postgresql+psycopg2://user:pass@127.0.0.1:5432/salon_test`) and re-run. Note the tests `TRUNCATE ... CASCADE` tables in that database (`:166-171`), so it must never point at real data. |
| Migration chain replay on PostgreSQL (`test_postgres_migration_chain.py`) | **Needs Data** | Module skips without `TEST_POSTGRES_URL` (`backend/tests/test_postgres_migration_chain.py:48-80`). It replays the entire Alembic history (`HEAD = custtrgm20261`, `:35`) into the target database and then checks schema/model parity, head version, idempotence, legacy `barbers` FKs, trigram indexes and boolean defaults. | Same disposable database. This test is destructive to its target (full `alembic upgrade`), so a dedicated database (e.g. `salon_migration_test`) is required. |
| SQLite → PostgreSQL copy logic (`test_sqlite_to_postgres_copy.py`) | **Verified (dialect-agnostic half)** | 9/9 passed: ordering (parents before children, users/employees cycle), batching, deferred-column back-fill, row-count mismatch reporting, CLI guards. It runs source and target on SQLite on purpose (`:1-17`). | The PostgreSQL half of the move (real target connection) still needs a live PG and is out of this file's scope. |
| FK behaviour when deleting a user | **Needs Data** (runtime) — code answer below is Verified | See next section. | Execute the `DELETE /users/{id}` path against PostgreSQL once a test DB exists, to confirm the `IntegrityError` → deactivate fallback actually triggers with the migrated schema. |

## FK on user delete (code evidence, no deletion executed)

- 57 foreign-key columns in `backend/app/models` reference `users.id`; only **one** declares `ondelete`: `backend/app/models/appointment_tip.py:46` (`recorded_by_user_id ... ondelete="SET NULL"`). The other 56 have no `ondelete`, i.e. PostgreSQL defaults to `NO ACTION` (e.g. `activity_log.py:31`, `invoice.py:102`, `pos_shift.py:53`, `user_session.py:18`, `saved_view.py:21`, `preference.py:12`, `approval_event.py:32`).
- The migrations agree with the models: the only `users.id` FK with `ondelete` is `alembic/versions/apptips20261_appointment_tips.py:46`; everything else is a plain `ForeignKey("users.id")` (e.g. `apprev20261_approval_events.py:43`, `a9b8c7d6e5f4_saved_views.py:36`, `d3e4f5a6b7c8_auth_sessions.py:39`).
- Actual user deletion is **not outright forbidden**, but it is guarded and degrades to deactivation: `backend/app/api/v1/endpoints/users_roles.py:318-348`. It refuses deleting your own account (`:320-321`), refuses a higher role (`:325-326`), refuses deleting the last active owner (`:327`), clears `employee.user_id` (`:329-330`), then tries `db.delete(user)` (`:334`). On `IntegrityError` from the FK references it rolls back and sets `is_active = False` instead (`:337-348`).
- The other "staff delete" path is a soft archive of the employee row, not a user delete: `backend/app/api/v1/endpoints/admin.py:31-51`.
- Consequence: in PostgreSQL a user referenced by any of the 56 plain FKs cannot be hard-deleted; the endpoint returns 200 with `{"deactivated": true}`. The audit note in `AUDIT_V3.1/PAGE_AUDITS/approvals.md:142` (actor FK without `ON DELETE`) matches this finding.

## Bottom line

- The only runnable checks today (the SQLite copy tests) pass.
- The three PostgreSQL-only properties remain **unverified at runtime** solely because no `TEST_POSTGRES_URL` is configured. The local PG 18 service on port 5432 could host them, but credentials are not available in the environment (and `.env` was not consulted per the task rules), so no test database was touched.
- To close them: provide a disposable PostgreSQL test database and set `TEST_POSTGRES_URL`, then run the two PG test files.

# PostgreSQL-gated tests: why they skip and how to run them

This file documents the 32 environment-gated tests in `backend/tests`. They are
**skips, not failures**.

> **Update 2026-12-21:** all **26 PostgreSQL-gated tests were executed** on a
> throwaway PostgreSQL 18 cluster created from the on-disk binaries (port 55433,
> temp dir outside the repo) and **all 26 passed**:
> `test_postgres_concurrency.py` 10/10, `test_postgres_migration_chain.py` 11/11,
> `test_index_usage_at_scale.py` 5/5. The cluster was stopped and its data
> directory removed afterwards. The other 6 skips are SQLite-copy tests and
> remain skipped (the production-shaped copy is absent). Details are in §4 and
> in `AUDIT_V3.1_BARBER/IMPLEMENTATION_BATCHES.md` (batch 8). Two seed-script
> drifts had to be fixed to run the scale suite — see §4.3.

## 1. Why 32 tests skip

The "32 skips" are **two different gates**, not one. Only 26 of them are actually
gated on `TEST_POSTGRES_URL`; the other 6 are SQLite tests gated on the presence
of a production-shaped database copy. Treating all 32 as PostgreSQL tests is the
most common misunderstanding here.

> Note: `backend/conftest.py:16-33` overwrites `DATABASE_URL` with a per-process
> SQLite path at import time. Set `TEST_POSTGRES_URL` in the **shell that launches
> pytest**; a `.env` value will not reach these tests.

| Test file | Skipped | Exact skip condition | File:line | Gate | What removes the skip |
|---|---|---|---|---|---|
| `test_index_usage_at_scale.py` | 5 | `pytestmark = pytest.mark.skipif(not _database_url() or not _database_url().startswith("postgres"), ...)`; `_database_url()` reads `TEST_POSTGRES_URL` | `:37-44`, helper `:33-34` | `TEST_POSTGRES_URL` (must start with `postgres`) | Set `TEST_POSTGRES_URL` **and** seed the target DB with `scripts/seed_million_rows.py --confirm`; the suite asserts the planner saw >100,000 rows (`test_the_measurement_itself_ran_against_a_large_table`, `:71-92`). |
| `test_postgres_concurrency.py` | 10 | `pytestmark = pytest.mark.skipif(not (os.environ.get("TEST_POSTGRES_URL") or "").startswith("postgres"), ...)` | `:38-44` | `TEST_POSTGRES_URL` (must start with `postgres`) | Set `TEST_POSTGRES_URL` to a **migrated** disposable DB. The fixtures `TRUNCATE ... RESTART IDENTITY CASCADE` and insert rows (`:166-198`), so the DB must already have the schema from `alembic upgrade head`. |
| `test_postgres_migration_chain.py` | 11 (8 test functions; `test_no_legacy_barber_constraint_survives` is parametrized over 4 tables at `:197-198`) | `pytestmark = pytest.mark.skipif(not _database_url() or not _is_postgres(_database_url() or ""), ...)`; `_database_url()` at `:55-56`, `_is_postgres()` = `startswith("postgres")` at `:59-60` | `:79-87` | `TEST_POSTGRES_URL` (must start with `postgres`) | Set `TEST_POSTGRES_URL` to an **empty, disposable** DB. The `replayed` fixture runs `python -m alembic upgrade HEAD` itself (`:90-106`), so a pre-migration is optional here. Needs the `pg_trgm` extension to be installable (`:244-259`). |
| `test_migration_legacy_barber_fk.py` | 5 | **Not** a `TEST_POSTGRES_URL` gate. The `legacy_db` fixture skips when the production copy is absent (`raise pytest.skip("production-shaped copy is not available here")`) and also when the copy no longer carries the legacy FK | `:105-126` (skip at `:113` and `:119`); path at `:24` | Existence of `<repo>/SalonPro_External/data/salon_pro.db` with the legacy `barbers` FK | Provide that SQLite copy with the legacy FK intact. PostgreSQL has no effect on these tests — they are SQLite/Alembic tests using `PRAGMA foreign_keys=ON`. |
| `test_migration_first_login.py` | 1 of its 4 tests (`test_it_applies_cleanly_to_a_production_shaped_copy`) | `@pytest.mark.skipif(not PRODUCTION_COPY.exists(), reason="production-shaped copy is not available here")` | `:282-285`; path at `:21` | Existence of `<repo>/SalonPro_External/data/salon_pro.db` | Provide that copy. The other 3 tests in this file build a schema with `Base.metadata.create_all` and run unconditionally. |

Total: `5 + 10 + 11 + 5 + 1 = 32`.

## 2. Running the 26 PostgreSQL-gated tests

1. **Use a disposable database.** The concurrency file `TRUNCATE`s tables
   (`test_postgres_concurrency.py:166-171`), the migration file replays the full
   Alembic chain, and the index file seeds about a million rows
   (`scripts/seed_million_rows.py:172-180`). Never point `TEST_POSTGRES_URL` at
   real data.
2. **Set the URL in the shell that runs pytest:**
   ```powershell
   $env:TEST_POSTGRES_URL = "postgresql+psycopg2://user:pass@127.0.0.1:5432/salon_test"
   ```
   A plain `postgresql://postgres@127.0.0.1:55432/salon_test` also works: every
   gate only checks `startswith("postgres")`.
3. **Create an empty database** named in that URL.
4. **Migrate it**, with `DATABASE_URL` pointed at the same database (Alembic
   resolves process env > `settings` > `alembic.ini`):
   ```powershell
   cd backend
   $env:DATABASE_URL = $env:TEST_POSTGRES_URL
   .venv\Scripts\python.exe -m alembic upgrade head
   ```
5. **Seed for the index test only** (after migration; it truncates the tables it
   touches):
   ```powershell
   .venv\Scripts\python.exe scripts/seed_million_rows.py --confirm
   ```
6. **Run the suite:**
   ```powershell
   .venv\Scripts\python.exe -m pytest `
     tests/test_postgres_concurrency.py `
     tests/test_postgres_migration_chain.py `
     tests/test_index_usage_at_scale.py -q -rs
   ```
   Order matters only for the concurrency file: it assumes the migrated schema
   exists, so migrate first (step 4). The migration-chain fixture migrates its
   target itself and verifies idempotence by running `upgrade` a second time
   (`test_postgres_migration_chain.py:156-194`).

To unskip the other 6 tests, no PostgreSQL is involved: place a production-shaped
`salon_pro.db` at `SalonPro_External/data/salon_pro.db` (or point the two
`PRODUCTION_COPY` constants at an existing copy) and ensure it still carries the
legacy `barbers` foreign key on `appointments`.

### Optional: a disposable cluster without installing software

PostgreSQL 18 binaries already exist on this machine at
`C:\Program Files\PostgreSQL\18\bin` (`initdb.exe`, `pg_ctl.exe`, `psql.exe`,
`createdb.exe`) — they are merely not on `PATH`. A throwaway cluster on a
non-default port can therefore be created without installing anything, e.g.:

```powershell
$base = "C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-audit"
New-Item -ItemType Directory -Path $base | Out-Null
& "C:\Program Files\PostgreSQL\18\bin\initdb.exe" -D "$base\data" -U postgres -A trust -E UTF8 --no-locale
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "$base\data" -o "-p 55432" -l "$base\server.log" -w start
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres salon_test
# ... set TEST_POSTGRES_URL, run steps 4-6 above ...
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "$base\data" stop -m fast
```

This path starts and stops a server process. It was **exercised on 2026-12-21**
(port 55433, three fresh databases: `salon_conc`, `salon_chain`, `salon_scale`)
and all 26 tests passed; see §4.

## 3. What each group verifies

- **Index usage at scale (5)** — `test_index_usage_at_scale.py` runs
  `scripts/measure_index_usage.py` as a subprocess and inspects query plans on a
  >100k-row database: no probed query falls back to a sequential scan, no probe
  errors, at least 10 probes use the index they were named for, no index is
  reported `SUPERSEDED`, and `ix_appointments_time` is reported honestly as
  `SEQ OK`. Its first test guards that the measurement really ran against a large
  table rather than a few hundred rows.
- **Concurrency (10)** — `test_postgres_concurrency.py` checks properties SQLite
  cannot express because it has a single writer: the unique constraint on
  `(source_type, source_id, product_id)` makes a duplicated delivery a no-op;
  concurrent settings saves both commit and the `version` column advances twice;
  `pg_try_advisory_lock` lets exactly one scheduler replica win and can be taken
  again after release; eight concurrent `SET col = col + 1` appends lose no
  update; a unique index stops two invoices being issued for one appointment and
  stops a duplicate invoice number; and an app session pins `TimeZone=UTC`.
- **Migration chain (11)** — `test_postgres_migration_chain.py` replays every
  Alembic revision on PostgreSQL (head is derived from `ScriptDirectory` at
  `:40-42`, not hard-coded), then checks that the resulting tables match
  `Base.metadata`, that `alembic_version` is at head, that replaying twice adds
  no indexes, that no legacy `REFERENCES barbers` FK survives on four tables
  while `REFERENCES employees` does, that `pg_trgm` and its GIN indexes exist and
  are actually chosen by the planner on 100k seeded rows, and that no boolean
  column has an integer (`0`/`1`) default.
- **Legacy barber FK (5)** — `test_migration_legacy_barber_fk.py` works on a copy
  stamped at `d5e8f1a3b7c9`: writes are blocked before the fix, upgrading to
  `e7a2c4d6b8f1` removes only the vestigial `barbers` FK (keeping `employees`),
  writes then succeed, no columns or rows change, and downgrade restores the
  defect so an upgrade can run again.
- **First-login migration (1)** — `test_migration_first_login.py` applies
  `d5e8f1a3b7c9` to a production-shaped copy: `users.first_login_at` is added,
  existing users are left `NULL` rather than given a fabricated login time, user
  count and foreign-key state are unchanged, `integrity_check` passes, and the
  migration downgrades and re-upgrades cleanly.

## 4. Actual run on this machine (2026-12-21)

### 4.1 Result

A throwaway PostgreSQL 18.3 cluster was created with the on-disk binaries
(`C:\Program Files\PostgreSQL\18\bin`), `auth=trust`, `127.0.0.1:55433`, data
dir under `%TEMP%\opencode` (outside the repo). Three fresh databases were made,
each migrated with `alembic upgrade head` (except `salon_chain`, which the test
fixture migrates itself):

| File | Database | Result |
|---|---|---|
| `tests/test_postgres_concurrency.py` | `salon_conc` (migrated) | **10 passed** in 9.7s |
| `tests/test_postgres_migration_chain.py` | `salon_chain` (empty) | **11 passed** in 58.4s |
| `tests/test_index_usage_at_scale.py` | `salon_scale` (migrated + seeded 1,002,590 rows) | **5 passed** in 16.0s |

Total **26 passed, 0 failed, 0 skipped**. The cluster was stopped with
`pg_ctl stop -m fast` and the temp data directory deleted; ports 55432/55433
have no listeners afterwards.

### 4.2 Remaining 6 skips

Still skipped, unchanged: `test_migration_legacy_barber_fk.py` (5) and
`test_migration_first_login.py::test_it_applies_cleanly_to_a_production_shaped_copy`
(1) need `<repo>/SalonPro_External/data/salon_pro.db`, which does not exist in
this workspace. They are not PostgreSQL tests.

### 4.3 Seed-script fixes required to run the scale suite

`scripts/seed_million_rows.py` had drifted from the current schema and failed
twice before it could produce the dataset:

1. `appointments.status` used `'scheduled'`, which is no longer in
   `ck_appointments_status`. Changed to the canonical `'confirmed'`.
2. `appointments.appointment_time` was `now() - (g % 480) minutes`, which
   repeated every `lcm(50, 730, 480) = 175,200` rows and tripped
   `uq_appointments_barber_slot`. Changed to a formula unique per
   `(barber_id, appointment_date)`: `time '09:00' + (((g / 50) % 480) * interval '1 minute')`.

With those two lines fixed the seed inserted 1,002,590 rows in 204s and the
index-usage probes ran against the seeded size.

### 4.4 Environment notes (unchanged)

- Port 5432 is a live PostgreSQL server but requires password auth with no
  credentials available; it was not touched.
- No `docker`, `psql`, etc. on `PATH`; nothing was installed. The PG 18
  binaries on disk were invoked by absolute path.
- Older, dated results live in `AUDIT_V3.1/AGENT_REPORTS/` (e.g.
  `postgres-runtime-verification.md`, `postgres-temp-cluster-verification.md`).
  Those are historical; this document records the fresh 2026-12-21 run.

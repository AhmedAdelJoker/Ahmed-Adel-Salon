# CustTrgmN Postgres Verification

Revision audited: `custtrgmn20261_second_phone_norm_trigram.py` (adds GIN trigram index
`ix_customers_second_phone_norm_trgm` on `customers.second_phone_norm`).

Result: **PASS** — migration chain replays cleanly on PostgreSQL 18.3, and the index
drops on downgrade and returns on upgrade.

## Environment

- PostgreSQL binaries: `C:\Program Files\PostgreSQL\18\bin` (PostgreSQL 18.3, Windows x64)
- Isolated temporary cluster: `C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-inv14`, port 55432
- Temp database: `salon_audit_test`
- The real PostgreSQL service on 5432, the project `.env`, and every project database
  were never touched. No project file was modified.

## Commands

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\18\bin'
$root  = 'C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-inv14'
& "$pgBin\initdb.exe" -D "$root\data" -U postgres -A trust -E UTF8 --no-locale
& "$pgBin\pg_ctl.exe" -D "$root\data" -o "-p 55432" -l "$root\server.log" start
& "$pgBin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres salon_audit_test

# backend/
$env:TEST_POSTGRES_URL = "postgresql://postgres@127.0.0.1:55432/salon_audit_test"
.venv\Scripts\python.exe -m pytest tests/test_postgres_migration_chain.py -q --no-header -p no:cacheprovider

# downgrade/upgrade round-trip on the same database (at head after the suite)
$env:DATABASE_URL = "postgresql://postgres@127.0.0.1:55432/salon_audit_test"
.venv\Scripts\python.exe -m alembic downgrade -1
.venv\Scripts\python.exe -m alembic upgrade head
```

## Test results

`tests/test_postgres_migration_chain.py`: **11 passed**, 15 warnings (deprecation /
SAWarning only), 38.87s. The full history replays to head on real PostgreSQL, the
result matches the models, the version lands at head, re-running head is idempotent,
no legacy `barbers` FK survives, the trigram extension and indexes exist, and the
trigram probe queries use bitmap index scans.

## Downgrade / upgrade round-trip

Database was at head (`custtrgmn20261`) after the suite. `DATABASE_URL` was set in the
process environment only (`.env` was never opened; `alembic/env.py` gives process env
top precedence).

| Step | Index `ix_customers_second_phone_norm_trgm` | `alembic current` |
|---|---|---|
| Before | present | `custtrgmn20261 (head)` |
| After `alembic downgrade -1` | **absent** (`pg_indexes` returned no row) | `apponly20261` |
| After `alembic upgrade head` | **present**, exactly one copy | `custtrgmn20261 (head)` |

Recreated index definition:

```
CREATE INDEX ix_customers_second_phone_norm_trgm ON public.customers USING gin (second_phone_norm gin_trgm_ops)
```

`pg_trgm` remained installed after the downgrade, as the migration's comment intends
(`custtrgm20261`'s indexes still need it).

## Supplementary planner check

The suite seeds 100k customers but probes only the raw `second_phone` column, not the
new `second_phone_norm` index. After backfilling `second_phone_norm` and `ANALYZE`:

```
EXPLAIN SELECT customer_id FROM customers WHERE second_phone_norm ILIKE '%011100099999%';

Bitmap Heap Scan on customers
  Recheck Cond: ((second_phone_norm)::text ~~* '%011100099999%'::text)
  ->  Bitmap Index Scan on ix_customers_second_phone_norm_trgm
        Index Cond: ((second_phone_norm)::text ~~* '%011100099999%'::text)
```

The new index is actually used for the searched pattern.

## Findings

- None blocking. Minor observation: the trigram probe test in
  `test_postgres_migration_chain.py` does not include `second_phone_norm` (it probes
  the five raw columns). The index is verified here manually; adding the normalized
  column to the probe would guard it automatically.

## Cleanup

The temporary cluster was stopped (`pg_ctl -D <root>\data stop -m fast`) and
`C:\Users\Ahmed\AppData\Local\Temp\opencode\pg-inv14` was deleted recursively after
this run. Port 55432 is free again.

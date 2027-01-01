# SalonPro — Salon Management Pro ERP

An Arabic-first ERP for a barbershop/salon, plus a separate public booking
site. It covers the daily operation end to end: point of sale, appointments
and walk-ins, invoices, customers and loyalty, inventory and product bundles,
staff, payroll, cashbox and settlement, expenses, financial reports, settings
and audit logs.

The UI is Arabic by default (`<html lang="ar" dir="rtl">`, default locale
`ar`), with English second — 12 translation namespaces in both languages
(`frontend/src/i18n/locales/{ar,en}`). Roles (`backend/app/core/roles.py`):
`owner`, `admin`, `manager`, `cashier`, `barber`, `accountant` — each has its
own dashboard and its own slice of the permission matrix
(`backend/app/core/rbac.py`). `public-site/` is a **separate** Vite + React
application (landing page, public booking, schedule, entity pages, offline
page): deployed on its own, it talks to the same API and is not part of the
ERP bundle.

## Stack

| Part | Stack |
|---|---|
| `backend/` | Python · FastAPI 0.141 · SQLAlchemy 2.0 · Pydantic 2 · Alembic (164 revisions) · Uvicorn · APScheduler · SlowAPI · Argon2id · pytest |
| `frontend/` | React 18 · TypeScript · Vite 8 · Tailwind 4 · TanStack Query · React Router 7 · i18next 27 · Electron 44 (desktop shell) |
| `public-site/` | React 18 · Vite 8 · Tailwind 4 (marketing + public booking) |

SQLite by default, PostgreSQL supported (`psycopg2` is pinned in
`backend/requirements.txt`). Redis is optional — with `REDIS_URL` empty, rate
limits and account lockout fall back to per-process memory.

## Project layout

```
backend/          FastAPI + SQLAlchemy app, Alembic migrations, pytest suite
frontend/          ERP UI (React/Vite/Tailwind) + Electron desktop shell
public-site/       public marketing + booking site (separate app)
docs/              deployment, security and Postgres runbooks; reports/ holds
                   the delivery-readiness audit (Arabic)
tools/release/     desktop release build + package assertions
scripts/           scan_secrets.py, rotate_secret_key.py
AUDIT_V3.1*/       audit corpus (batches, agent reports, page audits)
PAGE_AUDITS/       per-page audits
run.ps1 / stop.ps1 start and stop backend :8000 + frontend :5173
```

## Quick start

```powershell
.\run.ps1
```

Starts the backend on `127.0.0.1:8000` and the Vite dev server on
`localhost:5173`, waits for each to answer before opening the browser, and
keeps both alive until Ctrl+C. Switches: `-Install` (install dependencies
first), `-Seed` (seed the demo dataset), `-Fresh` (**destructive** — drops the
SQLite file), `-BackendOnly`, `-FrontendOnly`, `-NoBrowser`.

Manually:

```bash
python -m venv backend/.venv
source backend/.venv/bin/activate      # Windows: backend\.venv\Scripts\activate
pip install -r backend/requirements.txt
cd backend && alembic upgrade head    # alembic.ini is relative to backend/

cd frontend && npm ci && npm run dev        # http://localhost:5173
cd public-site && npm ci && npm run dev     # http://localhost:3000
```

Copy `backend/.env.example` to `backend/.env` first. Two placeholders
(`SECRET_KEY`, `FIRST_SUPERUSER_PASSWORD`) are rejected at startup by design:
the example file must not be able to boot a server that signs real tokens.
Generate a key with `python -c "import secrets; print(secrets.token_hex(32))"`.
For production, copy `backend/.env.production.example` instead — it sets
`ENVIRONMENT=production` and `SEED_DEMO_DATA=false`, and production hides
`/docs`, `/redoc` and `/openapi.json`.

## Environment

`backend/.env.example` is the authoritative catalogue: every variable the
application reads, with its type, default and purpose (77 variables — 48
through `Settings`, the rest read directly with `os.getenv`). The ones you
must decide on for a first run:

| Variable | Default | Notes |
|---|---|---|
| `ENVIRONMENT` | `development` | `production` disables the interactive docs and `/openapi.json` |
| `SEED_DEMO_DATA` | `false` | must be `false` in production |
| `DATABASE_URL` | `sqlite:///./salon_pro.db` | a relative SQLite URL resolves against the external data dir |
| `SECRET_KEY` | *(required, ≥ 32 chars)* | signs JWTs, encrypts TOTP seeds |
| `FIRST_SUPERUSER` / `FIRST_SUPERUSER_PASSWORD` | `admin` / *(required, ≥ 8 chars)* | the superuser created on first boot |
| `SALON_TIMEZONE` | `Africa/Cairo` | the zone the salon operates in; hours, shifts and attendance use it |
| `TOTP_REQUIRED_ROLES` / `TOTP_ENFORCEMENT_ENABLED` | `["owner","admin","manager"]` / `true` | who must present a second factor, and the master switch |
| `LOGIN_RATE_LIMIT_MAX_ATTEMPTS` / `ACCOUNT_LOCKOUT_THRESHOLD` | `5` / `5` | failed sign-ins per window, and before lockout |
| `BACKEND_CORS_ORIGINS` / `ALLOWED_HOSTS` | `http://localhost:5173,http://localhost:3000` / `localhost,127.0.0.1` | allowed origins, allowed hosts |
| `TRUSTED_PROXY_IPS` / `REDIS_URL` | *(empty)* / *(empty)* | both empty are the safe defaults: trusting a forwarding header trusts the sender, and without Redis each worker enforces its own quota |
| `SALON_DATA_DIR` / `SALON_EXTERNAL_DIR` / `EXTERNAL_DATA_DIR` | *(unset)* | override the external data directory (below) |

Frontend build-time variables live in `frontend/.env.example`: `VITE_API_URL`,
`VITE_WS_URL`, `VITE_WS_PORT`, `VITE_WS_NOTIFICATIONS_PATH`.

## Where runtime data lives

`backend/app/core/paths.py` decides, and its order is the reference:

1. `SALON_DATA_DIR`, then `SALON_EXTERNAL_DIR`, then `EXTERNAL_DATA_DIR` —
   the first one set wins.
2. Packaged (frozen) build: `SalonProData/` next to the executable.
3. Development: `SalonPro_External/` next to the project directory (the legacy
   `SalonPro_External_Data/` name is still honoured).
4. Fallback: `Documents/SalonProData`, and last resort `SalonProData/` in the
   current working directory.

Inside it: `data/` holds `salon_pro.db`, `uploads/`, `generated_invoices/` and
`generated_receipts/`; `backups/` and `logs/` sit beside `data/`. Nothing
runtime lives in the repository — **back up = copy that directory**, before
any `alembic upgrade`.

## Checks to run before shipping

```bash
# frontend (from frontend/)
npm run lint          # eslint src
npm run typecheck     # tsc --noEmit
npm run test:run      # vitest run
npm run lint:a11y     # accessibility lint
npm run test:a11y -- --run

# backend (from backend/)
pytest -v
alembic check         # model-vs-migration drift gate

# secret scan and desktop package assertions (from the repo root)
python scripts/scan_secrets.py
pwsh -File tools/release/assert-package.ps1
```

## Requirements

- **Node.js ≥ 20** — declared in `frontend/package.json` (`engines.node`).
  Vite 8 needs `^20.19.0 || >=22.12.0`; the desktop release workflow pins 22.
- **Python 3.12** for CI and the test suite; **Python 3.14** for the desktop
  build. The two differ on purpose: the desktop app ships a frozen backend, so
  the build interpreter must be the shipping interpreter.
  `rapidocr-onnxruntime` 1.4.x has no 3.14 wheel, so CI on 3.12 froze a
  different wheel set than production runs. 3.14 is also the only interpreter
  that exercises the Windows-only `Africa/Cairo` timezone path (`tzdata` is
  pinned because Windows has no system tzdata). See `tools/release/README.md`
  and `backend/requirements-build.txt`.

## Further reading

- **[README_RUN_PROJECT.md](README_RUN_PROJECT.md)** — the Arabic setup guide.
- **[docs/deployment/production.md](docs/deployment/production.md)** — production
  runbook. **[docs/POSTGRES_MIGRATION_RUNBOOK.md](docs/POSTGRES_MIGRATION_RUNBOOK.md)**
  — PostgreSQL. **[docs/security/](docs/security/)** — secret rotation, PII
  retention, payroll signing keys.
- **[docs/audit-index.md](docs/audit-index.md)** — index of the audit corpus.

# Desktop release build (Windows)

One command builds the desktop package: **UI + frozen backend + assertions** —
the old flow packaged neither, so the app opened a blank window and started no
backend.

## Prerequisites

- **Node.js >= 20** (`engines`; CI pins 22 — Vite 8 needs `^20.19.0 || >=22.12.0`).
  Run `npm ci` in `frontend/` first.
- **Python 3.14** — the shipping interpreter (`backend\.venv` is 3.14.3;
  `C:\Python314\python.exe` is the fallback). Install the build deps once, with
  the interpreter that will freeze the app:
  `backend\.venv\Scripts\python.exe -m pip install -r backend\requirements-build.txt`
  (pins `pyinstaller==6.22.3`).
- 3.14 is not optional: `rapidocr-onnxruntime` 1.4.x has no 3.14 wheel, so CI on
  3.12 froze a different wheel set than production. It is also the only
  interpreter that exercises the Windows-only `Africa/Cairo` timezone path
  (`tzdata` is pinned because Windows has no system tzdata).

## Commands

```powershell
# Everything: frontend build -> backend build -> package -> assertions -> summary
powershell -NoProfile -ExecutionPolicy Bypass -File tools\release\build-release.ps1

# Same via npm (from frontend/)
npm run release:win      # full build
npm run release:build    # UI + backend only (no packaging)
npm run release:pack     # package what is already built + assertions
npm run release:assert   # assertions against an existing package
```

`tools/release/assert-package.ps1` also runs standalone in CI as its own step.

## Resulting package layout

`frontend/dist-electron/win-unpacked/` — `resources/app/` holds the UI
(`dist/index.html`) plus `electron-main.cjs` and
`electron-first-run-secrets.cjs` (which provisions `SECRET_KEY` /
`FIRST_SUPERUSER_PASSWORD` on first run, since no `.env` is shipped);
`resources/backend/dist/` holds `backend.exe` (frozen FastAPI backend),
`alembic.ini` and `alembic/`.

Runtime data never lives in the package: the app uses an external data dir next
to the executable, `SalonProData/Data` (`salon_pro.db`, `uploads/`,
`generated_invoices/`, `generated_receipts/`), plus `backups/`, `logs/`,
`updates/`.

## What the assertions guarantee

`assert-package.ps1` exits non-zero and names each failed assertion, so a
broken package cannot be published.

| ID | Asserts | Protects against |
| --- | --- | --- |
| A1 | `app/dist/index.html` exists, not empty | frontend build never ran -> blank window |
| A2 | `app/electron-main.cjs` exists | shell missing from the package |
| A3 | `electron-first-run-secrets.cjs` next to `electron-main.cjs` | backend cannot start (no `.env` to read secrets from) |
| A4 | `backend/dist/backend.exe` exists, > 1 MB | no frozen backend -> falls back to `python`, which ENOENTs on a salon PC |
| A5 | `alembic.ini` and `alembic/env.py` next to `backend.exe` | migrations cannot be applied to a fresh database |
| A7 | no `.env` / `.env.*` anywhere in the package | secrets shipped to customers |

The signed update archive contains **both** `resources/app` and
`resources/backend`, so a desktop install can actually update its backend.

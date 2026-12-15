# Production deployment runbook

## Backend

```bash
cd /opt/salon/backend            # adjust to the deploy path
git pull --ff-only
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m alembic upgrade head
bash scripts/provision_payroll_signing.sh   # RSA keys + .env wiring (idempotent)
.venv/bin/python scripts/payroll_signing_keys.py fingerprint
```

- The app also migrates on startup, but run `alembic upgrade head`
  explicitly so a failed migration stops the deploy instead of the boot.
- Signing keys live in `backend/keys/` (gitignored). Generate them **on the
  server** with the script above; never copy a private key over the network.
  Make the encrypted backup right after provisioning and store its
  passphrase in the owner's password manager
  (`docs/security/payroll-signing-keys.md`).
- Record the printed public-key fingerprint in that runbook.
- Restart the service (systemd unit or your process manager) and verify:
  `GET /health` returns 200, then sign in and open `/owner/payroll`.

PostgreSQL readiness tooling already in the repo:
`scripts/audit_postgres_readiness.py`, `scripts/bootstrap_postgres.py`,
`scripts/verify_postgres_schema.py`.

## Frontend

```bash
cd /opt/salon/frontend
npm ci
npm run build
```

Serve `frontend/dist/` with your static host (or Electron-pack it with
`npm run electron:build`). The app calls the API under `/api/v1` —
keep the reverse-proxy rules from your existing setup intact.

## Payroll-specific checks after deploy

1. `/owner/payroll` loads; recalculate + pay smoke test on a test employee.
2. Payslip PDF shows a verification code; `POST /payroll/verify-signature`
   returns `valid: true` for it.
3. Lock the current period, confirm edits are refused, unlock as owner.
4. Archive export builder: generate a CSV, then create a monthly schedule
   and run it once from Report Schedules (`run-now`).
5. Exchange rates endpoint returns `source: live` (or `cache`) with sane
   EGP-per-unit values.

# Payroll signing keys (PKI) — deployment runbook

Payslips are signed over their canonical financial payload
(`app.services.payroll_service.payslip_signature_info`):

- **PKI mode** — when `PAYROLL_SIGNING_PRIVATE_KEY` / `_FILE` is configured,
  signatures are RSA PKCS1v15 + SHA-256 (`rsa:<base64>`), verifiable offline
  by anyone holding the public key. This is the legally meaningful mode.
- **Fallback** — HMAC-SHA256 with `SECRET_KEY` (`hmac:<hex>`), verifiable
  only through this server (`POST /payroll/verify-signature`). Legacy bare
  HMAC hex printed by older builds still verifies.

## Generate (preferably on the server)

```bash
cd backend
python scripts/payroll_signing_keys.py generate
python scripts/payroll_signing_keys.py fingerprint
```

Then point the app at the files (paths are backend-relative):

```ini
PAYROLL_SIGNING_PRIVATE_KEY_FILE=keys/payroll_signing_private.pem
PAYROLL_SIGNING_PUBLIC_KEY_FILE=keys/payroll_signing_public.pem
```

`backend/keys/` is gitignored — keys must be provisioned per deployment,
never committed. Restrict file permissions (`chmod 600` on the private key).

## Backup (do this once, right after generation)

```bash
PAYROLL_KEY_BACKUP_PASSPHRASE=<strong-passphrase> \
  python scripts/payroll_signing_keys.py backup
PAYROLL_KEY_BACKUP_PASSPHRASE=<same> \
  python scripts/payroll_signing_keys.py verify-backup
```

Store the encrypted backup (`keys/payroll_signing_private.enc.pem`) and the
passphrase **separately** (passphrase in the owner's password manager).
Losing the private key means no new signatures under the old identity;
already-issued signatures keep verifying against the public key.

## Current production fingerprint

Record the active public-key SHA-256 fingerprint here after provisioning:

- _pending — run `fingerprint` on the server and paste the result._

## Rotation

1. Generate a new pair (retire the old files to an archive folder).
2. Update the `_FILE` settings; restart the backend.
3. Keep the old public key: verification of old payslips needs it
   (`PAYROLL_SIGNING_PUBLIC_KEY` takes precedence for verify-only setups).
4. Record the new fingerprint above.

#!/usr/bin/env bash
# Provision payroll PKI signing keys on a server (idempotent).
#
# Generates the RSA pair on this machine when absent (the private key never
# travels), restricts permissions, ensures the .env settings point at the
# key files, and prints the public-key fingerprint to record/verify.
# Safe to re-run: existing keys are kept untouched.
set -euo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$BACKEND_DIR"

PY="${PYTHON:-python3}"
KEYS_DIR="$BACKEND_DIR/keys"
mkdir -p "$KEYS_DIR"

if [ -f "$KEYS_DIR/payroll_signing_private.pem" ]; then
  echo "signing keys already present in $KEYS_DIR — keeping them"
else
  "$PY" scripts/payroll_signing_keys.py generate
fi

chmod 600 "$KEYS_DIR/payroll_signing_private.pem" || true
[ -f "$KEYS_DIR/payroll_signing_public.pem" ] && chmod 644 "$KEYS_DIR/payroll_signing_public.pem" || true

"$PY" scripts/payroll_signing_keys.py fingerprint

touch .env
grep -q '^PAYROLL_SIGNING_PRIVATE_KEY_FILE=' .env || echo 'PAYROLL_SIGNING_PRIVATE_KEY_FILE=keys/payroll_signing_private.pem' >> .env
grep -q '^PAYROLL_SIGNING_PUBLIC_KEY_FILE=' .env || echo 'PAYROLL_SIGNING_PUBLIC_KEY_FILE=keys/payroll_signing_public.pem' >> .env

echo "done. Restart the backend to load the signing keys."
echo "Next: create the encrypted backup (see docs/security/payroll-signing-keys.md)."

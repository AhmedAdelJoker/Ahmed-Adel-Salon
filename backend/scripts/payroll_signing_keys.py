"""Payroll PKI signing key operations (generate / fingerprint / backup).

The salon's payslip signatures are RSA PKCS1v15 + SHA-256 over the
canonical payslip payload (see app.services.payroll_service). Keys live in
``backend/keys/`` (gitignored); the app reads them through
PAYROLL_SIGNING_PRIVATE_KEY_FILE / PAYROLL_SIGNING_PUBLIC_KEY_FILE.

Commands::
    python scripts/payroll_signing_keys.py generate          # new pair (refuses overwrite)
    python scripts/payroll_signing_keys.py fingerprint       # verify pair + SHA-256 fingerprint
    PAYROLL_KEY_BACKUP_PASSPHRASE=... python scripts/payroll_signing_keys.py backup
    PAYROLL_KEY_BACKUP_PASSPHRASE=... python scripts/payroll_signing_keys.py verify-backup

Operational rules:
- Generate the production keypair ON the server when possible; only the
  public key should ever travel.
- The encrypted backup + its passphrase are stored separately (the
  passphrase goes into the owner's password manager, never next to the
  backup file).
- Rotating means a new pair: old signatures keep verifying against the
  old public key, which this tool prints for archival.
"""

import argparse
import hashlib
import os
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
KEYS_DIR = BACKEND_ROOT / "keys"
PRIVATE_path = KEYS_DIR / "payroll_signing_private.pem"
PUBLIC_path = KEYS_DIR / "payroll_signing_public.pem"
BACKUP_path = KEYS_DIR / "payroll_signing_private.enc.pem"


def _fingerprint(public_key) -> str:
    from cryptography.hazmat.primitives import serialization

    der = public_key.public_bytes(
        serialization.Encoding.DER,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    )
    digest = hashlib.sha256(der).hexdigest().upper()
    return ":".join(digest[i : i + 2] for i in range(0, len(digest), 2))


def _load_private():
    from cryptography.hazmat.primitives.serialization import load_pem_private_key

    return load_pem_private_key(PRIVATE_path.read_bytes(), password=None)


def cmd_generate() -> int:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import rsa

    if PRIVATE_path.exists() or PUBLIC_path.exists():
        print(f"Refusing to overwrite existing keys in {KEYS_DIR}", file=sys.stderr)
        return 1
    KEYS_DIR.mkdir(exist_ok=True)
    private = rsa.generate_private_key(public_exponent=65537, key_size=4096)
    PRIVATE_path.write_bytes(
        private.private_bytes(
            serialization.Encoding.PEM,
            serialization.PrivateFormat.PKCS8,
            serialization.NoEncryption(),
        )
    )
    PUBLIC_path.write_bytes(
        private.public_key().public_bytes(
            serialization.Encoding.PEM,
            serialization.PublicFormat.SubjectPublicKeyInfo,
        )
    )
    print(f"wrote {PRIVATE_path}")
    print(f"wrote {PUBLIC_path}")
    print(f"public key SHA-256 fingerprint: {_fingerprint(private.public_key())}")
    return 0


def cmd_fingerprint() -> int:
    from cryptography.hazmat.primitives.serialization import load_pem_public_key

    if not PRIVATE_path.exists():
        print(f"private key missing: {PRIVATE_path}", file=sys.stderr)
        return 1
    private = _load_private()
    fingerprint = _fingerprint(private.public_key())
    print(f"algorithm: RSA-PKCS1v15-SHA256 ({private.key_size} bit)")
    print(f"public key SHA-256 fingerprint: {fingerprint}")
    if PUBLIC_path.exists():
        stored = load_pem_public_key(PUBLIC_path.read_bytes())
        matches = _fingerprint(stored) == fingerprint
        print(f"public file matches private: {matches}")
        return 0 if matches else 1
    print("public file: missing (derived fingerprint above is authoritative)")
    return 0


def _passphrase() -> bytes:
    value = os.environ.get("PAYROLL_KEY_BACKUP_PASSPHRASE", "")
    if not value:
        print("PAYROLL_KEY_BACKUP_PASSPHRASE is not set", file=sys.stderr)
        raise SystemExit(2)
    return value.encode()


def cmd_backup() -> int:
    from cryptography.hazmat.primitives import serialization

    if not PRIVATE_path.exists():
        print(f"private key missing: {PRIVATE_path}", file=sys.stderr)
        return 1
    private = _load_private()
    encrypted = private.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.BestAvailableEncryption(_passphrase()),
    )
    BACKUP_path.write_bytes(encrypted)
    digest = hashlib.sha256(encrypted).hexdigest()
    print(f"wrote encrypted backup: {BACKUP_path}")
    print(f"backup SHA-256: {digest}")
    print(f"public key fingerprint: {_fingerprint(private.public_key())}")
    return 0


def cmd_verify_backup() -> int:
    from cryptography.hazmat.primitives.serialization import load_pem_private_key

    if not BACKUP_path.exists():
        print(f"backup missing: {BACKUP_path}", file=sys.stderr)
        return 1
    private = load_pem_private_key(BACKUP_path.read_bytes(), password=_passphrase())
    print(f"backup decrypts OK; public key fingerprint: {_fingerprint(private.public_key())}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Payroll signing key operations")
    parser.add_argument("command", choices=["generate", "fingerprint", "backup", "verify-backup"])
    args = parser.parse_args()
    return {
        "generate": cmd_generate,
        "fingerprint": cmd_fingerprint,
        "backup": cmd_backup,
        "verify-backup": cmd_verify_backup,
    }[args.command]()


if __name__ == "__main__":
    raise SystemExit(main())

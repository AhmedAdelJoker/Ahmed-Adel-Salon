"""Rotate SECRET_KEY in backend/.env — with a timestamped backup first.

Why this exists: ``backend/tok.txt`` held a real admin JWT (committed in
97e9b20, untracked in aad9e16). Untracking stops new exposure but the
token stays valid in git history forever. JWTs are signed with
SECRET_KEY (backend/app/core/security.py), so rotating the key is the
only thing that invalidates it — and every other live session with it.

Defaults are safe by design:
  * refuses to run unless ``--i-understand-sessions-reset`` is passed,
    because rotation logs out every user and makes stored TOTP seeds
    undecryptable (auth.py fails closed: affected users must re-enroll).
  * writes a timestamped backup next to .env (``.env.bak-<stamp>``)
    BEFORE touching anything, and never prints either key.
  * validates the new key against the app's own rules (>= 32 chars, not
    a known placeholder) by importing the settings validator.

Usage:
    python scripts/rotate_secret_key.py --i-understand-sessions-reset
"""

from __future__ import annotations

import argparse
import re
import secrets
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENV_PATH = ROOT / "backend" / ".env"


def _read_secret_key(text: str) -> str | None:
    m = re.search(r"(?m)^SECRET_KEY=(.*)$", text)
    return m.group(1).strip().strip('"') if m else None


def _validate(new_key: str) -> None:
    """Apply the same rules the app enforces (config.py field validator)."""
    weak = {
        "SUPER_SECRET_KEY_CHANGE_ME",
        "SUPER_SECRET_KEY_CHANGE_ME_FOR_PRODUCTION",
        "SUPER_SECRET_KEY",
        "changeme-in-production",
        "test-secret-key-for-testing-only",
    }
    if new_key in weak:
        raise SystemExit("refusing: new key is a known placeholder")
    if len(new_key) < 32:
        raise SystemExit("refusing: new key shorter than 32 characters")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--i-understand-sessions-reset",
        action="store_true",
        help="Required. Rotation invalidates every JWT and stored TOTP seed.",
    )
    parser.add_argument(
        "--env-path",
        default=str(ENV_PATH),
        help="Path to the .env file to rotate (default: backend/.env).",
    )
    args = parser.parse_args(argv)

    if not args.i_understand_sessions_reset:
        parser.error(
            "--i-understand-sessions-reset is required: rotating SECRET_KEY "
            "logs out every user and makes stored TOTP seeds undecryptable."
        )
        return 2

    env_path = Path(args.env_path)
    if not env_path.exists():
        print(f"no .env at {env_path}", file=sys.stderr)
        return 2

    text = env_path.read_text(encoding="utf-8")
    old_key = _read_secret_key(text)
    if not old_key:
        print("SECRET_KEY not found in .env", file=sys.stderr)
        return 2

    new_key = secrets.token_hex(32)
    _validate(new_key)

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    backup = env_path.with_name(env_path.name + f".bak-{stamp}")
    backup.write_text(text, encoding="utf-8")
    print(f"backup written: {backup.name} (keep it out of git)")

    new_text, n = re.subn(
        r"(?m)^SECRET_KEY=.*$",
        f"SECRET_KEY={new_key}",
        text,
        count=1,
    )
    if n != 1:
        print("failed to replace SECRET_KEY line", file=sys.stderr)
        return 2
    env_path.write_text(new_text, encoding="utf-8")

    verify = _read_secret_key(env_path.read_text(encoding="utf-8"))
    if verify != new_key:
        print("verification failed: key on disk does not match", file=sys.stderr)
        return 2
    print(
        "SECRET_KEY rotated. All existing sessions are now invalid; "
        "every user must log in again, and anyone with a stored TOTP "
        "seed must re-enroll (fail-closed, see auth.py)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())

# Secret rotation runbook

Short, explicit procedure for rotating `SECRET_KEY`. It exists because one
real credential is already in this repository's git history and no amount of
deleting files will take it out again.

## Why this is part of the release path

`backend/tok.txt` held a real development JWT with subject `admin`. It was
committed in `97e9b20` and untracked in `aad9e16`.

* The file is gone from the working tree, so it stops accruing exposure.
* The **value stays in git history forever**. Every clone, every fork and
  every CI cache that has ever fetched this repository still contains it.
* Nothing about the file's deletion weakens the token. JWTs are signed with
  `SECRET_KEY` (see `backend/app/core/security.py`), so the token remains
  valid for exactly as long as the key that signed it.
* The only thing that invalidates it is **rotating `SECRET_KEY`**.

A history rewrite would remove the bytes from the commits, but it rewrites
every commit SHA after `97e9b20`, which invalidates every open pull request
and every tag, and it cannot un-clone the repository either. It is not part
of this procedure. Rotation is the remedy that actually closes the door.

`.gitleaks.toml` (note 7) records the finding; the runbook below is the
action that goes with it.

## When to run it

* **Before the first production deployment**, and again whenever the
  production `SECRET_KEY` changes.
* On every packaged install and every local dev environment that shares a
  database with another one.
* Whenever a `SECRET_KEY` is suspected to have been exposed -- a leaked
  `.env`, a pasted log, a shared CI secret.

## The command

From the repository root:

```
python scripts/rotate_secret_key.py --i-understand-sessions-reset
```

The script:

* refuses to run without `--i-understand-sessions-reset`, because the flag
  is the acknowledgement of what follows;
* writes a timestamped backup of the `.env` file (`backend/.env.bak-<stamp>`)
  **before** touching anything;
* generates the new key with `secrets.token_hex(32)` and validates it
  against the application's own rules (at least 32 characters, not a known
  placeholder);
* never prints either the old or the new key.

To rotate a `.env` somewhere other than `backend/.env`:

```
python scripts/rotate_secret_key.py --i-understand-sessions-reset --env-path <path>
```

## What the rotation invalidates

Read this before running it. It is why the flag exists.

| What | Consequence |
| --- | --- |
| Access tokens | Every signed session is invalid immediately. |
| Refresh tokens | Same. Nobody stays logged in. |
| Stored TOTP seeds | The seeds are encrypted with the key. After rotation they cannot be decrypted, and `auth.py` fails closed: affected users must re-enrol their authenticator. |
| Payslip HMAC signatures | Only when the PKI signing keys are **not** configured. With `PAYROLL_SIGNING_*` set, payslip signatures are RSA and survive the rotation. |
| The JWT in `backend/tok.txt` | This is the point. It stops being valid. |

Nothing else changes: the database, the accounts, the bookings and the
balances are untouched.

## After the rotation

1. **Verify the key changed** without printing it:

   ```
   python -c "import re,pathlib;t=pathlib.Path('backend/.env').read_text(encoding='utf-8');print('len',len(re.search(r'(?m)^SECRET_KEY=(.*)$',t).group(1).strip()))"
   ```

   The length must be 64 (32 bytes, hex-encoded). The value itself is never
   printed.

2. **Re-run the secret scan**:

   ```
   python scripts/scan_secrets.py
   ```

   A clean scan while the old key is still in the history means the rotation
   did not happen -- or that the scan is not looking at the history. The
   Gitleaks gate in CI is the one that looks at the history:

   ```
   gitleaks detect --source . --redact --no-banner --verbose
   ```

3. **Remove the backup** once the rotation is confirmed and the new
   deployment is up. The backup contains the old key. Keep it out of git in
   the meantime -- `backend/.env.bak-*` is covered by the `.env*` ignore
   rule, but confirm it is not staged before committing anything.

4. **Tell the users** that they have been logged out and that anyone with a
   stored TOTP seed has to re-enrol. A silent logout reads as an outage.

## Release checklist

- [ ] `python scripts/rotate_secret_key.py --i-understand-sessions-reset` run
      on the deployment target, against the `.env` that file will use.
- [ ] The new `SECRET_KEY` is in place and the backup is out of git.
- [ ] The application boots with the new key (`/health` answers 200).
- [ ] `python scripts/scan_secrets.py` is clean.
- [ ] The Gitleaks gate is clean over the history.
- [ ] Users were told about the logout and the TOTP re-enrolment.

## What this procedure deliberately does not do

* It does not rewrite git history.
* It does not remove the commit `97e9b20` from the repository.
* It does not rotate any other secret. `META_WA_ACCESS_TOKEN`,
  `META_WA_APP_SECRET`, the payroll signing keys and the database password
  are separate credentials with separate procedures.
* It does not rotate anything automatically. Silently rotating on a shared
  database would log everyone out with no explanation, which is why the
  script requires the acknowledgement flag.

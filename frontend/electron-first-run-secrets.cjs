'use strict';

// First-run secret provisioning and update-version comparison for the
// Electron shell.
//
// WHY THIS FILE EXISTS
// --------------------
// The packaged app ships without a .env: electron-builder's extraResources
// filter excludes "**/.env" and "**/.env.*" (frontend/package.json, build
// block), and frontend/build-portable.ps1 deletes the same files. The
// backend's Settings (backend/app/core/config.py:36 and :96) declares
// SECRET_KEY and FIRST_SUPERUSER_PASSWORD with NO default and validates them
// at import time, so a packaged launch died with a pydantic ValidationError
// before the API ever bound :8000 -- and the shell sat waiting for a port
// that was never going to open. Development hid it: the developer has
// backend/.env locally.
//
// THE POLICY THIS MODULE IMPLEMENTS (one coherent policy)
// -------------------------------------------------------
// * WHERE: a single file inside the EXTERNAL data dir, next to
//   salon_pro.db -- <external>/Data/secrets.json.
//   NOT inside the app bundle: an update replaces the bundle wholesale, and a
//   secret stored there would be regenerated on every update, invalidating
//   every issued token and session.
//   NOT in the repository: the repo copy is gitignored, machine-specific and
//   simply absent on the machine the app is actually installed on.
// * REUSE: if that file exists and holds a usable secret, it is reused
//   verbatim. The secret is NEVER rotated. SECRET_KEY signs every access and
//   refresh token the backend issues, so rotating it logs the whole
//   installation out and forces a re-login nobody asked for.
// * FIRST RUN: if the file is missing (or unusable), a secret is generated
//   once with crypto.randomBytes, written to that file with restrictive
//   permissions, and reused from then on.
// * OWNER PASSWORD: generated the same way and stored alongside the secret,
//   because backend/app/db/seed.py only creates the owner account when it
//   does not exist yet -- a password that changed every launch would lock the
//   owner out of an account that already exists. It is surfaced to the owner
//   exactly once, in a modal dialog on the first launch, and is never written
//   to a log file.
// * OPERATOR OVERRIDE: an operator who wants their own values can drop a
//   secrets.json ({"secretKey": ..., "firstSuperuserPassword": ...}) into
//   <external>/Data before the first launch; it is picked up as-is.
//
// Everything here uses node built-ins only, imports nothing from Electron, and
// performs no filesystem side effect at import time, so the helpers can be
// exercised with a plain `node -e` and unit-tested without a window.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// The store file name, inside the external data dir (next to salon_pro.db).
const SECRET_STORE_FILENAME = 'secrets.json';
const SECRET_STORE_VERSION = 1;

// 32 random bytes rendered as hex -> 64 characters.
const SECRET_KEY_BYTES = 32;
const SECRET_KEY_HEX_LENGTH = SECRET_KEY_BYTES * 2;

// 18 random bytes rendered as base64url -> 24 characters.
const PASSWORD_BYTES = 18;

// The backend rejects these (backend/app/core/config.py:227-252); we reject
// them too so a hand-edited store file cannot smuggle a weak secret past the
// shell only to be refused by the backend.
const WEAK_SECRET_KEYS = new Set([
  'SUPER_SECRET_KEY_CHANGE_ME',
  'SUPER_SECRET_KEY_CHANGE_ME_FOR_PRODUCTION',
  'change_this_secret',
  'SUPER_SECRET_KEY',
]);
const WEAK_PASSWORDS = new Set(['admin123', 'Admin@123', '252525', 'password']);
const MIN_SECRET_KEY_LENGTH = 32;
const MIN_PASSWORD_LENGTH = 8;

// ---------------------------------------------------------------------- //
// Generation
// ---------------------------------------------------------------------- //

// A 64-character hex secret: 256 bits of entropy from the OS CSPRNG.
function generateSecretKey() {
  return crypto.randomBytes(SECRET_KEY_BYTES).toString('hex');
}

// A 24-character base64url password. base64url is JSON-safe and env-var-safe,
// so the value survives the round trip through the store file and the spawn
// environment without escaping.
function generateSuperuserPassword() {
  return crypto.randomBytes(PASSWORD_BYTES).toString('base64url');
}

// ---------------------------------------------------------------------- //
// Validation
// ---------------------------------------------------------------------- //

function isValidSecretKey(value) {
  if (typeof value !== 'string') return false;
  if (value.length < MIN_SECRET_KEY_LENGTH) return false;
  if (WEAK_SECRET_KEYS.has(value)) return false;
  return true;
}

function isValidSuperuserPassword(value) {
  if (typeof value !== 'string') return false;
  if (value.length < MIN_PASSWORD_LENGTH) return false;
  if (WEAK_PASSWORDS.has(value)) return false;
  return true;
}

// ---------------------------------------------------------------------- //
// The store file
// ---------------------------------------------------------------------- //

// <external>/Data/secrets.json -- next to salon_pro.db, outside the bundle.
function secretStorePath(dataDir) {
  return path.join(dataDir, SECRET_STORE_FILENAME);
}

// Returns the parsed store, or null when it is missing, empty or unreadable.
// A corrupt file is not an error here: the caller decides whether to
// regenerate, and the secret is never part of the message.
function readSecretStore(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  } catch {
    return null;
  }
}

// Writes the store with owner-only permissions where the platform has them
// (POSIX 0600). On Windows the mode is advisory only; the file still lives in
// the user's own profile directory.
function writeSecretStore(filePath, store) {
  const payload = {
    version: SECRET_STORE_VERSION,
    secretKey: store.secretKey,
    firstSuperuserPassword: store.firstSuperuserPassword,
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2) + '\n', {
    encoding: 'utf8',
    mode: 0o600,
  });
  // writeFileSync only applies `mode` when it creates the file.
  try { fs.chmodSync(filePath, 0o600); } catch {}
}

// True when the stored values are good enough to boot the backend with.
function isUsableSecretStore(store) {
  return (
    Boolean(store) &&
    isValidSecretKey(store.secretKey) &&
    isValidSuperuserPassword(store.firstSuperuserPassword)
  );
}

// True when this installation still needs a secret generated for it.
function needsProvisioning(store) {
  return !isUsableSecretStore(store);
}

// Loads the stored secret, or generates and persists one on first run.
//
// Returns { secretKey, superuserPassword, created, storePath }.
// `created` is true only for the run that generated the secret, and it is the
// caller's cue to surface the owner password exactly once.
function provisionSecrets({ dataDir }) {
  const storePath = secretStorePath(dataDir);
  const existing = readSecretStore(storePath);
  if (isUsableSecretStore(existing)) {
    return {
      secretKey: existing.secretKey,
      superuserPassword: existing.firstSuperuserPassword,
      created: false,
      storePath,
    };
  }
  const secretKey = generateSecretKey();
  const superuserPassword = generateSuperuserPassword();
  writeSecretStore(storePath, { secretKey, firstSuperuserPassword: superuserPassword });
  return { secretKey, superuserPassword, created: true, storePath };
}

// ---------------------------------------------------------------------- //
// The backend spawn environment
// ---------------------------------------------------------------------- //

// Adds the two settings the packaged backend cannot read from a file to the
// environment it is spawned with. The base environment is copied, never
// mutated, so the packaged branch of the shell keeps every other variable it
// passes today.
function buildBackendEnv(baseEnv, secrets) {
  const env = { ...(baseEnv || {}) };
  const provided = secrets || {};
  env.SECRET_KEY = provided.secretKey;
  // The store file and the operator override call it firstSuperuserPassword;
  // the runtime API that returns it calls it superuserPassword. Accept either
  // spelling so a caller can pass the stored shape straight through.
  env.FIRST_SUPERUSER_PASSWORD =
    provided.firstSuperuserPassword || provided.superuserPassword;
  return env;
}

// ---------------------------------------------------------------------- //
// Version comparison (B9)
// ---------------------------------------------------------------------- //

// major[.minor[.patch]] with an optional prerelease and optional build
// metadata. Anything else is malformed and is rejected rather than guessed.
const VERSION_PATTERN =
  /^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/;

// Parses a version string into its numeric parts. Returns null for anything
// malformed -- including a version whose numbers are not safe integers -- so
// the caller can refuse to compare rather than compare nonsense.
function parseVersion(raw) {
  if (typeof raw !== 'string') return null;
  const match = VERSION_PATTERN.exec(raw.trim());
  if (!match) return null;
  const [, major, minor, patch, prerelease] = match;
  const parts = [Number(major), minor === undefined ? 0 : Number(minor), patch === undefined ? 0 : Number(patch)];
  for (const part of parts) {
    if (!Number.isSafeInteger(part) || part < 0) return null;
  }
  return { major: parts[0], minor: parts[1], patch: parts[2], prerelease: prerelease || null };
}

// Semver prerelease precedence: 1.0.0-alpha < 1.0.0, numeric identifiers
// compare numerically and rank below alphanumeric ones, and a shorter set of
// identifiers ranks below a longer one.
function comparePrerelease(left, right) {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  const leftParts = left.split('.');
  const rightParts = right.split('.');
  const length = Math.max(leftParts.length, rightParts.length);
  for (let i = 0; i < length; i += 1) {
    const a = leftParts[i];
    const b = rightParts[i];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const aNumeric = /^\d+$/.test(a);
    const bNumeric = /^\d+$/.test(b);
    if (aNumeric && bNumeric) {
      const aValue = Number(a);
      const bValue = Number(b);
      if (aValue !== bValue) return aValue < bValue ? -1 : 1;
    } else if (aNumeric) {
      return -1;
    } else if (bNumeric) {
      return 1;
    } else if (a !== b) {
      return a < b ? -1 : 1;
    }
  }
  return 0;
}

// Returns -1 / 0 / 1 for "left is older / equal / newer", or null when
// either side is malformed. Comparing the parsed components is the point:
// as strings, "1.10.0" <= "1.9.0" is true, so a 1.10 release was never
// offered to a 1.9 installation.
function compareVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  if (a.major !== b.major) return a.major < b.major ? -1 : 1;
  if (a.minor !== b.minor) return a.minor < b.minor ? -1 : 1;
  if (a.patch !== b.patch) return a.patch < b.patch ? -1 : 1;
  return comparePrerelease(a.prerelease, b.prerelease);
}

// True only when `latest` is strictly newer than `current`. A malformed
// version on either side is not an update: the safe answer is "no update".
function isNewerVersion(latest, current) {
  const result = compareVersions(latest, current);
  return result !== null && result > 0;
}

module.exports = {
  SECRET_STORE_FILENAME,
  SECRET_STORE_VERSION,
  SECRET_KEY_HEX_LENGTH,
  generateSecretKey,
  generateSuperuserPassword,
  isValidSecretKey,
  isValidSuperuserPassword,
  secretStorePath,
  readSecretStore,
  writeSecretStore,
  isUsableSecretStore,
  needsProvisioning,
  provisionSecrets,
  buildBackendEnv,
  parseVersion,
  compareVersions,
  isNewerVersion,
};

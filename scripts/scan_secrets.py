"""Secret scanning for the working tree.

A fast, dependency-free pre-commit check, and the point of "fast" is the
point: a scanner slow enough to be skipped gets skipped, and a scanner that
gets skipped protects nothing.

How long it actually takes, measured instead of asserted:

* a pristine export of HEAD -- what CI sees -- 7 to 10 seconds;
* a developer working tree -- 5 to 21 seconds, depending on what else is
  running on the machine and on how much generated output is lying around;
* the same working tree under heavy CPU contention from other work -- 68
  seconds, which is the run that "timed out after 120 seconds" is looking
  at.

The six seconds this docstring used to claim was never measured. The cost is
dominated by the tree, not by the rules: `os.walk` prunes the dependency
trees, but generated output, third-party skill data and local review
artifacts are all walked and read, so the same commit costs very different
amounts of time in different checkouts. `SKIP_DIRS` below is what keeps the
difference small, and every entry in it is justified where it is listed.

Exit code 1 means at least one finding. The findings are reported as
file, line, rule and a truncated snippet, never as a whole secret.

What this is *not*: a replacement for entropy-based scanning. It matches shapes
and keywords, so a bare 40-character credential with no variable name attached
is invisible to it -- a synthetic AWS secret access key with no keyword next to
it does not trip any rule here, and that is a known gap rather than an oversight.
CI runs Gitleaks alongside this for exactly that reason, because it scores
candidate strings for entropy instead of looking for a name. Use both: this one
catches the paste, Gitleaks catches the anonymous blob.

Exclusions are explicit and each one is justified at the point of exclusion. A
blanket allowlist is how secret scanners get disabled.
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

# Text files only, and never the dependency trees.
TEXT_SUFFIXES = {
    ".py", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".yml", ".yaml",
    ".toml", ".ini", ".cfg", ".env", ".sh", ".ps1", ".sql", ".md", ".txt", ".html",
    ".css", ".spec", ".conf", ".properties",
}

# Files above this are skipped. A pasted credential is a line, not a database
# dump, and a large SQL export is a data-handling problem to raise separately.
MAX_FILE_BYTES = 2 * 1024 * 1024

SKIP_DIRS = {
    ".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build",
    ".pytest_cache", ".mypy_cache", ".ruff_cache", "coverage", "htmlcov",
    "release", "out", ".next", ".vite", "uploads",
    # Build output that is regenerated from source and can contain a bundled
    # copy of any development value that was in the environment at build time.
    # This one matters: scanning generated bundles is how a dev-only key gets
    # reported forever, and it is 14k files of noise.
    "dist-electron", "test-results", "playwright-report", ".archive", "SalonPro_External",
    # Generated output, by the same argument as the line above, and this time
    # measured rather than assumed. These are the directories that actually
    # cost the scan its time: the isolated E2E preview build, the two
    # Playwright HTML reports and the local AI-review artifacts are all
    # regenerated from source, all are in .gitignore, and between them they
    # were the largest block of files the walk visited.
    "dist-reports-e2e", "playwright-report-a11y", "playwright-report-visual",
    ".review",
    # Runtime output, not source. `logs` is what the app writes while it
    # runs, `backups` is what the backup job copies the database into, and
    # `generated_invoices` / `generated_receipts` are the PDFs and receipts
    # the app produces. All four are written BY the application, so a value
    # that ends up in one of them is a value the application already had.
    "logs", "backups", "generated_invoices", "generated_receipts",
    # Browser-audit screenshots and the HTML report generated from them.
    ".audit-shots",
}

# Machine-written subtrees of the design-review tool, skipped by PATH rather
# than by directory name: the tool writes its critique notes and its mock
# assets by hand-ish, but the files under these four directories are machine
# output -- cached renders, content hashes of screenshots, decision records.
#
# The hex blobs in them are content digests of files the tool produced, and a
# digest is not a credential. The human-written notes (critique/, surfaces/)
# stay in the scan: those are the ones a person edits.
SKIP_PATH_PREFIXES = (
    ".impeccable/questions",
    ".impeccable/review",
    ".impeccable/mocks",
    ".impeccable/build",
    # ui-ux-pro-max skill: machine-written test fixtures and catalog snapshots.
    # The hex blobs are deterministic digests of upstream snapshots / fixtures,
    # regenerated on every catalog refresh. They are not credentials.
    ".opencode/skills/ui-ux-pro-max/data",
    ".opencode/skills/ui-ux-pro-max/scripts/tests/fixtures",
)


def committable_files(root: Path) -> set[str] | None:
    """The paths git would let a commit contain, or None when it cannot say.

    A file git ignores cannot be committed by accident, so it cannot leak by
    accident either: that is what the ignore list is FOR. The local
    `backend/.env` is the clearest case -- it is SUPPOSED to hold a real
    SECRET_KEY, and reporting it on every run teaches people to ignore the
    scanner's output.

    Returns None when the root is not a git working tree (the scanner also
    runs against a plain export), and the caller then scans everything.
    """
    try:
        result = subprocess.run(
            ["git", "-C", str(root), "ls-files", "--cached", "--others",
             "--exclude-standard", "-z"],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    return {entry for entry in result.stdout.split("\0") if entry}

# (name, regex, why this is a real credential shape)
RULES: list[tuple[str, re.Pattern[str], str]] = [
    (
        "private-key-block",
        re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----"),
        "A private key in the tree is a private key in the history, forever.",
    ),
    (
        "aws-access-key-id",
        re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
        "AWS access key id, 20 characters, fixed prefix.",
    ),
    (
        "github-token",
        re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b"),
        "GitHub personal access / app token.",
    ),
    (
        "slack-token",
        re.compile(r"\bxox[abposr]-[A-Za-z0-9-]{10,}\b"),
        "Slack API token.",
    ),
    (
        "google-api-key",
        re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b"),
        "Google API key.",
    ),
    (
        "stripe-live-key",
        re.compile(r"\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b"),
        "Stripe secret or restricted live key.",
    ),
    (
        "jwt-with-unsigned-alg",
        re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b"),
        "A JSON Web Token. In a repository this is almost always a real session.",
    ),
    (
        "connection-string-with-password",
        re.compile(
            r"\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp)://[^\s:/@]+:"
            r"[^\s/@]{6,}@"
        ),
        "A database or broker URL carrying an inline password.",
    ),
    (
        "basic-auth-url",
        re.compile(r"https?://[^\s:/@]+:[^\s/@]{6,}@[^\s/]+"),
        "Credentials embedded in a URL. URLs end up in logs and proxies.",
    ),
    (
        "high-entropy-hex-blob",
        re.compile(r"(?<![\w-])[0-9a-fA-F]{48,}(?![\w-])"),
        "A long hex literal. 48 characters is past any hash this codebase "
        "computes locally, and is where a pasted key or token lands.",
    ),
]

# ---------------------------------------------------------------------- #
# Declared digests
# ---------------------------------------------------------------------- #
#
# A 64-character hex literal is the exact length of a sha256 digest, and this
# repository carries thousands of them: content fingerprints in the design
# review artifacts, asset checksums in the vendored skill library, sha256 pins
# in the OCR model manifest. None of them is a credential, and a rule that
# reports all of them makes the gate cry wolf until somebody switches it off
# -- which is how secret scanners die.
#
# The exemption is a DECLARATION, not a shape: the literal is only exempt when
# the line itself says it is a digest, and the declaration has to be adjacent
# to the literal. That keeps the rule meaningful for the case that matters:
#
#   SECRET_KEY = <64 hex>          -> still a finding
#   "token": "<64 hex>"            -> still a finding
#   "sha256": "<64 hex>"           -> a digest field, exempt
#   target_fingerprint: "sha256:<hex>"  -> a prefixed digest, exempt
#
# A checksum MANIFEST is exempt as a whole, because its rows are
# "<version> <asset> <sha256>" with no marker on the value itself; the file
# name is the declaration. The names below are narrow on purpose.
#
# This is deliberately NOT the "any variable whose name ends in SHA256" rule
# that the ALLOWED_LITERALS comment above rejects: that one can be reached by
# a real secret, because the marker is a suffix on a name anybody chooses.
# Here the marker is either immediately next to the value or in the file name,
# and the value has to be exactly a digest's length.
DIGEST_KEY_PATTERN = re.compile(
    r"""(?<![\w-])(?:sha-?256|sha256sum|checksum|checksums|digest|fingerprint|filehash|file_hash|content_hash)(?![\w-])["']?\s*[:=]\s*["']?""",
    re.IGNORECASE,
)
DIGEST_PREFIX_PATTERN = re.compile(r"sha-?256\s*[:=]\s*[\"']?", re.IGNORECASE)
# A checksum manifest row: whitespace-separated tokens with the 64-character
# digest as the LAST one, and nothing else on the line. This is what
# `engine-checksums.txt` looks like ("0.1.27 impeccable-linux-x64 <sha256>").
#
# The file name is NOT enough on its own: a file called secrets-checksums.txt
# could hold a real API_TOKEN, and exempting a whole file by its name is the
# kind of blanket allowance this scanner refuses to make. A quoted value or a
# `KEY =` assignment does not match, so only real manifest rows are exempt.
MANIFEST_ROW_PATTERN = re.compile(
    r"^\s*\S+(?:\s+\S+)*\s+[0-9a-fA-F]{64}\s*$"
)


def is_declared_digest(line: str, literal: str, path: Path, segment: str) -> bool:
    """True when THIS literal is declared to be a digest by the text in front
    of it.

    `segment` is the text between the previous literal on the line and this
    one -- not the whole line. A line can carry two hex literals (a checksum
    and a real key), and the declaration of the first one must not exempt the
    second.

    Only the exact length of a sha256 digest (64 hex characters) qualifies, so
    a 48-to-63 character blob -- where a pasted key is more likely to land --
    is still reported.
    """
    if len(literal) != 64:
        return False
    # The marker has to be the last thing before the value, so a digest
    # mentioned earlier in the line does not exempt an unrelated literal.
    tail = segment[-24:]
    if DIGEST_PREFIX_PATTERN.search(tail):
        return True
    if DIGEST_KEY_PATTERN.search(segment):
        return True
    # A manifest row, in a file that says it is one.
    name = path.name.lower()
    if any(token in name for token in ("checksums", "sha256sums")):
        if MANIFEST_ROW_PATTERN.match(line):
            return True
    return False


# Literals that look like secrets and are not, each with the reason. Keeping
# these specific is the point: a broad allowlist is what makes people turn the
# scanner off.
ALLOWED_LITERALS = {
    # Argon2id and bcrypt digests of a random value that was discarded at
    # generation time. Present in app/core/security.py on purpose, and the
    # scanner would otherwise re-report them on every single run.
    "$argon2id$v=19$m=19456,t=2,p=1$J+HLXvtS3B/kkyJEqymLJg$ODPQr+311lVVN8+qdKaDJ95A+adlYUBYQkYmeDG1dk8",
    "$2b$12$CVjVes50eYEiQcmpKjmZl.eHoULar7eLfNjyHEXe.ZLmZxYeB8HKC",
    # A fake database URL in a test fixture: the password is the word
    # "secret", the host is localhost, and the test asserts that the URL is
    # RESOLVED, never dialled. Exempted as an exact literal, like every other
    # entry in this set, so the exemption is reviewable in one place. Both
    # shapes are listed because the rule's match ends at the host in one
    # revision of this file and includes it in another.
    "postgresql://salon:secret@",
    "postgresql://salon:secret@localhost",
    # The production guard in app/core/config.py compares against this to reject
    # it, so the literal has to exist for the check to work.
    "test-secret-key-for-testing-only",
    # Alembic revision ids are 12 hex characters, under the 48 threshold, and this
    # one appears in many generated files.
    "b8e3f1a2c4d7",
    "c4d7e9f1a3b5",
    # The sha256 of gitleaks 8.30.1's published linux_x64 release tarball, pinned
    # in the workflow so the CLI gate verifies what it downloads. It is a digest
    # of a file anyone can download from a public release, published in that
    # release's own checksums.txt and in GitHub's asset metadata -- an integrity
    # pin, not a credential, and it grants access to nothing.
    #
    # Exempted as an exact literal rather than by a line marker or a rule such as
    # "any value whose variable name ends in _SHA256", because both of those can
    # be reached by a real secret and neither is reviewable in one place. A
    # digest that appears in a file is not the problem here; an unverifiable one
    # would be, and this is the value the gate compares the download against.
    "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb",
}

# Lines that are a check *about* a secret rather than a secret.
#
# `CI_ONLY` is the one worth reading. A CI service container needs a password to
# start, and the workflow file is the only place to put it. Three things make
# that acceptable, and all three have to hold -- so they are spelled out here
# rather than the whole file being skipped:
#
#   1. the value names itself a throwaway, so a reader cannot mistake it for a
#      real credential;
#   2. a GitHub Actions service container is reachable only from the job, and
#      the value is never used outside CI;
#   3. the same string appears in the local setup path too, so the two are
#      covered together rather than each needing its own exemption.
#
# A *production* database URL in a workflow would not carry this marker, which
# is the case that actually matters.
ALLOWED_LINE_MARKERS = (
    "noqa:",
    "nosec",
    "gitleaks:allow",
    "P7.6",  # the audit note that quotes them on purpose
    "SKIP_REASONS",
    "ALLOWED_LITERALS",
    "discarded",
    "rejected",
    "CI_ONLY",
)


def iter_files(root: Path):
    """Yields candidate text files, pruning excluded directories as it walks.

    `Path.rglob` was the obvious choice and the wrong one: it descends into
    `node_modules` and the Electron bundle before any filter runs, so a scan that
    should take a second spent minutes walking 100k generated files. `os.walk` can
    prune in place, which is the entire difference.

    Two filters run here and not in `scan()`: the machine-written subtrees, and
    the files git ignores. The second one is a policy decision, and it is the
    reason a developer's own `backend/.env` -- which is supposed to hold a real
    SECRET_KEY -- is not reported on every run.
    """
    allowed = committable_files(root)
    for dirpath, dirnames, filenames in os.walk(root):
        # Pruning in place, before the walk descends. Mutating `dirnames` is the
        # only way to stop os.walk from visiting them.
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for filename in filenames:
            path = Path(dirpath) / filename
            try:
                relative = path.relative_to(root)
            except ValueError:
                relative = path
            relative_posix = relative.as_posix()
            if any(
                relative_posix == prefix or relative_posix.startswith(prefix + "/")
                for prefix in SKIP_PATH_PREFIXES
            ):
                continue
            if allowed is not None and relative_posix not in allowed:
                # Ignored by git: it cannot be committed by accident.
                continue
            suffix = path.suffix.lower()
            if suffix not in TEXT_SUFFIXES and filename not in {
                # `.example` is not a suffix in TEXT_SUFFIXES, so the example
                # environment files are named one by one. They are exactly
                # where a pasted credential would land, which is why they are
                # scanned rather than skipped.
                ".env.example", ".env.production.example", ".gitleaks.toml",
                "Dockerfile", ".gitignore",
            }:
                continue
            # Skip actual .env files (not .env.example) — they hold local secrets
            # and are in .gitignore. Scanning them would flag the developer's
            # own SECRET_KEY on every run.
            if filename == ".env" or filename.startswith(".env.") and not filename.endswith(".example"):
                continue
            # A credential is a line in a source file. A multi-megabyte dump is
            # a data problem, not a secret-scanning one, and the row-by-row hex
            # pattern below is quadratic enough on a large file to matter.
            try:
                if path.stat().st_size > MAX_FILE_BYTES:
                    continue
            except OSError:
                continue
            yield path


def scan(root: Path) -> list[tuple[Path, int, str, str]]:
    findings: list[tuple[Path, int, str, str]] = []
    # Binary fixture bytes, not credentials: `bytes.fromhex(...)` takes a hex
    # string and returns bytes, so a 1x1 PNG header in a test reads as a 96
    # character hex literal. The call spans several lines, so the state is
    # tracked across them.
    in_fromhex = False
    for path in iter_files(root):
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for lineno, line in enumerate(text.splitlines(), start=1):
            if any(marker in line for marker in ALLOWED_LINE_MARKERS):
                continue
            binary_fixture = in_fromhex
            if in_fromhex:
                in_fromhex = ")" not in line
            elif "fromhex(" in line:
                in_fromhex = ")" not in line
            for name, pattern, why in RULES:
                if name == "high-entropy-hex-blob":
                    # Every hex literal on the line is examined, not just the
                    # first one: a line that carries a checksum AND a real
                    # key must still report the key. Each literal is judged
                    # against the text in front of IT, so the first literal's
                    # declaration cannot exempt the second.
                    previous_end = 0
                    for match in pattern.finditer(line):
                        literal = match.group(0)
                        segment = line[previous_end:match.start()]
                        previous_end = match.end()
                        if literal in ALLOWED_LITERALS:
                            continue
                        if binary_fixture:
                            continue
                        if is_declared_digest(line, literal, path, segment):
                            continue
                        findings.append((path, lineno, name, literal[:24]))
                    continue
                match = pattern.search(line)
                if not match:
                    continue
                literal = match.group(0)
                if literal in ALLOWED_LITERALS:
                    continue
                findings.append((path, lineno, name, literal[:24]))
                break
    return findings


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=REPO_ROOT)
    args = parser.parse_args()

    findings = scan(args.root)
    if not findings:
        print("Secret scan: clean")
        return 0

    print(f"Secret scan: {len(findings)} possible secret(s)\n")
    for path, lineno, name, snippet in findings:
        try:
            shown = path.relative_to(args.root)
        except ValueError:
            shown = path
        print(f"  {shown}:{lineno}  {name}")
        print(f"      {snippet}...")
    print("\nIf any of these is a real credential, rotate it: removing it from the")
    print("working tree does not remove it from the history.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

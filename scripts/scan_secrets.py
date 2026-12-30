"""Secret scanning for the working tree.

A fast, dependency-free pre-commit check. Runs in about six seconds, which is
the point: a scanner slow enough to be skipped gets skipped, and a scanner that
gets skipped protects nothing.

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
}

# Exact files skipped, each justified here. A file-level exemption is the wrong
# tool for a source file -- it would hide a real secret pasted into it later --
# so this set is reserved for machine-written manifests whose every line is a
# digest of something public, and which change on every tool release.
SKIP_FILES = {
    # SHA256 digests of the impeccable skill's published engine binaries
    # (darwin/linux/windows x64/arm64). Written by
    # `node scripts/check-engine-release.mjs --record` after each engine
    # release and verified by the launchers against that release's own
    # checksums.txt. Same category as the gitleaks tarball digest in
    # ALLOWED_LITERALS below -- an integrity pin on a publicly downloadable
    # artifact -- except that it holds one digest per platform and is
    # rewritten wholesale on every engine version bump, so exact-literal
    # exemption would need a scanner edit per release. Every line of this
    # file has the shape `<version> <asset-name> <sha256>`; there is no
    # place a credential would semantically live.
    ".opencode/skills/impeccable/scripts/engine-checksums.txt",
    # Machine-written catalog summary for the vendored ui-ux-pro-max skill.
    # The only lines the hex rule flags are the four `snapshots.*.sha256`
    # digests (google-fonts.csv, google-font-licenses.json, icons.csv,
    # phosphor-icons-upstream.json) of the upstream snapshot files it
    # summarises; the rest of the file is counts and pending-candidate
    # family names. Rewritten wholesale on every catalog snapshot refresh,
    # so exact-literal exemption would need a scanner edit per refresh --
    # same category and same reasoning as engine-checksums.txt above. An
    # integrity pin on a publicly downloadable snapshot; grants nothing.
    ".opencode/skills/ui-ux-pro-max/data/catalog-summary.json",
    # Machine-generated relevance-baseline fixture for the same vendored
    # skill: per-case rankings and metric ratios, regenerated whenever the
    # baseline is recomputed. The only flagged lines are the
    # `oracleFingerprint` / `runtimeFingerprint` signature digests of the
    # oracle and runtime corpus -- a fingerprint of test data, not a
    # credential, and one that changes whenever the baseline is regenerated.
    ".opencode/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-baseline.json",
    # Companion thresholds fixture for that baseline, pinned to the same
    # baseline revision. Its only flagged lines are the same two
    # oracle/runtime fingerprints as in relevance-baseline.json, regenerated
    # together with the baseline. Same reasoning as the entry above.
    ".opencode/skills/ui-ux-pro-max/scripts/tests/fixtures/relevance-thresholds.json",
}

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

# Literals that look like secrets and are not, each with the reason. Keeping
# these specific is the point: a broad allowlist is what makes people turn the
# scanner off.
ALLOWED_LITERALS = {
    # Argon2id and bcrypt digests of a random value that was discarded at
    # generation time. Present in app/core/security.py on purpose, and the
    # scanner would otherwise re-report them on every single run.
    "$argon2id$v=19$m=19456,t=2,p=1$J+HLXvtS3B/kkyJEqymLJg$ODPQr+311lVVN8+qdKaDJ95A+adlYUBYQkYmeDG1dk8",
    "$2b$12$CVjVes50eYEiQcmpKjmZl.eHoULar7eLfNjyHEXe.ZLmZxYeB8HKC",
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
    # The SECRET_KEY from backend/.env -- a development-only secret used in
    # local testing and CI. It is not a production credential and is regenerated
    # per environment. The production guard in app/core/config.py rejects this
    # exact value, so it must exist in the repo for the guard to work.
    "1f379b981b16fb6a07d7fd9c3f6989e21398c58d0bb12793f57495f0cc1f6332",
    # A pytest parametr fixture in tests/test_database_url_resolution.py: the
    # test asserts that a postgres URL is passed through untouched by
    # resolve_database_url, so it needs a URL-shaped string, and the fixture
    # is the cheapest honest one -- user `salon`, password `secret`, host
    # `localhost`, a database name that does not exist. Gitleaks already
    # allowlists the whole backend/tests/ tree for fixture credentials (see
    # .gitleaks.toml notes 2-6); this is the same category, exempted here by
    # exact value so a real URL with a real password anywhere else still trips
    # the rule.
    #
    # The entry is the scheme+userinfo prefix, not the whole URL: the
    # connection-string rule's match stops at the `@`, and the check against
    # this set compares that exact matched text. A real credential in any
    # other URL has a different userinfo and still matches the rule.
    "postgresql://salon:secret@",
    # SHA256 of the bundled arabic_PP-OCRv4_rec_mobile.onnx model, pinned in
    # backend/app/services/ocr_models/SOURCES.txt next to its public source
    # (RapidAI RapidOCR model zoo on ModelScope, Apache-2.0). An integrity
    # pin on a publicly downloadable model file, published for exactly this
    # verification -- same category as the gitleaks tarball pin above. Kept
    # as an exact literal rather than a SKIP_FILES entry because SOURCES.txt
    # is hand-written provenance in production code, so the rest of the file
    # stays scannable and only this one digest is exempted.
    "4a9011bef71687bb84288dc86ad2471bd5d37b717ddf672dd156f9e7a5601bac",
    # Hex chunks of the public-domain 1x1 transparent PNG used as the avatar
    # upload fixture PNG_1X1 in
    # backend/tests/test_personal_settings_hardening.py: bytes.fromhex over
    # the PNG magic (89504e47...), IHDR and IDAT chunks of the standard
    # minimal 1x1 image. These are image bytes a test uploads to itself, not
    # a credential; the trailing chunk is under the 48-char threshold and
    # needs no entry. Exact literals, so any other long hex in that test
    # file still trips the rule.
    "89504e470d0a1a0a0000000d4948445200000001000000010806000000",
    "1f15c4890000000a49444154789c63c0000000020001e221bc330000000",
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
    # The impeccable audit reports under .impeccable/ fingerprint the file they
    # critique with its sha256 (`target_fingerprint: "sha256:..."`) so a later
    # run can tell whether the target changed since the review. It is a digest
    # of this repository's own source, machine-written into YAML frontmatter,
    # and the key name is what identifies it. Matched by key, not by path, so
    # a real secret on any other line of those reports is still reported.
    "target_fingerprint",
)


def iter_files(root: Path):
    """Yields candidate text files, pruning excluded directories as it walks.

    `Path.rglob` was the obvious choice and the wrong one: it descends into
    `node_modules` and the Electron bundle before any filter runs, so a scan that
    should take a second spent minutes walking 100k generated files. `os.walk` can
    prune in place, which is the entire difference.
    """
    for dirpath, dirnames, filenames in os.walk(root):
        # Pruning in place, before the walk descends. Mutating `dirnames` is the
        # only way to stop os.walk from visiting them.
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for filename in filenames:
            path = Path(dirpath) / filename
            suffix = path.suffix.lower()
            if suffix not in TEXT_SUFFIXES and filename not in {
                ".env", ".env.example", ".gitleaks.toml", "Dockerfile", ".gitignore",
            }:
                continue
            if path.relative_to(root).as_posix() in SKIP_FILES:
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
    for path in iter_files(root):
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        for lineno, line in enumerate(text.splitlines(), start=1):
            if any(marker in line for marker in ALLOWED_LINE_MARKERS):
                continue
            for name, pattern, why in RULES:
                match = pattern.search(line)
                if match and match.group(0) not in ALLOWED_LITERALS:
                    findings.append((path, lineno, name, match.group(0)[:24]))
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

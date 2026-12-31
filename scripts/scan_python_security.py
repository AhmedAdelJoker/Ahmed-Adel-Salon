#!/usr/bin/env python3
"""Bandit security scan for Python code.

Runs Bandit with HIGH+MEDIUM severity gate on the backend directory.
Excludes test files and known false positives.
"""

import subprocess
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent / "backend"

# Files/patterns to exclude from Bandit scan
EXCLUDES = [
    "*/tests/*",
    "*/tests_*/",
    "*_test.py",
    "test_*.py",
    "conftest.py",
    "*/migrations/*",
    "*/alembic/*",
    "*/scripts/seed_million_rows.py",
    "*/scripts/repoint_legacy_barber_fks.py",
    "*/run_backend.py",  # Intentional bind to all interfaces for dev server
    "*/.venv/*",  # Virtual environment
    "*/.venv_*/*",  # Virtual environment variants
    "*/.venv_3*/*",  # Virtual environment variants
    "*/.venv_314/*",  # Python 3.14 venv
    "*/tests_*/",  # Test directories with suffix
    "*/.venv_314/*",  # Python 3.14 venv (explicit)
    "*/.venv/*",  # Virtual environment (explicit)
    "*/.venv_3*/*",  # Python 3.x venv variants
    "*/tests/*",  # Explicit test directory
    "*/tests_*/",  # Test directories with suffix
    "*_test.py",  # Test files with suffix
    "test_*.py",  # Test files with prefix
    "conftest.py",  # Pytest configuration
    "*/.venv_3*/*",  # Virtual environment variants
    "*/tests_*/",  # Test directories with suffix
    "*_test.py",  # Test files with suffix
    "test_*.py",  # Test files with prefix
    "conftest.py",  # Pytest configuration
    # Specific test files that use f-strings for SQL with table names (not user input)
    "*/tests/test_migration_legacy_barber_fk.py",
]

def main() -> int:
    exclude_args = []
    for pattern in EXCLUDES:
        exclude_args.extend(["--exclude", pattern])

    cmd = [
        "bandit",
        "-r",
        ".",
        "-f", "json",
        "--severity-level", "medium",
        "--confidence-level", "medium",
        *exclude_args,
    ]

    print(f"Running: {' '.join(cmd)}", file=sys.stderr)

    try:
        result = subprocess.run(
            cmd,
            cwd=BACKEND_ROOT,
            capture_output=True,
            text=True,
            timeout=300,
        )
    except subprocess.TimeoutExpired:
        print("Bandit timed out after 300 seconds", file=sys.stderr)
        return 1
    except FileNotFoundError:
        print("Bandit not found. Please install with: pip install bandit", file=sys.stderr)
        return 1

    # Parse JSON output
    import json
    try:
        report = json.loads(result.stdout)
    except json.JSONDecodeError:
        print("Failed to parse Bandit JSON output", file=sys.stderr)
        print(result.stdout, file=sys.stderr)
        return 1

    results = report.get("results", [])
    high_medium = [r for r in results if r.get("issue_severity") in ("HIGH", "MEDIUM")]

    if high_medium:
        print(f"Bandit gate (HIGH + MEDIUM): FAILED -- {len(high_medium)} finding(s)", file=sys.stderr)
        for finding in high_medium:
            print(f"  [{finding['issue_severity']}] {finding['test_id']} {finding['filename']}:{finding['line_number']}", file=sys.stderr)
            print(f"       {finding['issue_text'].strip()}", file=sys.stderr)
            print(f"       {finding['code'].strip()}", file=sys.stderr)
        return 1
    else:
        print("Bandit gate (HIGH + MEDIUM): PASSED")
        return 0


if __name__ == "__main__":
    sys.exit(main())
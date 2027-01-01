"""Generate the TypeScript mirror of the appointment board columns.

The reception Kanban and the backend board grouped statuses with two
hand-maintained copies of the same map, so a status added on one side could
silently disappear from the other. The canonical map now lives in
``app.services.appointments.status.BOARD_COLUMNS`` and this script renders its
TypeScript mirror under ``frontend/src/features/reception/generated/``.

Run after changing the Python map and commit the generated file::

    python backend/scripts/generate_appointment_status_ts.py

CI / tests can prove the committed file is current without writing::

    python backend/scripts/generate_appointment_status_ts.py --check
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
OUTPUT_PATH = (
    REPO_ROOT
    / "frontend"
    / "src"
    / "features"
    / "reception"
    / "generated"
    / "boardColumns.ts"
)

HEADER = """/**
 * AUTO-GENERATED FILE - do not edit by hand.
 *
 * Source: backend/app/services/appointments/status.py (BOARD_COLUMNS)
 * Regenerate: python backend/scripts/generate_appointment_status_ts.py
 */"""


def render() -> str:
    """Render the TS module from the canonical Python map, deterministically."""
    # The script lives in backend/scripts, so importing `app` needs the
    # backend directory on sys.path when run directly.
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))
    from app.services.appointments.status import BOARD_COLUMNS

    lines = [HEADER, "", "export const BOARD_COLUMNS = {"]
    for key, statuses in BOARD_COLUMNS.items():
        rendered = ", ".join(f'"{status}"' for status in statuses)
        lines.append(f"  {key}: [{rendered}],")
    lines.append("} as const;")
    lines.append("")
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--check",
        action="store_true",
        help="Fail (exit 1) when the committed file differs from the source.",
    )
    args = parser.parse_args(argv)

    expected = render()
    if args.check:
        actual = OUTPUT_PATH.read_text(encoding="utf-8") if OUTPUT_PATH.exists() else ""
        if actual != expected:
            print(
                f"Out of date: {OUTPUT_PATH}\n"
                "Run: python backend/scripts/generate_appointment_status_ts.py",
                file=sys.stderr,
            )
            return 1
        print(f"Up to date: {OUTPUT_PATH}")
        return 0

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(expected, encoding="utf-8", newline="\n")
    print(f"Wrote {OUTPUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

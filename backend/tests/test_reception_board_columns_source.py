"""REC-20: one source for the reception board columns.

The board grouping used to exist twice (backend endpoint + frontend
constants). It now lives in ``app.services.appointments.status.BOARD_COLUMNS``
and the frontend reads a generated TS mirror. These tests fail when the
committed mirror drifts from the Python source, or when the endpoint stops
using the shared map.
"""
import importlib.util
from pathlib import Path

from app.api.v1.endpoints import reception_board
from app.services.appointments.status import BOARD_COLUMNS

REPO_ROOT = Path(__file__).resolve().parents[2]
GENERATOR_PATH = REPO_ROOT / "backend" / "scripts" / "generate_appointment_status_ts.py"
GENERATED_PATH = (
    REPO_ROOT
    / "frontend"
    / "src"
    / "features"
    / "reception"
    / "generated"
    / "boardColumns.ts"
)

# The map as it was hand-maintained in reception_board.py before the
# unification. Pinned here so the refactor proves it changed no grouping.
LEGACY_COLUMNS = {
    "waiting": {"pending", "confirmed", "waiting"},
    "in_service": {"in_progress"},
    "review": {"completed"},
    "cashier": {"ready_for_payment"},
    "done": {"done"},
}


def _load_generator():
    spec = importlib.util.spec_from_file_location(
        "generate_appointment_status_ts", GENERATOR_PATH
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_generated_ts_mirror_matches_the_python_source():
    """The committed TS file is exactly what the generator renders now.

    Failure means the Python map changed without regenerating (or the file
    was hand-edited): run
    ``python backend/scripts/generate_appointment_status_ts.py``.
    """
    generator = _load_generator()
    assert GENERATED_PATH.exists(), f"missing generated file: {GENERATED_PATH}"
    assert GENERATED_PATH.read_text(encoding="utf-8") == generator.render()


def test_generator_check_mode_passes_for_the_committed_file():
    assert _load_generator().main(["--check"]) == 0


def test_reception_board_groups_by_the_shared_map():
    """The endpoint's columns are the canonical map, not a second copy."""
    assert reception_board._COLUMNS == {
        key: set(statuses) for key, statuses in BOARD_COLUMNS.items()
    }


def test_board_columns_match_the_legacy_map():
    """Unification is behaviour-neutral: same columns, same statuses."""
    assert {key: set(statuses) for key, statuses in BOARD_COLUMNS.items()} == LEGACY_COLUMNS


def test_router_transition_table_is_the_shared_one():
    """appointments.py must answer exactly like services/appointments/status.py."""
    from app.api.v1.endpoints import appointments as appointments_router
    from app.services.appointments import status as status_rules

    for current in (
        None,
        "",
        "waiting",
        "in_progress",
        "completed",
        "ready_for_payment",
        "done",
        "cancelled",
        "no_show",
    ):
        assert appointments_router._allowed_status_transitions(
            current
        ) == status_rules.allowed_status_transitions(current)


def test_board_columns_are_disjoint_and_use_canonical_values():
    """A status in two columns would duplicate cards; legacy aliases would hide rows."""
    from app.services.appointments.status import APPOINTMENT_STATUSES, canonical_status

    seen: set[str] = set()
    for statuses in BOARD_COLUMNS.values():
        overlap = seen & set(statuses)
        assert not overlap, f"status grouped twice: {overlap}"
        seen |= set(statuses)
    for status in seen:
        assert status in APPOINTMENT_STATUSES
        assert canonical_status(status) == status

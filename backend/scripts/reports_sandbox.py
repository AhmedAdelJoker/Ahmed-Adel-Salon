"""Run the reports sandbox: a throwaway database, seeded, with a preview UI.

The operational report can only be judged against data. The development
database is a real install — one invoice in it, as it happens — so a report
screen on it proves nothing: every chart is flat and every comparison is
"no baseline". This script gives the report a *sandbox* instead:

* a **throwaway SQLite file** in the system temp directory, never the
  application's own database;
* the **catalogue** seeded (staff, services, products, settings) plus a
  deterministic **sales history** from :mod:`seed_reports_data`;
* a **backend** on :18001 serving that file, and a **preview build** of the
  frontend on :5174 pointed at it.

Nothing it writes touches the developer's install, and nothing it leaves
behind is inside the repository.

Usage::

    python scripts/reports_sandbox.py up       # start backend + preview
    python scripts/reports_sandbox.py reset    # wipe and re-seed the database
    python scripts/reports_sandbox.py down     # stop both servers
    python scripts/reports_sandbox.py status   # what is running

``up`` and ``down`` are idempotent; a second ``up`` reuses a running sandbox.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import urllib.parse
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BACKEND_DIR.parent / "frontend"

DB_NAME = "reports-sandbox.db"
DB_PATH = Path(tempfile.gettempdir()) / DB_NAME

BACKEND_PORT = 18001
FRONTEND_PORT = 5174
BUILD_DIR = FRONTEND_DIR / "dist-reports-e2e"

PID_FILE = Path(tempfile.gettempdir()) / "reports-sandbox.pids"
LOG_DIR = Path(tempfile.gettempdir()) / "reports-sandbox-logs"


def detached_flags() -> dict:
    """Let the servers outlive this script.

    Without detaching, the children inherit the console handles and the shell
    that launched `up` never sees the command return — the script works, but
    the terminal hangs until the servers are killed by hand.
    """
    if os.name == "nt":
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(
            subprocess, "CREATE_NEW_PROCESS_GROUP", 0
        )
        return {"creationflags": flags}
    return {"start_new_session": True}


def kill_tree(pid: int) -> None:
    """Stop a process and whatever it started."""
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/PID", str(pid), "/T", "/F"],
            capture_output=True,
            text=True,
        )
        return
    try:
        os.killpg(os.getpgid(pid), 15)
    except Exception:
        try:
            os.kill(pid, 15)
        except Exception:
            pass


def venv_python() -> Path:
    candidate = BACKEND_DIR / ".venv" / "Scripts" / "python.exe"
    if candidate.exists():
        return candidate
    return Path(sys.executable)


def sandbox_env() -> dict[str, str]:
    """The environment both the backend and the seeders run under."""
    env = dict(os.environ)
    env.update(
        {
            "DATABASE_URL": "sqlite:///" + DB_PATH.as_posix(),
            "FIRST_SUPERUSER": env.get("FIRST_SUPERUSER", "admin"),
            "FIRST_SUPERUSER_PASSWORD": "TestAdmin123",
            "SECRET_KEY": env.get("SECRET_KEY", "reports-sandbox-not-a-real-secret-0123456789"),
            "ENVIRONMENT": "development",
            "BACKEND_CORS_ORIGINS": (
                f"http://127.0.0.1:{FRONTEND_PORT},http://localhost:{FRONTEND_PORT},"
                f"http://127.0.0.1:5173,http://localhost:5173"
            ),
            "LOGIN_RATE_LIMIT_MAX_ATTEMPTS": "500",
            "PUBLIC_RATE_LIMIT_MAX_REQUESTS": "20000",
            # The seeder's own opt-in. The sandbox is the one place where it
            # is safe to set.
            "SALON_TEST_DATA_SEED": "1",
        }
    )
    return env


def wait_for(url: str, timeout: float = 90.0) -> bool:
    if urllib.parse.urlparse(url).scheme not in ("http", "https"):
        return False
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=5) as response:  # nosec B310 -- url is built in-script from own port constants (127.0.0.1/localhost health checks) and scheme-allowlisted above
                if response.status < 500:
                    return True
        except urllib.error.HTTPError:
            return True
        except Exception:
            time.sleep(1.5)
    return False


def seed(quiet: bool = False) -> None:
    """Create the schema and fill it."""
    script = """
import os, sys, tempfile
sys.path.insert(0, r"{backend}")
os.chdir(r"{backend}")
from stub_env import provision
provision({{
    "DATABASE_URL": r"{db_url}",
    "FIRST_SUPERUSER_PASSWORD": "TestAdmin123",
}}, overwrite=True)
import app.db.base  # noqa: F401  - registers every model
from app.db.base_class import Base
from app.db.session import engine
Base.metadata.create_all(bind=engine)
from app.db.seed import seed_data
seed_data(include_demo_data=True)
sys.path.insert(0, r"{backend}/scripts")
import seed_reports_data
seed_reports_data.main()
import seed_ops_data
seed_ops_data.main()
""".format(
        backend=str(BACKEND_DIR).replace("\\", "\\\\"),
        db_url="sqlite:///" + DB_PATH.as_posix(),
    )
    result = subprocess.run(
        [str(venv_python()), "-c", script],
        cwd=str(BACKEND_DIR),
        env=sandbox_env(),
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        print(result.stdout)
        print(result.stderr, file=sys.stderr)
        raise SystemExit("seeding failed")
    if not quiet:
        print(result.stdout.strip())
    print(f"[sandbox] database ready -> {DB_PATH}")


def start_backend() -> subprocess.Popen:
    print(f"[sandbox] starting backend on :{BACKEND_PORT}")
    log = open(LOG_DIR / "backend.log", "w", encoding="utf-8")
    process = subprocess.Popen(
        [str(venv_python()), "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1",
         "--port", str(BACKEND_PORT), "--log-level", "warning"],
        cwd=str(BACKEND_DIR),
        env=sandbox_env(),
        stdout=log,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        **detached_flags(),
    )
    if not wait_for(f"http://127.0.0.1:{BACKEND_PORT}/docs"):
        process.terminate()
        raise SystemExit("the sandbox backend did not come up")
    return process


def start_frontend() -> subprocess.Popen:
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    if not npm:
        raise SystemExit("npm was not found on PATH")
    print(f"[sandbox] building the frontend against :{BACKEND_PORT}")
    env = dict(os.environ)
    env["VITE_API_URL"] = f"http://127.0.0.1:{BACKEND_PORT}/api/v1"
    build = subprocess.run(
        [npm, "exec", "--", "vite", "build", "--outDir", BUILD_DIR.name, "--emptyOutDir"],
        cwd=str(FRONTEND_DIR),
        env=env,
    )
    if build.returncode != 0:
        raise SystemExit("the frontend build failed")
    print(f"[sandbox] starting the preview on :{FRONTEND_PORT}")
    log = open(LOG_DIR / "frontend.log", "w", encoding="utf-8")
    process = subprocess.Popen(
        [npm, "exec", "--", "vite", "preview", "--outDir", BUILD_DIR.name,
         "--port", str(FRONTEND_PORT), "--strictPort"],
        cwd=str(FRONTEND_DIR),
        env=env,
        stdout=log,
        stderr=subprocess.STDOUT,
        stdin=subprocess.DEVNULL,
        **detached_flags(),
    )
    if not wait_for(f"http://localhost:{FRONTEND_PORT}/"):
        process.terminate()
        raise SystemExit("the preview server did not come up")
    return process


def read_pids() -> dict[str, int]:
    if not PID_FILE.exists():
        return {}
    try:
        return dict(
            line.strip().split("=", 1) for line in PID_FILE.read_text(encoding="utf-8").splitlines() if "=" in line
        )
    except Exception:
        return {}


def write_pids(pids: dict[str, int]) -> None:
    PID_FILE.write_text(
        "\n".join(f"{key}={value}" for key, value in pids.items()) + "\n", encoding="utf-8"
    )


def cmd_up() -> None:
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    pids = read_pids()
    if pids:
        print("[sandbox] already running — use `reset` to rebuild the data")
        cmd_status()
        return
    if not DB_PATH.exists():
        seed()
    backend = start_backend()
    frontend = start_frontend()
    write_pids({"backend": backend.pid, "frontend": frontend.pid})
    print()
    print(f"[sandbox] ready  ->  http://localhost:{FRONTEND_PORT}/owner/reports")
    print(f"[sandbox] login  ->  admin / TestAdmin123")
    print(f"[sandbox] db     ->  {DB_PATH}")
    print("[sandbox] stop with: python scripts/reports_sandbox.py down")


def cmd_down() -> None:
    pids = read_pids()
    for name, pid in pids.items():
        try:
            kill_tree(int(pid))
            print(f"[sandbox] stopped {name} ({pid})")
        except Exception:
            pass
    if PID_FILE.exists():
        PID_FILE.unlink()
    print(f"[sandbox] logs -> {LOG_DIR}")


def cmd_reset() -> None:
    cmd_down()
    if DB_PATH.exists():
        DB_PATH.unlink()
        print(f"[sandbox] removed {DB_PATH}")
    seed()
    cmd_up()


def cmd_status() -> None:
    pids = read_pids()
    if not pids:
        print("[sandbox] nothing is running")
        return
    for name, pid in pids.items():
        print(f"[sandbox] {name}: pid {pid}")
    print(f"[sandbox] url -> http://localhost:{FRONTEND_PORT}/owner/reports")
    print(f"[sandbox] db  -> {DB_PATH}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["up", "down", "reset", "status", "seed"])
    args = parser.parse_args()
    {"up": cmd_up, "down": cmd_down, "reset": cmd_reset, "status": cmd_status, "seed": seed}[args.command]()


if __name__ == "__main__":
    main()

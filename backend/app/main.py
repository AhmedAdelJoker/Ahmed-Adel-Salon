from contextlib import asynccontextmanager
import logging
import os
import time
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from starlette.middleware.trustedhost import TrustedHostMiddleware
from pathlib import Path
from apscheduler.schedulers.background import BackgroundScheduler
from app.db.session import SessionLocal
from app.core.logging_setup import (
    access_logger,
    bind_request,
    configure_logging,
    new_request_id,
)
from app.core.scheduler_lock import job_lock

from app.api.v1.api import api_router
from app.core.config import settings
from app.core.csrf import CsrfCookieMiddleware
from app.db.migrate_on_startup import migrate_on_startup
from app.db.seed import seed_data

logger = logging.getLogger("app.main")

# Created here, started in `lifespan`. See `start_scheduler` for why.
scheduler = BackgroundScheduler()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Alembic is the single schema source on every path (dev, CI,
    # packaged). migrate_on_startup upgrades to head -- including the
    # legacy unstamped packaged shape -- and raises if the database
    # still does not match head, so we never serve a wrong schema.
    migrate_on_startup()
    seed_data(include_demo_data=not _is_prod or settings.SEED_DEMO_DATA)

    # Bind the loop that owns the WebSocket objects before anything can publish
    # to them, then start listening on the shared bus. Without this a sync
    # endpoint — which runs on a worker thread — has no way back to the sockets.
    import asyncio

    from app.services.websocket import manager

    manager.bind_loop(asyncio.get_running_loop())
    await manager.start_subscriber()

    start_scheduler()
    try:
        yield
    finally:
        # Always reached now, including on a failed startup. Previously the
        # shutdown was best-effort and the scheduler had been running since
        # import, so a process that imported the module without serving
        # requests kept firing jobs forever.
        await manager.stop_subscriber()
        shutdown_scheduler()


def _scheduler_enabled() -> bool:
    """Whether this process should run scheduled jobs at all.

    Disabled in tests: the suite imports `app.main`, and a live scheduler would
    fire background jobs against the test database on a timer nobody asked for.
    Also the switch a single-replica deployment uses when it wants jobs to run
    in exactly one process rather than relying on the distributed lock.
    """
    if settings.TESTING:
        return False
    from app.core.config import Settings  # noqa: F401  (documented below)

    import os as _os

    raw = _os.getenv("SCHEDULER_ENABLED")
    if raw is None:
        return True
    return raw.strip().lower() not in {"0", "false", "no", "off"}


def start_scheduler() -> None:
    """Starts the background scheduler for this process.

    Called from the lifespan, not at import. With more than one worker every
    process starts its own scheduler, which is fine because each job runs under
    a Redis lock and the others skip — but only one of them may be started at
    all, or merely importing the module would start background work.
    """
    if not _scheduler_enabled():
        logger.info("Background scheduler disabled for this process.")
        return
    if scheduler.running:
        return
    scheduler.start()
    logger.info(
        "Background scheduler started (job locks: %s).",
        "redis" if _job_lock_backend() == "redis" else "process-local",
    )


def shutdown_scheduler() -> None:
    if scheduler.running:
        try:
            scheduler.shutdown(wait=False)
            logger.info("Background scheduler stopped.")
        except Exception:  # pragma: no cover - shutdown is best effort
            logger.exception("Failed to stop the background scheduler cleanly")


def _job_lock_backend() -> str:
    from app.core.scheduler_lock import backend_name

    return backend_name()


_is_prod = (os.getenv("ENVIRONMENT") or settings.ENVIRONMENT) == "production"
configure_logging(level="WARNING" if settings.TESTING else "INFO")
app = FastAPI(
    title=settings.PROJECT_NAME,
    lifespan=lifespan,
    # Phase 3: never expose interactive docs / OpenAPI schema in production.
    docs_url=None if _is_prod else "/docs",
    redoc_url=None if _is_prod else "/redoc",
    openapi_url=None if _is_prod else "/openapi.json",
)


# --- Background Tasks ---
# Each job is wrapped in a distributed lock. With N replicas the scheduler fires
# on all of them, and without the lock a customer would receive the same
# financial report N times in a single tick while two workers also raced to
# close the same POS shift.
def scheduled_shift_closure():
    """Automatically close POS shifts that are past their closing time.

    The lock TTL is set above the job's worst case: it closes a bounded window of
    shifts and writes one notification each. It must never expire while the job
    is still running, or the next worker's copy would start concurrently.
    """
    with job_lock("auto_close_shifts", ttl_seconds=300) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.pos_shift_service import auto_close_expired_shifts

            closed_count = auto_close_expired_shifts(db)
            if closed_count > 0:
                logger.info("[Scheduler] Automatically closed %d POS shift(s).", closed_count)
        except Exception:
            # Swallowed on purpose: a job that raises would be logged by
            # APScheduler and rescheduled, but letting it propagate would stop
            # every subsequent run. The lock is released by the context manager
            # either way, so one bad day does not wedge the schedule.
            logger.exception("[Scheduler] Error during auto-shift-closure")
        finally:
            db.close()


def scheduled_report_delivery():
    """Deliver due periodic financial reports.

    This one does network I/O — it renders a PDF and calls the WhatsApp Cloud
    API with a 60s timeout per message — so its TTL is the longest of the three.
    """
    with job_lock("scheduled_report_delivery", ttl_seconds=1800) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.scheduled_reports import run_due_schedules

            results = run_due_schedules(db)
            if results:
                logger.info("[Scheduler] Delivered %d scheduled report(s).", len(results))
        except Exception:
            logger.exception("[Scheduler] Error during scheduled-report-delivery")
        finally:
            db.close()


def cleanup_scheduled_reports():
    """Delete old scheduled-report PDFs, keeping the most recent N."""
    with job_lock("cleanup_scheduled_pdfs", ttl_seconds=900) as acquired:
        if not acquired:
            return
        try:
            keep_n = int(os.environ.get("SCHEDULED_PDF_KEEP", "20"))
            from app.services.scheduled_reports import cleanup_old_pdfs

            result = cleanup_old_pdfs(keep_n)
            if result["deleted"]:
                logger.info(
                    "[Scheduler] Cleaned up %d old PDF(s). %d remaining.",
                    result["deleted"],
                    result["remaining"],
                )
        except Exception:
            logger.exception("[Scheduler] Error during PDF cleanup")


def send_due_reminders():
    """Send WhatsApp appointment reminders (24h and 2h windows).
    
    This runs every 15 minutes to catch the 24h and 2h reminder windows.
    The reminder_service uses per-appointment flags to avoid double-sending.
    """
    with job_lock("send_due_reminders", ttl_seconds=300) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.reminder_service import send_due_reminders as run_reminders

            run_reminders(db)
        except Exception:
            logger.exception("[Scheduler] Error during reminder sending")
        finally:
            db.close()


def scheduled_appointment_expiry():
    """Auto-cancel expired bookings every 15 minutes.

    Scheduler-owned counterpart of POST /appointments/auto-cancel-expired:
    the bookings board used to fire the sweep merely by being opened
    (viewing mutated data); the sweep runs here now and broadcasts so open
    boards refresh.
    """
    with job_lock("auto_cancel_expired_appointments", ttl_seconds=300) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.appointment_expiry_service import (
                auto_cancel_expired_appointments,
            )

            cancelled_ids = auto_cancel_expired_appointments(db)
            if cancelled_ids:
                logger.info(
                    "[Scheduler] Auto-cancelled %d expired appointment(s).",
                    len(cancelled_ids),
                )
                try:
                    from app.services.websocket import manager

                    for appointment_id in cancelled_ids:
                        manager.publish(
                            {
                                "event": "appointment_updated",
                                "appointment_id": appointment_id,
                                "status": "auto_cancelled",
                            }
                        )
                except Exception:
                    logger.warning(
                        "Expired-appointment realtime events could not be published",
                        exc_info=True,
                    )
        except Exception:
            logger.exception("[Scheduler] Error during appointment expiry sweep")
        finally:
            db.close()


def scheduled_approval_sla_escalation():
    """Remind reviewers about approval requests pending beyond the SLA.

    Runs daily; the service dedupes per reviewer within 20h so a restart
    cannot double-notify. One digest per reviewer who can act on the items.
    """
    with job_lock("approval_sla_escalation", ttl_seconds=1800) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.approval_sla_service import escalate_stale_approvals

            result = escalate_stale_approvals(db)
            if result["notified"]:
                logger.info(
                    "[Scheduler] Escalated %d stale approval(s) to %d reviewer(s).",
                    result["stale"],
                    result["notified"],
                )
        except Exception:
            logger.exception("[Scheduler] Approval SLA escalation failed")
        finally:
            db.close()


def scheduled_expiry_reminders():
    """Remind management about contracts/documents expiring within 30 days."""
    with job_lock("expiry_reminders", ttl_seconds=1800) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.expiry_reminders_service import send_expiry_reminders

            result = send_expiry_reminders(db)
            if result["notified"]:
                logger.info(
                    "[Scheduler] Expiry reminders: %d contract(s), %d document(s) -> %d reviewer(s).",
                    result["contracts"],
                    result["documents"],
                    result["notified"],
                )
        except Exception:
            logger.exception("[Scheduler] Expiry reminders failed")
        finally:
            db.close()


def scheduled_daily_rollup_reconcile():
    """Nightly reconciliation of the last 30 rollup days.

    Late voids/adjustments/expense approvals land on already-closed days;
    re-deriving a bounded window keeps stored rollups matching the ledger.
    """
    with job_lock("daily_rollup_reconcile", ttl_seconds=900) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.daily_rollup import reconcile_daily_rollups

            count = reconcile_daily_rollups(db, days=30)
            logger.info("[Scheduler] Reconciled %s daily rollups", count)
        except Exception:
            logger.exception("[Scheduler] Daily rollup reconciliation failed")
        finally:
            db.close()


def scheduled_daily_rollup_refresh():
    """Refresh yesterday's and today's ledger rollups.

    Past days are immutable once stored (and recomputed on demand when
    missing), so the hourly pass only needs to finalize yesterday after
    close and keep today's snapshot warm for the rollup endpoint.
    """
    with job_lock("daily_rollup_refresh", ttl_seconds=600) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from datetime import timedelta

            from app.core.clock import salon_now
            from app.services.daily_rollup import refresh_daily_rollup

            today = salon_now().date()
            for day in (today - timedelta(days=1), today):
                refresh_daily_rollup(db, day)
            logger.info("[Scheduler] Daily rollups refreshed through %s", today)
        except Exception:
            logger.exception("[Scheduler] Daily rollup refresh failed")
        finally:
            db.close()


def scheduled_attendance_absence_digest():
    """Notify management once the salon day has ended with absentees.

    Hourly check; the service dedupes per salon date so restarts and
    repeated passes cannot double-notify. Notification only — absence
    penalties remain payroll/compute-absence territory.
    """
    with job_lock("attendance_absence_digest", ttl_seconds=600) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.attendance_service import notify_todays_absent

            result = notify_todays_absent(db)
            if result["notified"]:
                logger.info(
                    "[Scheduler] Absence digest for %s: %s",
                    result["date"],
                    ", ".join(result["absent"]),
                )
        except Exception:
            logger.exception("[Scheduler] Absence digest failed")
        finally:
            db.close()


def scheduled_open_shifts_digest():
    """Notify management about employees still clocked in after close.

    Hourly check alongside the absence digest; deduped per salon date in
    the service so restarts cannot double-notify.
    """
    with job_lock("attendance_open_shifts", ttl_seconds=600) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.attendance_service import notify_open_shifts

            result = notify_open_shifts(db)
            if result["notified"]:
                logger.info(
                    "[Scheduler] Open shifts after close (%s): %s",
                    result["date"],
                    ", ".join(result["open"]),
                )
        except Exception:
            logger.exception("[Scheduler] Open-shifts digest failed")
        finally:
            db.close()


def scheduled_recurring_expenses():
    """Materialise due recurring-expense templates (Phase 3).

    Generation is idempotent per due date (reference link + last
    generated date), so overlapping runs — scheduler, manual trigger,
    a second worker — converge on one expense per occurrence.
    """
    with job_lock("recurring_expenses", ttl_seconds=600) as acquired:
        if not acquired:
            return
        db = SessionLocal()
        try:
            from app.services.expense_recurring import generate_due_expenses

            created = generate_due_expenses(db)
            db.commit()
            if created:
                logger.info("[Scheduler] Generated %d recurring expense(s).", len(created))
        except Exception:
            db.rollback()
            logger.exception("[Scheduler] Recurring expense generation failed")
        finally:
            db.close()


def _register_jobs() -> None:
    """Declares the schedule. Split from `start_scheduler` so the job table can
    be inspected in tests without starting a thread pool."""
    scheduler.add_job(
        scheduled_shift_closure,
        "interval",
        minutes=15,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=300,
        id="auto_close_shifts",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_report_delivery,
        "interval",
        minutes=30,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="scheduled_report_delivery",
        replace_existing=True,
    )
    scheduler.add_job(
        cleanup_scheduled_reports,
        "interval",
        hours=24,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=60,
        id="cleanup_scheduled_pdfs",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_approval_sla_escalation,
        "interval",
        hours=24,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="approval_sla_escalation",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_expiry_reminders,
        "interval",
        hours=24,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="expiry_reminders",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_recurring_expenses,
        "interval",
        hours=24,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="recurring_expenses",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_daily_rollup_refresh,
        "interval",
        hours=1,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="daily_rollup_refresh",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_daily_rollup_reconcile,
        "cron",
        hour=3,
        minute=0,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=1800,
        id="daily_rollup_reconcile",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_attendance_absence_digest,
        "interval",
        hours=1,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="attendance_absence_digest",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_open_shifts_digest,
        "interval",
        hours=1,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=600,
        id="attendance_open_shifts",
        replace_existing=True,
    )
    # Send WhatsApp appointment reminders every 15 minutes.
    # The reminder_service uses per-appointment flags (reminder_24h_sent, reminder_2h_sent)
    # to guarantee idempotency even if the job runs twice.
    scheduler.add_job(
        send_due_reminders,
        "interval",
        minutes=15,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=300,
        id="send_due_reminders",
        replace_existing=True,
    )
    scheduler.add_job(
        scheduled_appointment_expiry,
        "interval",
        minutes=15,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=300,
        id="auto_cancel_expired_appointments",
        replace_existing=True,
    )


_register_jobs()


def _resolve_uploads_dir() -> Path:
    """Single canonical resolver — delegates to app.core.paths (SOT) with idempotent migration."""
    from app.core.paths import get_uploads_dir, migrate_legacy_data

    try:
        migrate_legacy_data()
    except Exception:
        pass
    return get_uploads_dir()

uploads_dir = _resolve_uploads_dir()
uploads_dir.mkdir(parents=True, exist_ok=True)

# ensure sub-directories exist (idempotent)
for sub in [
    "business", "products", "services", "employees", "invoices",
    "documents", "profiles", "expenses", "offers", "scheduled_reports",
]:
    (uploads_dir / sub).mkdir(parents=True, exist_ok=True)

for public_subdir in (
    "business",
    "products",
    "services",
    "employees",
    "profiles",
    "offers",
):
    app.mount(
        f"/uploads/{public_subdir}",
        StaticFiles(directory=str(uploads_dir / public_subdir)),
        name=f"uploads-{public_subdir}",
    )


# Use configured allowed hosts, fallback to localhost for dev
_allowed_hosts = settings.ALLOWED_HOSTS if isinstance(settings.ALLOWED_HOSTS, list) else [settings.ALLOWED_HOSTS]
if not _allowed_hosts:
    _allowed_hosts = ["localhost", "127.0.0.1"]
app.add_middleware(
    TrustedHostMiddleware,
    allowed_hosts=_allowed_hosts,
)


# CORS Middleware — local dev origins only (5173 per project rules; no :3000)
origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]
if settings.BACKEND_CORS_ORIGINS:
    if isinstance(settings.BACKEND_CORS_ORIGINS, str):
        origins.append(settings.BACKEND_CORS_ORIGINS)
    else:
        origins.extend(settings.BACKEND_CORS_ORIGINS)

# Remove duplicates and trailing slashes
origins = list(set([str(o).rstrip("/") for o in origins]))

# Registered before CORS so CORS stays the outermost middleware and its
# headers are present even on the 403 this returns.
app.add_middleware(CsrfCookieMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Requested-With", "Accept", "Origin", "Idempotency-Key", "X-CSRF-Token"],
    expose_headers=[
        "Content-Disposition",
        "X-Export-Empty",
        "X-Export-Filename",
        "X-Export-Total",
        "X-Export-Truncated",
        "X-Total-Count",
        "X-Page",
        "X-Page-Size",
        "X-2FA-Required",
    ],
)


# Global exception handler — ensure CORS headers are attached even on unhandled 500s
# so the browser shows the real error instead of a misleading CORS failure.
@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    import traceback
    import logging

    logger = logging.getLogger("app.unhandled")
    logger.error(f"[UNHANDLED] {request.method} {request.url.path}: {exc}", exc_info=True)
    # Don't leak internal error details to client
    response = JSONResponse(
        status_code=500,
        content={"detail": "حدث خطأ داخلي، حاول مرة أخرى"},
    )
    origin = request.headers.get("origin")
    if origin and origin in origins:
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Access-Control-Allow-Credentials"] = "true"
    return response


@app.middleware("http")
async def request_context(request: Request, call_next):
    """Attach a request id and log one structured line per request."""
    inbound = request.headers.get("x-request-id")
    request_id = bind_request(inbound[:64] if inbound else new_request_id(), request.url.path)
    started = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        elapsed_ms = (time.perf_counter() - started) * 1000
        access_logger().exception(
            "%s %s -> 500 in %.0fms",
            request.method,
            request.url.path,
            elapsed_ms,
        )
        raise
    elapsed_ms = (time.perf_counter() - started) * 1000
    level = (
        logging.WARNING
        if response.status_code >= 500
        else logging.INFO
        if response.status_code >= 400
        else logging.DEBUG
    )
    access_logger().log(
        level,
        "%s %s -> %s in %.0fms",
        request.method,
        request.url.path,
        response.status_code,
        elapsed_ms,
    )
    response.headers["X-Request-ID"] = request_id
    return response


@app.middleware("http")
async def add_security_headers(request, call_next):
    response = await call_next(request)

    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    # Strict-Transport-Security: tell browsers to upgrade to HTTPS for 1 year,
    # including subdomains. Safe to send even over HTTP because browsers ignore
    # it on plain HTTP. Activates the moment the app is served behind HTTPS.
    response.headers.setdefault(
        "Strict-Transport-Security", "max-age=31536000; includeSubDomains"
    )
    # Content-Security-Policy: defense-in-depth against XSS.
    # - default-src 'self': only same-origin by default
    # - img-src 'self' data: blob: https:: allow image previews from local blobs and HTTPS sources
    # - script-src 'self': no inline scripts (SPA bundle is served same-origin)
    # - style-src 'self' 'unsafe-inline': inline styles for component libraries
    # - connect-src 'self' ws: wss: http://localhost:5173: API + dev HMR
    # - frame-ancestors 'none': equivalent to X-Frame-Options: DENY
    response.headers.setdefault("Content-Security-Policy", settings.CSP_POLICY)
    # Cross-Origin policies: isolate the app from other origins' resources
    response.headers.setdefault("Cross-Origin-Opener-Policy", "same-origin")
    # CORP is scoped to the static uploads, not to every response.
    #
    # The uploads are the one resource the browser fetches from a *different*
    # origin than the API: a split-origin deployment (`VITE_API_URL` pointing
    # at another host), the packaged desktop app (the page is on `file://`),
    # and the test preview (:5174 against :18001). `same-origin` blocks all
    # three, and `same-site` blocks the ones whose host differs -- the browser
    # says:
    #
    #     ERR_BLOCKED_BY_RESPONSE.NotSameOrigin
    #     ERR_BLOCKED_BY_RESPONSE.NotSameSite
    #
    # on every avatar, logo and uploaded photo, with no console error from the
    # server and nothing in the logs. The image simply never arrives, and the
    # UI falls back to initials, which reads as "this employee has no photo"
    # rather than "the file was blocked".
    #
    # So the uploads are served with `cross-origin`. That is the right scope
    # for them: an uploaded photo is public media that the booking site and
    # the printed receipt both embed, and it is already readable by anyone
    # who has the URL -- the header protects nothing here that the URL does
    # not. Every *other* response keeps the strict value, so the API's own
    # data is never readable from another origin.
    if request.url.path.startswith("/uploads"):
        response.headers["Cross-Origin-Resource-Policy"] = "cross-origin"
    elif settings.ENVIRONMENT == "production":
        response.headers.setdefault(
            "Cross-Origin-Resource-Policy", "same-origin"
        )
    else:
        response.headers.setdefault(
            "Cross-Origin-Resource-Policy", "same-site"
        )

    if request.url.path.startswith("/api/v1/auth"):
        response.headers["Cache-Control"] = "no-store"
        response.headers["Pragma"] = "no-cache"

    return response


@app.middleware("http")
async def serve_resized_uploads(request, call_next):
    """`?w=` on a public upload returns a cached thumbnail instead of the
    full-size original — see app.core.image_thumbs for the gates."""
    from app.core.image_thumbs import maybe_resized_upload

    return await maybe_resized_upload(request, call_next, uploads_root=uploads_dir)


app.include_router(api_router, prefix="/api/v1")


@app.get("/")
def root():
    return {"message": "SalonPro backend is running"}


@app.get("/health")
def health():
    db = SessionLocal()
    try:
        db.execute(text("SELECT 1"))
        return {"status": "ok", "database": "ok"}
    except Exception:
        return JSONResponse(status_code=503, content={"status": "degraded", "database": "error"})
    finally:
        db.close()

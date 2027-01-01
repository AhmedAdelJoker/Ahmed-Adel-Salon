"""Biometric/Excel attendance imports. Mounted by the barber_presence facade."""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.api.deps import require_cashier_manager_owner
from app.api.v1.endpoints.barber_presence_common import _bulk_import_rows, _read_sheet_rows
from app.core.upload_security import validate_data_sheet
from app.models.user import User
from app.services.websocket import manager

router = APIRouter(prefix="/barber-presence", tags=["Attendance"])

@router.post("/import-biometric")
async def import_biometric(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Import attendance data from a biometric device CSV/Excel file."""
    content = await validate_data_sheet(file, max_size=20 * 1024 * 1024)
    try:
        rows = _read_sheet_rows(content, file.filename or "")
        imported, errors = _bulk_import_rows(db, rows, source="biometric")
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"فشل الاستيراد: {exc}") from exc

    try:
        await manager.broadcast({"event": "attendance_refresh", "message": "تم تحديث بيانات الحضور"})
    except Exception:
        pass

    return {
        "message": f"تم استيراد {imported} سجل",
        "imported": imported,
        "errors": errors,
    }


@router.post("/import-excel")
async def import_excel(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_cashier_manager_owner),
):
    """Import attendance data from an Excel/CSV sheet (same engine as biometric)."""
    content = await validate_data_sheet(file, max_size=20 * 1024 * 1024)
    try:
        rows = _read_sheet_rows(content, file.filename or "")
        imported, errors = _bulk_import_rows(db, rows, source="excel")
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=400, detail=f"فشل الاستيراد: {exc}") from exc

    try:
        await manager.broadcast({"event": "attendance_refresh", "message": "تم تحديث بيانات الحضور"})
    except Exception:
        pass

    return {
        "message": f"تم استيراد {imported} سجل بنجاح",
        "imported": imported,
        "errors": errors,
    }

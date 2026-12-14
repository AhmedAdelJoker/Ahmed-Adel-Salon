"""
Upload Security — phase 3 hardening.

Provides reusable defenses for every file-upload endpoint:

  1. Size limit (configurable, default 10 MB)
  2. Extension allowlist (configurable via settings.ALLOWED_UPLOAD_EXTENSIONS)
  3. MIME sniffing via libmagic / Pillow — never trusts the client-provided type
  4. Filename sanitization — strip directory traversal, dangerous chars,
     and embedded NUL bytes
  5. Path containment check — reject any filename that escapes the upload dir
"""
from __future__ import annotations

import logging
import re
import unicodedata
from pathlib import Path

from fastapi import HTTPException, UploadFile, status

from app.core.config import settings
from app.core.paths import get_uploads_dir as _get_uploads_dir  # SOT delegation for §5.2

logger = logging.getLogger(__name__)


# Filename pattern: letters, digits, dashes, underscores, dots, spaces, and
# Arabic characters. Anything else is replaced with underscore.
_SAFE_FILENAME_RE = re.compile(r"[^\w\-\. ]", re.UNICODE)
# Reserved Windows device names
_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    *(f"COM{i}" for i in range(1, 10)),
    *(f"LPT{i}" for i in range(1, 10)),
}


def _allowed_extensions() -> set[str]:
    raw = settings.ALLOWED_UPLOAD_EXTENSIONS
    return {f".{ext.strip().lower().lstrip('.')}" for ext in raw.split(",")}


def sanitize_filename(raw: str, *, fallback: str = "upload") -> str:
    """Return a filename safe to write to disk.

    Strips directory traversal, dangerous chars, and reserved Windows names.
    Caps the length at 100 chars to avoid filesystem limits.
    """
    if not raw:
        return f"{fallback}.bin"

    # 1. Strip directory components — basename only
    name = Path(raw).name
    # 2. Reject empty / dot-only names
    if not name or name in {".", ".."}:
        name = f"{fallback}.bin"
    # 3. Normalize Unicode (e.g., e + combining acute -> é)
    name = unicodedata.normalize("NFKC", name)
    # 4. Replace unsafe chars with underscore
    name = _SAFE_FILENAME_RE.sub("_", name)
    # 5. Strip leading dots — prevents hidden files on POSIX
    while name.startswith("."):
        name = name[1:] or f"{fallback}.bin"
    # 6. Reject reserved Windows names (case-insensitive, sans extension)
    stem = Path(name).stem.upper()
    if stem in _RESERVED_NAMES:
        name = f"_{name}"
    # 7. Cap length
    if len(name) > 100:
        suffix = Path(name).suffix
        stem_only = Path(name).stem[: 100 - len(suffix)]
        name = f"{stem_only}{suffix}"
    return name


def assert_safe_destination(upload_root: Path, target: Path) -> None:
    """Reject any target that escapes upload_root (defense-in-depth)."""
    try:
        target_resolved = target.resolve(strict=False)
        root_resolved = upload_root.resolve(strict=False)
    except (OSError, RuntimeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="اسم الملف غير صالح",
        ) from exc

    if target_resolved != root_resolved and root_resolved not in target_resolved.parents:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="اسم الملف يحاول الخروج من مجلد الرفع",
        )


def _sniff_mime(content: bytes) -> str | None:
    """Lightweight magic-byte MIME sniffing. No external dependency."""
    if not content:
        return None
    head = content[:16]
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"GIF87a") or head.startswith(b"GIF89a"):
        return "image/gif"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    if head[:5] == b"%PDF-":
        return "application/pdf"
    # Video containers: WebM starts with the EBML header (1A 45 DF A3); MP4
    # carries an `ftyp` box brand at offset 4. Sniffing these closes the hole
    # where an HTML/executable payload renamed `.mp4` was stored and served
    # from the public static mount on extension alone.
    if head[:4] == b"\x1a\x45\xdf\xa3":
        return "video/webm"
    if len(head) >= 8 and head[4:8] == b"ftyp":
        return "video/mp4"
    # xlsx / docx / zip-based formats all start with PK\x03\x04
    if head[:4] == b"PK\x03\x04":
        return "application/zip"
    # Plain text / CSV heuristic.
    #
    # Decode a generous prefix with `errors="ignore"` rather than the 16-byte
    # magic header: a UTF-8 Arabic header is multi-byte, so byte 16 can land
    # in the middle of a character and turn a perfectly valid CSV into a
    # UnicodeDecodeError -- which the caller reports as "the content does not
    # match the extension", i.e. an import of an Arabic spreadsheet failed as
    # if it were malware.
    try:
        text = content[:4096].decode("utf-8", errors="ignore")
        first_line = text.splitlines()[0] if text else ""
        if "," in first_line:
            return "text/csv"
    except (UnicodeDecodeError, IndexError):
        pass
    return None


# Map allowed extensions → acceptable sniffed MIME types
_EXT_TO_MIMES: dict[str, set[str]] = {
    ".jpg": {"image/jpeg"},
    ".jpeg": {"image/jpeg"},
    ".png": {"image/png"},
    ".webp": {"image/webp"},
    ".gif": {"image/gif"},
    ".pdf": {"application/pdf"},
    ".xlsx": {"application/zip", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
    ".csv": {"text/csv", "text/plain"},
    ".mp4": {"video/mp4"},
    ".webm": {"video/webm"},
}


async def validate_upload(
    upload: UploadFile,
    *,
    max_size: int | None = None,
    allowed_extensions: set[str] | None = None,
) -> bytes:
    """Validate an UploadFile and return its bytes.

    Raises HTTPException(400) on any violation. The allowlist is passed as a
    parameter (never by mutating global settings mid-request), and the body
    is accumulated in bounded chunks so an oversized upload is rejected
    while streaming instead of after being fully buffered in memory.
    """
    # 1. Filename sanity
    safe_name = sanitize_filename(upload.filename or "")

    # 2. Extension check
    allowed = (
        {f".{ext.strip().lower().lstrip('.')}" for ext in allowed_extensions}
        if allowed_extensions is not None
        else _allowed_extensions()
    )
    ext = Path(safe_name).suffix.lower()
    if ext not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"نوع الملف {ext or '(لا يوجد امتداد)'} غير مسموح. "
                   f"الأنواع المسموحة: {', '.join(sorted(allowed))}",
        )

    # 3. Bounded read + size limit (abort as soon as the cap is exceeded).
    limit = max_size if max_size is not None else settings.MAX_UPLOAD_SIZE_BYTES
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            mb_limit = limit // (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"حجم الملف يتجاوز الحد المسموح ({mb_limit} ميجابايت)",
            )
        chunks.append(chunk)
    if total == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="الملف فارغ",
        )
    content = b"".join(chunks)

    # 4. MIME sniff — does the actual content match the extension?
    sniffed = _sniff_mime(content)
    expected_mimes = _EXT_TO_MIMES.get(ext)
    if expected_mimes is not None:
        if sniffed is None or sniffed not in expected_mimes:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="محتوى الملف لا يتطابق مع الامتداد المعلن — قد يكون ملفاً ضاراً",
            )

    # 5. Override upload.filename with the sanitized version so downstream
    #    code can rely on it.
    upload.filename = safe_name
    return content


# =============================================================================
# Per-purpose upload presets — use these from endpoints instead of calling
# validate_upload() with bespoke arguments.
# =============================================================================

_IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
_PDF_EXTS = {".pdf"}
_DATA_EXTS = {".xlsx", ".csv"}
# Two container formats only. WebM is included because Safari/iOS has historically
# shipped without MP4/H.264, so an mp4-only hero video renders as a blank box on
# the platform a salon owner is most likely to demo from. Both are validated by
# extension here; the public site picks whichever the browser reports support
# for via `canPlayType`.
_VIDEO_EXTS = {".mp4", ".webm"}
_IMAGE_OR_PDF_EXTS = _IMAGE_EXTS | _PDF_EXTS


async def validate_image(upload: UploadFile, *, max_size: int | None = None) -> bytes:
    """Validate an image upload (jpg, jpeg, png, webp, gif)."""
    return await validate_upload(upload, max_size=max_size, allowed_extensions=_IMAGE_EXTS)


async def validate_video(upload: UploadFile, *, max_size: int | None = None) -> bytes:
    """Validate a hero-video upload (mp4, webm).

    Callers must pass an explicit `max_size`: the global image cap is far too
    small for a short clip, and silently inheriting it would reject every video
    a salon owner could realistically record on a phone.
    """
    return await validate_upload(upload, max_size=max_size, allowed_extensions=_VIDEO_EXTS)


async def validate_pdf(upload: UploadFile, *, max_size: int | None = None) -> bytes:
    """Validate a PDF upload."""
    return await validate_upload(upload, max_size=max_size, allowed_extensions=_PDF_EXTS)


async def validate_image_or_pdf(
    upload: UploadFile, *, max_size: int | None = None
) -> bytes:
    """Validate an image or PDF (used for invoices, documents)."""
    return await validate_upload(upload, max_size=max_size, allowed_extensions=_IMAGE_OR_PDF_EXTS)


async def validate_data_sheet(
    upload: UploadFile, *, max_size: int | None = None
) -> bytes:
    """Validate an Excel/CSV data import."""
    return await validate_upload(upload, max_size=max_size, allowed_extensions=_DATA_EXTS)


def delete_replaced_upload(relative_url: str | None, new_relative_path: str) -> None:
    """Best-effort removal of a replaced upload, after the DB commit.

    Runs only once the new path is durable, and only for files provably
    inside the uploads root: a stored URL is data, not authority to unlink
    arbitrary paths. Failures are logged, never raised — a leftover orphan
    is untidy, a failed upload over cleanup is a bug.
    """
    if not relative_url or relative_url == new_relative_path:
        return
    if not relative_url.startswith("/uploads/"):
        return
    uploads_root = get_upload_root().resolve()
    candidate = (uploads_root / relative_url.removeprefix("/uploads/")).resolve()
    try:
        candidate.relative_to(uploads_root)
    except ValueError:
        logger.warning(
            "refusing to delete upload outside uploads root: %s", relative_url
        )
        return
    try:
        if candidate.is_file():
            candidate.unlink()
    except OSError:
        logger.warning("could not delete replaced upload %s", candidate, exc_info=True)


def get_upload_root() -> Path:
    """Canonical uploads root — delegates to app.core.paths (single source of truth)."""
    return _get_uploads_dir()


def get_upload_path(folder: str) -> Path:
    """Convenience: uploads subfolder via central paths helper."""
    return _get_uploads_dir() / folder

"""Best-effort text extraction from uploaded expense receipts.

Two paths, both failure-silent (extraction must never break saving an
expense):

- Born-digital PDFs: the embedded text layer is read with the standard
  library only (zlib-inflated content streams, literal ``Tj``/``TJ``
  strings) — fast and exact.
- Images (photos/scans): RapidOCR (ONNX, no system binary needed). The
  Arabic PP-OCRv4 recognition model bundled in `ocr_models/` runs first
  (Egyptian receipts are Arabic-first); when it finds no Arabic script the
  wheel's default Chinese/English model takes over, so Latin receipts
  still read. Either way a failure is silent — NULL, never empty text.

NULL in the database therefore means "not extracted", never "the receipt
was blank".
"""

from __future__ import annotations

import os
import re
import zlib
from pathlib import Path

from app.utils.media import get_upload_path

MAX_SNIPPET_CHARS = 2000
_STREAM_RE = re.compile(rb"stream\r?\n(.*?)\r?\nendstream", re.DOTALL)
_LITERAL_RE = re.compile(rb"\((?:\\.|[^()\\])*\)")
_ESCAPES = {rb"\(": "(", rb"\)": ")", rb"\\": "\\", rb"\n": "\n", rb"\r": "", rb"\t": " "}


def _unescape_literal(raw: bytes) -> str:
    text = raw[1:-1]
    for esc, repl in _ESCAPES.items():
        text = text.replace(esc, repl.encode())
    # Drop any remaining backslash escapes of octal/literal form.
    text = re.sub(r"\\[0-7]{1,3}", " ", text.decode("latin-1", errors="ignore"))
    return text


def _decode(pdf_bytes: bytes) -> str:
    try:
        return pdf_bytes.decode("utf-8")
    except UnicodeDecodeError:
        return pdf_bytes.decode("latin-1", errors="ignore")


def extract_pdf_text(data: bytes) -> str | None:
    """Pull text-showing strings out of a PDF's content streams."""
    if not data.startswith(b"%PDF"):
        return None
    pieces: list[str] = []
    for match in _STREAM_RE.finditer(data):
        stream = match.group(1)
        try:
            content = zlib.decompress(stream)
        except zlib.error:
            content = stream
        for literal in _LITERAL_RE.finditer(content):
            piece = _unescape_literal(literal.group(0)).strip()
            if piece:
                pieces.append(piece)
    text = _decode(" ".join(pieces).encode("utf-8", errors="ignore"))
    text = re.sub(r"\s+", " ", text).strip()
    return text[:MAX_SNIPPET_CHARS] or None


_IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
_OCR_ENGINE = None
_OCR_TRIED = False
_ARABIC_ENGINE = None
_ARABIC_TRIED = False
_ARABIC_MODEL_NAME = "arabic_PP-OCRv4_rec_mobile.onnx"
_HAS_ARABIC_RE = re.compile(r"[\u0600-\u06FF]")


def _ocr_engine_instance():
    """Lazy default RapidOCR singleton; False when unavailable."""
    global _OCR_ENGINE, _OCR_TRIED
    if _OCR_TRIED:
        return _OCR_ENGINE
    _OCR_TRIED = True
    try:
        from rapidocr_onnxruntime import RapidOCR

        _OCR_ENGINE = RapidOCR()
    except Exception:
        _OCR_ENGINE = False
    return _OCR_ENGINE


def _arabic_engine_instance():
    """Lazy Arabic-recognition engine (bundled PP-OCRv4 Arabic model).

    Healthily returns False when the model file is absent (e.g. a partial
    deployment) so callers fall back to the default engine.
    """
    global _ARABIC_ENGINE, _ARABIC_TRIED
    if _ARABIC_TRIED:
        return _ARABIC_ENGINE
    _ARABIC_TRIED = True
    model_path = os.getenv("OCR_REC_MODEL_PATH") or str(
        Path(__file__).parent / "ocr_models" / _ARABIC_MODEL_NAME
    )
    if not Path(model_path).exists():
        _ARABIC_ENGINE = False
        return _ARABIC_ENGINE
    try:
        from rapidocr_onnxruntime import RapidOCR

        _ARABIC_ENGINE = RapidOCR(rec_model_path=model_path)
    except Exception:
        _ARABIC_ENGINE = False
    return _ARABIC_ENGINE


def _run_engine(engine, path: Path) -> str | None:
    try:
        result, _elapsed = engine(str(path))
    except Exception:
        return None
    if not result:
        return None
    pieces = [
        str(text).strip()
        for _box, text, score in result
        if score is not None and float(score) >= 0.5 and str(text).strip()
    ]
    text = re.sub(r"\s+", " ", " ".join(pieces)).strip()
    return text[:MAX_SNIPPET_CHARS] or None


def extract_image_text(path: Path) -> str | None:
    """OCR a stored image receipt. Arabic model first (salon receipts are
    Arabic-first); falls back to the default model for Latin-script ones."""
    arabic_engine = _arabic_engine_instance()
    if arabic_engine:
        arabic_text = _run_engine(arabic_engine, path)
        if arabic_text and _HAS_ARABIC_RE.search(arabic_text):
            return arabic_text
    engine = _ocr_engine_instance()
    if not engine:
        return None
    return _run_engine(engine, path)


def extract_receipt_text_for_path(path: Path) -> str | None:
    """Extract from a stored receipt file; None when unsupported/missing."""
    suffix = path.suffix.lower()
    if suffix in _IMAGE_SUFFIXES:
        return extract_image_text(path)
    if suffix != ".pdf":
        return None
    try:
        data = path.read_bytes()
    except OSError:
        return None
    return extract_pdf_text(data)


def extract_receipt_text_for_url(url: object) -> str | None:
    """Resolve an `/uploads/expenses/<name>` URL to a snippet, best-effort.

    Basename-only resolution: anything outside the expenses upload dir is
    refused by construction, so a crafted URL cannot read arbitrary files.
    """
    text = str(url or "").strip()
    if not text:
        return None
    name = Path(text.split("?")[0]).name
    if not name:
        return None
    return extract_receipt_text_for_path(get_upload_path("expenses") / name)

"""Structured API errors.

Money endpoints used to signal their outcome through Arabic message text
(the frontend substring-matched "ملاحظة" to decide that a shift close needs a
note). That breaks the moment copy is edited or translated. New errors carry
a stable ``code`` beside the human ``message``; the Axios interceptor lifts
the code onto ``error.code`` while leaving ``message`` for display, so both
the till and API consumers can branch on something durable.
"""

from __future__ import annotations

from typing import Any

from fastapi import HTTPException


def error_detail(code: str, message: str, **extra: Any) -> dict[str, Any]:
    return {"code": code, "message": message, **extra}


def http_error(
    status_code: int,
    code: str,
    message: str,
    **extra: Any,
) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail=error_detail(code, message, **extra),
    )

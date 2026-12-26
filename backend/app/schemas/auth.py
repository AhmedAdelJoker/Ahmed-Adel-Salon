from typing import Literal, Optional

from pydantic import BaseModel


class Token(BaseModel):
    access_token: str
    token_type: str


class TokenPayload(BaseModel):
    sub: str | None = None


class LoginRequest(BaseModel):
    username: str
    password: str


class ManagerApprovalRequest(BaseModel):
    """Exchange manager credentials for a short-lived approval token."""

    username: str
    password: str
    purpose: Literal[
        "invoice_create",
        "draft_finalize",
        "shift_close",
        "financial_rules_update",
    ]


class ManagerApproverRead(BaseModel):
    id: int
    username: str
    full_name: Optional[str] = None
    role: Optional[str] = None


class ManagerApprovalResponse(BaseModel):
    approval_token: str
    token_type: str = "manager_approval"
    expires_in_seconds: int
    purpose: str
    approver: ManagerApproverRead
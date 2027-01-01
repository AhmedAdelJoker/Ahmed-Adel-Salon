"""Payslip PKI signing: RSA when a key is configured, HMAC otherwise.

The RSA signature is what makes a printed payslip verifiable evidence
outside this server: anyone with the public key can confirm the figures
were sealed by the salon. These tests pin both modes and the tamper case.
"""

from decimal import Decimal
from types import SimpleNamespace

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from app.core.config import settings
from app.services.payroll_service import payslip_signature_info, verify_payslip_signature


def _record(**overrides):
    fields = dict(
        id=7,
        employee_id=3,
        employee_name_snapshot="PKI Employee",
        period_year=2026,
        period_month=11,
        base_salary=Decimal("5000"),
        commission_amount=Decimal("250.50"),
        bonus_amount=Decimal("0"),
        deduction_amount=Decimal("100"),
        advance_amount=Decimal("0"),
        net_salary=Decimal("5150.50"),
        status="paid",
        payment_method="bank_transfer",
        payment_date=None,
    )
    fields.update(overrides)
    return SimpleNamespace(**fields)


@pytest.fixture
def rsa_keypair(monkeypatch):
    private = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    private_pem = private.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    ).decode()
    public_pem = private.public_key().public_bytes(
        serialization.Encoding.PEM,
        serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode()
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY", private_pem)
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY", "")
    # The dev .env points at real key files; inline settings must win outright.
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY_FILE", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY_FILE", "")
    return private_pem, public_pem


def test_rsa_signature_roundtrip(rsa_keypair):
    record = _record()
    info = payslip_signature_info(record)
    assert info["algorithm"] == "RSA-PKCS1v15-SHA256"
    assert info["signature"].startswith("rsa:")
    assert verify_payslip_signature(record, info["signature"]) is True
    # Deterministic (PKCS1v15): re-signing the same payslip matches.
    assert payslip_signature_info(record)["signature"] == info["signature"]


def test_rsa_signature_detects_tampering(rsa_keypair):
    info = payslip_signature_info(_record())
    tampered = _record(net_salary=Decimal("9999"))
    assert verify_payslip_signature(tampered, info["signature"]) is False


def test_public_key_only_verifies(rsa_keypair, monkeypatch):
    _, public_pem = rsa_keypair
    info = payslip_signature_info(_record())
    # Verification-only deployment: no private key, just the public half.
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY_FILE", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY", public_pem)
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY_FILE", "")
    assert verify_payslip_signature(_record(), info["signature"]) is True
    # And signing without a private key falls back to HMAC rather than failing.
    assert payslip_signature_info(_record())["algorithm"] == "HMAC-SHA256"


def test_hmac_fallback_and_legacy_bare_hex(monkeypatch):
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PRIVATE_KEY_FILE", "")
    monkeypatch.setattr(settings, "PAYROLL_SIGNING_PUBLIC_KEY_FILE", "")
    record = _record()
    info = payslip_signature_info(record)
    assert info["algorithm"] == "HMAC-SHA256"
    assert verify_payslip_signature(record, info["signature"]) is True
    # Bare hex printed by earlier builds still verifies.
    assert verify_payslip_signature(record, info["signature"][5:]) is True
    assert verify_payslip_signature(record, "0" * 64) is False
    assert verify_payslip_signature(record, None) is False
    assert verify_payslip_signature(record, "rsa:not-base64!!") is False

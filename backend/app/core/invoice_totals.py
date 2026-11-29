"""Unified invoice totals, shared by every path that mutates an invoice's
money fields.

Invariant (enforced everywhere):
    total_amount = (subtotal_amount - discount_amount) + tax_amount
    tax_amount   = (subtotal_amount - discount_amount) * tax_rate / 100

The discount-approval and adjustment endpoints used to rewrite
``total_amount = subtotal - discount`` and silently drop VAT. This module is
the single place the arithmetic lives, so all three paths agree and a
regression test can pin the invariant.
"""

from decimal import Decimal

from app.models.invoice import Invoice


def recompute_invoice_totals(invoice: Invoice) -> None:
    """Recompute ``tax_amount`` and ``total_amount`` from the snapshot fields.

    ``discount_amount`` is intentionally *not* touched here — the caller sets
    it (manual discount at creation, requested discount on approval, new
    discount on adjustment). This function only makes VAT and the final total
    consistent with the discount that was just applied.
    """
    subtotal = Decimal(str(invoice.subtotal_amount or 0))
    discount = Decimal(str(invoice.discount_amount or 0))
    tax_rate = Decimal(str(invoice.tax_rate or 0))

    taxable = (subtotal - discount).quantize(Decimal("0.01"))
    tax_amount = (taxable * tax_rate / Decimal("100")).quantize(Decimal("0.01"))
    invoice.tax_amount = tax_amount
    invoice.total_amount = (taxable + tax_amount).quantize(Decimal("0.01"))

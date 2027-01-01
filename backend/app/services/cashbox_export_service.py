"""Server-side cashbox CSV export (Phase 3).

Replaces the browser-side export that fetched at most 500 rows and then
asked the operator to accept a partial file. The query streams
(``yield_per``) so a full-history export never materializes in memory,
and every cell passes the same spreadsheet formula-injection guard the
frontend builder used.
"""

from __future__ import annotations

import csv
import io
from typing import Iterator

_HEADERS = {
    "ar": [
        "رقم الحركة", "التاريخ", "الاتجاه", "النوع", "المبلغ",
        "طريقة الدفع", "المرجع", "المستفيد", "ملاحظات", "الرصيد بعد الحركة", "الحالة", "العملة",
    ],
    "en": [
        "Transaction no.", "Date", "Direction", "Type", "Amount",
        "Payment method", "Reference", "Recipient", "Notes", "Balance after", "Status", "Currency",
    ],
}

_TYPE_LABELS = {
    "ar": {
        "invoice_payment": "تحصيل فاتورة",
        "expense_payment": "دفع مصروف",
        "manual_deposit": "إيداع يدوي",
        "manual_withdraw": "سحب يدوي",
        "opening_balance": "رصيد افتتاحي",
        "closing_balance": "رصيد إغلاق",
        "refund": "استرداد",
        "payroll_payment": "صرف راتب",
        "salary_advance": "سلفة",
        "settlement_correction": "تسوية درج",
    },
    "en": {
        "invoice_payment": "Invoice payment",
        "expense_payment": "Expense payment",
        "manual_deposit": "Manual deposit",
        "manual_withdraw": "Manual withdraw",
        "opening_balance": "Opening balance",
        "closing_balance": "Closing balance",
        "refund": "Refund",
        "payroll_payment": "Payroll payment",
        "salary_advance": "Salary advance",
        "settlement_correction": "Drawer settlement",
    },
}

_METHOD_LABELS = {
    "ar": {"cash": "نقدي", "card": "بطاقة", "bank_transfer": "تحويل بنكي", "wallet": "محفظة"},
    "en": {"cash": "Cash", "card": "Card", "bank_transfer": "Bank transfer", "wallet": "Wallet"},
}


def _cell(value) -> str:
    text = "" if value is None else str(value)
    # Formula-injection guard for free-text cells (notes, references):
    # a leading =,+,-,@ (after whitespace/BOM) would execute in Excel.
    stripped = text.lstrip(" \t\r\n﻿")
    if stripped[:1] in {"=", "+", "-", "@", "|"}:
        return "'" + text
    return text


def _row_line(values) -> str:
    buffer = io.StringIO()
    csv.writer(buffer).writerow([_cell(v) for v in values])
    return buffer.getvalue()


def iter_cashbox_rows(query, locale: str = "ar", currency: str = "") -> Iterator[list]:
    """Yield localized header + one value list per movement (shared by
    the CSV and Excel exporters so both files always agree cell-for-cell)."""
    lang = "en" if str(locale or "ar").lower().startswith("en") else "ar"
    type_labels = _TYPE_LABELS[lang]
    method_labels = _METHOD_LABELS[lang]
    yield list(_HEADERS[lang])
    for tx in query.yield_per(1000):
        voided = bool(tx.is_voided)
        yield [
            tx.transaction_no or f"#{tx.id}",
            tx.transaction_date.isoformat() if tx.transaction_date else "",
            ("وارد" if tx.direction == "in" else "صادر") if lang == "ar" else ("In" if tx.direction == "in" else "Out"),
            type_labels.get(str(tx.type or ""), tx.type or ""),
            tx.amount,
            method_labels.get(str(tx.payment_method or "cash").lower(), tx.payment_method or "cash"),
            tx.reference_no or "",
            tx.recipient_name or "",
            (tx.notes or "").replace("\r", " ").replace("\n", " "),
            tx.balance_after if tx.balance_after is not None else "",
            ("ملغاة" if voided else "معتمدة") if lang == "ar" else ("Voided" if voided else "Approved"),
            currency,
        ]


def iter_cashbox_csv(query, locale: str = "ar", currency: str = "") -> Iterator[str]:
    """Yield the CSV document line by line for a transactions query."""
    rows = iter_cashbox_rows(query, locale=locale, currency=currency)
    yield "﻿" + _row_line(next(rows))
    for values in rows:
        yield _row_line(values)


# Column positions of the numeric cells (amount, balance-after) in a row.
_NUMERIC_COLUMNS = (4, 9)


def build_cashbox_excel(query, locale: str = "ar", currency: str = "") -> bytes:
    """Build an .xlsx workbook (write-only mode; salon-scale exports)."""
    from openpyxl import Workbook

    lang = "en" if str(locale or "ar").lower().startswith("en") else "ar"
    workbook = Workbook(write_only=True)
    sheet = workbook.create_sheet(title="Cashbox" if lang == "en" else "الخزنة")
    sheet.freeze_panes = "A2"
    for row_index, values in enumerate(iter_cashbox_rows(query, locale=locale, currency=currency)):
        if row_index == 0:
            sheet.append(list(values))
            continue
        cells = [
            (float(value) if value != "" and value is not None else value)
            if index in _NUMERIC_COLUMNS
            else _cell(value)
            for index, value in enumerate(values)
        ]
        sheet.append(cells)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()

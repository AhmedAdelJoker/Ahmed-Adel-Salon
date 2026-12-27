# IMPLEMENTATION BATCH 17 — Stale invoice PDF after money-changing decisions (INV-05)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل يلا»).
**النطاق:** إبطال مرجع PDF المخزّن عند أي قرار يغيّر مضمون الفاتورة.

> **ملاحظة على الاختيار:** REC-05 (توحيد walk-in) مؤجل لأنه بحجم L ويحتاج قرار منتج: تذكرة `walk_in_queue` أم موعد `fast-walkin` هو النموذج الأم؟ لا أصمم نموذج بيانات بالنيابة عنك. نُفذ بدلًا منه بند High محدد وواضح.

---

## 1) السبب الجذري

- `GET /invoices/{id}/pdf` يعيد استخدام `invoice.pdf_path` إن وُجد الملف (`invoices.py:193-197`)، و`POST /send-whatsapp-pdf` يرسل الملف المخزّن مباشرة بلا إعادة توليد (`invoices.py:1323-1339`).
- اعتماد تعديل فاتورة (خصم/طريقة دفع/إلغاء/إرجاع) أو اعتماد خصم من طابور الخصومات يغيّر الإجماليات لكنه لا يمسح `pdf_path` → العميل يستلم أو يحمّل وثيقة بالإجمالي القديم أو فاتورة ملغاة كأنها سارية.

## 2) التغييرات (4 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` | بعد تطبيق أي طلب معتمد (كل الأنواع تغيّر الإجمالي أو طريقة الدفع أو الصلاحية): `invoice.pdf_path = None`. |
| `backend/app/api/v1/endpoints/discount_approvals.py` | بعد `recompute_invoice_totals` في اعتماد الخصم: `invoice.pdf_path = None`. |
| `backend/tests/test_invoice_void_reversal.py` | الإرجاع الجزئي: يُضبط PDF قديم قبل الاعتماد ويُثبت أنه أُبطل بعده. |
| `backend/tests/test_discount_approvals.py` | اختبار جديد: اعتماد خصم يُبطل الـ PDF المخزّن. |

**السلوك بعد الإصلاح:** التحميل التالي يعيد التوليد بالإجماليات الحالية، والإرسال عبر واتساب يرفض (404) حتى يُعاد التوليد — أفضل من إرسال وثيقة خاطئة.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest test_invoice_void_reversal.py test_discount_approvals.py test_month_lock_timezone.py` | **7 passed** |
| انحدار: `test_p0_security_regressions.py test_approvals_summary.py test_daily_summary.py` | **73 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/invoice_adjustment_requests.py `
  backend/app/api/v1/endpoints/discount_approvals.py `
  backend/tests/test_invoice_void_reversal.py `
  backend/tests/test_discount_approvals.py
```

لا تغييرات schema ولا بيانات (الملفات القديمة تبقى على القرص بلا مرجع).

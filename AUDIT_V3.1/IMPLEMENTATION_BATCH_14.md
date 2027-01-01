# IMPLEMENTATION BATCH 14 — POS shift ordering & attribution (POS-02, POS-03)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل يلا»).
**النطاق:** إنشاء الفاتورة اليدوية/POS — ترتيب Idempotency أمام بوابة الوردية، وتوحيد إسناد الوردية بين البوابة والفاتورة والمدفوعات.

---

## 1) السبب الجذري

- **POS-02:** كان `get_current_active_shift` (بوابة الوردية) يُنفَّذ قبل قراءة مفتاح Idempotency. إعادة إرسال فاتورة **نُفذت فعلًا** (طابور أوفلاين/مهلة شبكة) بعد إغلاق الوردية كانت تُرفض 400 رغم وجود الفاتورة، فتبقى عالقة في الطابور والفلوس بالفعل في الدرج.
- **POS-03:** بوابة الوردية (`get_current_active_shift`) تسمح للمدير بالبيع على وردية الكاشير المفتوحة، بينما `current_shift_for` (التي تختم الفاتورة والمدفوعات) كانت تبحث عن وردية المستخدم نفسه فقط → `shift_id = NULL` للفاتورة والدفعات، فتغيب عن تسوية تلك الوردية.

## 2) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/invoices.py` | كتلة التحقق من Idempotency وإعادة العرض نُقلت إلى أول الـ handler قبل الإغلاق التلقائي وبوابة الوردية وقفل الشهر. |
| `backend/app/services/pos_checkout_service.py` | `current_shift_for` صار بنفس سياسة `get_current_active_shift`: وردية المستخدم أولًا، ثم للمالك/المدير/الأدمن الوردية المفتوحة الوحيدة في الصالون. |
| `backend/tests/test_invoice_create.py` | اختباران: (1) إعادة إرسال نفس المفتاح تنجح بعد تفعيل بوابة الوردية (TESTING=False) وعدم وجود وردية، بينما بيع جديد يُرفض 400؛ (2) مدير يبيع على وردية الكاشير المفتوحة → `invoice.shift_id` وكل `invoice_payments.shift_id` = وردية الكاشير. |

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest tests/test_invoice_create.py` | **23 passed** |
| انحدار: `test_pos_concurrency_sqlite + test_pos_cashier_contract + test_shift_money_integrity + test_invoice_archive` | **24 passed** |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/invoices.py `
  backend/app/services/pos_checkout_service.py `
  backend/tests/test_invoice_create.py
```

لا تغييرات schema ولا بيانات.

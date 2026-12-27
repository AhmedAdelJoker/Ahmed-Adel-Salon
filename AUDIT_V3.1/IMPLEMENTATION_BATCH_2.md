# IMPLEMENTATION BATCH 2 — Drawer accuracy after cash refunds (POS-01)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل») على السياسة الموصى بها: عدم المساس بصفوف الدفع التاريخية.
**النطاق:** إصلاح حساب النقد المتوقع في الدرج بعد الإرجاع الجزئي. **لم** يتضمن سياسة رصيد الفاتورة (INV-03) — قرار محاسبي ما زال مفتوحًا.

---

## 1) السبب الجذري

1. عند اعتماد إرجاع جزئي، تُنشأ حركة نقد **خارجة** (`invoice_return`) بينما تبقى صفوف `invoice_payments` كما هي (العميل دفع المبلغ كاملًا فعلًا).
2. `expected_closing_cash = opening + cash_sales − cash_expenses`، و`cash_sales` تُحسب من صفوف الدفعات → المبلغ المرجع لا يُخصم، فيظهر عجز وهمي بمقدار الإرجاع عند كل إرجاع نقدي.
3. `create_cash_transaction` كان يسند حركة الإرجاع إلى **وردية الفاتورة الأصلية** (غالبًا مغلقة) لا إلى الوردية المفتوحة التي خرج منها النقد.

## 2) التغييرات (5 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/services/pos_shift_service.py` | `_refund_cash_conditions` + استعلام الإرجاعات النقدية في `shift_window_totals` و`shift_window_totals_batch`، وخصمها من `expected_closing_cash`، وإضافة الحقل `cash_refunds` (إضافة متوافقة). `recompute_shift_totals` و`_close_shift` أصبحا يستخدمان `totals["expected_closing_cash"]` مباشرة بدل إعادة تركيب المعادلة يدويًا. |
| `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` | حركة الإرجاع تُسند إلى الوردية المفتوحة الحالية (`shift_id`) لأن النقد يخرج من درجها. |
| `frontend/src/pages/cashier/POS/components/ShiftSidebar.tsx` | الحساب الاحتياطي المحلي للنقد المتوقع يخصم `cash_refunds` أيضًا (القيمة الرسمية تظل من الخادم). |
| `backend/tests/test_shift_cash_refunds.py` | جديد: إرجاع نقدي يُخصم، إرجاع بطاقة لا يُخصم، تطابق single/batch، وإرجاع خارج النافذة يُتجاهل. |
| `backend/tests/test_invoice_void_reversal.py` | اختبار الإرجاع الجزئي يؤكد أن حركة الإرجاع تحمل `shift_id` للوردية المفتوحة. |

**قواعد:** الإرجاع يُخصم فقط إذا كان `payment_method = cash` وغير ملغى، ضمن نافذة الوردية، وبنفس قاعدة الإسناد (shift link أولًا ثم creator+window للصفوف القديمة).

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest tests/test_shift_cash_refunds.py tests/test_invoice_void_reversal.py tests/test_phase1_reports_perf.py tests/test_pos_cashier_contract.py` | **32 passed** |
| `pytest` على الورديات/الخزنة (7 ملفات: money integrity, lifecycle, pos_shifts, close policy, auto lock, cashbox insights, reconciliation) | **51 passed** |
| `pytest tests/test_daily_summary.py` | **50 passed** |
| `npm run typecheck` | ناجح |

## 4) التراجع

```powershell
git checkout -- backend/app/services/pos_shift_service.py `
  backend/app/api/v1/endpoints/invoice_adjustment_requests.py `
  backend/tests/test_invoice_void_reversal.py `
  frontend/src/pages/cashier/POS/components/ShiftSidebar.tsx
Remove-Item backend/tests/test_shift_cash_refunds.py
```

لا تغييرات schema ولا بيانات → لا حاجة لتراجع قاعدة بيانات.

## 5) ما لم يُنفذ (بانتظار قرارك) — INV-03

رصيد الفاتورة بعد الإرجاع: `total` يقل و`invoice_payments` يبقى → المتبقي المعروض يصبح سالبًا، وكذلك `collected` في التقارير المالية. الخيارات:

1. **صفوف دفعة تعويضية سالبة** — تُصلح الرصيد لكنها تغيّر إعادة حساب الورديات القديمة إن لم تُقيَّد بنافذة الاستلام.
2. **`refunded_amount` مشتق للعرض** (حساب المتبقي = total − paid + refunded) مع إبقاء صفوف الدفع — يصلح الشاشات والتقارير دون مساس بالتاريخ، لكنه يغيّر عدة مستهلكين.
3. **Credit note منفصل** — أنظف محاسبيًا وأكبر تنفيذًا (فاتورة/مستند جديد وتقارير إيراد جديدة).

ترشيحي: **2** أولًا (منخفض المخاطر، يصلح العرض والتقارير)، ثم دراسة credit note لاحقًا إن كان مطلوبًا للامتثال.

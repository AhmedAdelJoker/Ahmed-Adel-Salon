# مراجعة الباك-إند وقاعدة البيانات — `/owner/daily-summary`

**الحالة: منفذ (W0–W4) — في انتظار مراجعتك قبل الدمج.**

التاريخ: 2026-11-26 · النطاق: نقطة النهاية `GET /api/v1/pos-shifts/daily-summary` · `backend/app/schemas/pos_shift.py` · `backend/app/services/pos_shift_service.py` · `backend/app/core/clock.py` · نماذج `Invoice` / `Expense` / `PosShift` · مخطط SQLite وPostgreSQL · استهلاك الواجهة في `frontend/src/features/daily-summary`.

الصفحة نفسها أُعيد تصميمها في الجلسة السابقة (الواجهة فقط). هذا التقرير يتناول ما خلفها: **هل الأرقام التي تعرضها الصفحة هي أرقام الصالون فعلًا؟** الجواب المختصر: في خمس حالات موثّقة لا.

---

## ١. المنهجية

- **فحص ساكن** لكل طبقة: من نقطة النهاية → الخدمة المشتركة `shift_window_totals` → ساعة الصالون `app/core/clock.py` → النماذج والعلاقات → المخطط.
- **تشغيل فعلي لكود النهاية نفسه**: سكريبت أدلة على قاعدة SQLite مؤقتة ينادي `get_daily_summary` مباشرةً ويطبع ما ستراه الصفحة حرفيًا (المستخرج في الواجهة + ما يرد في الـ payload).
- **مخطط حقيقي**: نسخة احتياطية فعلية `backend/backups/salon_pro_pre_unique_ref_20261121_213909.db` (٣٦ فاتورة · ١٠ مصروفات · ٤٩ وردية) — عليها `alembic upgrade head` ثم `alembic check`، و`EXPLAIN QUERY PLAN` على الاستعلامات الثلاثة التي تنفّذها الصفحة.
- **تنفيذ هذه الجلسة**: W0–W4 من التقرير مُطبَّقة في الكود ومُثبَتة بالاختبارات (انظر §١.٥ أدناه).

> ملاحظة: تقرير 2026-11-20 (فحص الصفحات الست) عدّد P0-1 (`getToday`) وP0-2/P0-3 (المُلغاة والمصروفات) على هذه الصفحة — وهي **مُصلَحة فعلًا** اليوم (تحقّقت: `todayKey()` تستخدم `getToday()`، والـ ledger يستبعد `is_closed`، والمصروفات بـ`expense_date`). ما يلي هو ما **بقي أو ظهر** بعد ذلك الإصلاح.

---

## ١.٥. ما تم تنفيذه في هذه الجلسة (W0–W4)

**W0 — المخطط والفهارس** (إيقاف `alembic check` من حذف فهارس الصفحة):
- `backend/app/models/pos_shift.py`: أُضيف `Index("ix_pos_shifts_opened_at", "opened_at")`.
- `backend/app/models/invoice.py`: أُضيف `ix_invoices_draft_created`، `ix_invoices_customer_created`، `ix_invoices_customer`.
- `backend/app/models/expense.py`: أُضيف `ix_expenses_created_at`، `ix_expenses_category_created_at`، `ix_expenses_payment_method`، `ix_expenses_status`.
- `backend/alembic/versions/x9z8y7w6v5u4_restore_daily_summary_indexes.py`: migration مضاف (idempotent عبر `inspect`) يُعيد هذه الفهارس على القواعد القائمة.

**W1 — مصدر الحقيقة في `/pos-shifts/daily-summary`**:
- `backend/app/services/pos_shift_service.py`: `shift_window_totals` تستبعد الآن `Invoice.is_closed == False` (الفاتورة الملغاة لا تدخل إيراد الوردية).
- `backend/app/api/v1/endpoints/pos_shifts.py`: الإيراد من دفتر الفواتير عبر `func.sum`/`func.count` SQL (وليس تحميل كل الصفوف في بايثون)؛ الورديات المفتوحة تُحسب حياً عبر `shift_window_totals(..., shift_id=...)` مع fallback `(user, window)`؛ المصروفات تُرشّح بـ `Expense.business_date == target_date` (تاريخ خالص، لا نافذة UTC); `joinedload(Expense.created_by_user)` يُلغي N+1.
- `backend/app/schemas/pos_shift.py`: `DailySummaryShiftRead` تحمل `opening_cash/expected_closing_cash/actual_closing_cash/cash_difference`؛ `DailySummaryTotals` تحمل `cash_expenses/non_cash_expenses/pending_expenses_*`.
- `backend/app/api/v1/endpoints/pos_shifts.py`: إجمالي المصروفات على المعتمدة فقط، التقسيم النقدي على نفس الأساس، pending كسطر مستقل («بانتظار الاعتماد»).

**W2 — نموذج البيانات**:
- `backend/app/core/invoice_totals.py` (جديد): دالة موحّدة `recompute_invoice_totals(invoice)` تفرض `total_amount = (subtotal − discount) + tax_amount`.
- `backend/app/api/v1/endpoints/discount_approvals.py` و`invoice_adjustment_requests.py`: استُبدِل `total_amount = subtotal − discount` (يسقط الضريبة) باستدعاء الدالة الموحّدة.
- `backend/app/models/expense.py`: `amount` من `Float` إلى `Numeric(12,2)`؛ أُضيف `business_date` (`DATE`) مع فهرس `ix_expenses_business_date`.
- `backend/app/schemas/expense.py`: `amount: Decimal`، `business_date: Optional[date]`؛ `ExpenseSummary.total_amount` و`ExpenseArchiveResponse.total_amount` أصبحت `Decimal`.
- `backend/app/api/v1/endpoints/expenses.py`: `create_expense` يضبط `business_date`؛ القائمة والملخص تُرشّح على `business_date`.
- `backend/app/api/v1/endpoints/pos_shifts.py`: المصروفات تُرشّح بـ `business_date == target_date` (إصلاح P0-3 للصفحة؛ لا ينزلق midnight إلى اليوم السابق في أي منطقة زمنية).
- `backend/app/api/v1/endpoints/expense_edit_requests.py`: `_snapshot` يحول `Decimal` → `float` قبل الكتابة في عمود JSON (تجنب 500).
- `backend/alembic/versions/y8x7w6v5u4t3_expense_business_date_numeric_amount.py`: migration يُضيف `business_date`، يُحَوِّل `amount` إلى `Numeric(12,2)`، ويُرحِّل البيانات (`business_date = DATE(expense_date)`).

**W3 — عقد v2 + واجهة تعتمد على `summary` فقط**:
- `backend/app/schemas/pos_shift.py`: `DailySummaryTotals` تحمل الآن `ledger_total_sales`، `gross_sales`، `discount_total`، `tax_total`، `net_sales`، `cash_sales/card_sales/split_sales`، `refunds_total`، `attributed_sales`، `unattributed_sales`، `open_shift_count`، `timezone`، `currency`، `generated_at`، `day_state`.
- `backend/app/api/v1/endpoints/pos_shifts.py`: كل هذه تُحسب من SQL (incl. payment-method split، `day_state`، التايمزون، العملة، الطابع الزمني).
- `frontend/src/features/daily-summary/utils.ts`: `calcDaySales` تُعيد `summary.total_sales` (مصدر الحقيقة، لا صفوف الورديات) — حل جذري P0-1؛ `calcDiscountsRefunds` تقرأ `summary.discount_total` (لم تعد «—» دائمًا) — P1-2؛ `calcExpenseSplitByMethod` تأخذ التقسيم من `summary` إن وُجد.
- `frontend/src/features/daily-summary/types.ts`، `labels.ts` (`pendingExpensesLine`)، `print.ts` (التذييل من `generated_at`/`currency`): الحقول الجديدة وسطر «بانتظار الاعتماد» في سياق مصروفات.
- `frontend/src/pages/owner/DailySummaryReport.tsx`: الإيراد وكل KPI من `summary` مباشرة.

**W4 — اختبارات انحدار** (10 اختبارات جديدة في `backend/tests/test_daily_summary.py`):
P0-1 الإيراد = الدفتر عند فاتورة خارج أي وردية · P0-2 ledger يستبعد الملغاة · P0-3 필تر `business_date` · P0-4 التقسيم النقدي على المعتمدة فقط · P0-5 `total = (subtotal − discount) + tax` · P1-1 `cash_difference` في صف الوردية · P1-3 توثيق gap الوردية عبر منتصف الليل (السلوك الحالي) · P2-4 `day_state = future` للتاريخ المستقبلي · P2-3 `generated_at`/`currency`/`timezone` في payload · P2-1 النماذج تعلن فهارس migrations على قاعدة في الذاكرة.

### نتائج التحقق
| الفحص | النتيجة |
|---|---|
| `pytest tests/test_daily_summary.py` | ✅ 19/19 |
| `pytest tests/test_expense_edit_approval.py` | ✅ 4/4 |
| `npm run typecheck` (frontend) | ✅ نظيف |
| `vitest` (i18n, rtl-logical-spacing, page-shell) | ✅ 15/15 |
| `npx impeccable detect` على الملفات المغيّرة | ✅ نظيف |

---

## ٢. الخلاصة التنفيذية

---

## ٢. الخلاصة التنفيذية

| # | الشدّة | العيب | الأثر المباشر على الصفحة | الملف |
|---|---|---|---|---|
| P0-1 | 🔴 أرقام | مصدران للإيراد: الصفحة تجمع الورديات، والفاتورة/الفواتير من دفتر الفواتير | «إيراد اليوم» قد يقرأ **٠** بينما الفاتورة = ١ | `features/daily-summary/utils.ts:41` + `pos_shifts.py:486` |
| P0-2 | 🔴 أرقام | الفواتير الملغاة (void) تدخل إيراد الوردية ولا تدخل الدفتر | الصفحة تعرض **مبلغًا ملغى** كإيراد | `services/pos_shift_service.py:112` |
| P0-3 | 🔴 أرقام | `expense_date` تاريخ عمل محلي يُقارَن بنافذة UTC | المصروف ينزلق **لليوم التالي/السابق** لأي توقيت غير +٢/+٣ | `pos_shifts.py:481` + `models/expense.py:18` |
| P0-4 | 🔴 أرقام | تقسيم النقدية/غير النقدية يحسب كل الصفوف، والإجمالي يحسب المعتمد فقط | بلاطتان متعارضتان: **٦٠٠ نقدية** و**١٠٠ مصروفات** | `utils.ts:122` + `pos_shifts.py:537` |
| P0-5 | 🔴 أرقام | اعتماد الخصم بعد الفاتورة يُسقط ضريبة القيمة المضافة من الإجمالي | الإيراد يقلّ بقيمة الضريبة **لحظة تفعيل الضريبة** | `discount_approvals.py:151` + `invoice_adjustment_requests.py:149` |
| P1-1 | 🟠 سلوك | شارة «فائض/عجز» لا يمكن أن تظهر أبدًا | الميزة جاهزة في الواجهة والبيانات موجودة، لكن الـ schema لا يمرّرها | `schemas/pos_shift.py:90` |
| P1-2 | 🟠 سلوك | بلاطة «الخصومات والاستردادات» تبقى «—» دائمًا | البيانات موجودة ولا تُجمَّع | `utils.ts:154` |
| P1-3 | 🟠 سلوك | الورديات تُرشَّح بـ`opened_at` فقط | وردية عبر منتصف الليل تظهر في يوم واحد فقط | `pos_shifts.py:472` |
| P1-4 | 🟠 سلوك | لا رابط بين المصروف ودرج النقدية | الصفحة لا تستطيع قول أي درج خرج منه المصروف | `models/expense.py` |
| P1-5 | 🟠 بيانات | `expenses.amount` عمود **Float** لا `Numeric` | فاصلة عائمة في عمود مصروفات | `models/expense.py:13` |
| P1-6 | 🟠 بيانات | ثلاث اتفاقيات مختلفة لنفس العمود `expense_date` | العمود يعني ثلاثة أشياء | `expenses.py:546` + `models/expense.py:18` |
| P1-7 | 🟠 أداء | تحميل كل فواتير اليوم في الذاكرة للجمع | يكلّف مع نمو اليوم | `pos_shifts.py:486` |
| P2-1 | 🟡 مخطط | انزياح فهارس بين الموديلات والمُهاجِرات | `alembic revision --autogenerate` **يحذف** فهارس الصفحة | `models/pos_shift.py:14` |
| P2-2 | 🟡 أداء | `joinedload` ناقص على قائمة المصروفات | استعلام إضافي لكل مُنشئ مختلف | `pos_shifts.py:481` |
| P2-3 | 🟡 عقد | لا `generated_at` ولا عملة ولا حالة لليوم | التذييل المطبوع يستخدم **ساعة المتصفح** | `schemas/pos_shift.py:111` |
| P2-4 | 🟡 سلوك | يوم مستقبلي يعود بتقرير «لا أنشطة» | لا يُميَّز «لم يبدأ بعد» | `pos_shifts.py:452` |
| P2-5 | 🟡 توحيد | تحليل التاريخ مكرَّر بدل `parse_day_window` | ازدواج في منطق «اليوم» | `pos_shifts.py:458` |
| P2-6 | 🟡 تدقيق | لا أثر قراءة لتقرير المالية | شاشة مالية بلا سجل | `pos_shifts.py:452` |

**الحكم:** الواجهة أُعيد تصميمها وهي جاهزة، لكن **طبقة البيانات تعطي رقمين مختلفين لنفس الحقيقة** في خمس مواضع. قبل أن تُعتبر الصفحة «محترفة» يجب توحيد مصدر الحقيقة في الخادم — كل دقّة إضافية في الواجهة فوق أرقام غير متسقة لا تُخفي المشكلة.

---

## ٣. العيوب الحرجة (P0) — بالأدلة

### P0-1 · مصدران للإيراد ⇒ «إيراد اليوم» قد يقرأ صفرًا

**الأدلة** (سيناريو: وردية مغلقة + فاتورة أُصدرت بعد الإغلاق بلا وردية):

```
summary.total_sales (دفتر الفواتير) = 200.00
summary.invoice_count                = 1
صفوف الورديات                       = [(1, 0, 0)]
>>> الإيراد الذي تعرضه الصفحة        = 0.0
>>> عدد الفواتير الذي تعرضه الصفحة  = 1
>>> متوسط الفاتورة                   = 0.0
```

الصفحة تقول: **إيراد ٠ · فاتورة ١ · متوسط ٠** — والخلل ليس في الدفتر، بل في قاعدة الواجهة `calcDaySales()`:

```ts
// frontend/src/features/daily-summary/utils.ts:41
export function calcDaySales(data) {
  if (!data) return 0;
  const shifts = data.shifts || [];
  if (shifts.length === 0) return Number(data.summary?.total_sales || 0);
  return calcShiftSalesTotal(shifts);   // ← يُهمل دفتر الفواتير ما دام هناك أي وردية
}
```

**السبب الجذري:** صفوف الورديات مبنية على (أ) لقطة مختومة `PosShift.total_sales` أو (ب) نافذة `(user_id, opened_at..end)` — وكلاهما **ينسب** الفاتورة إلى وردية. أي فاتورة خارج نافذة أي وردية (زبون عابر بعد الإغلاق، فاتورة موظف بلا وردية، فاتورة موظف آخر) تبقى في الدفتر ولا تدخل أي صف → تسقط من العنوان. وفي الوقت نفسه `invoice_count` يأتي من الدفتر ⇒ **متوسط الفاتورة = نسبة بين مجموعتين مختلفتين**.

**الاقتراح (مصدر حقيقة واحد في الخادم):**

1. كل وردية تُحسب من **دفتر الفواتير** بنفس فلاتر الملخّص (`is_draft=0`, `is_closed=0`)، والإسناد عبر `Invoice.shift_id` (الموجود أصلًا)، مع الرجوع إلى `(user, window)` فقط للصفوف القديمة التي `shift_id IS NULL`.
2. الخادم يردّ ثلاثة أرقام: `ledger_total_sales` (الدفتر)، `attributed_sales` (المسنَد للورديات)، `unattributed_sales` (الفرق).
3. الصفحة تعرض `ledger_total_sales` كعنوان، وتعرض الفرق كسطر «فاتورة خارج وردية: ٢٠٠» — بدل إخفائه. هذا أسرع طريق لثقة المالك: **الرقم المُعلن = رقم الدفتر، والفرق مُعلن لا مدفون**.

### P0-2 · الفواتير الملغاة (void) تدخل إيراد الوردية ولا تدخل الدفتر

**الأدلة** (فاتورة ١٠٠ أُلغيت بعد إغلاق الوردية):

```
summary.total_sales (دفتر الفواتير) = 0
summary.invoice_count                = 0
صفوف الورديات                       = [(1, 100, 1)]
>>> الإيراد الذي تعرضه الصفحة        = 100.0
```

**السبب الجذري:** لقطة الوردية تُختم وقت الإغلاق، والإلغاء يحدث **بعده**، فلا تُمسّ اللقطة. وحتى حساب الورديات المفتوحة حيًّا لا يستبعد الملغاة:

```python
# backend/app/services/pos_shift_service.py:112
invoice_conditions = [
    Invoice.created_at >= lower,
    Invoice.created_at <= upper,
    Invoice.is_draft == False,     # ← لا يوجد is_closed
]
```

بينما الـ ledger في نقطة النهاية يستبعدها (`pos_shifts.py:491`). النتيجة: **الوردية تقول ١٠٠، والدفتر يقول ٠، والصفحة تختار الوردية**.

**الاقتراح:**

- إضافة `Invoice.is_closed == False` إلى `shift_window_totals` (فتُستبعد المبالغ الملغاة من حساب «النقدية المتوقعة» في الـ POS أيضًا — وهو الصواب).
- في مسار الإلغاء (`invoice_adjustment_requests.py:157`) يُرفَق بـ`invoice.shift_id` تعديل للّقطة: إمّا تُنقص `total_sales` وإمّا يُوضع علم `has_voids` مع تاريخه.
- في تقرير اليومية: **لا تُعتمد اللقطة المختومة كمرجع وحيد** — يُعاد حساب اليوم من الدفتر (نفس P0-1)، واللقطة تبقى دليلًا تاريخيًا.

### P0-3 · `expense_date`: تاريخ عمل محلي يُقارَن بنافذة UTC ⇒ المصروف ينزلق ليوم آخر

**الأدلة** (نفس المصروف، تاريخ العمل = 2026-11-26):

```
tz=Africa/Cairo     نافذة UTC: [2026-11-25 22:00, 2026-11-26 21:59:59.999999]  → داخل؟ True
tz=Asia/Dubai       نافذة UTC: [2026-11-25 20:00, 2026-11-26 19:59:59.999999]  → داخل؟ True
tz=America/New_York نافذة UTC: [2026-11-26 05:00, 2026-11-27 04:59:59.999999]  → داخل؟ False
```

والنتيجة من طرف إلى طرف (نفس الصف، تقرير 25 و26):

```
America/New_York → تقرير 2026-11-26: total_expenses = 0
America/New_York → تقرير 2026-11-25: total_expenses = 100   ← المصروف ظهر في اليوم السابق
```

**السبب الجذري:** `expense_date` عمود `DATETIME` يحمل **تاريخ عمل** (لا لحظة)؛ الواجهة ترسله كمنتصف ليل محلي:

```ts
// frontend/src/features/expenses/hooks/useExpensesData.ts:316
expense_date: `${formData.expense_date || salonToday()}T00:00:00`,
```

ونقطة النهاية تقارنه بنافذة **UTC**:

```python
# backend/app/api/v1/endpoints/pos_shifts.py:470-484
start_of_day, end_of_day = salon_day_bounds_utc(target_date)   # حدود UTC
expenses = db.query(Expense).filter(
    Expense.expense_date >= start_of_day,
    Expense.expense_date <= end_of_day
).all()
```

منتصف ليل أي توقيت إزاحة سالبة يقع **قبل** بداية النافذة ⇒ ينزلق لليوم السابق. `SALON_TIMEZONE` قابل للضبط (`app/core/clock.py:29`)، واتجاه المنتج «صالون واحد اليوم، كثيرون غدًا».

**اقتراح مستهدف (مقترح المخطط):** `expenses.expense_date` ⇒ عمود **DATE** جديد اسمه `business_date` (تاريخ عمل بلا ساعة)، ويبقى `created_at` لحظة UTC الفعلية للدخول. عندها: `Expense.business_date == target_date` — بسيطة، وحاسمة، ومتسقة مع كل التقارير.

**احتواء فوري (بلا migration):** قارن تاريخ العمل في الساعة التي كُتب بها (حدود يوم محلي)، أو استعمل `parse_day_window` بعد تعديله ليحترم عرف «اليوم».

### P0-4 · تقسيم النقدية/غير النقدية يحسب صفًا أكثر من الإجمالي ⇒ بلاطتان متعارضتان

**الأدلة** (مصروف معتمد ١٠٠ نقدي + مصروف بانتظار الاعتماد ٥٠٠ نقدي):

```
>>> بلاطة النقدية في الصفحة        = 600.0
>>> بلاطة المصروفات في الصفحة       = 100.0
```

**السبب الجذري:** الواجهة تشتق التقسيم من كل الصفوف المُعادة؛ الخادم يجمع المعتمد فقط:

```ts
// frontend/src/features/daily-summary/utils.ts:122
export function calcExpenseSplitByMethod(expenses) {
  for (const expense of expenses) {      // ← لا يفلتر الحالة
    if (method === "cash") cash += amount; else nonCash += amount;
  }
}
```
```python
# backend/app/api/v1/endpoints/pos_shifts.py:537-544
total_expenses=sum(... if (e.status or "") in ("approved", "recorded")),
```

**الاقتراح:** الخادم يردّ `cash_expenses` / `non_cash_expenses` **على أساس المعتمد فقط**، و`pending_expenses_total` و`pending_expenses_count` كسطر مستقل («بانتظار الاعتماد: ٥٠٠ — ١ بند»). عندها تتفق كل بلاطات المصروفات على نفس الأساس، ويبقى السطر المعلّق **ظاهرًا ومعروفًا** بدل أن يفسد نسبة «المصروفات من الإيرادات».

### P0-5 · اعتماد الخصم بعد الفاتورة يُسقط ضريبة القيمة المضافة

**المساران** متطابقان في الخطأ:

```python
# backend/app/api/v1/endpoints/discount_approvals.py:150-151
invoice.discount_amount = requested_discount
invoice.total_amount = subtotal - requested_discount          # ← بلا ضريبة
```
```python
# backend/app/api/v1/endpoints/invoice_adjustment_requests.py:148-149
invoice.total_amount = subtotal - new_discount               # ← بلا ضريبة
```

بينما مسار الإنشاء يضيف الضريبة:

```python
# backend/app/api/v1/endpoints/invoices.py:603-610
taxable_amount = (total_amount - total_manual_discount).quantize(...)
tax_amount = (taxable_amount * tax_rate / 100).quantize(...)
final_amount = (taxable_amount + tax_amount).quantize(...)
```

**الأثر:** بعد اعتماد خصم تصبح الفاتورة داخليًا غير متسقة (`total ≠ subtotal − discount + tax`)، وكل تقرير يقرأ `total_amount` — ومنها تقرير اليومية — يقلّ الإيراد بقيمة الضريبة. **حالة اليوم:** `tax_rate = 0`، وكل فواتير القاعدة الحيّة `tax_amount = 0` (تحقّقت من قاعدة النسخة الاحتياطية) ⇒ العيب **خامد**، ويستيقظ يوم تفعيل الضريبة.

**اقتراح:** توحيد دالة واحدة `recompute_invoice_totals(invoice)` في `app/core/` تستدعيها كل المسارات الثلاثة، مع اختبار انحدار: `total_amount == subtotal - discount + tax` لكل فاتورة. ونفس الدالة تعالج أن `discount_amount` يُستبدل بالخصم اليدوي فقط فيفقد **خصم الولاء** من سجل الفاتورة (وهو سبب إضافي لظهور «الخصومات والاستردادات» كـ«—» في الصفحة).

---

## ٤. العيوب المتوسطة (P1)

### P1-1 · شارة «فائض/عجز» لا يمكن أن تظهر

الواجهة جاهزة تمامًا:

```tsx
// frontend/src/features/daily-summary/ShiftRow.tsx
const openingCash = shift.opening_cash != null ? formatCurrency(shift.opening_cash) : null;
const closingCash = shift.actual_closing_cash != null ? ... : null;
const surplusLabel = ... surplus > 0 ? labels.surplus : labels.shortage;
```

والخادم يختم `expected_closing_cash` و`actual_closing_cash` وقت الإغلاق (`pos_shifts.py:359-368`)، و`opening_cash` يُختم عند فتح الوردية (`pos_shifts.py:199`) — لكن `DailySummaryShiftRead` لا يمرّر أيًّا منها:

```python
# backend/app/schemas/pos_shift.py:90
class DailySummaryShiftRead(BaseModel):
    id: int; status: str; opened_at: datetime; closed_at: Optional[datetime] = None
    total_sales: Decimal = Decimal("0"); invoice_count: int = 0
    user: Optional[DailySummaryUserRead] = None
    # ← ينقص: opening_cash, expected_closing_cash, actual_closing_cash, discount_total
```

**إصلاح بمخطط فقط (بلا migration):** أضف الحقول الأربعة ← تظهر فورًا معلومة «العجز/الفائض» لكل وردية، وهي أهم معلومة في تقرير الإغلاق.

### P1-2 · بلاطة «الخصومات والاستردادات» تُرجع دائمًا `null`

```ts
// frontend/src/features/daily-summary/utils.ts:154
export function calcDiscountsRefunds(_report): number | null { return null; }
```

البيانات موجودة: `PosShift.discount_total` (مختوم)، `Invoice.discount_amount`، `InvoiceAdjustmentRequest.request_type = 'void'`. المقترح في الـ payload: `discount_total`، `tax_total`، `net_sales` (قبل الضريبة)، `refunds_total` (طلبات الإلغاء المعتمدة) — وهي أرقام يطلبها المحاسب أولًا.

### P1-3 · الورديات تُرشَّح بـ`opened_at` فقط

```python
PosShift.opened_at >= start_of_day, PosShift.opened_at <= end_of_day
```

وردية فُتحت ٢٣:٥٠ وأُغلقت ٠١:٠٠ تظهر في يوم الافتتاح فقط، ووردية فُتحت قبل بداية النافذة تختفي من اليوم التالي بينما فواتيرها تبقى في الدفتر ⇒ نفس عدم تطابق P0-1. المقترح: ترشيح بالت overlap (`opened_at <= end AND (closed_at IS NULL OR closed_at >= start)`) + علم `spans_midnight` و`continues_from_previous_day`.

### P1-4 · لا رابط بين المصروف ودرج النقدية

`expenses` بلا `shift_id` ولا `cash_transaction_id` في الـ payload؛ لا يستطيع التقرير أن يقول «خرج من درج كاشير فلان». المشروع يملك أصلًا **دفتر الصندوق** `cash_transactions` (مع `reference_type`/`reference_id` وسكربت تعبئة رجوعية: `backend/scripts/backfill_expense_cash_transactions.py`). التوصية: تقرير اليومية **يُسوّي مع دفتر الصندوق** بدل إعادة اشتقاق الدرج من الفواتير والمصروفات — مصدران لا مصدر واحد.

### P1-5 · `expenses.amount` عمود Float

```python
# backend/app/models/expense.py:13
amount = Column(Float, nullable=False)
```

كل أعمود المال الأخرى `Numeric(10,2)`؛ الفاصلة العائمة تعني تقريبًا في قاعدة المصروفات (`ExpenseRead.amount: float` ينشرها في الـ API). المقترح: migration إلى `Numeric(12,2)` + `ExpenseRead.amount: Decimal` + `ExpenseSummary.total_amount: Decimal`.

### P1-6 · ثلاث اتفاقيات لنفس العمود

| المسار | ما يُكتب في `expense_date` |
|---|---|
| `server_default=func.now()` (DB) | لحظة UTC الآن |
| `expenses.py:546` `payload.expense_date or datetime.now()` | وقت الماكينة المحلي (بدون tz) |
| الواجهة `T00:00:00` | منتصف ليل **تاريخ العمل** المحلي |

البيانات الحقيقية تُظهر الثلاثة مختلطة في نفس الجدول (`2026-11-20 00:00:00.000000` · `2026-06-02 19:43:02` · `2026-11-19 06:32:13.318468`).

### P1-7 · جمع الفواتير في بايثون

```python
invoices = db.query(Invoice).filter(...).all()          # تحميل كل فواتير اليوم
total_sales=sum((inv.total_amount for inv in invoices), Decimal("0"))
invoice_count=len(invoices)
```

المشروع يعرف الطريق الصحيح في `expenses.py:202`:

```python
total_amount = query.with_entities(func.sum(Expense.amount)).scalar() or 0
```

المقترح: `func.sum` + `func.count` على نفس الفلاتر، وعدّ الفواتير من نفس المجموعة المستخدمة في المجموع.

---

## ٥. المخطط وقاعدة البيانات (P2-1) — الأخطر على المدى البعيد

### الدليل

على نسخة احتياطية حقيقية (بعد `alembic upgrade head`):

```
$ alembic check
Detected removed index 'ix_pos_shifts_opened_at'        on 'pos_shifts'
Detected removed index 'ix_invoices_draft_created'       on 'invoices'
Detected removed index 'ix_invoices_customer_created'    on 'invoices'
Detected removed index 'ix_expenses_created_at'          on 'expenses'
Detected removed index 'ix_expenses_category_created_at' on 'expenses'
Detected removed index 'ix_expenses_payment_method'      on 'expenses'
Detected removed index 'ix_expenses_status'              on 'expenses'
Detected removed table  'invoice_items_legacy_product_refs'
```

«removed index» عند Alembic = **موجود في القاعدة، غائب عن الموديلات**. أي `alembic revision --autogenerate` قادم سيولّد `drop_index` لهذه الفهارس — ومنها الفهرسان اللذان تعتمد عليهما استعلامات الصفحة فعليًا:

```
EXPLAIN QUERY PLAN  (قاعدة حقيقية)
[pos_shifts] SEARCH pos_shifts USING INDEX ix_pos_shifts_opened_at (opened_at>? AND opened_at<?)
[invoices]  SEARCH invoices  USING INDEX ix_invoices_draft_created (is_draft=? AND created_at>? AND created_at<?)
[expenses]  SEARCH expenses  USING INDEX ix_expenses_expense_date (expense_date>? AND expense_date<?)
```

والموديلات لا تعلن إلا:

```python
# backend/app/models/pos_shift.py:9-15
__table_args__ = (Index("ix_pos_shifts_status", "status"),
                  Index("ix_pos_shifts_user_id_opened_at", "user_id", "opened_at"))
```

⇒ على قاعدة جديدة مبنية بـ`create_all` (حالة اختبارات المشروع!) لا يوجد `ix_pos_shifts_opened_at` أصلًا ⇒ مسح كامل للجدول.

### المقترح

1. **إعلان الفهارس في الموديلات** لتطابق القاعدة: `ix_pos_shifts_opened_at`، `ix_invoices_draft_created`، `ix_invoices_customer_created`، `ix_expenses_created_at`، `ix_expenses_category_created_at`، `ix_expenses_payment_method`، `ix_expenses_status`.
2. **لا تستخدم `--autogenerate` في هذا المستودع** (المقارنة تُبلّغ أيضًا عن حذف جدول `invoice_items_legacy_product_refs`) — اكتب migrations يدويًا، كما فعل المشروع في معظم ملفاته.
3. أضف بوابة في CI: `alembic check` على قاعدة مرقّمة ⇒ تفشل قبل أن تُحذف فهرس.
4. فهرس جديد يخدم إعادة الحساب المقترحة في P0-1:
   `Index("ix_invoices_shift_draft_closed_created", "shift_id", "is_draft", "is_closed", "created_at")`.
5. اجعل نافذة اليوم **نصف مفتوحة** `[start, next_start)` بدل `<= time.max` — أرخص على الفهرس ويلغي حيلة التسامح (ثانية واحدة) في `shift_window_totals`.

---

## ٦. عقد الاستجابة المقترح (API v2)

```python
class DailySummaryTotals(BaseModel):
    # مصدر الحقيقة: دفتر الفواتير بنفس فلاتر الملخّص
    ledger_total_sales: Decimal          # sum(total_amount) where is_draft=0 and is_closed=0
    invoice_count: int
    gross_sales: Decimal                 # subtotal_amount
    discount_total: Decimal              # sum(discount_amount)
    tax_total: Decimal                   # sum(tax_amount)
    net_sales: Decimal                   # taxable = subtotal - discount
    cash_sales: Decimal; card_sales: Decimal; split_sales: Decimal
    total_expenses: Decimal              # approved/recorded فقط
    cash_expenses: Decimal; non_cash_expenses: Decimal
    pending_expenses_total: Decimal; pending_expenses_count: int
    refunds_total: Decimal               # طلبات الإلغاء المعتمدة
    attributed_sales: Decimal            # ما رُبط بالورديات
    unattributed_sales: Decimal          # الفرق — يُعرض كسطر، لا يُخفى
    shift_count: int; open_shift_count: int
    timezone: str; currency: str; generated_at: datetime
    day_state: Literal["open", "closed", "future"]

class DailySummaryShiftRead(BaseModel):
    id: int; status: str; opened_at: datetime; closed_at: Optional[datetime]
    total_sales: Decimal; invoice_count: int
    opening_cash: Optional[Decimal]
    expected_closing_cash: Optional[Decimal]
    actual_closing_cash: Optional[Decimal]
    cash_difference: Optional[Decimal]
    discount_total: Decimal
    spans_midnight: bool
    user: Optional[DailySummaryUserRead]
```

**قاعدة الواجهة بعد التغيير:** لا تشتقّ الواجهة أي مبلغ من الصفوف. كل رقم يأتي من `summary`، والصفوف للعرض فقط. هذا يوفّر مصدرًا واحدًا للحقيقة ويجعل أي تعارض مرئيًا كـ«فرق» لا كرقم مخفي.

---

## ٧. خطة التنفيذ المقترحة (موجات)

| الموجة | المحتوى | الملفات | المخاطرة |
|---|---|---|---|
| **W0 — المخطط أولًا** | 선언 الفهارس الناقصة في الموديلات + migration يدوي يضيفها إن لزم + بوابة `alembic check` | `models/pos_shift.py`, `models/invoice.py`, `models/expense.py`, `alembic/versions/<new>_restore_daily_summary_indexes.py` | منخفضة |
| **W1 — مصدر الحقيقة (P0-1..P0-4)** | إعادة حساب الورديات من الدفتر داخل نقطة النهاية + إرسال التقسيمات على أساس موحّد + `cash_difference` | `endpoints/pos_shifts.py`, `services/pos_shift_service.py`, `schemas/pos_shift.py`, `features/daily-summary/utils.ts` | متوسطة (تتغيّر أرقام معروضة — يجب إعلانها) |
| **W2 — نموذج البيانات (P0-3, P0-5, P1-5..P1-7)** | `business_date` من نوع DATE + `Numeric` للمصروفات + دالة totals موحّدة + `func.sum` | `models/expense.py`, `endpoints/expenses.py`, `endpoints/discount_approvals.py`, `endpoints/invoice_adjustment_requests.py`, `core/invoice_totals.py`, migration | متوسطة-عالية (تحتاج ترحيل بيانات + سكربت رجوعي) |
| **W3 — عقد v2 وواجهة** | اعتماد payload أعلاه + إيقاف اشتقاق المبالغ في الواجهة + بلاطات الخصم/الضريبة/الفرق | `schemas/pos_shift.py`, `features/daily-summary/*` | منخفضة |
| **W4 — الاختبارات** | اختبارات انحدار لكل بند أعلاه + `alembic check` في CI | `backend/tests/test_daily_summary.py` | منخفضة |

---

## ٨. الاختبارات المطلوبة (بالأسماء)

1. `test_daily_summary_revenue_equals_ledger_when_invoice_outside_shift` — يحسم P0-1.
2. `test_daily_summary_excludes_voided_invoice_from_shift_rows` — P0-2.
3. `test_daily_summary_expense_business_date_stable_in_negative_offset_timezone` — P0-3 (يشغّل الحالة بـ`SALON_TIMEZONE=America/New_York`).
4. `test_daily_summary_cash_split_uses_approved_expenses_only` — P0-4.
5. `test_invoice_total_equals_subtotal_minus_discount_plus_tax_after_discount_approval` — P0-5.
6. `test_daily_summary_shift_row_exposes_cash_difference` — P1-1.
7. `test_daily_summary_shift_spanning_midnight_appears_on_both_days` — P1-3.
8. `test_daily_summary_future_date_is_flagged_not_empty` — P2-4.
9. `test_daily_summary_payload_contains_generated_at_and_currency` — P2-3.
10. `test_models_declare_every_index_the_migrations_create` — بوابة P2-1 (يفحص الموديل مقابل `sqlite_master`).

---

## ٩. ما هو سليم اليوم (لا يُلمس)

- `salon_day_bounds_utc` دلالته صحيحة **للفواتير والورديات** (الأعمدة تخزّن UTC لحظيًا) — الخلل في `expense_date` وحده لأنه تاريخ عمل لا لحظة.
- استبعاد المسودات والملغاة من دفتر الفواتير — صحيح.
- جمع المصروفات المعتمدة فقط في `total_expenses` — صحيح (المشكلة في اشتقاق الواجهة للنقدية).
- الصلاحيات: `require_owner_or_manager` يشمل `accountant`، وله اختبار (`test_daily_summary_allowed_for_accountant`) — لا خلل.
- الحجز الذرّي لإغلاق الوردية (`UPDATE ... WHERE status='open'`) — نمط ممتاز، لا يُمس.
- `shift_window_totals` كوظيفة واحدة مشتركة بدل ٤ نسخ — بنية是对的، تحتاج تصحيح الفلتر لا إعادة كتابة.
- تصدير CSV والطباعة — يعملان على نفس الـ payload؛ سيعملان على payload v2 بلا تغيير.

---

## ١٠. كيف تعيد إنتاج الأدلة

سكريبتات الأدلة مرفقة في المستودع (تعمل على قاعدة SQLite مؤقتة ولا تلمس بياناتك):

```bash
# من جذر المستودع (استخدم .venv project's python)
.venv/Scripts/python.exe docs/reports/evidence/daily_summary_evidence.py            # سيناريوهات A..G (المبالغ والتواريخ)
.venv/Scripts/python.exe docs/reports/evidence/daily_summary_evidence_queries.py   # N+1 + خطط الفهارس
.venv/Scripts/python.exe docs/reports/evidence/daily_summary_evidence_index_drift.py  # انزياح الفهارس موديل/قاعدة
```

وفحص المخطط:

```bash
cd backend
cp backups/salon_pro_pre_unique_ref_20261121_213909.db /tmp/check.db
DATABASE_URL=sqlite:////tmp/check.db ../.venv/Scripts/python.exe -m alembic upgrade head
DATABASE_URL=sqlite:////tmp/check.db ../.venv/Scripts/python.exe -m alembic check
```

---

*تقرير مُولَّد في 2026-11-26 · كل رقم فيه مُثبَت بمخرجات تشغيل حقيقية لكود النهاية الحالي.*

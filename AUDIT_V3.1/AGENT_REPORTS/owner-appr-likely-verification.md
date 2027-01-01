# تقرير تحقق: بنود لوحة المالك ومركز الموافقات ذات حالة Likely / Needs Testing

| الحقل | القيمة |
|---|---|
| المرجع | `AUDIT_V3.1/PAGE_AUDITS/owner-dashboard.md` (§15) و`AUDIT_V3.1/PAGE_AUDITS/approvals.md` (§15) |
| البنود | OWNER-04، OWNER-08، OWNER-13، OWNER-32، APPR-15، APPR-17، APPR-20، APPR-21 |
| التاريخ | 2026-12-19 |
| المنهجية | قراءة الكود الحالي (working tree) قبل كل حكم، ثم إصلاح داخل النطاق فقط مع اختبار مستهدف. لم تُشغَّل سويتة كاملة، ولا dev server، ولا migrations، ولا تثبيت حزم، ولا git. |
| تداخل | أُعيد فحص الملفات على القرص بعد تشغيل الاختبارات؛ كل التعديلات ما زالت موجودة (لم ترتد الملفات). |

---

## 1. جدول الأحكام

| ID | الحكم | الدليل من الكود الحالي | الإصلاح | الاختبارات |
|---|---|---|---|---|
| OWNER-04 | **[Refuted]** | `owner_operating.py:142-173` لا يخدم يومًا مغلقًا من الـ rollup إلا إذا كان `generated_at >= أحدث كتابة مالية لذلك اليوم` (`_latest_money_write_by_day`)، وإلا يعود للمسح الحي؛ اليوم الحالي حي دائمًا. `daily_rollup.py:151-215` يبني الطابع الزمني لكل يوم من `Invoice.updated_at`/`Expense.updated_at`، و`:291-303` مصالحة ليلية لآخر 30 يومًا، و`main.py:319-343` يجدولها. أي إلغاء/تعديل لاحق يجعل اليوم قديمًا فلا تُخدم قيمة rollup قديمة. | لا إصلاح: أُصلح مسبقًا ضمن عمل OWNER-09 على الشجرة الحالية (`owner-dashboard-remaining.md`). لم أعدّل شيئًا. | `tests/test_rollup_staleness.py` (3) و`tests/test_owner_operating_summary.py` — كلها ناجحة ضمن تشغيلات §3. |
| OWNER-08 | **[Verified]** | `owner_dashboard.py:200-213`: كان عدّ المواعيد بلا تصفية حالة ثم يُمرّر للإشغال (`:283-285`). أي أن الملغاة/الغائبة كانت تُحتسب في الإشغال وفي KPI المواعيد. | **أُصلح:** طُبّق المسند القانوني `holds_barber_time()` (يستبعد `cancelled/auto_cancelled/no_show`، وهو نفسه خلف الفهرس الجزئي الفريد) على عدّ المواعيد الحالية (`:209`)، والنافذة السابقة (`:332`)، وسلسلة الأسبوع (`:366`) وفرعها اليومي (`:436`). | جديد: `tests/test_dashboard_occupancy.py::test_released_appointments_do_not_inflate_occupancy_or_the_count` (1 محسوب + 10 محررة → المواعيد = 1 والإشغال = 25% لا 100% كما كان قبل التصفية). الملف: 4 passed، و`test_dashboard_phase3.py` (إشغال 25% الحالي) ما زال ناجحًا. |
| OWNER-13 | **[Verified]** | `owner_dashboard.py:500-501` يُرجع `unconfirmedRevenue` و`collectionEfficiency`، لكن `ReportsDashboard.tsx` كان يعرض فقط صافي الربح/المصروفات/متوسط الفاتورة/هدف الشهر بدون أي أثر للتحصيل. | **أُصلح:** صفّا «إيرادات معلقة» و«كفاءة التحصيل» في MiniPanel (`ReportsDashboard.tsx:481-482`) بمفاتيح dashboards الموجودة أصلًا (`accountant.kpis.pendingRevenue` / `accountant.cashflow.efficiency` — لا تعديل i18n خارج النطاق). و`useReportsDashboard.ts:124-131` يحفظ `collectionEfficiency: null` كما هو بدل تحويله إلى 0%. | جديد: `frontend/src/test/ownerReportsDashboard.test.tsx` — اختباران: عرض 250 ج.م و80%، و`null` يُعرض «—» لا «0%». |
| OWNER-32 | **[Verified] — موروث، خارج النطاق** | `frontend/src/services/api.ts:81-89` يحفظ التوكن في `localStorage`، و`:140` يحفظ `refresh_token` كذلك. | **لم يُصلح:** `services/api.ts` خارج الملفات المسموح بها، والبند أصلًا موسوم «خارج نطاق الصفحة». يحتاج قرارًا معماريًا (httpOnly cookie + CSRF) عبر كل التطبيق، لا تعديلًا في صفحة واحدة. | لا اختبار (لا تغيير). |
| APPR-15 | **[Verified]** | `ApprovalsPage.tsx:419-478`: معالج `window` كان يمنع Enter افتراضيًا دون فحص `defaultPrevented` أو كون الهدف زرًّا → ضغط Enter على زر «اعتماد» يفتح الـ drawer بدل تنشيط الزر. `QueueTable.tsx` كان فيه `onKeyDown` على `<tr>` غير قابل للتركيز عمليًا (كود ميت). | **أُصلح:** حارس `event.defaultPrevented` (`:435`) وحارس `INTERACTIVE_SELECTOR` قبل اختطاف Enter (`:463-472`)، وحُذف معالج `<tr>` الميت من `QueueTable.tsx`. | جديد: `approvalsPage.test.tsx` — «leaves Enter to the focused button instead of opening the active row» (يتحقق أن الحدث لم يُلغَ وأن الـ drawer لم يُفتح). |
| APPR-17 | **[Verified]** | (أ) `SavedViewsMenu.tsx:70` يمرر payload مخزنًا كما هو، و`ApprovalsPage.tsx` كان يستخدم `view.q ?? ""` ثم `query.trim()` → انهيار إذا كان `q` رقمًا. (ب) `approvals.py:332-338`: كان `pattern = f"%{q}%"` بلا تهريب، فبحث `%` أو `_` يعيد كل الصفوف. | **أُصلح:** تطبيع `q` إلى نص والتحقق من `sort` ضمن القيم المعروفة (`ApprovalsPage.tsx:66,320-328`)؛ و`_like_pattern` + `escape="\\"` في `approvals.py:97-104,332-338`. | جديد: `approvalsPage.test.tsx` — «normalizes a saved view whose q is not a string instead of crashing»؛ و`test_approvals_summary.py::test_search_treats_like_wildcards_as_literal_text` (بحث `%` و`INV_SUM` = 0 نتائج). الملف: 11 passed. |
| APPR-20 | **[Refuted]** | الخطر المزعوم مشروط بأن تكون session timezone على Postgres غير UTC. `backend/app/db/session.py:96-117` يثبّت `SET TIME ZONE 'UTC'` على كل اتصال PostgreSQL (مع commit صريح كي لا يُلغى)، والوثيقة نفسها تشرح لماذا. لذلك مقارنة `timestamptz` بـ`utc_now_naive()` تُفسَّر UTC ولا تنزاح. على SQLite الطرفان ساذجان UTC. | لا إصلاح مطلوب. لم أعدّل `approvals.py` لهذا البند (تعديلاته فيه فقط لـ APPR-17). | لا اختبار Postgres متاح في هذه البيئة؛ الحكم من الكود المثبِّت للمنطقة. |
| APPR-21 | **[Refuted]** | `discount_approvals.py:169-178` و`:255-264` يطالبان بالصف (`pending → processing`) داخل نفس المعاملة، والـ commit الوحيد بعد ضبط الحالة النهائية (`:234`، `:289`). أي فشل لاحق → rollback، وإغلاق الجلسة في `session.py:130-135` يتراجع عن غير المثبَّت. لذلك لا يمكن أن يوجد صف `processing` مخزَّن من مسار الـ API (ومع READ COMMITTED لا يراه غير صاحبه أصلًا). عرضه غير قابل للإجراء في الواجهة صحيح للحالة العابرة، ولا حاجة لمسار تعافٍ. | لا إصلاح. | لا اختبار جديد: الحالة لا يمكن إنتاجها عبر الـ API؛ وجودها المخزَّن يعني تلاعبًا يدويًا بقاعدة البيانات. |

---

## 2. بنود `Needs Testing` غير المرقمة (لم تُحسم: تتطلب تشغيلًا)

هذه ملاحظات في §4/§7 من التقارير لا تحمل ID، ويستحيل حسمها في هذه الجلسة (لا متصفح، لا Postgres، لا قياس أداء):

| المصدر | ما يلزم بالضبط |
|---|---|
| `owner-dashboard.md` §4 — تباين الألوان (WCAG 1.4.3) | تشغيل axe/Playwright أو قياس نسب التباين على الصفحة في المتصفح. |
| `owner-dashboard.md` §4 — التجاوب 360px | فتح الصفحة على عرض 360px وقياس الجداول/الرأس فعليًا. |
| `owner-dashboard.md` §7 — تزامن PostgreSQL | تشغيل السيناريو على Postgres مع عدة اتصالات (لا SQLite). |
| `approvals.md` §7 — `approval_events.actor_id` FK بلا `ON DELETE` | اختبار حذف مستخدم له أحداث على Postgres لمعرفة هل يفشل الحذف. |

كل ما سبق خارج نطاق الإصلاح المسموح في هذه المهمة أيضًا.

---

## 3. الاختبارات المنفَّذة (مستهدفة فقط)

```
# Backend
..\.venv\Scripts\python.exe -m pytest tests/test_approvals_summary.py tests/test_dashboard_occupancy.py tests/test_dashboard_phase3.py tests/test_owner_operating_summary.py tests/test_rollup_staleness.py -q
→ 38 passed (بعد تصحيح توقّع اختبار LIKE الجديد)

..\.venv\Scripts\python.exe -m pytest tests/test_dashboard.py tests/test_dashboard_phase0_contracts.py tests/test_dashboard_phase1_contracts.py tests/test_owner_cockpit_hardening.py tests/test_owner_alerts.py -q
→ 32 passed

# Frontend
npx --no-install vitest run src/test/approvalsPage.test.tsx src/test/ownerReportsDashboard.test.tsx
→ 2 files, 32 tests passed
```

## 4. الملفات المعدَّلة

| الملف | البند | التغيير |
|---|---|---|
| `backend/app/services/owner_dashboard.py` | OWNER-08 | `holds_barber_time()` على 4 استعلامات مواعيد |
| `backend/tests/test_dashboard_occupancy.py` | OWNER-08 | اختبار انحدار جديد |
| `frontend/src/features/reports-dashboard/hooks/useReportsDashboard.ts` | OWNER-13 | حفظ `collectionEfficiency: null` |
| `frontend/src/pages/owner/ReportsDashboard.tsx` | OWNER-13 | صفا التحصيل في MiniPanel |
| `frontend/src/test/ownerReportsDashboard.test.tsx` | OWNER-13 | اختباران (ملف غير متتبع في git، أُنشئ ضمن عمل سابق على الشجرة) |
| `frontend/src/pages/owner/ApprovalsPage.tsx` | APPR-15/17 | حراسة Enter + تطبيع saved view |
| `frontend/src/features/approvals/components/QueueTable.tsx` | APPR-15 | حذف `onKeyDown` الميت من `<tr>` |
| `frontend/src/test/approvalsPage.test.tsx` | APPR-15/17 | اختباران |
| `backend/app/api/v1/endpoints/approvals.py` | APPR-17 | تهريب LIKE |
| `backend/tests/test_approvals_summary.py` | APPR-17 | اختبار بحث wildcard حرفي |

## 5. الحصيلة

- **أُصلح ومُثبت باختبار:** OWNER-08، OWNER-13، APPR-15، APPR-17.
- **دُحض (لا عيب في الكود الحالي):** OWNER-04 (أُصلح مسبقًا)، APPR-20 (منطقة الجلسة مثبتة UTC)، APPR-21 (حالة `processing` لا تُحفظ أبدًا).
- **مؤكد لكن خارج النطاق:** OWNER-32 (JWT في localStorage، أصل موروث على مستوى التطبيق).
- **معلَّق على تشغيل:** بنود a11y/التجاوب/تزامن Postgres غير المرقمة (§2).

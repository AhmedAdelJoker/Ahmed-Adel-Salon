# تقرير تنفيذ: بنود تدقيق لوحة المالك المتبقية (OWNER-05 → OWNER-16)

> **النطاق:** صفحة `/owner` فقط (`ReportsDashboard.tsx`، `features/reports-dashboard/**`، ونقطتا الخادم `owner.py`/`owner_operating.py`، ومفاتيح i18n الخاصة بها).
> **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/owner-dashboard.md` §15.
> **التاريخ:** 2026-12-17.
> **الحالة:** OWNER-05، OWNER-09، OWNER-10، OWNER-11، OWNER-12، OWNER-14، OWNER-15، OWNER-16 منفَّذة · OWNER-06 وOWNER-07 لم تُنفَّذا (ملفات الجذر خارج النطاق المسموح) · OWNER-04/08/13 حالتها `Likely` · OWNER-17..32 من فئة Low خارج المطلوب.
> **ملاحظة مسبقة:** OWNER-01 وOWNER-02 وOWNER-03 نُفذت قبل هذه المهمة ولم تُعَد، ولم يُعَد فتح ملفاتها إلا للقراءة وحيث تتقاطع الاختبارات.

---

## OWNER-05 · لا `ensure_page_access` على نقطتي اللوحة · [Verified] · Medium · منفَّذ

### السبب الجذري
بوابة الدور (`require_owner_or_manager`) لا تعرف شيئًا عن استثناءات المستخدم لكل صفحة: المستخدم الذي سُحبت منه صلاحية `/owner` ما زال يقرأ الأرقام المالية كاملة من الـ API بتوكن صالح، بينما واجهة React (`router.tsx` / `hasRoleAccess`) تخفي الصفحة عنه. نقطة التنبيهات `owner_alerts.py` كانت وحدها تطبّق `ensure_page_access`.

### الإصلاح
- `owner.py`: استيراد `ensure_page_access` واستدعاؤها أول شيء في `get_dashboard_stats` قبل أي تحقق أو قراءة.
- `owner_operating.py`: نفس الاستدعاء أول شيء في `operating_summary`.

### الملفات
- `backend/app/api/v1/endpoints/owner.py`
- `backend/app/api/v1/endpoints/owner_operating.py`
- `backend/tests/test_owner_cockpit_hardening.py` (اختباران جديدان)

### الاختبارات والنتائج
- `test_revoked_owner_page_is_forbidden_on_both_cockpit_endpoints`: مستخدم owner مع `permissions={"/owner": False}` → **403** من `/owner/dashboard-stats` و`/owner/operating-summary`.
- `test_explicit_owner_permission_true_still_reads`: `{"/owner": True}` لا يكسر وصول المالك الشرعي → **200** من النقطتين.
- النتيجة: ناجحان ضمن `pytest tests/test_owner_operating_summary.py tests/test_owner_cockpit_hardening.py` → **24 passed**.

### التراجع
إزالة الاستدعاءين والاستيرادين من الملفين وحذف الاختبارين.

---

## OWNER-09 · GET ينفّذ backfill ويكتب ويـcommit · [Verified] · Medium · منفَّذ

### السبب الجذري
`_daily_series` كانت تستدعي `list_daily_rollups`، وهي تُنشئ/تُحدّث صفوف `daily_rollups` وتعمل `commit` لكل يوم ناقص أو قديم أو لليوم. أي أن أول فتحة للوحة تُنفّذ حتى 13 عملية كتابة داخل طلب قراءة، وعلى SQLite تُسبب تنافسًا على القفل.

### الإصلاح
- `owner_operating.py`: قراءة صفوف `DailyRollup` مخزّنة فقط دون أي كتابة.
  - يُستخدم الصف ليوم مغلق فقط إذا كان `generated_at` أحدث من أو يساوي أحدث كتابة مالية لذلك اليوم (عبر `_latest_money_write_by_day` مع تطبيع `as_utc_naive` للتواريخ الواعية على PostgreSQL).
  - الأيام الناقصة أو القديمة تُحسب حيًّا من `invoice_scope` دون حفظها.
  - اليوم الحالي يُحسب حيًّا دائمًا، والصفوف المستخدمة تُستبعد من المسح الحي حتى لا تُحتسب مرتين.
  - أي فشل في قراءة الـ rollup يعود إلى المسح الحي الكامل.

### الملفات
- `backend/app/api/v1/endpoints/owner_operating.py`
- `backend/tests/test_owner_operating_summary.py` (اختبار جديد)

### الاختبارات والنتائج
- `test_operating_summary_does_not_write_rollups`: فاتورة قبل يومين بدون أي rollup → عدد صفوف `DailyRollup` لا يتغير بعد الطلب، ومع ذلك يظهر إيراد اليوم في السلسلة (120.0). هذا هو الاختبار الذي يفشل على الكود القديم لأنه كان يُدرج الصفوف.
- اختبارات السلسلة اليومية الحالية (تسجيل الفاتورة في يوم الصالون الصحيح، خط الأساس، الترتيب، النطاق) ما زالت ناجحة: **24 passed** للملفين.
- `test_rollup_staleness.py` (سلوك `list_daily_rollups` نفسه) بقي ناجحًا: **27 passed** للملفات الثلاثة.

### التراجع
إعادة كتلة `list_daily_rollups` السابقة في `_daily_series` وحذف الاختبار. لا مخطط قاعدة بيانات ولا migration.

---

## OWNER-10 · تسميات memoized لا تتحدث عند تبديل اللغة · [Verified] · Medium · منفَّذ

### السبب الجذري
`kpis` و`topBarbers` و`topServices` كانت داخل `useMemo` بتبعيات `[stats]`/`[summary]` فقط. دالة `t` في i18next تحتفظ بهويتها وتقرأ اللغة لحظة الاستدعاء، فتغيّر اللغة لا يغيّر التبعيات → تبقى التسميات القديمة حتى تتغير البيانات نفسها.

### الإصلاح
- إزالة `useMemo` عن المصفوفات الثلاثة المترجمة (أرخص وأصح من محاولة تخمين تبعية تُشعر التغيير)، مع الإبقاء على `useMemo` للقيم غير المترجمة (`todayVsBaseline`، `generatedAtLabel`).

### الملفات
- `frontend/src/pages/owner/ReportsDashboard.tsx`
- `frontend/src/test/ownerReportsDashboard.test.tsx` (اختبار جديد)

### الاختبارات والنتائج
- `relabels the KPIs immediately when the language changes`: ar→en بدون تغيير `stats` → «إيرادات الفترة» تصبح "Period revenue" و«عملاء جدد (آخر 7 أيام)» تصبح "New customers (last 7 days)". على الكود القديم يبقى النص عربيًا.
- النتيجة: **14 passed** في الملف الجديد.

### التراجع
إعادة `useMemo` بتبعياته الأصلية.

---

## OWNER-11 · مقاييس بنافذة ثابتة داخل صفحة تتبع الفترة دون ذكر النافذة · [Verified] · Medium · منفَّذ (التسمية)

### السبب الجذري
«عملاء جدد» يُحسب آخر 7 أيام و«أفضل يوم» من سلسلة 14 يومًا، بينما الصفحة تتبع الفترة المختارة، فيقرأ المالك الرقمين كأنهما للفترة.

### الإصلاح
- `ReportsDashboard.tsx`: صف الملخص يستخدم مفتاحًا جديدًا «عملاء جدد (آخر 7 أيام)».
- `SmartInsights` عبر مفاتيح i18n: «أفضل يوم (آخر 14 يومًا)» ونص «لا بيانات» صار «لم تُسجَّل مبيعات في آخر 14 يومًا».
- لم تُغيَّر نوافذ الخادم (owner_dashboard.py خارج النطاق)، وهذا هو الخيار الأول الذي نصّ عليه التدقيق نفسه: «تسمية صريحة».

### الملفات
- `frontend/src/pages/owner/ReportsDashboard.tsx`
- `frontend/src/i18n/locales/ar/owner.json` · `frontend/src/i18n/locales/en/owner.json`
- `frontend/src/test/ownerReportsDashboard.test.tsx`

### الاختبارات والنتائج
- `names the real window of fixed-window figures`: وجود النصين في العرض.
- تكافؤ مفاتيح ar/en محفوظ (الاختبارات في الملف الجديد تمر).
- النتيجة: **14 passed**.

### التراجع
إعادة نصوص المفاتيح القديمة (`newCustomers`، `bestDayTitle`، `bestDayNoData`) في اللغتين وحذف المفتاح الجديد.

---

## OWNER-12 · مخطط الإيراد بلا بديل وصولي/كيبورد · [Verified] · Medium · منفَّذ

### السبب الجذري
recharts يرسم `path` فقط: لا اسم للمخطط، لا تنقل بالكيبورد، ولا جدول بديل لقارئ الشاشة.

### الإصلاح
- `RevenueChart.tsx`: إضافة `accessibilityLayer` إلى `AreaChart` و`BarChart` (طبقة recharts التي تمنح دورًا وتركيزًا وتنقلًا بالكيبورد).
- جدول `sr-only` يعرض نفس السلسلة (اليوم، الإيرادات، المواعيد) مع `caption` و`th scope`، ويظهر في كلا نوعي الرسم.
- مفتاح i18n جديد `revenueChart.day` في اللغتين.

### الملفات
- `frontend/src/features/reports-dashboard/components/RevenueChart.tsx`
- `frontend/src/i18n/locales/ar/owner.json` · `frontend/src/i18n/locales/en/owner.json`
- `frontend/src/test/ownerReportsDashboard.test.tsx`

### الاختبارات والنتائج
- `repeats the drawn series as a table with the same numbers`: صفان + رأس، والقيم المنسقة `formatCurrency(500)` و`4`، والعمود «الإيرادات».
- `keeps the table when the chart switches type`: area → bar.
- النتيجة: **14 passed**.
- axe/Playwright عبر متصفح حقيقي ما زال `Needs Testing` (لا تشغيل متصفح في هذه المهمة).

### التراجع
إزالة الجدول والـ `accessibilityLayer` والمفتاح الجديد.

---

## OWNER-14 · `last_closing_cash` NULL → 0 ج.م · [Verified] · Medium · منفَّذ

### السبب الجذري
`_num(last_closed.actual_closing_cash)` يحوّل `None` إلى `0.0`، والواجهة تخفي الشريحة فقط عند `null`، فتُعرض «0 ج.م» عن درج لم يُعَدّ أصلًا.

### الإصلاح
- `owner_operating.py`: تمرير `None` كما هو عبر فحص صريح (`last_closed is not None and actual_closing_cash is not None`)، مع تعليق يوضح أن «غير معدود» ليس صفرًا.
- `DayStatusBar.tsx` لم يحتج تعديلًا (يتعامل مع `null` بشكل صحيح بالفعل).

### الملفات
- `backend/app/api/v1/endpoints/owner_operating.py`
- `backend/tests/test_owner_operating_summary.py` (اختباران جديدان)
- `frontend/src/test/ownerReportsDashboard.test.tsx` (اختباران)

### الاختبارات والنتائج
- `test_uncounted_closing_cash_is_null_not_zero`: وردية مغلقة بـ `actual_closing_cash=None` → `day_status.last_closing_cash is None`.
- `test_counted_closing_cash_is_reported`: 250.50 → 250.5.
- `hides the cash chip when the drawer was never counted` / `prints a real counted amount`.
- النتيجة: backend **24 passed** للملفين، frontend **14 passed**.

### التراجع
إعادة `_num(...)` وحذف الاختبارات.

---

## OWNER-15 · التصدير متاح أثناء التحميل → CSV أصفار أو فترة مختلطة · [Verified] · Medium · منفَّذ

### السبب الجذري
جزء من الإصلاح كان قد وُضع ضمن OWNER-02 (`disabled={isStale}`)، لكنه لا يغطي إعادة جلب لنفس الفترة (`isFetching` مع `isPlaceholderData=false`)، ولا يضع في الملف أي طابع يذكر الفترة أو لحظة التصدير، فيمكن إعادة تسمية الملف وجعله يبدو لفترة أخرى.

### الإصلاح
- `useReportsDashboard.ts`: إرجاع `refreshing: query.isFetching` مع تعليق يوضح أنه يغطي إعادة الجلب لنفس الفترة.
- `ReportsDashboard.tsx`: `exportBlocked = loading || isStale || refreshing` يحكم الزر والـ `title` والمعالج معًا، والـ CSV يبدأ بصفين: «الفترة المصدَّرة» + اسم الفترة، و«آخر تحديث» + التوقيت المحلي.
- مفتاحان جديدان `exportPeriod` و`refreshingFigures` في اللغتين.
- `busy` (aria-busy وزر التحديث) صار يشمل `refreshing`.

### الملفات
- `frontend/src/features/reports-dashboard/hooks/useReportsDashboard.ts`
- `frontend/src/pages/owner/ReportsDashboard.tsx`
- `frontend/src/i18n/locales/ar/owner.json` · `frontend/src/i18n/locales/en/owner.json`
- `frontend/src/test/ownerDashboardPeriod.test.tsx` (توسيع)
- `frontend/src/test/ownerReportsDashboard.test.tsx`

### الاختبارات والنتائج
- اختبار الـ hook الموسع: أثناء تبديل الفترة `refreshing === true` ثم يعود `false`.
- `refuses to export during a same-period refetch too`: الزر معطّل.
- `stamps the exported CSV with the period and the moment`: اسم الملف `owner-dashboard-week.csv`، الصف الأول `["الفترة المصدَّرة","هذا الأسبوع"]`، والثاني يبدأ بـ«آخر تحديث».
- النتيجة: **37 passed** عبر الملفات الثلاثة (`ownerReportsDashboard` + `ownerDashboardPeriod` + `cockpitPanels`).

### التراجع
إزالة `refreshing` والصفين من CSV وإعادة `disabled={isStale}` والمفاتيح.

---

## OWNER-16 · لا اختبار تكامل لصفحة `/owner` · [Verified] · Medium · منفَّذ

### السبب الجذري
كل الاختبارات الموجودة كانت للمكونات والخطافات؛ لا أحد يستورد `pages/owner/ReportsDashboard` نفسه، فأخطاء OWNER-01/02/03 لا تحرسها أي بوابة.

### الإصلاح
ملف `frontend/src/test/ownerReportsDashboard.test.tsx` (14 اختبارًا) يرندر الصفحة الحقيقية مع محاكاة حدود الوحدات فقط (`useReportsDashboard`، `useOperatingSummary`، `useNeedsAttention`، `useNavigate`، `SavedViewsMenu`، و`downloadDashboardCsv`)، ويغطي:
- العرض المزدوج (KPI + ترتيب + شريط اليوم).
- skeleton التحميل الأول بدل العناصر.
- stale: شارة «جارٍ تحديث بيانات الفترة» وتعطيل التصدير.
- refreshing: تعطيل التصدير.
- محتوى CSV والطابع الزمني.
- drill-down: `/owner?scope=employee&employeeId=3&...&period=week` (لا `scope` كفترة).
- تبديل اللغة الفوري.
- تسميات النوافذ الثابتة.
- شريط الخطأ الموحّد وإعادة المحاولة لكل مصدر.
- بطاقة «صالونك جاهز للبدء» تظهر عند الفراغ الحقيقي فقط ولا تظهر عند فشل ملخص التشغيل.
- جدول المخطط البديل (OWNER-12) وعرض النقد `null` (OWNER-14).

### الملفات
- `frontend/src/test/ownerReportsDashboard.test.tsx` (جديد)

### الاختبارات والنتائج
- `npx vitest run src/test/ownerReportsDashboard.test.tsx` → **14 passed**.

### التراجع
حذف الملف (لا تغيير إنتاجي).

---

## البنود غير المنفذة ولماذا

### OWNER-06 · أسماء أيام عربية من الخادم · [Verified] · Medium · لم يُنفَّذ
- **السبب:** الجذر في `backend/app/services/owner_dashboard.py` (`weekday_map` والنص الاحتياطي «خدمة»)، وتوطين العميل يتطلب أن ترسل الخدمة `date` لكل صف أسبوعي. النطاق المسموح في هذه المهمة حصر تعديلات الخادم في `owner.py` و`owner_operating.py` فقط، و`owner_dashboard.py`/`schemas/dashboard.py` خارجه.
- **ما يلزم لاحقًا:** تعديل الخدمة لتعيد `date` (الحقل موجود أصلًا في `WeeklyDataRowRead`) وإرجاع رمز بدل «خدمة»، ثم توطين في `RevenueChart` عبر `Intl.DateTimeFormat`.

### OWNER-07 · فشل عدّ العملاء الجدد يُرجع 0 · [Verified] · Medium · لم يُنفَّذ
- **السبب:** الإصلاح يتطلب `owner_dashboard.py` (الفشل يعيد `0`) و`backend/app/schemas/dashboard.py` (`newCustomersThisWeek: int` يجب أن يصبح `int | None`) — كلاهما خارج الملفات المسموح بها. تعديل الواجهة وحدها (عرض «—») لا يصلح الجذر لأن الخادم لا يرسل `null` أصلًا.
- **ما يلزم لاحقًا:** إرجاع `None` عند الفشل وتوسيع النوع، ثم عرض «—» (الواجهة تدعمها فعلًا عندما تكون القيمة `null`).

### OWNER-04 · OWNER-08 · OWNER-13 · لم تُنفَّذ (الحالة `Likely`)
- كما طُلب: حالتها `Likely` وليست `Verified`، وOWNER-04 يعتمد على قرار كلفة الكتابة/الاستراتيجية، والبنود الأخرى تحتاج قرارًا منتجيًا (دلالة المواعيد/الإشغال، عرض التحصيل). لم يُمَس أي منها.
- ملاحظة سياقية فقط: `list_daily_rollups` اليوم يكتشف الصفوف القديمة عبر `_latest_money_write_by_day` ويعدّل OWNER-04 جزئيًا في مسارات أخرى، لكن مسار اللوحة صار في هذه المهمة قراءةً فقط (OWNER-09) مع استخدام الصفوف الطازجة فقط.

### OWNER-17 → OWNER-32 · Low · خارج المطلوب
طلب المهمة كان البنود المتبقية فئة Medium/High بحالة `Verified` فقط. لم يُمَس أي منها.

---

## التحقق العام

### الاختبارات (مستهدفة فقط، بلا سويتة كاملة)
```
backend:
  .\.venv\Scripts\python.exe -m pytest tests/test_owner_operating_summary.py tests/test_owner_cockpit_hardening.py -q
    → 24 passed
  .\.venv\Scripts\python.exe -m pytest tests/test_owner_operating_summary.py tests/test_owner_cockpit_hardening.py tests/test_rollup_staleness.py -q
    → 27 passed

frontend:
  npx vitest run src/test/ownerReportsDashboard.test.tsx src/test/ownerDashboardPeriod.test.tsx src/test/cockpitPanels.test.tsx
    → 3 files, 37 passed
  npx vitest run src/test/i18n.test.ts (ضمن دفعة ذات صلة)
    → 60 passed, 1 failed (سابق وغير متعلق)
  npx tsc --noEmit
    → 0 errors
  npx eslint على الملفات المعدلة
    → نظيف (0 أخطاء/0 تحذيرات)
```

### فشل سابق غير متعلق (i18n)
اختبار «does not leave English inside the Arabic locale» يفشل على مفتاحين في `ar/owner.json` خارج نطاق هذه المهمة:
`invoiceArchive.reopenDialogTitle` و`invoiceArchive.deleteDraftDialogDesc` (placeholders بأقواس مفردة `{month}`/`{no}`/`{amount}` تُقرأ ككلمات إنجليزية). المفتاحان جزء من تغييرات شجرة عمل غير مدفوعة ليست من هذه المهمة، ولم أعدّلهما احترامًا لحدود النطاق. مفاتيح هذا التنفيذ متكافئة ar/en ولا تسهم في الفشل.

### ملاحظة متبقية في OWNER-03 (لم أعمل عليها)
عند التحميل الأول لـ `operating-summary` (لا بيانات بعد، `failures.status=false`) ما زال `DayStatusBar` يعرض «تعذّر تحديد حالة الوردية» لأن `status=null` يدخل فرع «غير متاح». لم أعدّل بندًا منفَّذًا سابقًا حسب التعليمات، لكنه يستحق بندًا مستقلًا: تمرير حالة `loading` للمكوّن.

### التحقق من التعديلات على القرص
فُحصت 16 علامة إصلاح بعد الانتهاء (استدعاءا `ensure_page_access`، الكتلة القراءة فقط وتعليقها، فحص `actual_closing_cash`، أسماء الاختبارات الجديدة، `exportBlocked`، `newCustomersLast7Days`، `refreshing: query.isFetching`، `accessibilityLayer`، الجدول `sr-only`، مفاتيح i18n في اللغتين، وملف الاختبار الجديد) وكلها موجودة على القرص. لم تُلاحظ أي إعادة للملفات إلى حالتها القديمة.

### التراجع الكلي
كل التغييرات برمجية فقط: لا migration، لا تغيير في قاعدة البيانات، لا حزم جديدة.
1. حذف `frontend/src/test/ownerReportsDashboard.test.tsx`.
2. إعادة الملفات الأمامية المعدلة إلى نسخها السابقة (مع الانتباه إلى أن شجرة العمل تحمل تغييرات سابقة كثيرة يجب عدم فقدها).
3. حذف الاستدعاءين والكتلة الجديدة في `owner.py`/`owner_operating.py` والاختبارات الخمسة الجديدة في الملفين الخلفيين.

### ما لم يُشغَّل
لا سويتة كاملة، لا dev server، لا migrations، لا تثبيت حزم، ولا أي عملية git معدِّلة (قراءة فقط للتوجيه).

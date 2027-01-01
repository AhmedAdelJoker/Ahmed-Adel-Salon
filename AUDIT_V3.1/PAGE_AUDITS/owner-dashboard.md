# تدقيق صفحة `/owner` — لوحة المالك / التقارير الإحصائية

| الحقل | القيمة |
|---|---|
| المسار | `/owner` |
| ملف الصفحة | `frontend/src/pages/owner/ReportsDashboard.tsx` (643 سطرًا) |
| التاريخ | 2026-12-15 |
| النطاق | صفحة واحدة، من المكوّن حتى الجدول والصلاحية والاختبار |
| الحالة | READ-ONLY — لم يُعدَّل أي ملف مصدر أو إعداد أو قاعدة بيانات أثناء التدقيق |
| مرجع سابق | `docs/reports/PAGE_AUDIT_OWNER_DASHBOARD.md` (سياق فقط، لم يُعتمد كدليل؛ لا يحوي `file:line`) |

**مفتاح حالة الدليل**

- `Verified` — مؤكَّد بقراءة الكود الحالي مع موضع `file:line`.
- `Likely` — استنتاج قوي من الكود لكنه يعتمد على بيانات/سيناريو تشغيل.
- `Needs Testing` — يتطلب تشغيلًا أو قياسًا (a11y، تزامن، أداء).
- `Recommendation` — تحسين مقترح لا عيب مؤكد.

---

## 1. Page Identity

| البند | الوصف بالأدلة |
|---|---|
| الاسم في route registry | "التقارير الإحصائية" — `frontend/src/app/route-registry.tsx:286` |
| عنوان الصفحة الداخلي | "مرحباً {{name}}" + شارة "المركز التنفيذي" — `ReportsDashboard.tsx:263-267` |
| الوظيفة | Cockpit تنفيذي للمالك: ما يحتاج قرارًا، حالة اليوم التشغيلية، KPIs للفترة، ترتيب الموظفين والخدمات، تحليل الفترة ورؤى — موثق في رأس الملف `ReportsDashboard.tsx:46-69` |
| المستخدمون | الواجهة: `OWNER` و`ADMIN` فقط (`ROLES.OWNER = ["OWNER","ADMIN"]` — `route-registry.tsx:39`, والمسار `route-registry.tsx:283-285`). الخادم: `OWNER/ADMIN/MANAGER/ACCOUNTANT` على نقطتي اللوحة (`backend/app/api/deps.py:37`)، و`OWNER/ADMIN` فقط على التنبيهات (`owner_alerts.py:350`) |
| طبيعة الصفحة | قراءة فقط: لا mutations على اللوحة باستثناء saved views (إنشاء/حذف) — `SavedViewsMenu.tsx:48-54,148-157` |
| الوظيفة في ERP | قرارات مالية/تشغيلية: إيراد، ربح، إشغال، مواعيد، مصروفات، هدف شهري، وردية مفتوحة متأخرة، تنبيهات موافقات |
| الملفات المرتبطة | `frontend/src/features/reports-dashboard/**`، `frontend/src/features/operational-reports/components/SavedViewsMenu.tsx`، `frontend/src/components/shared/DashboardKit.tsx`، `frontend/src/components/shared/PremiumUI.tsx`، `frontend/src/lib/access/roles.ts`، `frontend/src/app/route-registry.tsx`، `backend/app/api/v1/endpoints/owner.py`، `owner_operating.py`، `owner_alerts.py`، `saved_views.py`، `backend/app/services/owner_dashboard.py`، `report_cache.py`، `daily_rollup.py` |

**تصحيح مهم للمسارات المفترضة:** الصفحة لا تستدعي `dashboard.py` ولا `dashboard_core.py` ولا `reports.py` ولا `dashboardService.ts` ولا `reportService.ts`. هذه الملفات تخدم أسطحًا أخرى (مثل `/dashboard/owner-summary` و`/reports/overview` — `frontend/src/services/dashboardService.ts:4-21`, `frontend/src/services/reportService.ts:4-35`). سلسلة `/owner` الفعلية هي `owner.py` + `owner_operating.py` + `owner_alerts.py` + `saved_views.py` فقط.

---

## 2. Dependency Map

**السلسلة الفعلية (Component → Hook/State → API → Service → Tables → Permission → Tests):**

```
ReportsDashboard.tsx
├── PageHeader / KpiCell / MiniPanel / GoalRing      (محلية داخل الملف: 506-639)
├── SavedViewsMenu ── useSavedViews ── GET/POST/DELETE /saved-views
│                                   └─ saved_views.py ── saved_views
├── NeedsAttention ── useNeedsAttention ── GET /owner/alerts?limit=4
│                                   └─ owner_alerts.py ── invoice_adjustment_requests,
│                                      discount_approval_requests, notifications,
│                                      employee_documents, products, pos_shifts,
│                                      cash_settlement_audits, alert_acknowledgements
├── DayStatusBar / RevenueSparkline / RankingTable / SmartInsights
│     └── useOperatingSummary ── GET /owner/operating-summary?days=14
│            └─ owner_operating.py ── invoices, invoice_items, appointments,
│               employees, pos_shifts, daily_rollups ── report_cache
└── useReportsDashboard ── GET /owner/dashboard-stats?period=…&employee_id=…
       └─ owner.py ── owner_dashboard.build_dashboard_stats ── invoices,
          invoice_items, invoice_payments, expenses, appointments, employees,
          employee_working_hours, business_settings, customers ── report_cache
```

| الطبقة | العنصر | الموضع |
|---|---|---|
| Route guard | `RequireAuth` + `hasRoleAccess(user, roles, permissionKeyForPath(path))` | `frontend/src/app/router.tsx:152-166`, `frontend/src/lib/access/roles.ts:43-75` |
| Route entry | `/owner` → `OwnerDashboard = lazy(() => import("@/pages/owner/ReportsDashboard"))` | `route-registry.tsx:186,282-297` |
| Permissions | `permissionKeyForPath("/owner") = "/owner"`؛ استثناءات المستخدم من `/auth/me` | `route-registry.tsx:1053-1065`, `frontend/src/context/AuthContext.tsx:29-30` |
| Backend gate — stats | `require_owner_or_manager` = admin, owner, manager, accountant | `owner.py:39`, `deps.py:37` |
| Backend gate — operating | نفس البوابة | `owner_operating.py:310` |
| Backend gate — alerts | `require_owner` + `ensure_page_access("/owner/alerts")` | `owner_alerts.py:350,359` |
| Backend gate — saved views | أي دور مصادق + قيد نوع `dashboards` (admin/manager/owner/accountant) | `saved_views.py:18-21,72-79` |
| Cache | in-process، TTL 50s، مفتاح حسب الفترة/الموظف/اليوم/إصدار الإعدادات | `owner.py:64-88`, `owner_operating.py:321-327`, `report_cache.py` |
| Tests — frontend | `cockpitPanels.test.tsx`, `needsAttention.test.tsx`, `dashboardNoFakeNumbers.test.tsx`, `occupancyIsNotFabricated.test.ts`, `quickActionsFromRegistry.test.tsx`, `route-registry.test.ts` | `frontend/src/test/` |
| Tests — backend | `test_owner_operating_summary.py`, `test_owner_cockpit_hardening.py`, `test_owner_alerts.py`, `test_dashboard_phase0/1/3*.py`, `test_dashboard_occupancy.py`, `test_dashboard.py` | `backend/tests/` |

---

## 3. Current State (AS-IS)

- **عند الفتح:** 4 طلبات GET تقريبًا: `/owner/dashboard-stats`, `/owner/operating-summary`, `/owner/alerts?limit=4`, `/saved-views?kind=dashboards` — `useReportsDashboard.ts:91-93`, `useOperatingSummary.ts:106-108`, `useNeedsAttention.ts:52`, `useSavedViews.ts:42`.
- **التحديث:** كل استعلام React Query يعيد الجلب كل 60 ثانية (`useReportsDashboard.ts:89`, `useOperatingSummary.ts:104`)، والتنبيهات كل 60 ثانية عبر `useAutoRefresh` (`useNeedsAttention.ts:82-85`)، وفوقها مسح عام كل 60 ثانية يبطل كل الاستعلامات النشطة (`App.tsx:14-18,40-48`).
- **البنية البصرية الحالية (من أعلى لأسفل):** شريط تنبيهات (`ReportsDashboard.tsx:343`) → حالة اليوم (`346-350`) → شريط أخطاء موحّد (`353-373`) → بطاقة "ابدأ" عند الفراغ الحقيقي (`375-401`) → 4 KPI (`404-419`) → sparkline 14 يومًا + ملخص الفترة (`421-451`) → جدولا ترتيب (`454-476`) → مخطط الفترة + رؤى (`481-495`).
- **ثلاث نوافذ زمنية مختلفة على شاشة واحدة:** KPIs تتبع `period` المختار (`useReportsDashboard.ts:91-93`)، والـ sparkline/Baseline دائمًا 14 يومًا (`useOperatingSummary(14)` — `ReportsDashboard.tsx:96`)، ومخطط الإيراد دائمًا آخر 7 أيام (`weekly_data` — `owner_dashboard.py:290-291`, ونص `RevenueChart` يصرّح بذلك `revenueChart.subtitle`).
- **الفراغ (Empty):** لا تظهر بطاقة "ابدأ" إلا إذا لم تسجل الصالون أي نشاط في كل المصادر، وتُخفى عند أي خطأ تحميل — `ReportsDashboard.tsx:195-212`, `utils.ts:36-52`.
- **الخطأ (Error):** شريط واحد يدمج خطأ الاستعلامين مع زر retry — `ReportsDashboard.tsx:352-373`؛ ولوحات الغلاف التشغيلي تُظهر "تعذّر التحميل/غير متاح" منفصلة.
- **التحميل (Loading):** skeleton على مستوى الصفحة فقط عندما يكون استعلام الإحصاءات في حالة `isLoading` وليس هناك بيانات سابقة — `ReportsDashboard.tsx:232-253`.
- **RTL/i18n:** الحاوية بـ `dir={i18n.dir()}` (`ReportsDashboard.tsx:74,260`)؛ الواجهة تدعم `ar` و`en` فقط (`frontend/src/i18n/index.ts:64`)؛ لكن الخادم يعيد أسماء أيام عربية ثابتة (`owner_dashboard.py:293-301`).
- **التصدير:** CSV على العميل من الأرقام المعروضة + `weeklyData`، دون استدعاء خادم — `ReportsDashboard.tsx:180-193`, `DashboardKit.tsx:193-211`.

**ملاحظة على التقرير السابق:** ادعاء أنه "643-line component" صحيح عدديًا للملف، لكن الصفحة نفسها `70-498` والمكونات الفرعية `506-639`؛ التقرير السابق لا يميز بينهما ولا يقدّم `file:line` لأي ادعاء.

---

## 4. UI/UX Findings

### القوة

| النقطة | الدليل |
|---|---|
| IA على مبدأ "سؤال واحد لكل شريط" (قرار → حالة → نتيجة → تفصيل) | تعليق الصفحة `ReportsDashboard.tsx:46-69` والترتيب الفعلي `343-495` |
| فصل "فارغ" عن "غير متاح" في جداول الترتيب | `RankingTable.tsx:74-81`، واختبار `cockpitPanels.test.tsx:72-91` |
| عدم اختراع أرقام أثناء التحميل: `DEFAULT_STATS` أصفار لا DEMO | `constants.ts:50-72`، اختبار `dashboardNoFakeNumbers.test.tsx:39-53` |
| `null` ليست صفرًا في الإشغال وهدف الشهر | `useReportsDashboard.ts:96-129`، `owner_dashboard.py:277-288,251-253` |
| كثافة بيانات عالية: صفوف جدول ضيقة وأرقام `tabular-nums` بدل بطاقات | `RankingTable.tsx:30-45,83-167` |
| خصائص منطقية RTL (`ms/me/ps/pe/start/end`) في أغلب المواضع | `RankingTable.tsx:117,129,158`, `ReportsDashboard.tsx:311,326` |
| `aria-busy` بلا `aria-live` لتفادي إعلان الصفحة كل دقيقة | تعليق `ReportsDashboard.tsx:255-256` |
| وصف وصولي للـ sparkline وgoal ring | `RevenueSparkline.tsx:70-79`, `ReportsDashboard.tsx:624` |

### الضعف

| # | الملاحظة | الشدة | الدليل |
|---|---|---|---|
| U1 | تبديل الفترة يُظهر أرقام الفترة السابقة تحت عنوان الفترة الجديدة بلا تعتيم أو شارة "جارٍ التحميل" | High | `useReportsDashboard.ts:87,167` (`keepPreviousData`، `loading = isLoading`)، `ReportsDashboard.tsx:98,214-217` |
| U2 | أثناء تحميل operating-summary تُعرض لوحات الترتيب/الـ sparkline/حالة اليوم كـ"فشل/غير متاح" بدل skeleton | High | `useOperatingSummary.ts:125-133`، `ReportsDashboard.tsx:348,433,458,472` |
| U3 | زر التصدير على الموبايل بلا اسم وصولي (النص داخل `hidden sm:inline`) | Medium | `ReportsDashboard.tsx:306-313` |
| U4 | أولوية التنبيه تُعرض بلون النقطة فقط | Medium | `NeedsAttention.tsx:125-134` |
| U5 | أزرار صفوف التنبيهات بلا مؤشر تركيز مرئي (`focus-visible`) | Medium | `NeedsAttention.tsx:120-124` |
| U6 | مخطط الإيراد غير متاح لقارئ الشاشة/الكيبورد (لا اسم، لا جدول بديل، لا `accessibilityLayer`) | Medium | `RevenueChart.tsx:74-190` |
| U7 | تسلسل العناوين: `h2` الصفحة ثم `h3` لوحات ثم `h5` في InsightCard | Low | `SmartInsights.tsx:31`, `ReportsDashboard.tsx:263-267,585-588` |
| U8 | `text-right` ثابت في جدول الترتيب وخلية KPI يخطئ في وضع LTR | Low | `RankingTable.tsx:83`, `ReportsDashboard.tsx:567` |
| U9 | تواريخ sparkline تُعرض `MM-DD` خامًا غير موطّن | Low | `RevenueSparkline.tsx:117-127` |
| U10 | رسالة فراغ المخطط "No data for the selected period" تناقض أنه ثابت 7 أيام | Low | `RevenueChart.tsx:69-72`، `owner.json` `revenueChart.noData` |
| U11 | رسائل الخطأ تأتي عربية دائمًا حتى في واجهة en | Medium | `asyncError.ts:50-55` مستدعاة من `useReportsDashboard.ts:171-173` |

### RTL

- الحاوية والجداول تستخدم خصائص منطقية جيدة، لكن SVG الـ sparkline يُرسم في فضاء إحداثيات LTR (`RevenueSparkline.tsx:52-62`)؛ تعليق الملف يدّعي أن الأب `dir` يعكسه (`25-27`) وهذا غير دقيق تقنيًا: `direction` لا يعكس هندسة SVG. الشكل يبقى مقروءًا لكن اتجاه الزمن يسار→يمين في واجهة عربية.
- المخطط الأكبر يُغلَّف بـ `dir="ltr"` صراحة — `RevenueChart.tsx:74`.

### إمكانية الوصول WCAG 2.2 AA

| المعيار | الحالة |
|---|---|
| 1.1.1 Non-text Content | ✗ مخطط الإيراد بلا بديل نصي/جدول — U6 |
| 1.3.1 Info and Relationships | ⚠ تسلسل عناوين — U7 |
| 1.4.1 Use of Color | ✗ أولوية التنبيه باللون فقط — U4 |
| 2.1.1 Keyboard | ⚠ المخطط غير قابل للتنقل — U6 |
| 2.4.7 Focus Visible | ✗ صفوف التنبيهات — U5 |
| 4.1.2 Name, Role, Value | ✗ زر التصدير على الموبايل — U3 |
| 2.2.2 Pause/Stop/Hide | ✓ لا محتوى متحرك مستمر إلزامي؛ skeletons قصيرة |
| التباين (1.4.3) | `Needs Testing` — لم يُقس آليًا (لا تشغيل مسموح) |
| التجاوب 360px | `Needs Testing` — الشبكات تنهار إلى عمود واحد (`ReportsDashboard.tsx:242,404,421,454,481`) لكن الجداول والـ header يحتاجان قياسًا فعليًا |

### Keyboard / States

- Keyboard: KPI خلايا أزرار (`KpiCell` — `ReportsDashboard.tsx:562-571`)، واسم الموظف زر عند تفعيل drill-down (`RankingTable.tsx:132-139`)؛ لكن المخطط والـ saved-views nested delete يحتاجان مراجعة.
- Loading: skeleton واحد لكل الصفحة لكنه لا يغطي تحميل ops — U2.
- Empty: صادق ومشروط بعدم وجود خطأ — جيد.
- Error: شريط موحّد + رسائل عربية ثابتة — U11.

---

## 5. Frontend Findings

| # | الملاحظة | الدليل |
|---|---|---|
| F1 | الصفحة ما زالت تحمل مكوناتها الفرعية (`KpiCell`, `MiniPanel`, `GoalRing`) داخل ملف الصفحة بدل `features/reports-dashboard/components` | `ReportsDashboard.tsx:506-639` |
| F2 | `DashboardStats` له index signature يفتح كل المفاتيح على `number \| null \| undefined` ويسمح بتمرير أخطاء كتابة | `constants.ts:17-40`، و`as any` في `useReportsDashboard.ts:123` |
| F3 | `useMemo` للـ KPIs والترتيب لا يعتمد على `t`، فتبقى التسميات بلغة سابقة بعد تبديل اللغة | `ReportsDashboard.tsx:114-135,137-178` |
| F4 | الاستعلام نفسه يعيد الجلب كل 60s + مسح عام كل 60s + استطلاع يدوي للتنبيهات = طلبات مكررة | `App.tsx:40-48`، `useReportsDashboard.ts:89`، `useOperatingSummary.ts:104`، `useNeedsAttention.ts:82-85` |
| F5 | `useNeedsAttention` لا يملك إلغاء طلب ولا حماية من ترتيب نتائج متزامنة (fetch يدوي خارج React Query) | `useNeedsAttention.ts:48-73` |
| F6 | `key={row.name}` في جدول الترتيب رغم توفر `id` → مفاتيح React مكررة عند تشابه أسماء الموظفين | `RankingTable.tsx:114`، `owner_operating.py:202` |
| F7 | كود ميت: `QuickActions` و`formatStatValue` (بعملة EGP ثابتة) ما زالا مُصدَّرين، و`ui.quickAccess*` مفقودان من owner namespace | `index.ts:13,17`، `utils.ts:7-21`، `QuickActions.tsx` |
| F8 | تصدير CSV غير محمي من Formula Injection في المساعد المشترك (نظريًا هنا لعدم وجود نص مستخدم في الصفوف المصدَّرة) | `DashboardKit.tsx:193-201` |
| F9 | لا اختبار تكامل لصفحة `/owner` نفسها (drill-down، مزامنة الفترة، الحالات) | ملفات الاختبار في §2 |
| F10 | `hasRealWeekly` يُفرغ السلسلة كلها إذا كان مجموع الإيراد صفرًا رغم وجود مواعيد — مخطط فارغ مع مواعيد | `useReportsDashboard.ts:96-98,131-132` |

**نقاط قوة frontend:** React Query مع `keepPreviousData` و`staleTime` مضبوط (`OWNER_STALE_MS = 55s` — `dashboardQueryKeys.ts:27-30`)، `null` محفوظة للقيم غير القابلة للحساب (`useReportsDashboard.ts:96-129`)، وبيانات وصفية وأسماء `aria` في مكوّنات sparkline/goal ring.

---

## 6. Backend Findings

| # | الملاحظة | الدليل |
|---|---|---|
| B1 | `scope` يُفسَّر كفترة (`scope or period`) رغم أن الواجهة ترسل `scope=employee` في drill-down → 422 | `owner.py:42-52` |
| B2 | أسماء أيام الأسبوع العربية مثبتة في الاستجابة، ونص "خدمة" احتياطي عربي | `owner_dashboard.py:293-301,387` |
| B3 | فشل عدّ العملاء الجدد يُرجع `0` لا `null` — يخالف قاعدة "unknown ≠ zero" المعتمدة في الملف نفسه | `owner_dashboard.py:456-467` مقارنة بـ `9-19` |
| B4 | `last_closing_cash` يُحوّل `None` إلى `0.0` عبر `_num` | `owner_operating.py:76-77,297-299` |
| B5 | GET ينفّذ كتابة وcommits (backfill rollups) عند أول طلب — أثر جانبي على عملية قراءة | `owner_operating.py:118-136`، `daily_rollup.py:144-169` |
| B6 | ETag يُرسل ولا يُقرأ `If-None-Match` أبدًا؛ معامل `Request` غير مستخدم | `owner.py:33,79,89`، `owner_operating.py:305,326,420` |
| B7 | `current_user: Employee` بينما الـ dependency تُرجع `User` | `owner_operating.py:310`، `deps.py:11-18` |
| B8 | اسم البوابة `require_owner_or_manager` يشمل accountant فعليًا (تسمية مضللة) | `deps.py:36-37` |
| B9 | لا `ensure_page_access` على نقطتي اللوحة، بينما التنبيهات تطبقه | `owner.py:31-40`، `owner_operating.py:303-311`، `owner_alerts.py:346-359` |
| B10 | `service_distribution` تُحسب في كل طلب ثم لا تُعرض في الصفحة (تكلفة بلا مستهلك) | `owner_dashboard.py:363-394`، `useReportsDashboard.ts:134-139` (تستهلكها فقط حقيقة الفراغ) |
| B11 | `_top_services` يجمع على `service_name` القابل لـ NULL → صف باسم فارغ محتمل | `owner_operating.py:220-240`، `schemas/dashboard.py:155-158` |

**العقود:** `OwnerDashboardStatsRead` و`OperatingSummaryRead` مثبتة في `backend/app/schemas/dashboard.py:101-191`، وترفض الواجهة الخلفية فترة مجهولة صراحة بدل تفسيرها "today" (`owner.py:44-52`)، وتتحقق من وجود الموظف (`owner.py:53-57`). `days` مقيّد 7..90 و`limit` 1..20 (`owner_operating.py:307-308`).

**Transactions/Idempotency:** الـ cache في الذاكرة لكل عملية (per worker) والكتابة-through تُفرغه عند commit يمس جدولًا ماليًا (`report_cache.py:81-149`). `refresh_daily_rollup` commits داخل الطلب (`daily_rollup.py:113-126`) وهذا هو B5.

**الأخطاء:** أقسام operating-summary تعود `null` عند فشلها مع تسجيل الاستثناء (`owner_operating.py:337-404`) — تصميم جيد. لكن الواجهة تفسّر `null` أثناء التحميل كفشل (U2).

---

## 7. Database Findings

**الجداول والعلاقات الرئيسية:** `invoices` → `invoice_items`, `invoice_payments`؛ `appointments` → `barber_id`؛ `employees` → `employee_working_hours`؛ `pos_shifts`؛ `daily_rollups`؛ `business_settings`؛ `customers`؛ `saved_views`؛ ومصادر التنبيهات (`invoice_adjustment_requests`, `discount_approval_requests`, `notifications`, `employee_documents`, `products`, `cash_settlement_audits`, `alert_acknowledgements`).

| الجانب | التقييم بالأدلة |
|---|---|
| فهارس نطاق المال | قوية: `ix_invoices_draft_voided_created` و`ix_invoices_created_draft` وغيرها — `backend/app/models/invoice.py:8-32,125` |
| المواعيد | فهارس مركبة على `barber_id/date/status` و`date/status` — `backend/app/models/appointment.py:22-78` |
| الورديات | فهرس جزئي فريد لضمان وردية مفتوحة واحدة — `backend/app/models/pos_shift.py:21-48` |
| العملاء | `(is_deleted, created_at)` يخدم عدّ العملاء الجدد — `backend/app/models/customer.py:33-37,89` |
| Rollups | `rollup_date` فريد ومفهرس — `backend/app/models/daily_rollup.py:22-26` |
| عناصر الفاتورة | `invoice_id` مفهرس — `backend/app/models/invoice_item.py:12-16` |

**المشاكل:**

| # | الملاحظة | الشدة | الدليل |
|---|---|---|---|
| D1 | Rollups الأيام السابقة تُخدم كما هي؛ فقط أمس واليوم يُحدَّثان كل ساعة. إلغاء فاتورة قديمة أو تعديلها أو إدخال فاتورة بتوقيت سابق يترك rollup ذلك اليوم قديمًا، بينما الـ KPIs تُحسب live → رقمان على الشاشة نفسها يتناقضان | Medium-High | `owner_operating.py:112-136`، `daily_rollup.py:144-169`، `main.py:319-343` |
| D2 | GET يكتب ويـ commit (backfill) — على SQLite قد يسبب lock contention مع استطلاع عدة مستخدمين | Medium | `daily_rollup.py:113-126,144-169` |
| D3 | `report_cache` داخل العملية فقط: مع عدة workers تصبح الفائدة أقل والحالة غير موحدة (صحتها لا تعتمد على الكاش) | Low | `report_cache.py:9-23` |
| D4 | `service_name` NULL يدخل GROUP BY بلا معالجة | Low | `owner_operating.py:220-240` |
| D5 | `actual_closing_cash` NULL يُعرض 0 (مشكلة عرض بالأصل) | Low | `pos_shift.py:61`، `owner_operating.py:297-299` |

**الاستعلامات:** لا N+1 ملحوظ في المسارات الساخنة؛ الترتيب محدود (`limit`) والتجميع SQL-side (`owner_operating.py:149-162,193-240`). السلسلة اليومية تُبنى في Python لقصد توافق SQLite/PostgreSQL (`owner_operating.py:95-103`) وهي مبرَّرة ومحدودة النافذة.

**SQLite/PostgreSQL:** معالجة الوقت تُركّز على `salon_day_bounds_utc` و`to_salon_wallclock` (`owner_operating.py:80-92,265-275`) مع اختبارات انحدار صريحة (`test_owner_cockpit_hardening.py:67-110`). لم يُفحص سلوك التزامن على PostgreSQL فعليًا → `Needs Testing`.

---

## 8. Security Findings

| ID | الخطر (OWASP) | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|---|
| OWNER-05 | A01 Broken Access Control / API5 BFLA | الملخص المالي الكامل للصالون | مستخدم صلاحيته `/owner` مسحوبة (أو دور بلا وصول للصفحة) ما زال يقرأ الإحصاءات مباشرة من الـAPI بتوكن صالح | غياب `ensure_page_access` في `owner.py:31-40` و`owner_operating.py:303-311`؛ الواجهة تطبقه في `router.tsx:152-166` | Medium | استدعاء `ensure_page_access(current_user, "/owner")` في النقطتين + اختبار 403 |
| OWNER-31 | API4 Unrestricted Resource Consumption | DB/CPU / rollup backfill | مستخدم مصرّح يطلق استعلامات ثقيلة متكررة (backfill 13 يومًا للـ rollup) بلا حد معدل | لا `rate_limit` على المسارين (بينما تُستخدم على `cashbox.py:191,487,572` و`attendance.py:106`) | Low | حد معدل خفيف للقراءات المكلفة أو جعل backfill job لا GET |
| OWNER-28 | A03 Injection (CSV) | ملف CSV يفتحه المالك في Excel | قيمة تبدأ بـ `=` تُنفَّذ كصيغة عند الفتح (نظري هنا لأن الصفوف الحالية أرقام وتسميات ثابتة، لكن المساعد مشترك) | `DashboardKit.tsx:193-201` | Low | تسبيق `'` للخلايا التي تبدأ بـ `= + - @` |
| OWNER-32 | A07 Identification/Auth Failures (inherited) | جلسة المالك كاملة | XSS في أي صفحة أخرى يسرق التوكن من localStorage | `frontend/src/services/api.ts:81-89` | Low (خارج نطاق الصفحة) | نقل التوكن إلى httpOnly cookie أو تقييد عمره؛ لا يوجد sink XSS في هذه الصفحة (`dangerouslySetInnerHTML` غير مستخدم) |

**ما هو سليم:** التحقق من ملكية saved views على مستوى الصف (`saved_views.py:61-69,80-85`)؛ التنبيهات owner-only مع فحص صفحة (`owner_alerts.py:350-359`)؛ JWT + RBAC + TOTP الإلزامي لأدوار الإدارة (سياق المشروع)؛ لا أسرار في هذه الصفحة ولم يُفتح أي `.env`. لا SQLi: كل الاستعلامات ORM parameterized.

---

## 9. ERP Logic Findings

| # | الأثر التشغيلي/المالي | الدليل | الشدة |
|---|---|---|---|
| E1 | المالك يرى تحت عنوان "السنة" أرقام "الأسبوع" عند تبديل الفترة (قبل الاستجابة) — قرارات تسعير/توظيف على نافذة خاطئة | OWNER-02 | High |
| E2 | النقر على موظف في الترتيب يقود لصفحة خطأ 422 بدل ملفه — انقطاع سلسلة التحقيق التشغيلي | OWNER-01 | High |
| E3 | الإشغال والمواعيد يحتسبان المواعيد الملغاة/الغائبة → إشغال منتفخ وقرار على قدرة حقيقية أقل | `owner_dashboard.py:200-206,283-285` | Medium |
| E4 | "صافي الربح" = إيراد الفواتير المصدرة − مصروفات معتمدة، وليس ربحًا نقديًا؛ التحصيل (`unconfirmedRevenue`, `collectionEfficiency`) يُحسب ثم لا يُعرض → ربح يبدو مؤكدًا وهو غير محصّل جزئيًا | `owner_dashboard.py:196-233`؛ الصفحة تعرض `netProfit` فقط `ReportsDashboard.tsx:148-156` | Medium |
| E5 | "عملاء جدد" و"أفضل يوم" نافذة ثابتة (7/14 يومًا) داخل صفحة تتبع الفترة، والنص لا يذكر النافذة | `owner_dashboard.py:456-467`، `ReportsDashboard.tsx:447,491-492`، `SmartInsights.tsx:36-39` | Medium |
| E6 | وردية مفتوحة >12 ساعة تُعرض "متأخرة" لكن لا يوجد CTA لإغلاقها/تسويتها من اللوحة؛ المالك يقرأ الخطر ولا يستطيع التصرف | `owner_operating.py:68,276-288`، `DayStatusBar.tsx:117-121` | Medium |
| E7 | هدف الشهر مقصوص عند 100% يخفي التجاوز (أداء > الهدف يظهر كأنه "فقط تحقق") | `owner_dashboard.py:251-253` | Low |
| E8 | ثلاث نوافذ (فترة/KPI, 14d sparkline, 7d chart) على شاشة واحدة — قراءة خاطئة سهلة رغم الوسوم | `ReportsDashboard.tsx:96,421-495`، `owner_dashboard.py:290-291` | Medium |
| E9 | تصدير CSV أثناء التحميل يكتب أصفارًا، وأثناء تغيير الفترة يخلط أرقام فترة سابقة باسم ملف الفترة الجديدة | `ReportsDashboard.tsx:180-193,306-313` | Medium |
| E10 | بطاقة "ما يحتاج انتباهك" تعتمد على صلاحية صفحة أخرى (`/owner/alerts`)؛ سحبها يعرض خطأً في أعلى لوحة `/owner` | `owner_alerts.py:359`، `useNeedsAttention.ts:52-66` | Low |

---

## 10. Redesign Level

**المستوى المختار: 2 — UX Redesign.**

**السبب:** البنية المعلوماتية الحالية ناضجة (سؤال لكل شريط، كثافة بيانات مقصودة، حالات فارغ/خطأ صادقة)، فلا مبرر لـ **3 Full Enterprise Redesign** الذي سيعيد بناء ما هو سليم. لكن تجربة الاستخدام بها عيوب سلوكية حقيقية: أرقام فترة سابقة تحت عنوان جديد، رسائل فشل أثناء التحميل، drill-down مكسور، ثلاث نوافذ زمنية، وتصدير غير محكوم. إصلاح هذه + إعادة تنظيم الحالات والتحكم الزمني = **UX Redesign** دون تغيير جوهري في الهوية البصرية أو نموذج البيانات.

---

## 11. Design A | Enterprise Professional و Design B | Modern Premium 2026

### Design A | Enterprise Professional

**الوصف:** لوحة كثيفة هادئة، عمود واحد من الأسئلة، تحكم زمني موحّد في الرأس، حالات لكل لوحة على حدة، وأزرار إجراء مباشرة عند المشكلة (إغلاق وردية، مراجعة تنبيه). تعتمد الجداول والشرائط لا البطاقات المنفوخة.

**Wireframe نصي (RTL، ليس صورة):**

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ h2 مرحباً أحمد · المركز التنفيذي               [الفترة ▾] [محفوظات] [تصدير] [↻]│
│ كل الفريق · الأسبوع · آخر تحديث 14:32 · مصدر: cached/live                     │
├──────────────────────────────────────────────────────────────────────────────┤
│ ما يحتاج قرارك  3 مرتفع · 2 متوسط · 4 منخفض                       [عرض الكل ←] │
│ • طلب تعديل فاتورة INV-1042   • خصم بانتظار الموافقة INV-1043                  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ● مفتوح · منذ 3.2 ساعة · كاش الافتتاح 500 ج.م · [إغلاق الوردية] [تفاصيل]      │
├───────────────┬───────────────┬───────────────┬───────────────────────────────┤
│ إيراد الفترة  │ صافي الربح    │ المواعيد      │ الإشغال                       │
│ 12,400 ج.م ▲8%│ 9,100 ج.م ▼2% │ 34 ▲5%        │ 62% (السابق 71%)              │
│ (مقارنة بأسبوع)│ (غير محصّل 2,300)│ (منها 4 ملغاة)│ [التفاصيل ←]                 │
├───────────────┴───────────────┴───────────────┴───────────────────────────────┤
│ اتجاه الإيراد — 14 يومًا · خط الأساس - - -        │ ملخص الفترة                │
│        ╱╲    ╱╲                                  │ المصروفات  3,300           │
│  ╱╲__╱  ╲__╱  ╲__                                │ متوسط فاتورة 420           │
│                                                  │ الهدف الشهري ◔ 64%         │
├──────────────────────────────────────────────────┼───────────────────────────┤
│ الأعلى إيرادًا (موظفون)     │ الأكثر مبيعًا (خدمات)  │ تحليل الفترة [مساحة|أعمدة]│
│ 1 … 2 … 3 …               │ 1 … 2 … 3 …           │ + الرؤى (إلغاء/أفضل يوم)  │
└──────────────────────────────────────────────────┴───────────────────────────┘
```

| الحالة | التصميم A |
|---|---|
| Table loading | 5 صفوف skeleton بارتفاع صف حقيقي؛ العنوان يبقى |
| Table empty | "لا فواتير في هذه النافذة (7 أيام)" مع إظهار النافذة |
| Table error | "تعذّر تحميل الترتيب" + [إعادة المحاولة] داخل اللوحة |
| Form (period/saved view) | Select موسوم + معاينة النطاق قبل التطبيق + زر تعطيل أثناء الطلب |
| Loading الصفحة | skeleton شبكي مع الحفاظ على الرأس |
| Error الصفحة | شريط موحّد مع تفصيل كل مصدر + retry مستقل |
| Empty الصفحة | بطاقة "ابدأ" بإجراءين (حجز/نقطة بيع) |

**المزايا التشغيلية:** إجراء مباشر من سياق المشكلة، مسح بصري سريع للأرقام، مساحة أقل للالتباس، ووقت تنفيذ أقصر.

### Design B | Modern Premium 2026

**الوصف:** تجربة "حيّة" ببطاقة حالة الصالون كبطل أعلى الصفحة، وشرائح تنبيه قابلة للتمرير، وKPI ببطاقات أنيقة مع sparkline وgoal ring، ورؤى ذكية، وcommand palette وكثافة قابلة للتبديل.

**Wireframe نصي (RTL، ليس صورة):**

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ لوحة القيادة                         ⌘K      [كثافة] [محفوظات] [تصدير ▾]     │
├──────────────────────────────────────────────────────────────────────────────┤
│ ╭──────────────────────────────────────────────────────────────────────────╮ │
│ │ ● الصالون مفتوح الآن   03:12:44   وردية #128 · درج 500 ج.م               │ │
│ │ [إغلاق آمن] [تقرير الوردية]                     تحديث تلقائي 60 ثانية     │ │
│ ╰──────────────────────────────────────────────────────────────────────────╯ │
│ ╭ يحتاج انتباهك ─ 9 عناصر ─────────────────────────── قابل للتمرير ────────╮ │
│ │ [🔴 تعديل فاتورة] [🟠 خصم] [🔵 إشعار] [🔵 مستند ينتهي]        [الكل ←]    │ │
│ ╰──────────────────────────────────────────────────────────────────────────╯ │
│ [اليوم][أمس][الأسبوع][الشهر][السنة]           قارن بـ [الفترة السابقة ▾]      │
│ ┌─ 12,400 ▲8% ─┐ ┌─ 9,100 ▼2% ─┐ ┌─ 34 ▲5% ─┐ ┌─ 62% ◔ ─┐                   │
│ │ إيراد        │ │ صافي ربح     │ │ مواعيد     │ │ إشغال     │                 │
│ └──────────────┘ └──────────────┘ └────────────┘ └───────────┘                 │
│ ┌─ اتجاه الإيراد · 14 يومًا ─────────────────────────┐ ┌─ رؤى ذكية ───────┐ │
│ │      ╱╲    ╱╲                                     │ │ معدل إلغاء 8%     │ │
│ │ ╱╲__╱  ╲__╱  ╲___   خط الأساس - - -                │ │ أفضل يوم …        │ │
│ └────────────────────────────────────────────────────┘ └───────────────────┘ │
│ ┌─ الموظفون ────────────┐ ┌─ الخدمات ─────────────┐ ┌─ تحليل الفترة ─────┐ │
│ │ ████ 1 …             │ │ ███ 1 …               │ │ [مخطط + تبديل نوع]  │ │
│ └───────────────────────┘ └───────────────────────┘ └─────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────────┘
```

| الحالة | التصميم B |
|---|---|
| Table loading | skeleton مع shimmer و`aria-busy` لكل بطاقة |
| Table empty | رسم مصغّر + "لا حركة في هذه النافذة" |
| Table error | بطاقة خطأ أنيقة مع retry |
| Form | Dialog/sheet للمحفوظات مع معاينة، وSelect للفترة |
| Loading | skeleton متدرج + بطاقة الحالة تبقى حيّة |
| Error | banner علوي + تدهور كل بطاقة |
| Empty | onboarding أنيق مع خطوات |

**المزايا التشغيلية:** إحساس "غرفة قيادة" حيّة، تركيز أعلى على الحالة الآن، قابلية كبيرة للتوسع بميزات (presence، جدولة تصدير، كثافة).

### مقارنة A/B

| المحور | A | B | تعليق |
|---|---|---|---|
| الوضوح | عالٍ | متوسط–عالٍ | A أقل عناصر بصرية تنافس الأرقام |
| خطوات المهمة | 2–3 | 1–2 | B أفضل مع ⌘K والشرائح المختصرة |
| كثافة البيانات | عالية | متوسطة | A أنسب لـ ERP يومي |
| الأداء المتوقع (تقدير) | أفضل | أثقل | B فيه حركة وأفاتارات وبطاقات أكثر — تقدير لا قياس |
| قابلية التطوير | عالية | عالية | B أسهل لإضافة أسطح "حيّة"، A أسهل لإضافة تقارير/جداول |
| تكلفة التنفيذ | منخفضة–متوسطة | متوسطة–عالية | A يعيد استخدام primitives الحالية |

**التوصية:** تنفيذ **A** كأساس (وضوح، كثافة، تكلفة، ملاءمة ERP عربي)، مع استعارة ثلاثة عناصر من B: (1) شارة حالة "جارٍ تحميل فترة X" وتعتيم الأرقام القديمة، (2) حالات skeleton/error لكل لوحة بدل الخلط، (3) شرائح Period/Range موحّدة واضحة بدل ثلاث نوافذ صامتة. هذا يعطي إحساس B التشغيلي دون تكلفته البصرية.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعية | الجهد |
|---|---|---|---|---|
| P1 | إصلاح عقد النطاق: إرسال `period` و`employee_id` فقط (أو قبول `scope=employee` خادميًا) | يعمل drill-down الموظف | OWNER-01 | S |
| P2 | حالة Stale أثناء `isFetching`/`isPlaceholderData` (تعتيم + شارة + تعطيل التصدير) | لا تُقرأ أرقام قديمة كأنها الفترة الجديدة | OWNER-02/15 | S |
| P3 | Skeleton لكل لوحة أثناء تحميل ops | لا "فشل" وهمي عند الفتح | OWNER-03 | S |
| P4 | مواءمة rollups مع المصدر الحي (refresh عند كتابة المال أو حصر السلسلة على نافذة قصيرة live) | رقمان لا يتناقضان | OWNER-04/D1 | M |
| P5 | توطين تسميات الأيام والخدمات في الواجهة (حسب `daily[].date`) بدل العربية من الخادم | i18n صحيح | OWNER-06 | S |
| P6 | عرض التحصيل على الصفحة (`unconfirmedRevenue`, `collectionEfficiency`) | ربح أصدق | OWNER-13 | S |
| P7 | توحيد النافذة الزمنية: مخطط يتبع الفترة أو تبويب صريح "آخر 7 أيام" | تقليل اللبس | OWNER-11 | M |
| P8 | مقارنة الفترة السابقة (Trends موجودة أصلًا في الخادم) | قرار أسرع | owner_dashboard trends | S |
| P9 | إجراء من شريط اليوم: إغلاق الوردية/فتح تفاصيلها | تحويل الخطر إلى إجراء | pos_shifts API | M |
| P10 | إقرار/تأجيل التنبيهات من اللوحة | تقليل الحمل | `POST /owner/alerts/ack` — `owner_alerts.py:525+` | S |
| P11 | تصدير PDF وجدولة التقارير | تقارير إدارية | `report_schedules.py` | M |
| P12 | جدول بيانات بديل للمخطط (a11y) | وصول WCAG | OWNER-12 | S |
| P13 | كثافة قابلة للتبديل + ⌘K contextual | راحة يومية | B | M |
| P14 | مؤشر "آخر تحديث / من الكاش" لكل لوحة | ثقة في الأرقام | `generated_at` | XS |

---

## 13. Before / After

التحسينات التالية وصفية متوقعة، **دون قياسات مقدّرة أو مختلقة**:

| الحالة | Before (الحالي) | After (المقترح) |
|---|---|---|
| تبديل الفترة | أرقام الفترة السابقة تحت عنوان الجديدة | الأرقام القديمة باهتة + شارة "جارٍ تحميل الأسبوع…" ثم تحديث معًا |
| drill-down موظف | طلب `scope=employee` → 422 وشريط خطأ وقيم صفرية | نطاق موظف يعمل بـ 200 |
| أثناء تحميل ops | "تعذّر التحميل/غير متاح" في ثلاث لوحات | skeletons ثم بيانات أو خطأ حقيقي فقط |
| واجهة en | أيام أسبوع عربية في المخطط | تسميات إنجليزية موطّنة |
| تصدير CSV | متاح أثناء التحميل، يخلط الفترات/الأصفار | معطّل ما دام `isFetching` ومسمى بالاسم الصحيح |
| وردية مغلقة بلا نقد فعلي | 0 ج.م | "—" |
| مبيعات ملغاة | تُحتسب في الإشغال/المواعيد | مستبعدة أو مسمّاة بوضوح |
| لغة | تسميات KPI/الترتيب لا تتحدث حتى يتغير `stats` | كل التسميات تتحدث فورًا |
| مخطط الإيراد | بلا بديل للقارئ الشاشي | وصف + جدول بيانات/`accessibilityLayer` |
| صلاحية مسحوبة | الـAPI ما زال يستجيب | 403 مطابق للواجهة |

---

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 7.5 | تسلسل بصري قوي، كثافة مناسبة، tokens موحّدة، RTL منطقي؛ خصم لعيوب الاسم الوصولي/اللون/المخطط — §4 |
| UX | 6.5 | IA ممتازة وحالات فارغ صادقة؛ لكن stale-under-new-label، فشل أثناء التحميل، drill-down مكسور، ثلاث نوافذ |
| Frontend | 7.0 | TanStack Query، أنواع hooks، فصل الميزة؛ لكن memo deps، كود ميت، polling مكرر، لا اختبار صفحة |
| Backend | 7.5 | فصل service/router، تحقق صارم، `null` لا صفر، عقود Pydantic؛ لكن scope mismatch، غياب page access، عربية في payload |
| Database | 8.0 | فهارس مركبة مناسبة وجداول rollup فريدة وقيود وردية؛ لكن rollup staleness والكتابة في GET |
| Security | 7.0 | RBAC + owner-only للتنبيهات + ملكية saved views؛ لكن per-user revocation غير مطبق على نقطتين، لا rate limit على القراءات |
| Performance | 7.5 | كاش 50s + rollups + استعلامات محدودة؛ لكن polling مزدوج وbackfill كتابة عند أول طلب ومخططات تُعاد رسمها |
| Maintainability | 6.5 | تعليقات ممتازة وفصل ميزة ناضج؛ لكن مكونات داخل الصفحة، كود ميت، أنماط جلب متوازية، غياب اختبار تكامل |
| ERP Logic | 6.5 | مفردات نقد موحدة وانضباط null/zero؛ لكن نافذة خاطئة تحت عنوان، إشغال منتفخ، ربح غير محصّل يُعرض كصافٍ، تناقض rollup/KPI |

**غير مفحوص (N/A):** تباين الألوان الفعلي (WCAG 1.4.3)، زمن الاستجابة المُقاس، سلوك التزامن على PostgreSQL، مطابقة حمولة API الفعلية، اختبار axe/Playwright.

---

## 15. Prioritized Findings

### جدول الأولوية

| ID | الشدة | الحالة | العنوان | الموضع المختصر |
|---|---|---|---|---|
| OWNER-01 | High | Verified | drill-down الموظف يرسل `scope=employee` إلى API لا يقبل إلا الفترات | `ReportsDashboard.tsx:460-465`; `useReportsDashboard.ts:37-38,91-93`; `owner.py:42-52` |
| OWNER-02 | High | Verified | تبديل الفترة يُبقي أرقام الفترة السابقة تحت العنوان الجديد بلا إشارة | `useReportsDashboard.ts:87,167`; `ReportsDashboard.tsx:98,214-217` |
| OWNER-03 | High | Verified | تحميل operating-summary يُعرض كفشل/غير متاح في اللوحات | `useOperatingSummary.ts:125-133`; `ReportsDashboard.tsx:348,433,458,472` |
| OWNER-04 | High | Likely | rollups أيام سابقة قديمة تتناقض مع KPIs الحية | `owner_operating.py:112-136`; `daily_rollup.py:144-169`; `main.py:319-343` |
| OWNER-05 | Medium | Verified | لا `ensure_page_access` على نقطتي اللوحة | `owner.py:31-40`; `owner_operating.py:303-311`; `deps.py:77-93` |
| OWNER-06 | Medium | Verified | أسماء أيام عربية ثابتة من الخادم في واجهة en | `owner_dashboard.py:293-301,387` |
| OWNER-07 | Medium | Verified | فشل عدّ العملاء الجدد يُرجع 0 | `owner_dashboard.py:456-467` |
| OWNER-08 | Medium | Likely | الإشغال والمواعيد يحتسبان الملغاة/الغائبة | `owner_dashboard.py:200-206,283-285` |
| OWNER-09 | Medium | Verified | GET ينفّذ backfill ويكتب ويـcommit | `owner_operating.py:118-136`; `daily_rollup.py:113-126,144-169` |
| OWNER-10 | Medium | Verified | تسميات memoized لا تتحدث عند تبديل اللغة | `ReportsDashboard.tsx:114-135,137-178` |
| OWNER-11 | Medium | Verified | مقاييس بنافذة ثابتة داخل صفحة تتبع الفترة دون ذكر النافذة | `owner_dashboard.py:456-467`; `ReportsDashboard.tsx:447,491-492` |
| OWNER-12 | Medium | Verified | مخطط الإيراد بلا بديل وصولي/كيبورد | `RevenueChart.tsx:74-190` |
| OWNER-13 | Medium | Likely | "صافي الربح" لا يكشف التحصيل رغم توفره في الخادم | `owner_dashboard.py:196-233` |
| OWNER-14 | Medium | Verified | `last_closing_cash` NULL → 0 ج.م | `owner_operating.py:297-299`; `DayStatusBar.tsx:79-84` |
| OWNER-15 | Medium | Verified | التصدير متاح أثناء التحميل → CSV أصفار أو فترة مختلطة | `ReportsDashboard.tsx:180-193,306-313` |
| OWNER-16 | Medium | Verified | لا اختبار تكامل لصفحة `/owner` | `frontend/src/test/` |
| OWNER-17 | Low | Verified | ثلاثة مصادر استطلاع متزامنة | `App.tsx:40-48`; hooks |
| OWNER-18 | Low | Verified | مفتاح صف الجدول بالاسم | `RankingTable.tsx:114` |
| OWNER-19 | Low | Verified | كود ميت وتصدير غير مستخدم ومفاتيح i18n مفقودة | `index.ts:13,17`; `utils.ts:7-21` |
| OWNER-20 | Low | Verified | ETag بلا If-None-Match | `owner.py:33,79,89`; `owner_operating.py:305,326,420` |
| OWNER-21 | Low | Verified | زر التصدير على الموبايل بلا اسم وصولي | `ReportsDashboard.tsx:306-313` |
| OWNER-22 | Low | Verified | أولوية التنبيه باللون فقط + لا focus ring على الصفوف | `NeedsAttention.tsx:120-134` |
| OWNER-23 | Low | Verified | تسلسل العناوين يتخطى h4 | `SmartInsights.tsx:31` |
| OWNER-24 | Low | Verified | تعارض توثيق `report_cache` (TTL كإبطال مقابل write-through) | `report_cache.py:15-18` مقابل `81-149` |
| OWNER-25 | Low | Verified | فشل حفظ saved view يترك promise مرفوضًا غير معالج | `SavedViewsMenu.tsx:48-54,138`; `useSavedViews.ts:50-66` |
| OWNER-26 | Low | Verified | ادعاء عكس SVG غير صحيح + `text-right` ثابت + تواريخ غير موطّنة | `RevenueSparkline.tsx:25-27,117-127`; `RankingTable.tsx:83` |
| OWNER-27 | Low | Verified | رسالة فراغ المخطط تناقض نافذته الثابتة | `RevenueChart.tsx:69-72` |
| OWNER-28 | Low | Verified | CSV formula injection كامنة في المساعد المشترك | `DashboardKit.tsx:193-201` |
| OWNER-29 | Low | Verified | نوع `Employee` خاطئ على dependency تُرجع `User` + تسمية بوابة مضللة | `owner_operating.py:310`; `deps.py:36-37` |
| OWNER-30 | Low | Verified | بطاقة التنبيهات تربط `/owner` بصلاحية `/owner/alerts` | `owner_alerts.py:359`; `useNeedsAttention.ts:52-66` |
| OWNER-31 | Low | Verified | لا rate limit على قراءات اللوحة | `owner.py:31`; `owner_operating.py:303` |
| OWNER-32 | Low | Likely | JWT في localStorage (موروث خارج نطاق الصفحة) | `services/api.ts:81-89` |

### سجل المشكلات التفصيلي

**OWNER-01** `High` `Verified`
- **الصفحة/التصنيف:** `/owner` · API Contract + State.
- **الموضع:** `frontend/src/pages/owner/ReportsDashboard.tsx:460-465` (drill-down يبني `?scope=employee&employeeId=…&period=…`)، `frontend/src/features/reports-dashboard/hooks/useReportsDashboard.ts:37-38,91-93` (يرسل `scope` كما هو)، `backend/app/api/v1/endpoints/owner.py:42-52` (يقبل `today/yesterday/week/month/year` فقط ويرفض غيرها 422).
- **السبب الجذري:** عقد قديم يتعامل مع `scope` كمرادف للفترة، وواجهة حديثة تستخدمه كمرشح موظف؛ لم يُحدَّث أحدهما.
- **أثر الأعمال:** أهم مسار تحقيق تشغيلي (من الموظف الأعلى إلى ملفه) ينتهي بشريط خطأ وقيم صفرية بدل بياناته.
- **الحل:** إما إرسال `period` و`employee_id` فقط، أو دعم `scope=employee` خادميًا بفصل `scope_kind` عن `period`؛ مع اختبار عقد.
- **الجهد/الاعتماديات:** S · قرار العقد مع الفريق الخلفي.
- **التحقق:** Vitest ينقر الصف ويتحقق من الطلب `params` ثم 200؛ pytest لـ `?scope=employee&employee_id`.

**OWNER-02** `High` `Verified`
- **الصفحة/التصنيف:** `/owner` · UX/State.
- **الموضع:** `useReportsDashboard.ts:87` (`placeholderData: keepPreviousData`)، `:167` (`loading: query.isLoading`)، `ReportsDashboard.tsx:98` (`busy = loading || opsLoading`)، `:214-217` (العنوان يتبدّل فورًا).
- **السبب الجذري:** `isLoading` يصبح false عند وجود بيانات سابقة؛ لم يُستخدم `isPlaceholderData`/`isFetching`.
- **أثر الأعمال:** المالك يقرأ "أرقام السنة" وهي أرقام الأسبوع؛ قرارات تسعير/توظيف خاطئة.
- **الحل:** تعتيم + شارة `isPlaceholderData ? "جارٍ تحميل …"`، وضمّ `isFetching` إلى `aria-busy`، وتعطيل التصدير.
- **الجهد/الاعتماديات:** S · OWNER-15.
- **التحقق:** اختبار: غيّر Period مع تأخير الاستجابة وتأكد أن الشارة ظاهرة وأن القيم القديمة معتّمة.

**OWNER-03** `High` `Verified`
- **الصفحة/التصنيف:** `/owner` · UX/Error States.
- **الموضع:** `useOperatingSummary.ts:125-133` (`!summary` ⇒ كل الأقسام failed)، `ReportsDashboard.tsx:348,433,458,472`.
- **السبب الجذري:** لا تمييز بين "لم يصل بعد" و"فشل".
- **أثر الأعمال:** انطباع أولي خاطئ أن اللوحة معطلة، وثقة أقل بالأرقام.
- **الحل:** تمرير حالة `loading` للمكونات؛ إذا `opsLoading && !summary` اعرض skeleton، وأبقِ unavailable للفشل فقط.
- **الجهد/الاعتماديات:** S.
- **التحقق:** اختبار بتأخير mock للسلسلة يتحقق من عدم ظهور نصوص الفشل.

**OWNER-04** `High` `Likely`
- **الصفحة/التصنيف:** `/owner` · Data Integrity.
- **الموضع:** `owner_operating.py:112-136` (الأيام المغلقة من rollup)، `daily_rollup.py:144-169` (لا يعيد الحساب إلا للغائب/اليوم)، `main.py:319-343` (ساعة على أمس واليوم فقط).
- **السبب الجذري:** افتراض "الماضي ثابت" غير صحيح مع إلغاء/تعديل فواتير ومصروفات لاحقة.
- **أثر الأعمال:** sparkline وخط الأساس قد يخالفان KPI لنفس الفترة → تناقض مالي على شاشة القرار.
- **الحل:** إعادة حساب rollup اليوم المتأثر عند كتابة مالية (أو عند قراءة اللوحة للأيام الأخيرة)، أو حصر 14 يومًا على الحساب الحي، مع اختبار تكافؤ.
- **الجهد/الاعتماديات:** M · قرار كلفة الكتابة.
- **التحقق:** سيناريو: فاتورة قبل 3 أيام ثم إلغاؤها → قارن sparkline بـ dashboard-stats.

**OWNER-05** `Medium` `Verified`
- **الصفحة/التصنيف:** `/owner` · Authorization.
- **الموضع:** `owner.py:31-40`، `owner_operating.py:303-311`، `deps.py:77-93`، `owner_alerts.py:346-359`.
- **السبب الجذري:** الـ RBAC الدور فقط، واستثناءات المستخدم مطبقة في الواجهة وبعض الـ endpoints لا كلها.
- **أثر الأعمال:** صلاحية مسحوبة لا تمنع قراءة الأرقام المالية مباشرة.
- **الحل:** `ensure_page_access(current_user, "/owner")` في النقطتين + اختبار.
- **الجهد/الاعتماديات:** XS · قرار سلوكي.
- **التحقق:** pytest: مستخدم `permissions={"/owner": false}` يرجّع 403.

**OWNER-06** `Medium` `Verified`
- **الصفحة/التصنيف:** `/owner` · i18n.
- **الموضع:** `owner_dashboard.py:293-301` (خريطة أسماء أيام عربية)، `:387` ("خدمة").
- **السبب الجذري:** توطين في طبقة الخادم.
- **أثر الأعمال:** واجهة إنجليزية بأيام عربية، وتصدير CSV مختلط.
- **الحل:** الخادم يعيد `date` (أو weekday index) والواجهة توطّن عبر `Intl.DateTimeFormat`؛ احتياطي الخدمة يبقى رمزًا لا نصًا.
- **الجهد/الاعتماديات:** S.
- **التحقق:** Vitest for en + ar chart ticks؛ لا تغيير في العقد إن أضفنا `date` مع `name`.

**OWNER-07** `Medium` `Verified`
- **الصفحة/التصنيف:** `/owner` · Backend Semantics.
- **الموضع:** `owner_dashboard.py:456-467`، العرض `ReportsDashboard.tsx:447`، `MiniPanel` `574-616`.
- **السبب الجذري:** استثناء قديم يُرجع 0 بدل `null`.
- **أثر الأعمال:** "0 عملاء جدد" قد يعني فشل الاستعلام؛ قرار تسويقي خاطئ.
- **الحل:** إرجاع `None` عند الفشل، والواجهة تعرض "—".
- **الجهد/الاعتماديات:** XS (يحتاج توسيع النوع ليقبل null).
- **التحقق:** pytest مع mock يفشل الاستعلام.

**OWNER-08** `Medium` `Likely`
- **الصفحة/التصنيف:** `/owner` · ERP Logic.
- **الموضع:** `owner_dashboard.py:200-206` (بلا تصفية status)، `:283-285` (يمرر العدد للإشغال)، `occupancy_for_window:49-127`.
- **السبب الجذري:** "المواعيد" غير محسومة الدلالة (محجوزة أم ناجزة؟) وتُستخدم كمقام أقصى للإشغال.
- **أثر الأعمال:** إشغال منتفخ → قرار غير صحيح بتوظيف/جدولة.
- **الحل:** فصل "محجوزة/ملغاة/غائبة" في الاستجابة، واستبعاد الملغاة من الإشغال (أو تسميته "إشغال محجوز" صراحة).
- **الجهد/الاعتماديات:** S · قرار منتج.
- **التحقق:** pytest بمواعيد ملغاة ونسبة إشغال متوقعة.

**OWNER-09** `Medium` `Verified`
- **الصفحة/التصنيف:** `/owner` · Transactions.
- **الموضع:** `owner_operating.py:118-136`، `daily_rollup.py:113-126,144-169`.
- **السبب الجذري:** backfill كسول داخل مسار قراءة.
- **أثر الأعمال:** أول فتحة بعد التركيب تنفذ حتى 13 عملية commit؛ على SQLite قد تظهر أخطاء lock لبقية المحطات.
- **الحل:** نقل الـ backfill إلى scheduler/أمر إداري، أو `force_refresh` محصور، أو قراءة rollup إن وجد وإلا حساب حيًا دون حفظ.
- **الجهد/الاعتماديات:** M · OWNER-04.
- **التحقق:** قياس أو عشرات الطلبات المتوازية على SQLite (`Needs Testing`).

**OWNER-10** `Medium` `Verified`
- **الموضع:** `ReportsDashboard.tsx:114-135,137-178`.
- **السبب الجذري:** `useMemo` deps لا تشمل `t`.
- **أثر الأعمال:** واجهة مختلطة اللغة بعد التبديل (عنوان إنجليزي وKPI عربي).
- **الحل:** إضافة `t`/`i18n.language` إلى deps أو إزالة memo الرخيص.
- **الجهد:** XS. **التحقق:** Vitest تبديل اللغة دون تغيير `stats`.

**OWNER-11** `Medium` `Verified`
- **الموضع:** `owner_dashboard.py:456-467` (`newCustomersThisWeek`)، `ReportsDashboard.tsx:447,491-492`، `SmartInsights.tsx:36-39` (أفضل يوم من 14 يومًا).
- **أثر الأعمال:** نسبة مقياس ثابت داخل صفحة الفترة تُقرأ كأنها للفترة.
- **الحل:** تسمية صريحة ("آخر 7 أيام") أو جعلها تتبع الفترة.
- **الجهد:** XS. **التحقق:** نصوص واجهة + اختبار.

**OWNER-12** `Medium` `Verified`
- **الموضع:** `RevenueChart.tsx:74-190`.
- **السبب الجذري:** recharts بلا `accessibilityLayer` ولا جدول بديل.
- **أثر الأعمال:** مستخدم قارئ الشاشة لا يستطيع قراءة الإيراد اليومي.
- **الحل:** `accessibilityLayer` + الجدول نفسه في `details/summary` أو وصف `aria-describedby` لملخص.
- **الجهد:** S. **التحقق:** axe + Playwright (`Needs Testing`).

**OWNER-13** `Medium` `Likely`
- **الموضع:** `owner_dashboard.py:196-233` يحسب `unconfirmedRevenue` و`collectionEfficiency`؛ الصفحة لا تعرضهما (`ReportsDashboard.tsx:148-156`).
- **أثر الأعمال:** "صافي ربح" يوحي بمكتمل وهو إيراد فواتير غير محصّل.
- **الحل:** سطر "غير محصّل" و"كفاءة التحصيل" أسفل KPI الربح أو في MiniPanel.
- **الجهد:** S. **التحقق:** اختبار عرض + مقارنة بعقد API.

**OWNER-14** `Medium` `Verified`
- **الموضع:** `owner_operating.py:297-299`، `DayStatusBar.tsx:79-84`.
- **السبب الجذري:** `_num(None) = 0.0`، والواجهة تفحص `!= null`.
- **أثر الأعمال:** رقم نقدي مخترع في شريط الحالة.
- **الحل:** تمرير `None` كما هو (`float(...) if ... else None`).
- **الجهد:** XS. **التحقق:** pytest بوردية مغلقة بلا `actual_closing_cash` + Vitest للمكوّن.

**OWNER-15** `Medium` `Verified`
- **الموضع:** `ReportsDashboard.tsx:180-193` (يصدّر `stats`/`weeklyData` الحالية)، `:306-313` (لا `disabled`).
- **السبب الجذري:** لا ربط بحالة `isFetching/isPlaceholderData`.
- **أثر الأعمال:** ملف CSV رسمي بأصفار أو فترة مختلطة.
- **الحل:** تعطيل أثناء الجلب وزر التحديث (كما `:322`)، وإضافة طابع الفترة/التوقيت داخل الملف.
- **الجهد:** XS · OWNER-02. **التحقق:** Vitest.

**OWNER-16** `Medium` `Verified`
- **الموضع:** لا اختبار يستورد `pages/owner/ReportsDashboard`؛ الموجود اختبارات مكونات/خطاف (`cockpitPanels`, `needsAttention`, `dashboardNoFakeNumbers`, `occupancyIsNotFabricated`).
- **أثر الأعمال:** أخطاء OWNER-01/02/03 لا تحرسها أي بوابة.
- **الحل:** اختبار تكامل للصفحة مع mocks للـ API يغطي الحالات.
- **الجهد:** M. **التحقق:** تشغيل Vitest (`Needs Testing`).

**OWNER-17** `Low` `Verified`
- **الموضع:** `App.tsx:40-48` + `useReportsDashboard.ts:89` + `useOperatingSummary.ts:104` + `useNeedsAttention.ts:82-85`.
- **أثر الأعمال:** حمل شبكة/خادم مضاعف تقريبًا؛ قد يظهر "وميض" تحديث.
- **الحل:** مهمة واحدة للاستطلاع (الاستعلامات) وإزالة `refetchInterval` أو المسح العام على هذه الصفحة.
- **الجهد:** S.

**OWNER-18** `Low` `Verified`
- **الموضع:** `RankingTable.tsx:114`.
- **الحل:** `key={row.id ?? row.name}`.
- **الجهد:** XS.

**OWNER-19** `Low` `Verified`
- **الموضع:** `index.ts:13,17`، `utils.ts:7-21` (EGP مثبتة)، `QuickActions.tsx` (مفاتيح `ui.quickAccess*` غير موجودة في owner namespace).
- **الحل:** حذف أو نقل للاستخدام، واستخدام `formatCurrency`.
- **الجهد:** XS.

**OWNER-20** `Low` `Verified`
- **الموضع:** `owner.py:33,79,89`، `owner_operating.py:305,326,420`؛ بينما `reports.py:57-67` يطبق 304. القرار الموثق في `dashboard.py:63-79` هو عدم 304 بسبب axios.
- **الحل:** إما إزالة ETag أو تطبيق revalidation في عميل يمكنه التعامل مع 304 (وبدون كسر الصفحة).
- **الجهد:** S.

**OWNER-21** `Low` `Verified` — `ReportsDashboard.tsx:306-313`؛ الحل: `aria-label` ثابت للزر. الجهد XS.

**OWNER-22** `Low` `Verified` — `NeedsAttention.tsx:120-134`؛ أولوية باللون فقط وبلا `focus-visible:ring`. الحل: نص أولوية/`aria-label` لكل صف و`focus-visible` واضح. الجهد XS.

**OWNER-23** `Low` `Verified` — `SmartInsights.tsx:31` (`h5` بعد `h3`). الحل: `h4`. الجهد XS.

**OWNER-24** `Low` `Verified` — `report_cache.py:15-18` يقول "TTL هو الإبطال والكتابات لا تُفرغ"، والسطور `81-149` تطبق إبطالًا عند commit. الحل: تحديث الوثيقة. الجهد XS.

**OWNER-25** `Low` `Verified` — `SavedViewsMenu.tsx:48-54` يستدعي `await saveView` و`:138` `void submitSave()` بلا catch، و`useSavedViews.ts:82-84` تُرجع `mutateAsync`. الحل: try/catch وإغلاق تلقائي عند النجاح فقط. الجهد XS.

**OWNER-26** `Low` `Verified` — ادعاء العكس في `RevenueSparkline.tsx:25-27` لا يطابق الهندسة `52-62`؛ `RankingTable.tsx:83` و`ReportsDashboard.tsx:567` تستخدمان `text-right` ثابتًا؛ تواريخ `117-127` غير موطنة. الحل: `text-start` و`Intl.DateTimeFormat` وتصحيح التعليق. الجهد S.

**OWNER-27** `Low` `Verified` — `RevenueChart.tsx:69-72` + مفتاح `revenueChart.noData` ("No data for the selected period") بينما الرسم ثابت آخر 7 أيام (`33-36`). الحل: نص يذكر النافذة. الجهد XS.

**OWNER-28** `Low` `Verified` — `DashboardKit.tsx:197-200` لا يعالج بدايات `= + - @`. الأصل: ملفات CSV تُفتح في Excel (سيناريو الصيغ). الدليل: الكود. الشدة Low. الحل: تسبيق `'` أو حصر التصدير في أرقام. الجهد XS.

**OWNER-29** `Low` `Verified` — `owner_operating.py:310` يُعلن `Employee` والـ dependency تُرجع `User` (`deps.py:11-18`)؛ و`deps.py:36-37` تسمّي البوابة owner/manager وهي تشمل accountant. الحل: تصحيح النوع وإعادة تسمية. الجهد XS.

**OWNER-30** `Low` `Verified` — `owner_alerts.py:359` يفرض صفحة التنبيهات، و`NeedsAttention` أول عنصر في `/owner` (`useNeedsAttention.ts:52`). الحل: إخفاء البطاقة عند 403 أو فصل صلاحية القراءة الملخصة. الجهد S.

**OWNER-31** `Low` `Verified` — لا `rate_limit` على `owner.py:31` أو `owner_operating.py:303`. الحل: حد خفيف أو الاعتماد على الكاش والـ backfill خارج GET. الجهد S.

**OWNER-32** `Low` `Likely` — JWT في localStorage (`services/api.ts:81-89`). خارج نطاق الصفحة لكنه يؤثر على جلسة المالك. الحل: cookie httpOnly مدعوم في axios interceptor أو تقليل عمر التوكن. الجهد M.

---

## 16. Implementation Impact

| المجال | الملفات | الجداول/العقود | التغيير | المخاطر |
|---|---|---|---|---|
| Frontend page | `pages/owner/ReportsDashboard.tsx`، `features/reports-dashboard/hooks/useReportsDashboard.ts`, `useOperatingSummary.ts`, `useNeedsAttention.ts`، `components/RankingTable.tsx`, `RevenueChart.tsx`, `RevenueSparkline.tsx`, `SmartInsights.tsx`, `NeedsAttention.tsx` | لا شيء | حالة stale، skeleton، drill-down، a11y، i18n، التصدير | سلوك متغير في الصفحة الرئيسية للمالك |
| Backend endpoints | `owner.py`, `owner_operating.py` | `GET /owner/dashboard-stats`, `GET /owner/operating-summary` | فصل `scope_kind` عن `period` (توافقي)، `ensure_page_access`، إرجاع None، إزالة ETag غير المستخدم أو تفعيله | تغيير 403 لمن لديه صلاحية مسحوبة (مقصود) |
| Backend service | `services/owner_dashboard.py`, `daily_rollup.py` | `invoices`, `invoice_items`, `invoice_payments`, `expenses`, `appointments`, `employees`, `employee_working_hours`, `business_settings`, `customers`, `daily_rollups` | توطين الحقول، إشغال بلا ملغاة، rollup refresh عند الكتابة أو نافذة حية | كلفة كتابة إضافية إن اخترنا refresh |
| i18n | `i18n/locales/ar/owner.json`, `en/owner.json` | مفاتيح جديدة فقط | تسميات النوافذ والأخطاء | لا حذف مفاتيح |
| Tests | `frontend/src/test/*` + `backend/tests/test_owner_*.py` | لا شيء | اختبارات صفحة وعقد وصلاحية | لا شيء على الإنتاج |

**التقدير النسبي الكلي:** S–M (إصلاحات Must الأساسية 3–6 أيام عمل مبدئيًا؛ التصميم A + الميزات الاختيارية M).

**لا حاجة لترحيل قاعدة بيانات** للإصلاحات المقترحة ما لم يُعتمد مسار rollup refresh (منطق، لا مخطط).

---

## 17. Tests & Rollback

### اختبارات القبول (Acceptance)

1. من `/owner` النقر على موظف في جدول الأعلى إيرادًا → يظهر نطاق الموظف ببيانات 200 (لا شريط خطأ).
2. تغيير الفترة: تظهر شارة/تعتيم، التصدير معطّل، وبعد الاستجابة تتغير القيم والتسمية معًا.
3. قطع `/owner/operating-summary`: كل لوحة تعرض خطأها مع retry؛ ولا تُعرض "لا توجد بيانات".
4. أثناء التحميل الأولي: skeletons فقط، بلا رسائل فشل.
5. اللغة `en`: أسماء الأيام والأشهر بالإنجليزية.
6. عرض 360px: زر التصدير له اسم وصولي.
7. مستخدم `permissions={"/owner": false}`: 403 من النقطتين.
8. فاتورة قبل 3 أيام ثم إلغاؤها: sparkline وKPI متفقان.
9. 10 مواعيد ملغاة: الإشغال لا يرتفع بسببها.
10. وردية مغلقة بلا نقد فعلي: "—" لا 0.
11. تبديل اللغة: كل تسميات KPI والترتيب تتحدث.
12. منع `/owner/alerts` لمستخدم يفتح `/owner`: الصفحة لا تنكسر.

### اختبارات الانحدار

- **Backend:** `test_owner_operating_summary.py`, `test_owner_cockpit_hardening.py`, `test_owner_alerts.py`, `test_dashboard_phase0_contracts.py`, `test_dashboard_phase1_contracts.py`, `test_dashboard_phase3.py`, `test_dashboard_occupancy.py`, `test_dashboard.py`.
- **Frontend:** `cockpitPanels.test.tsx`, `needsAttention.test.tsx`, `dashboardNoFakeNumbers.test.tsx`, `occupancyIsNotFabricated.test.ts`, `quickActionsFromRegistry.test.tsx`, `route-registry.test.ts`.
- **A11y:** إضافة Playwright/axe لـ `/owner` (غير موجودة حاليًا؛ الحالي يغطي `/owner/financial` و`/owner/payroll` فقط).
- **يدوي:** فتح CSV في Excel مع واجهة عربية وإنجليزية.

### خطة التراجع (Rollback)

1. لا ترحيلات → التراجع = إعادة الملفات من `git`.
2. الواجهة: عزل التغييرات في PR واحدة؛ عند الحاجة علم ميزة `owner_cockpit_v2` (اختياري) للرجوع للحالة الحالية دون نشر.
3. الخادم: الإبقاء على `period` كمعامل مقبول وإضافة `employee_id` لا حذفه → العملاء القدامى يعملون. أي تغيير 304/ETag لا يُطبَّق ما لم يُختبر مع axios.
4. i18n إضافي فقط → لا كسور عند الرجوع.
5. rollup: إن اعتمدنا refresh عند الكتابة، أوقف الاستدعاء (لا مخطط متغير) وارجع لحساب live للنافذة.
6. معايير إعادة النشر: نجاح اختبارات الانحدار + عدم وجود 5xx في سجلات `/owner/*` لمدة 24 ساعة.

---

## 18. Approval Required

القرارات التالية مطلوبة من المستخدم قبل أي تنفيذ (لا تنفيذ في هذه المرحلة):

1. **اعتماد مستوى إعادة التصميم:** المستوى 2 (UX Redesign) واتجاه **A** مع عناصر B المختارة.
2. **حسم صلاحية `/owner`:** هل MANAGER/ACCOUNTANT مسموح لهم بالصفحة أم بالـ API فقط (الوضع الحالي: الواجهة OWNER/ADMIN، الخادم يشمل الجميع)؟
3. **تطبيق `ensure_page_access` على نقطتي اللوحة** (سلوك 403 جديد لمن صلاحيته مسحوبة).
4. **دلالة "المواعيد" و"الإشغال":** هل تُحتسب الملغاة/الغائبة؟
5. **إستراتيجية rollup:** إعادة الحساب عند كتابة المال (كلفة) مقابل حساب حي لنافذة 14 يومًا مقابل قبول التناقض الحالي.
6. **نافذة المخطط:** يتبع الفترة المختارة أم يبقى "آخر 7 أيام" مع وسم صريح؟
7. **إضافة إجراء إغلاق الوردية** من شريط الحالة (يستدعي POS shifts API).
8. **عرض التحصيل** (`unconfirmedRevenue`/`collectionEfficiency`) على الصفحة.
9. **الموافقة على قائمة الاختبارات وخطة التراجع** قبل فتح PR.

---

### ملاحظات منهجية

- كل ادعاء جوهري هنا مرفق بـ `file:line` من الكود الحالي؛ ما لم يُفحص فعليًا (تباين، أداء مقاس، Postgres concurrency) وُسم `N/A` أو `Needs Testing` ولم يُقدَّم كحقيقة.
- لم يُفتح أي `.env` ولم يُطبع أي سر.
- لم يُعدَّل أي ملف غير هذا التقرير.

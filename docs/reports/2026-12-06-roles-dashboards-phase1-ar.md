# تنفيذ Phase 1 — أساس البيانات الموحّد للوحات الأدوار الخمس

**التاريخ:** 6 ديسمبر 2026 · **يتبع:** `2026-12-06-roles-dashboards-phase0-ar.md`
**النطاق:** `/owner` + `/manager` + `/cashier` + `/barber` + `/accountant` — طبقة البيانات والعقود فقط، بلا تغيير شكلي.

---

## 1) عقود Pydantic للداشبورد
أُضيفت مخططات في `backend/app/schemas/dashboard.py` وطُبّقت بـ`response_model` على:
- `GET /dashboard/manager-summary` (`ManagerSummaryRead` — الحقول اليومية + المفاتيح القديمة)
- `GET /dashboard/cashier-summary` (`CashierSummaryRead`)
- `GET /dashboard/owner-summary` (`OwnerSummaryRead`)
- `GET /owner/dashboard-stats` (`OwnerDashboardStatsRead` بأنواع و`null`ات صريحة وافتراضات «مفقود = صفر، غير قابل للحساب = null»)
- `GET /owner/operating-summary` (`OperatingSummaryRead` بكل الأقسام القابلة للـ`null`)
- `GET /barber/stats` (`BarberStatsRead` شامل الحضور)

أي انحراف مستقبلي بين شكل الرد وما ترسمه الصفحات أصبح الآن خطأ تحقق (500 ظاهر في الاختبارات) لا أصفارًا صامتة.

## 2) كاش قصير الأجل + ETag
- المسارات الستة أعلاه تمر عبر `report_cache` الموجودة (TTL ‏10–30 ثانية؛ مفاتيح تشمل اليوم/المستخدم/الفترة/نسخة الإعدادات حيث يلزم).
- أُضيفت جداول `appointments` و`discount_approval_requests` و`invoice_adjustment_requests` و`employee_presence_logs` و`employees` و`products` لقائمة الجداول التي يُبطل أي كتابة فيها الكاش عند الـcommit — فلا يبقى رقم وردية/حضور/موافقة قديمًا خلف كاش دافئ.
- كل رد يحمل `ETag` من `report_cache.etag_for`. **لا يُرجَع 304 عمدًا**: طبقة axios الحالية تعامل 304 كفشل، والكاش الحقيقي للعميل هو React Query — فالـETag للعملاء المُعيدين للتحقق مستقبلًا (§قرار موثّق في `dashboard.py._cached`).

## 3) `daily_rollup` في ملخص التشغيل
- `_daily_series` في `/owner/operating-summary` يقرأ الأيام المغلقة من `list_daily_rollups` (التي تُرجّع الصفوف المخزّنة وتُكمل الناقص مرة واحدة) ويحسب **اليوم فقط حيًا**. نفس تعريف الإيراد (غير مسودة/غير ملغاة، يوم الصالون) فالسلسلة مطابقة للحساب الحي.
- أي فشل في مسار الـrollup يرجع فورًا للمسح الحي الكامل (مع تسجيل الاستثناء) — الكاش التجميعي تحسين لا شرط صحة.

## 4) الفرونت — React Query في الخمس
- مفاتيح موحدة في `lib/dashboardQueryKeys.ts` كلها بادئة `["dashboard", ...]` ليركب عليها إبطال السوكت الموجود (`invoice_created` إلخ في `keysForSocketEvent`)، مع `LIVE_STALE_MS`/`OWNER_STALE_MS` متناسقة مع فواصل التحديث:
  - `/owner`: `useReportsDashboard` + `useOperatingSummary` بهوكات `useQuery` (`keepPreviousData` لتبديل الفترة بلا وميض)، وأُزيل الـinterval اليدوي من الصفحة (كان يجمّد الفترة الأولى).
  - `/cashier`: استعلامان (`cashier-summary` + `today-invoices` كل 30 ث) وإبطال موجّه عند أحداث WebSocket بدل `loadData` يدوي + interval.
  - `/barber`: استعلام واحد مدمج بنفس التحويلات والحمايات (أخطاء ثانوية معزولة، كفاءة أسبوع من `earnings-summary`، حارس الـstatus-change in-flight)، تحديث حي عبر إبطال مفتاحه عند حدث الحلاق نفسه.
  - `/manager`: استعلاما الملخص وقائمة الفريق؛ الخطأ/إعادة المحاولة كما في Phase 0.
  - `/accountant`: نفس مفتاح `owner-stats` مع لوحة المالك (كاش مشترك) + **منتقي فترة** (اليوم/7 أيام/الشهر/السنة) مربوط بـ`?period=` في الـURL، وتسميات KPI محايدة للفترة («إيرادات الفترة»).
- حُدّثت اختبارات الهوكات (`cockpitPanels`, `dashboardNoFakeNumbers`) لتغلّف الاستعلام بـ`QueryClientProvider` — البنية التي يعمل بها التطبيق فعليًا.

## 5) التحقق
- باك إند: ملف جديد `tests/test_dashboard_phase1_contracts.py` (ETag وثبات الجسم عند الكاش، مفاتيح عقد المالك، backfill الـrollup ليوم أمس + حي لليوم) + حزم `test_dashboard*` و`test_owner_operating_summary` و`test_barber_dashboard` و`test_daily_summary`: **105/105 ناجحة**.
- فرونت: `tsc --noEmit` ناجح؛ اختبارات داشبورد مستهدفة (fake-numbers/cockpit/i18n/queryKeys/routes/errors/occupancy) ناجحة؛ ESLint نظيف على الملفات المعدّلة.

## 6) لم يُنفّذ بعد
- **Phase 2:** توحيد الشكل Cockpit/Shade Card عبر الخمس (`DashboardKit`)، mobile-first كامل للحلاق، وi18n كامل لصفحات الكاشير/الحلاق/المحاسب.
- **Phase 3:** لوحة «يحتاج إجراء» للمدير، أهداف من ساعات العمل الحقيقية، drill-downs وSaved Views وتصدير لقطة.
- فهارس إضافية لمسارات اللوحات: تُركت عمدًا لهجرة Alembic منفصلة لأن رأس الهجرات يتحرك في جلسات متوازية حاليًا — تُضاف دفعة واحدة عند استقرار الشجرة.

# تنفيذ Phase‑2 — توحيد الواجهة (2026‑12‑05)

استكمال لـ `2026-12-05-phase0-implementation-ar.md` و`phase1`. وضع
Operate/Audit (impeccable): الدقة والثبات فوق التعبير، والحفاظ على هوية
Royal OS الحالية (refinement لا redesign).

## مكوّنان مشتركان جديدان

- **`MetricCard`** (`frontend/src/components/shared/MetricCard.tsx`): بلاطة
  KPI موحدة لكل الصفحات — سطح هادئ واحد، التلوين على أيقونة الـ chip فقط،
  قاعدة دلالية صارمة من أقدم البلاطات: قيمة `null` = شرطة (لا صفر وهمي)،
  الأرقام في run منفصل `dir="ltr"`، تعريف القياس لقارئات الشاشة، sparkline
  زخرفي `aria-hidden`، وحالة loading بهيكل مطابق.
- **`ReportShell`** (`frontend/src/components/shared/ReportShell.tsx`):
  إطار صفحات التقارير — هيدر هادئ (أيقونة + عنوان + وصف + badge + أفعال
  لا تُطبع)، شريط أدوات sticky اختياري للفترات/العروض، وإخفاء الهيدر عند
  الطباعة اختياريًا (`printHideHeader`) للصفحات ذات عنوان طباعة خاص.
  مبني على `PageShell` الحالي فإيقاع المساحات موحّد مع باقي التطبيق.

## التوحيد المطبق (نفس الـ APIs، بلا كسر في الـ call sites)
- Daily Summary: `KpiTile` صار wrapper حول `MetricCard`.
- Employee Reports: البلاطة المحلية تفوّض لـ `MetricCard` (نفس التوقيع).
- Payroll Archive: `KpiCard` يفوّض لـ `MetricCard`، والهيدر الـ
  "command header" بالتدرجات استُبدل بـ `ReportShell` (Badge العدّاد +
  أزرّ Excel/Print/Back كما هي) مع إخفاء الهيدر عند الطباعة كما كان.
- Operational Reports: `OpKpiCell` تُبنى الآن على `MetricCard` مع بقاء
  قواعدها (تنسيق مالي/نسبة، دلتا معكوسة للمصروفات، تعريف قابل للتوسيع).
- Financial Rules: إحصائيات الـ Overview على `MetricCard`، والصفحة على
  `ReportShell` في الوضع الكامل (الوضع المضمّن في الإعدادات `hideChrome`
  كما هو بلا تغيير).
- Payroll الرئيسية وأرشيفها الجدولي: بقية الهيكل كما هو (جدول الأرشيف
  كان أصلًا داخل `TableCard` الموحّد).

## إصلاح جانبي اكتُشف بالفحص الحي
`GET /activity-logs` كان يرجع 500 على قاعدة التطوير: صفان تاريخيان فيهما
`entity_id` نصي (`"2026-10"`) من كاتب قديم كسر تحقق الاستجابة للصفحة كلها.
الإصلاح: توسيع `ActivityLogRead.entity_id` لقبول النصي تاريخيًا، وMigration
`p2a3b4c5d6e7` تصفّر القيم غير الرقمية على SQLite، واختبار يثبت أن القائمة
لا تنكسر. (السيرفر الحي يحتاج restart + `alembic upgrade head` ليلتقط
التعديل والـ migrations المتراكمة من Phase‑0/1/2.)

## التحقق
- اختبارات مكوّنات جديدة (`reportPrimitives.test.tsx`): دلالات MetricCard
  (شرطة للغير محسوب، تعريف، sparkline، loading) وReportShell (طباعة).
- 58 اختبار فرونت أخضر في المجموعة المتأثرة، ESLint/tsc نظيفان على الملفات
  المعدّلة، و`vite build` ناجح (أخطاء `tsc` الكلية الثلاثة السابقة خارج
  النطاق كما هي).
- فحص بصري حي فعلي (Playwright على السيرفر الشغال): أرشيف الرواتب
  (ديسكتوب + موبايل 390px)، القواعد المالية، التقارير التشغيلية — بلا
  أخطاء كونسول جديدة، والتخطيط المتجاوب سليم.

## ما تبقّى
- تبنّي `ReportShell` في Daily Summary (شريطها الـ sticky مخصص وغني) وفي
  Payroll (هيدرها الأوامري غني بزرّي التفريغ/الدفع) — قرار بصري يُتخذ
  عند الحاجة لا تسوية آلية.
- Rollup tables (Phase‑1.5 اختيارية) وwrite‑through إبطال للكاش.

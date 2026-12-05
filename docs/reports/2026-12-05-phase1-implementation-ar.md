# تنفيذ Phase‑1 — أداء التقارير (2026‑12‑05)

استكمال لـ `2026-12-05-phase0-implementation-ar.md`. ملحوظة: الـ endpoint
التشغيلي المحسوب على السيرفر وواجهته كانا موجودين أصلًا في الـ working tree
غير المُسلَّم؛ هذه الجولة أكملت ما تبقّى من بنود Phase‑1.

## ما تم

### Cache للتقارير (`app/services/report_cache.py`)
- Cache اختياري بذاكرة العملية مع TTL وحد أقصى 512 مفتاحًا وإخلاء تلقائي.
- مطبق على: `GET /reports/operational` (45ث)، `/reports/operational/ledger`
  (45ث)، `/reports/financial-summary` (60ث)، نتائج تجميع
  `/reports/employee-performance` (60ث، البحث/الترقيم يبقى لكل طلب)،
  وملخص اليوم للأيام الماضية فقط (120ث — اليوم الحي لا يُكاش).
- مفتاح الـ operational والمالي يتضمن **نسخة الإعدادات**، فتغيير الـ Target
  أو العملة يبطل فورًا. مع ETag ودعم `If‑None‑Match` → 304 على
  operational/ledger/financial‑summary.

### Employee Performance بـ SQL مجمّع
- استبدال تحميل كل فواتير الفترة وبنودها في Python بثلاثة استعلامات
  مجمّعة: مبيعات موزعة بنسب البنود (نفس قاعدة المحاسبية والرواتب)، عمولة
  الـ snapshot، عدد خدمات/فواتير، وأعلى خدمة — والفواتير بلا بنود تُنسب
  للحلاق كما كانت.
- النتائج تُكاش كصفوف خام بمدى التاريخ، فطلبات صفحات الـ Roster اللاحقة
  لا تعيد الحساب.

### الملخص اليومي
- `shift_window_totals_batch`: استعلامات مجمّعة واحدة (فواتير + بنود
  مجمّعة لكل فاتورة + مصروفات) تحل محل 3 استعلامات لكل وردية مفتوحة أو
  عابرة لمنتصف الليل. نفس قاعدة النسبة والـ fallback (`shift_id` ثم
  creator+window) ونفس أرقام الدالة الأصلية — مثبتة باختبار تكافؤ مباشر.
- أرشيف الـ 90 يومًا يستفيد تلقائيًا (Batch لكل يوم + كاش الأيام الماضية).

### فهارس (Migration `p1a2b3c4d5e6` + parity في الموديلات)
- `invoices(is_draft, is_closed, created_at)` ونسختها لكل حلاق.
- `expenses(status, business_date)`،
  `cash_transactions(is_voided, transaction_date)`،
  `payroll_records(period_year, period_month, status)`،
  `salary_advances(is_deducted, advance_date)`،
  `report_schedules(is_active, next_run_at)`.

## التحقق
- 121 اختبارًا أخضر في المجموعة المتأثرة (Phase1 جديدة + أداء موظفين +
  تشغيلي + تقارير + مالي + يومي + POS + رواتب Phase0 + قواعد مالية).
- اختبار تكافؤ Batch مقابل الدالة الأصلية ببيانات فيها ربط وردية وfallback
  ومسودة مستبعدة.
- Migration الفهارس مختبرة معزولة upgrade/downgrade؛ الـ head وحيد
  (`p1a2b3c4d5e6` بعد `a9b8c7d6e5f4`).

## ما تبقّى
- جداول Rollup مجمّعة يومية/شهرية (Phase‑1.5) — الفهارس والـ Cache تعطي
  نفس أثر الأداء العملي لنطاق بيانات صالون واحد.
- توحيد الواجهة (Phase‑2): ReportShell/DataTablePro/MetricCard.
- إبطال الـ Cache عند الكتابة (write‑through) إن احتاجت صفحة تفاعلية
  أكثر حداثة من TTL الدقيقة.

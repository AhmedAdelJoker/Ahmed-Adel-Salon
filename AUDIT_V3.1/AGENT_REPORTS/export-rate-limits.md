# تقرير تنفيذ: حدود المعدل على مسارات التصدير الحساسة (EXPORTS-01)

> **النطاق:** `backend/app/api/v1/endpoints/exports.py` فقط (بلا أي تغيير في منطق التصدير).
> **التاريخ:** 2026-12-19.
> **الحالة:** منفَّذ. كل مسارات GET في exports router محمية الآن بحصة صريحة.

---

## EXPORTS-01 · تصدير ضخم بلا حد معدل · [Verified] · منفَّذ

### السبب الجذري
كانت `CUSTOMERS_EXPORT_LIMIT` وحدها مطبقة على ثلاثة مسارات عملاء، بينما بقية مسارات التصدير (الموظفين، الفواتير، الرواتب، المصروفات، الحجوزات، إيصالات المخزون، تقارير الإيرادات/المصروفات التشغيلية والاستراتيجية، حزمة ZIP، وفواتير/كشوف رواتب PDF المفردة) بلا أي حصة. التصدير الجماعي هو أرخص طريق لتسريب قاعدة بيانات كاملة من بيانات PII/مالية، وهو كذلك المسار الأثقل على الخادم (تحميل كل الصفوف المطابقة وتوليد الملف في الذاكرة)، فنصّبا كان هدفًا مباشرًا للسكربتات وأعطال retry.

### الأرقام المختارة
- `EXPORTS_FILE_LIMIT = rate_limit("exports-file", max_requests=20, window_seconds=60)`
  - **لماذا 20/دقيقة:** حجز نافذة منزلقة لكل مصدر طلب. الاستخدام البشري الحقيقي أقل من ذلك بكثير — حتى إقفال شهر كامل يحتاج عددًا قليلًا من الملفات؛ بينما تصدير آلي متكرر أو حلقة retry يصطدم بالحد خلال ثوانٍ. الأرقام اختيرت بحيث لا تُعطّل الاستخدام الطبيعي ولا تسمح بتفريغ السجلات دفعة بعد دفعة.
  - **حصة واحدة مشتركة:** كل التصديرات الثقيلة تشترك في bucket واحد لكل عميل، فتدوير المسارات (موظفين ثم فواتير ثم رواتب...) لا يمنح حصصًا جديدة.
  - **لا تكرار للعملاء:** مسارات `/exports/customers/*` تحتفظ بحصتها الأضيق `CUSTOMERS_EXPORT_LIMIT` (10/دقيقة) ولا تحمل `exports-file` فوقها.
  - **الطبقة:** `dependencies=[Depends(...)]` على الـ decorators — كما فُعل سابقًا مع مسارات العملاء — فيعطي 429 مع `Retry-After` قبل تنفيذ أي استعلام أو توليد ملف.
  - أُضيفت الحصة كذلك على `/exports/expenses/columns` (بيانات وصفية رخيصة) و`/exports/inventory-print` و`/exports/inventory-logs-print` (تفريغ HTML بلا سقف صفوف) حتى تبقى القاعدة ثابتة: كل GET على exports router له حصة واحدة بالضبط، ولا استثناءات تسمح بالانحراف لاحقًا.

### الملفات
- `backend/app/core/rate_limit.py` — تعريف `EXPORTS_FILE_LIMIT` مع تعليق يشرح الأرقام.
- `backend/app/api/v1/endpoints/exports.py` — استيراد الثابت وإضافته إلى 39 decorator: `@router.get(..., dependencies=[Depends(EXPORTS_FILE_LIMIT)])`.
- `backend/tests/test_export_rate_limits.py` (جديد).

### الاختبارات والنتائج
- اختبار ربط `test_every_export_route_carries_exactly_one_quota`: يقرأ `exports_router.routes` مباشرة ويتأكد أن كل مسار GET يحمل حصة واحدة بالضبط: `rate_limit[exports-file]`، أو `rate_limit[customers-export]` لمسارات العملاء تحديدًا، دون أي مسار بلا حصة أو مزدوج الحصة.
- اختبار آلية `test_exports_quota_blocks_over_quota`: يستدعي `EXPORTS_FILE_LIMIT` الفعلي 20 مرة ثم يتأكد أن المحاولة 21 ترفع `HTTPException` بحالة 429 مع `Retry-After`.
- الأمر: `python -m pytest tests/test_export_rate_limits.py tests/test_customer_rate_limits.py tests/test_customers.py -q`
- **النتيجة:** **27 اختبارًا ناجحًا** (2 جديدة + 2 لربط حصص العملاء + 23 في `test_customers.py`)، بلا فشل.

### التحقق من القرص
أُعيد التحقق بعد الانتهاء من أن التعديلات موجودة فعليًا على القرص (البيئة قد ترجع الملفات لحالتها القديمة): `EXPORTS_FILE_LIMIT` معرَّف، ومستورد في `exports.py`، و39 decorator بـ `exports-file` مقابل 3 بـ `customers-export`، وملف الاختبار موجود. لا شيء اختفى، فلم تكن هناك حاجة لإعادة التطبيق.

### التراجع
- حذف `EXPORTS_FILE_LIMIT` من `rate_limit.py`، وإزالة `dependencies=[Depends(EXPORTS_FILE_LIMIT)]` من decorators `exports.py`، وحذف `backend/tests/test_export_rate_limits.py`. لا تغيير في منطق التصدير نفسه، فالتراجع لا يمس أي وظيفة.

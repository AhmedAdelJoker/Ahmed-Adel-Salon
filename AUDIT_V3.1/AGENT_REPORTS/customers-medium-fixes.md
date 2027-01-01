# تقرير تنفيذ: إصلاحات Medium في نطاق العملاء (CUST-21 → CUST-25)

> **النطاق:** صفحة `/customers` ووحدات العملاء فقط.
> **التاريخ:** 2026-12-17 · **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/customers.md` §15.
> **الحالة:** CUST-21 وCUST-22 وCUST-24 وCUST-25 منفَّذة · CUST-23 لم تُنفَّذ (Needs Testing).

---

## CUST-21 · تغطية اختبارات أمامية غائبة لصفحة العملاء · [Verified] · منفَّذ

### السبب الجذري
لم يكن للصفحة الرئيسية `/customers` ولا لـ hook القائمة أي اختبار Vitest؛ الموجود يغطي مكونات ثانوية فقط (الدمج، تنبيه التكرار، الأرشيف، تبويب الفواتير)، فأي تغيير في البحث/الفلترة/الترقيم كان يمر بلا اكتشاف.

### الإصلاح
- ملف اختبار جديد `frontend/src/test/customersPage.test.tsx` (7 اختبارات) يرندر الصفحة الحقيقية داخل `MemoryRouter` مع mock لـ `api` و`AuthContext` و`SavedViewsMenu`، ويغطي:
  - تحميل القائمة + إحصاءات `/customers/stats` وقراءة الإجمالي من `X-Total-Count`.
  - تأجيل البحث (debounce) وإرسال `q` للخادم وإعادة الصفحة إلى الأولى.
  - ثبات شريحة الفلترة عند تغيير اللغة (CUST-24).
  - تطبيع شرائح العروض المحفوظة القديمة (CUST-24).
  - أسماء عناصر التولبار و`aria-pressed` لأزرار العرض (CUST-22).
  - أسماء checkbox التحديد باسم العميل (CUST-22).
  - ربط تسميات نموذج العميل بحقولها (CUST-22).

### الملفات
- `frontend/src/test/customersPage.test.tsx` (جديد)

### الاختبارات والنتائج
- `npm run test:run -- src/test/customersPage.test.tsx src/test/customerArchive.test.tsx src/test/mergeCustomersDialog.test.tsx src/test/duplicatesAlert.test.tsx src/test/customerInvoiceDetails.test.tsx`
- **النتيجة:** 5 ملفات، **18 اختبارًا ناجحًا** (منها 7 الجديدة).
- **ملاحظة:** اختبار axe عبر Playwright (`src/test/a11y/e2e/`) لم يُضف لأن نطاق هذه المهمة يمنع dev server/تثبيت حزم؛ غُطي جزء الوصولية على مستوى الوحدة بدلًا من ذلك.

### التراجع
- حذف `frontend/src/test/customersPage.test.tsx` (لا تغيير إنتاجي في هذا البند).

---

## CUST-22 · أسماء ووصول وتسميات مفقودة للعناصر التفاعلية · [Verified] · منفَّذ

### السبب الجذري
عناصر تفاعلية بُنيت بصريًا فقط: حقل البحث بلا اسم وصولي، أزرار تبديل العرض أيقونات بلا اسم/حالة معلنة، checkbox الصف/البطاقة باسم خاطئ («عرض الملف»/«السجل») بدل هدفها الحقيقي (التحديد)، وتسميات النموذج غير مرتبطة بحقولها بـ `htmlFor`/`id`.

### الإصلاح
- `CustomerToolbar.tsx`: `aria-label` لحقل البحث، `aria-label` + `aria-pressed` لأزرار البطاقات/الجدول، `aria-hidden` للأيقونات وSVG.
- `CustomerFormDialog.tsx`: `id` لكل حقل و`htmlFor` لكل تسمية (`customer-form-name`، `customer-form-phone`، `customer-form-second-phone`).
- `CustomerTable.tsx` / `CustomerCards.tsx`: اسم checkbox التحديد أصبح `تحديد {{name}}` بدل اسم زر العرض، مع `aria-hidden` للأيقونات الزخرفية.
- مفاتيح ترجمة جديدة متكافئة ar/en: `toolbar.searchLabel`، `table.selectRow`، `cards.select`.

### الملفات
- `frontend/src/features/customers/components/CustomerToolbar.tsx`
- `frontend/src/features/customers/components/CustomerFormDialog.tsx`
- `frontend/src/features/customers/components/CustomerTable.tsx`
- `frontend/src/features/customers/components/CustomerCards.tsx`
- `frontend/src/i18n/locales/ar/customers.json` · `frontend/src/i18n/locales/en/customers.json`

### الاختبارات والنتائج
- مغطاة في 3 اختبارات داخل `customersPage.test.tsx` (الوصولية + النموذج + التحديد) → ناجحة ضمن الـ 18.
- `npx eslint` على الملفات المعدلة: نظيف (0 أخطاء/0 تحذيرات).

### التراجع
- إزالة `aria-label`/`aria-pressed`/`aria-hidden`/`htmlFor`/`id` المضافة وحذف مفاتيح الترجمة الثلاثة من الملفين.

---

## CUST-23 · تباين/حجم خطوط 10-11px · Medium · [Needs Testing] · لم يُنفَّذ

### السبب
حالتها في السجل **Needs Testing** وليست Verified، والمطلوب هو قياس تباين فعلي (axe + قياس يدوي) قبل تغيير الـ tokens. لا يوجد في نطاق هذه المهمة تشغيل dev server أو أدوات القياس البصري.
### ما يلزم لاحقًا
قياس تباين شارات `text-slate-400` على `bg-slate-400/10` وأحجام `text-[10px]/[11px]`، ثم رفع الحد الأدنى إلى 12px أو تعيين tokens بتباين AA. لم يُمَس أي token في هذا التنفيذ.

---

## CUST-24 · النصوص العربية مفتاح حالة/URL/عرض محفوظ · [Verified] · منفَّذ

### السبب الجذري
التسمية المعروضة (`"الكل"`, `"VIP"`, `"منتظم"`, `"جديد"`) كانت هي الهوية المنطقية للحالة، ويُحفظ العرض المحفوظ والـ URL بها. أي تغيير ترجمة أو لغة يكسر الفلترة أو يُفسد معنى العرض المحفوظ.

### الإصلاح
- `constants.ts`: نوع صريح `CustomerSegment = "all" | "vip" | "regular" | "new"`، `CUSTOMER_FILTER_TABS` أصبحت قيم الـ enum، ودالة `normalizeCustomerSegment` تُطبّع القيم القديمة (تسميات عربية) والغريبة إلى الـ enum مع fallback آمن إلى `all`.
- `useCustomersList.ts`: الحالة `activeFilter` من الـ enum، وتُقرأ من `?segment=` عند التحميل (متوافق مع روابط/عروض قديمة بالعربية)، وهي نفس القيمة المرسلة للـ API والـ URL والتصدير، وحُذفت خرائط التحويل `SEGMENT_BY_FILTER`/`FILTER_BY_SEGMENT`.
- `CustomerToolbar.tsx`: التبويبات تعرض `t("filterTabs.<enum>")` وقت العرض فقط، وعداداتها مربوطة بالـ enum.
- `Customers.tsx`: `isFiltering` ومسح الفلاتر يعملان على `all`، وتطبيق العرض المحفوظ يمر عبر `normalizeCustomerSegment`.
- `index.ts`: تصدير النوع والدالة الجديدة.

### الملفات
- `frontend/src/features/customers/constants.ts`
- `frontend/src/features/customers/hooks/useCustomersList.ts`
- `frontend/src/features/customers/components/CustomerToolbar.tsx`
- `frontend/src/features/customers/index.ts`
- `frontend/src/pages/cashier/Customers.tsx`

### الاختبارات والنتائج
- اختبار «keeps the segment filter when the language changes»: بعد اختيار VIP يُرسل `segment=vip`، وبعد `changeLanguage("en")` يبقى التبويب `aria-pressed=true`.
- اختبار التطبيع: `VIP → vip`، `منتظم → regular`، `جديد → new`، `الكل → all`، قيمة مجهولة/`null → all`.
- ناجحان ضمن الـ 18 اختبارًا.
- تحقق تكافؤ مفاتيح ar/en في `customers.json` يدويًا: متطابق (بدون مفاتيح ناقصة في أي لغة).

### التراجع
- إعادة الحالة النصية العربية (`"الكل"` …) في `useCustomersList.ts`/`Customers.tsx` واستعادة `CUSTOMER_FILTER_TABS` النصية وخرائط التحويل.

---

## CUST-25 · احتفاظ دائم بـ PII ونسخها في السجلات · [Verified] · منفَّذ جزئيًا (تقليل نسخ PII في السجلات)

### السبب الجذري
سجلات النشاط والتدقيق تُخزّن نسخًا من الاسم/الهاتف رغم أن `entity_id` يكفي للرجوع، و`activity_logs` تعيش أطول من صف العميل نفسه — فتُبطل أثر الحذف النهائي. مسارا الأرشيف (`customers_archive.py`) كانا قد نُقّحا سابقًا في شجرة العمل، بينما مسار الأرشفة الفردية وإعادة التنشيط والدمج ما زالت تكتب الاسم/الهاتف.

### الإصلاح
- `customers.py` — سجل إعادة التنشيط: حُذف الاسم والهاتف → `إعادة تنشيط العميل (عميل #<id>)`.
- `customers.py` — سجل الأرشفة الفردية: حُذف الاسم والهاتف، وبقي المعرّف وسبب الأرشفة → `حذف ناعم للعميل (عميل #<id>) - السبب: <reason>`.
- `customers_merge.py` — سجل الدمج أصبح بالمعرّفات فقط وحُذفت المتغيرات `source_name`/`target_name` غير المستخدمة.
- تحقّق: `customers_archive.py` و`customers_bulk.py` لا يحتويان PII في أوصاف السجلات (مؤكد بالفحص).

### الملفات
- `backend/app/api/v1/endpoints/customers.py`
- `backend/app/api/v1/endpoints/customers_merge.py`
- `backend/tests/test_customer_archive_security.py` (3 اختبارات جديدة: `test_single_archive_log_contains_no_pii`، `test_reactivation_log_contains_no_pii`، `test_merge_log_contains_no_pii`)

### الاختبارات والنتائج
- `backend\.venv\Scripts\python.exe -m pytest tests/test_customer_archive_security.py tests/test_customer_bulk_aliases.py tests/test_customer_detail_filters.py tests/test_customer_merge_fields.py tests/test_customer_rate_limits.py tests/test_customer_restore_conflicts.py tests/test_customer_write.py tests/test_customers.py -q`
- **النتيجة:** **62 passed** (8 ملفات، منها 10 في `test_customer_archive_security.py` بعد إضافة 3).
- الاختبارات تثبت غياب الاسم/الهاتف من كل صفوف `ActivityLog` بعد الأرشفة وإعادة التنشيط والدمج، وبقاء المعرّف في سجل الأرشفة.

### ما تبقّى (خارج نطاق الملفات المسموح)
- **سياسة الاحتفاظ والتجهيل وpurge الوظيفي وأداة DSAR** تتطلب قرار المالك وتعديلات على `models/customer.py`/جداول تاريخية ومهمة مجدولة — وهذه ملفات خارج النطاق المسموح، والتقرير نفسه يقدّرها **L / قرار المالك**. لم تُنفَّذ.
- ملاحظة متبقية: `archive_reason` نص حر يكتبه المستخدم وقد يحتوي PII بنفسه؛ لا يمكن تطهيره دون تغيير العقد.

### التراجع
- إعادة أوصاف `ActivityLog` القديمة في `customers.py`/`customers_merge.py` وحذف الاختبارات الثلاثة الجديدة.

---

## التحقق العام

### الاختبارات
```
backend: 62 passed (tests/test_customer*.py + tests/test_customers.py)
frontend: 5 test files, 18 tests passed (customer*.test.tsx)
tsc --noEmit: لا أخطاء في ملفات العملاء (يوجد خطأ سابق غير متعلق في ReportsDashboard.tsx)
eslint على الملفات المعدلة: نظيف
```
لم تُشغَّل السويتة الكاملة، ولا dev server، ولا migration، ولم تُثبَّت حزم، ولم يُستخدم git.

### التحقق من التعديلات على القرص
بعد الانتهاء فُحصت 13 علامة إصلاح في الملفات المعدلة (وجود `normalizeCustomerSegment`، `toolbar.searchLabel`، `htmlFor`، `table.selectRow`، `cards.select`، أوصاف السجلات الجديدة، والاختبارات الثلاثة) وكلها موجودة على القرص. لم تُلاحظ أي إعادة للملفات لحالتها القديمة بعد الفحص.

### التراجع الكلي
كل التغييرات برمجية فقط، بلا migration وبلا تغيير في قاعدة البيانات:
1. حذف `frontend/src/test/customersPage.test.tsx`.
2. `git checkout` للملفات الأمامية المعدلة (مع الانتباه إلى أن شجرة العمل تحمل تغييرات سابقة قبل هذا التنفيذ يجب عدم فقدها).
3. إعادة أوصاف السجلات في `customers.py`/`customers_merge.py` وحذف الاختبارات الثلاثة.

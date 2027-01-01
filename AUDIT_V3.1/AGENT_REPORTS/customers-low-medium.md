# تقرير تنفيذ: بنود Low/Medium المتبقية في صفحة العملاء (CUST)

> **النطاق:** صفحة `/customers` و`/customers/:id` و`/owner/customers/archive` — الواجهة والـ API.
> **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/customers.md` §15 (السياق الكامل لكل بند فيه).
> **التاريخ:** 2026-12-20 · **المنفّذ:** SubQ Savant 1.4 (OpenCode)
> **القواعد المتبعة:** لا migrations، لا git، لا تثبيت حزم، لا dev servers. كل نص جديد بمفاتيح ar/en. سياسة الصلاحيات: قرار CUST-02 المعتمد (Owner/Admin/Manager للأرشفة الفردية والجماعية، والسبب إجباري للجماعية) وسياسة DSAR في `docs/security/PII_RETENTION.md`.

---

## 1. الحصيلة

| المعرّف | البند | الشدة | الحالة |
|---|---|---|---|
| CUST-08 | الـ URL مكتوب فقط (Back/Forward وDeep links) | Medium | **fixed** |
| CUST-13 | الفئات المخصصة تُعرض كبرونزي | Medium | **fixed** |
| CUST-14 | الأرشيف قابل للقراءة والتعديل عبر `GET/PUT /customers/{id}` | Medium | **fixed** |
| CUST-15 | تدقيق ناقص للكتابة على PII وخارج المعاملة | Medium | **fixed** |
| CUST-16 | تحقق هاتف/بريد/ملاحظات غير متطابق بين الواجهة والخادم | Medium | **fixed** |
| CUST-17 | فحص أدوار بنصوص خام بدل `normalizeRole` | Medium | **fixed** |
| CUST-18 | تحديد عبر الصفحات بلا نطاق صريح أو زر مسح | Medium | **fixed** |
| CUST-19 | دمج المجموعة سلسلة commits مستقلة (Partial merge) | Medium | **fixed** |
| CUST-20 | اختيارات الحقول الافتراضية في الدمج تمنع تعبئة الفارغ | Medium | **fixed** |
| CUST-26 | مسح نقاط الولاء داخل GET بلا قفل (Race) | Medium | **fixed** — مع `deferred-recommendation` لإخراج المسح من GET |
| CUST-27 | تغذية تحميل غير متسقة | Low | **fixed** |
| CUST-28 | إحصاءات قديمة بعد أرشفة فردية | Low | **fixed** |
| CUST-29 | اقتطاع مجموعات التكرار غير معروض في حوار الدمج | Low | **fixed** |
| CUST-30 | أرشفة جماعية بلا سبب وبنجاح «0 عميل» | Low | **fixed** (السبب كان مُصلحًا سابقًا؛ أُصلحت رسالة النجاح الكاذبة) |
| CUST-32 | عميل Walk-in النظامي داخل CRM | Low | **fixed** (التحقق من القرص) — مع `deferred-migration` للاستثناء من CRM |
| CUST-33 | طفرة على paginator داخل useMemo | Low | **fixed** |
| CUST-31 | واجهة غير موصولة: أقسام التفاصيل، تصدير CSV، والاختصارات | Low (توصية) | **deferred-recommendation** — نُفّذ CSV + الاختصارات؛ أقسام 360° متبقية |
| CUST-10 | مسح التكرارات الكامل في كل تحميل | Medium | **needs-data** |
| CUST-11 | البحث `%q%` بلا Trigram/FTS | Medium | **needs-data** |
| CUST-12 | «VIP» له معنيان: زيارات أم فئة ولاء | Medium | **needs-data** |

---

## 2. التفاصيل لكل بند

### CUST-08 · الـ URL مكتوب فقط · fixed
- **السبب الجذري:** الحالة تُهيأ من `searchParams` مرة واحدة، ثم يُشتق الـ URL من الحالة فقط، فأي تغيير خارجي (رجوع/تقدّم/رابط عميق) يُعاد كتابته فوقه.
- **الإصلاح:** دمج القراءة والكتابة في effect واحد في `useCustomersList.ts`:
  - إن اختلف الـ URL عن آخر URL كتبناه (`lastWrittenUrl`) تُطبَّق قيمه على الحالة (`q/page/segment/sort/view`) ولا يُعاد كتابته.
  - عند تغيّر الحالة يُسلسل الـ URL انطلاقًا من الـ `searchParams` الحالي، فالمعلمات غير المعروفة تبقى.
  - debounce البحث لا يبدأ مؤقتًا إذا كان `searchTerm === debouncedSearch`، فلا يعيد `?page=3` إلى 1 بعد 450ms.
- **الاختبارات:** `customersLowMedium.test.tsx` — «restores a deep link and preserves unknown params» و«applies back navigation to the list state».

### CUST-13 · الفئات المخصصة تُعرض كبرونزي · fixed
- **السبب الجذري:** `normalizeTier` يعرف ثلاث فئات فقط ويعيد bronze لكل ما سواها.
- **الإصلاح:** `matchTier` مشتركة؛ `getTierInfo` تعيد للفئة المخصصة شارة محايدة (`bg-sunken`/`text-content-secondary`/أيقونة Star) و`label` = الاسم المخزّن نفسه بدل `tier.bronze`. `normalizeTier` تحتفظ بعقدها القديم (bronze كافتراضي) للتوافق.
- **الملفات:** `utils/customer.ts`، `CustomerDetailsDialog.tsx` (توقف استخدام `normalizeTier` للعرض).
- **الاختبار:** `customerTier.test.ts` — «shows an owner-defined tier by its own name instead of bronze».

### CUST-14 · الأرشيف عبر GET/PUT · fixed
- **الإصلاح:** `GET /customers/{id}` يفلتر `is_deleted == False` (404 للمؤرشف)، و`PUT` يعيد 409 «لا يمكن تعديل عميل مؤرشف — استعده من الأرشيف أولًا». مسار الأرشيف العام (`/customers/archive`, restore, permanent) لم يتغير.
- **الدليل:** `backend/app/api/v1/endpoints/customers.py:211` (فلتر التفاصيل) و`:398-402` (حارس التعديل).
- **الاختبار:** `test_customer_low_medium.py::test_archived_customer_detail_is_404_and_update_is_409` و`test_active_customer_detail_still_works`.
- **ملاحظة:** يتوافق مع سياسة DSAR — صف «الشاهد» يبقى قابلًا للوصول عبر مسارات DSAR والأرشيف الخاصة، لا عبر المسار العام.

### CUST-15 · تدقيق ناقص وخارج المعاملة · fixed
- **الإصلاح:**
  - الإنشاء/التعديل/إعادة التنشيط تكتب `audit_log_atomic` داخل نفس المعاملة، بوصف **أسماء الحقول المتغيّرة فقط** بلا أي قيمة PII (`customers.py:343,370,439`).
  - الأرشفة الفردية والجماعية والدمج (فردي ومجموعة) والحذف النهائي: نُقل التدقيق إلى `audit_log_atomic` قبل الـ commit، ففشل كتابة التدقيق يتراجع مع العملية (`customers.py:511`، `customers_bulk.py:134,356`، `customers_archive.py:196`، `customers_merge.py:241,334`).
  - مسار تصدير DSAR يبقى على `audit_log` لأنه قراءة بلا معاملة أساسية (وسياسة DSAR تفرض الذرّية على المحو فقط).
- **الاختبار:** `test_create_and_update_are_audited_without_pii_values` (يتحقق من وجود أسماء الحقول وغياب القيم).

### CUST-16 · تحقق غير متطابق · fixed
- **الخادم (`schemas/customer.py`):** `PHONE_PATTERN` مشترك (`^\+?[0-9\s\-()]{5,30}$`)، فحص 5–15 رقمًا، `EmailStr` للبريد، `max_length=1000` للملاحظات، وتحويل `""` إلى `None` للحقول الاختيارية.
- **الواجهة (`utils/customer.ts`):** `sanitizePhoneInput` و`isValidPhone` (نفس القاعدة)، ونموذج العميل لم يعد يقطع الهاتف إلى 11 رقمًا ولا يرفض `+20...`، مع رسالة خطأ تحت الحقل و`aria-invalid`.
- **الاختبارات:** `test_customer_validation_rejects_bad_phone_email_and_long_notes` (422 للحروف/20 رقمًا/بريد غير صالح/ملاحظات 1001، و201 لـ `+20 100 000 1602`).

### CUST-17 · أدوار بنصوص خام · fixed
- **الإصلاح:** `Customers.tsx` و`CustomerArchive.tsx` و`CustomerScopeTabs.tsx` تستخدم `hasRoleAccess` من `lib/access/roles.ts` (تطبيع + aliases مثل `SUPER_ADMIN`) بدل مقارنات `user.role === "..."`.

### CUST-18 · تحديد عبر الصفحات · fixed
- **الإصلاح:** `selectedIds` يُصفَّر عند تغيّر الصفحة/الفلتر/البحث؛ `isAllSelected` محسوبة من معرّفات الصفوف الظاهرة فعليًا (لا من مقارنة الحجم)؛ زر إلغاء صريح دائم في الشريط؛ نص «من الصفحة الحالية» يوضح النطاق؛ «تحديد الكل» يضيف/يزيل الصفوف الظاهرة فقط.
- **الاختبار:** «clears the selection when the page changes».

### CUST-19 · دمج المجموعة غير ذرّي · fixed
- **الخادم:** استخراج منطق الدمج إلى `_apply_merge` (بلا commit)، وإضافة `POST /customers/merge-group` بمعاملة واحدة: قفل كل الصفوف بترتيب ثابت، تحقق مسبق من كل المصادر، ثم الدمج والتدقيق وcommit واحد؛ أي فشل (تعارض هاتف/IntegrityError) → rollback كامل و409. المسار الفردي `/{id}/merge` بقي بنفس عقده.
- **الواجهة:** حوار الدمج يرسل طلبًا واحدًا `merge-group` بدل حلقة POST لكل مصدر.
- **الاختبارات:** `test_merge_group_merges_every_source_once`، `test_merge_group_missing_source_changes_nothing`، وتحديث `mergeCustomersDialog.test.tsx` للتحقق من الطلب الواحد.

### CUST-20 · افتراضيات الحقول في الدمج · fixed
- **الإصلاح:** `defaultWinnerFor` تختار الهدف إن كانت قيمته غير فارغة، وإلا أول مكرر يملك قيمة؛ تُطبَّق عند التحميل وعند تغيير السجل الباقي، وترسل صراحة في `field_choices`.
- **الاختبار:** تحديث اختبار حوار الدمج (الهدف بلا `second_phone` → الافتراضي أصبح المصدر).

### CUST-26 · مسح الولاء داخل GET بلا قفل · fixed
- **الإصلاح (`loyalty_service.py:170-207`):** لكل رصيد منتهٍ فقط: `lock_one` على صف العميل (SELECT … FOR UPDATE على المحركات الداعمة) ثم `db.refresh` لقراءة الرصيد بعد انتظار المعاملة المتزامنة، ثم قرار الانتهاء والكتابة. الطلب الثاني يرى رصيد الصفر فلا يكتب قيد `expire` ثانٍ.
- **الاختبار:** `test_sweep_expires_balance_once_and_is_idempotent` (قيد expire واحد فقط بعد مسحين متتاليين).
- **deferred-recommendation:** إزالة الكتابة/الـ commit من GET نهائيًا تتطلب مهمة مجدولة `loyalty_points_expiry` في `app/main.py` + `job_lock`، وهو ملف خارج النطاق المسموح لهذه المهمة. القفل يغلق السباق الفعلي اليوم.

### CUST-27 · تغذية تحميل غير متسقة · fixed
- **الإصلاح:** `CustomerCards` تستقبل `loading` وتعرض `aria-busy` + طبقة `role="status"` مع Spinner وتعطيل مؤقت للتفاعل؛ `CustomerToolbar` تستخدم `loading` (Spinner داخل البحث، `aria-busy`، وتعطيل زري العرض فقط — الفلاتر تبقى قابلة للتبديل أثناء الجلب لتجنّب تجميد الواجهة).
- **الاختبار:** «marks the cards view busy while refetching».

### CUST-28 · إحصاءات قديمة بعد أرشفة فردية · fixed
- **الإصلاح:** بعد نجاح الأرشفة تُستدعى `refresh()` (قائمة + إحصاءات) بدل الاكتفاء بالإزالة المحلية؛ ومسار Undo/الفشل كذلك. أُعيد تسمية معامل الـ hook إلى `refresh` لأن المستدعي يمرر `refreshAll`.

### CUST-29 · اقتطاع التكرار غير معروض · fixed
- **الإصلاح:** الحوار يقرأ `truncated` العام من الاستجابة ويظهر شريط تحذير، مع زر «عرض المزيد» يزيد `max_groups` (50 → 200) ويعيد الجلب. اقتطاع المجموعة الواحدة كان معروضًا سابقًا.
- **الاختبار:** «surfaces a truncated duplicate scan».

### CUST-30 · نجاح كاذب عند 0 عميل · fixed
- **الإصلاح (السبب الإجباري كان مُصلحًا مسبقًا):** عند `archived_ids` فارغة تظهر رسالة «لم تتم أرشفة أي عميل» بدل توست نجاح؛ وعند تخطي بعض المعرفات تُعرض رسالة تميّز المؤرشف من المتخطى.

### CUST-32 · Walk-in داخل CRM · fixed
- **التحقق من القرص:** في بداية المهمة كان الملفان المحددان في النطاق يحتويان بالفعل على الفلتر `is_deleted == False` عند البحث عن صف Walk-in: `invoices.py:1694-1702` و`pos_checkout_service.py:441-455` (أعيد التحقق بعد كل خطوة). لا تغيير إضافي مطلوب لهما.
- **deferred-migration:** استثناء Walk-in من قائمة CRM و`/stats` ومسح التكرارات يتطلب علمًا دائمًا على الصف (اقتراح: `is_system BOOLEAN NOT NULL DEFAULT false` + backfill لصف Walk-in + استثناؤه في استعلامات القائمة/الإحصاءات/التكرارات) — تغيير مخطط لا يُنفذ في هذه المهمة.

### CUST-33 · طفرة على paginator · fixed
- **الإصلاح:** `CustomerPagination` يبني `createPaginationState` داخل `useMemo` بتبعيات `[currentPage, totalCount]` بدل إنشائه بديون فارغة ثم تعديله بالطفرة.
- **الاختبار:** «renders pagination totals from props» (يتحقق من تغيّر المجموع بعد إعادة الرسم).

### CUST-31 · واجهة غير موصولة · deferred-recommendation (نُفّذ آمن)
- **نُفّذ:** زر تصدير CSV (الـ hook كان يدعمه بلا واجهة)، واختصارات `/` (تركيز البحث) و`n` (فتح نموذج الإضافة) مع احترام حقول الإدخال والحوارات المفتوحة.
- **المتبقي:** تمرير أقسام الفواتير/سجل النشاط إلى `CustomerDetailsDialog` في صفحة القائمة يتطلب جلب بيانات العميل التفصيلية عند الفتح وإدارة حالات تحميل/أخطاء إضافية — أُجّل لأنه أعلى مخاطرة من قيمته كبند Low.

### CUST-10 / CUST-11 / CUST-12 · needs-data
- **CUST-10:** مسح التكرارات المؤجل يحتاج قرار اعتماد جدول/cache أو scheduler + قياس زمني قبل/بعد (قرار مالك، لا يُحسم من الكود).
- **CUST-11:** فهرس trigram/FTS يحتاج قرار DBA و`EXPLAIN ANALYZE` على نسخة بيانات اختبار، ولا migrations في هذه المهمة.
- **CUST-12:** توحيد معنى VIP (زيارات أم فئة ولاء) قرار منتج/تسويق قبل تغيير التسميات أو الحساب.

---

## 3. الملفات المعدلة

**Backend**
- `backend/app/api/v1/endpoints/customers.py` (CUST-14/15)
- `backend/app/api/v1/endpoints/customers_merge.py` (CUST-15/19، إعادة هيكلة)
- `backend/app/api/v1/endpoints/customers_bulk.py` (CUST-15)
- `backend/app/api/v1/endpoints/customers_archive.py` (CUST-15)
- `backend/app/schemas/customer.py` (CUST-16)
- `backend/app/services/loyalty_service.py` (CUST-26 فقط)
- `backend/tests/test_customer_low_medium.py` (جديد: CUST-14/15/16/19/26)

**Frontend**
- `frontend/src/features/customers/hooks/useCustomersList.ts` (CUST-08)
- `frontend/src/features/customers/hooks/useCustomerDialogs.tsx` (CUST-16/28/30)
- `frontend/src/features/customers/utils/customer.ts` (CUST-13/16)
- `frontend/src/features/customers/components/CustomerFormDialog.tsx` (CUST-16)
- `frontend/src/features/customers/components/MergeCustomersDialog.tsx` (CUST-19/20/29)
- `frontend/src/features/customers/components/CustomerCards.tsx` (CUST-27)
- `frontend/src/features/customers/components/CustomerToolbar.tsx` (CUST-27/31)
- `frontend/src/features/customers/components/CustomerPagination.tsx` (CUST-33)
- `frontend/src/features/customers/components/CustomerScopeTabs.tsx` (CUST-17)
- `frontend/src/features/customers/components/CustomerDetailsDialog.tsx` (CUST-13)
- `frontend/src/features/customers/components/CustomerHeader.tsx` (CUST-31)
- `frontend/src/pages/cashier/Customers.tsx` (CUST-17/18/27/31)
- `frontend/src/pages/owner/CustomerArchive.tsx` (CUST-17)
- `frontend/src/i18n/locales/ar/customers.json` · `frontend/src/i18n/locales/en/customers.json`
- `frontend/src/test/customersLowMedium.test.tsx` (جديد: CUST-08/18/27/30/33)
- `frontend/src/test/customerTier.test.ts` · `frontend/src/test/mergeCustomersDialog.test.tsx` (تحديث/إضافة)

**غير معدّل في هذه المهمة:** `invoices.py` و`pos_checkout_service.py` — التعديل المطلوب لـ CUST-32 كان موجودًا على القرص وتحققت منه فقط.

---

## 4. الاختبارات والنتائج

**Backend** (من `backend/`، `.venv\Scripts\python.exe -m pytest`):
```
tests/test_customers.py tests/test_customer_write.py tests/test_customer_merge_fields.py
tests/test_customer_restore_conflicts.py tests/test_customer_bulk_aliases.py
tests/test_customer_detail_filters.py tests/test_customer_archive_security.py
tests/test_customer_rate_limits.py tests/test_customer_dsar.py
tests/test_customer_low_medium.py tests/test_loyalty_expiry.py
tests/test_loyalty_tier_resolution.py tests/test_split_loyalty.py
→ 90 passed (منها 7 جديدة في test_customer_low_medium.py)
```

**Frontend** (من `frontend/`):
```
npx tsc --noEmit → 0 أخطاء
npx vitest run customersPage customersLowMedium customerTier mergeCustomersDialog
  duplicatesAlert customerArchive customerInvoiceDetails CustomerCards.a11y i18n
→ 9 ملفات، 57 اختبارًا ناجحًا
```

---

## 5. التراجع

كل التغييرات برمجية فقط، بلا migration وبلا تعديل بيانات:
1. **CUST-08/18/27/31:** إرجاع `useCustomersList.ts` و`Customers.tsx` و`CustomerCards/Toolbar/Header` إلى النسخة السابقة وحذف `customersLowMedium.test.tsx`.
2. **CUST-13/16/17/33:** إرجاع `utils/customer.ts` و`CustomerFormDialog` و`CustomerScopeTabs`/`CustomerArchive`/`Customers` و`CustomerPagination` (وإبقاء `normalizeTier` القديمة).
3. **CUST-19/20/29:** إرجاع `MergeCustomersDialog.tsx` و`customers_merge.py`؛ المسار الفردي `/{id}/merge` يحتفظ بعقده ولا يعتمد على `merge-group`، ويمكن ترك `merge-group` غير مستخدم بأمان.
4. **CUST-14/15:** إزالة فلاتر `is_deleted` من مسارَي التفاصيل والتعديل، وإرجاع `audit_log` اللاحق للـ commit في الملفات الأربعة.
5. **CUST-16 (خادم):** إرجاع `schemas/customer.py` إلى الحقول النصية القديمة (الواجهة تقبل القيم الأوسع بلا كسر).
6. **CUST-26:** إرجاع `sweep_expired_points` إلى الحلقة البسيطة.
7. **الاختبارات:** حذف `test_customer_low_medium.py` و`customersLowMedium.test.tsx` وإرجاع التعديلات على `customerTier.test.ts`/`mergeCustomersDialog.test.tsx`.
8. **تحذير:** شجرة العمل تحمل تغييرات سابقة من جلسات أخرى (مثل CUST-32 وCUST-21→25) يجب عدم فقدها عند أي تراجع.

---

## 6. التحقق من التعديلات على القرص

بعد الانتهاء فُحصت 24 علامة إصلاح عبر `Select-String` في الملفات المعدلة (وجود `merge-group`، `_lock_customers`، `supports_row_lock`، `PHONE_PATTERN`، `audit_log_atomic` في الملفات الأربعة، فلتر `is_deleted` لـ Walk-in في الملفين، `lastWrittenUrl`، `CUSTOM_TIER_CONFIG`، `isValidPhone`، `hasRoleAccess`، `aria-busy`، `Loader2`، `createPaginationState`، `scanTruncated`، `getTierInfo(customer.current_tier)`، `exportCsv`، ومفاتيح i18n الجديدة) — **النتيجة: 24/24 موجودة، لا مفقود.** أعيد التحقق من ملفي CUST-32 بعد كل خطوة أيضًا.

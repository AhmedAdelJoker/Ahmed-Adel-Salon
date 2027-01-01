# تدقيق صفحة `/customers` — سجل العملاء (Customers)

> **المشروع:** Salon Management Pro · **المرجع:** MASTER ERP AUDIT & REDESIGN PROMPT V3.1
> **التاريخ:** 2026-12-15 · **الوضع:** READ-ONLY
> **النطاق:** صفحة `/customers` ومسار الـ API الخاص بها، مع المسارين المرتبطين `/customers/:id` و`/owner/customers/archive` عند الحاجة للتبعية.
> **قاعدة الأدلة:** كل ادعاء جوهري مرفق بـ `file:line` من الكود الحالي. لم يُشغَّل أي اختبار أو سيرفر، ولم تُعدَّل أي ملفات — هذا التقرير هو المخرج الوحيد.

**خلاصة سريعة**
- الصفحة ناضجة وظيفيًا: بحث/فلترة/فرز/تصفح على الخادم، عرضان (جدول/بطاقات)، KPIs، كشف تكرارات ودمج، أرشفة فردية وجماعية، استيراد/تصدير، عروض محفوظة، وربط بملف العميل.
- لا توجد مشكلة **Critical** مؤكدة. هناك **7 High**: تفويض الـ API أوسع من الواجهة، تفاوت سياسة الأرشفة الفردية/الجماعية، فجوتان في سلامة الدمج (المراجعات والولاء)، تصدير PII غير محدود، فشل الاستيراد بطرق مضللة، ووصولية لوحة المفاتيح في الجدول/البطاقات.
- المستوى المقترح: **2 — UX Redesign**، بتنفيذ **Design A** مع عناصر مختارة من **Design B**.

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| **الاسم** | سجل العملاء — Customers |
| **المسار الرئيسي** | `/customers` — `frontend/src/app/route-registry.tsx:410-425` (تحميل كسول: `route-registry.tsx:230`) |
| **مسارات مرتبطة** | `/customers/:id` (ملف العميل) — `route-registry.tsx:860-865`؛ `/owner/customers/archive` (الأرشيف) — `route-registry.tsx:867-873` |
| **الوظيفة** | إدارة قاعدة العملاء: عرض/بحث/فلترة/فرز/تصفح، KPI، كشف التكرار والدمج، إنشاء/تعديل، أرشفة فردية وجماعية واستعادة، استيراد/تصدير، عروض محفوظة، والانتقال إلى ملف العميل.
| **المستخدمون (الواجهة)** | `ROLES.FRONT_DESK_ACC` = OWNER/ADMIN/MANAGER/CASHIER/ACCOUNTANT — `route-registry.tsx:44,412` |
| **المستخدمون (الخادم الفعلي)** | مسارات القراءة/الإنشاء/التعديل: `require_any_staff` = cashier, **barber**, manager, admin, owner, accountant — `backend/app/api/deps.py:61`؛ الأرشفة الفردية/الاستعادة/الدمج: owner/admin فقط — `deps.py:36` |
| **نمط الواجهة** | عربية RTL، Design tokens مشتركة، صفحة داخل `PageShell` + `ErrorBoundary` (`frontend/src/pages/cashier/Customers.tsx:41-47`) |

### الملفات المرتبطة

| المجموعة | الملفات |
|---|---|
| **الصفحة والميزة** | `frontend/src/pages/cashier/Customers.tsx`؛ `frontend/src/features/customers/**` (26 ملفًا: components/hooks/services/types/constants/utils/index) |
| **الصفحات المرتبطة** | `frontend/src/pages/cashier/CustomerDetail.tsx`؛ `frontend/src/pages/owner/CustomerArchive.tsx` |
| **طبقة الـ API في الواجهة** | `frontend/src/services/api.ts`؛ `apiAdapter.ts`؛ `exportService.ts`؛ `customerService.ts`؛ `frontend/src/hooks/useCustomer.ts`؛ `frontend/src/features/customers/services/importService.ts` |
| **الصلاحيات والمسارات** | `frontend/src/app/route-registry.tsx`؛ `frontend/src/lib/access/roles.ts`؛ `backend/app/api/deps.py`؛ `backend/app/api/v1/api.py` |
| **Backend** | `backend/app/api/v1/endpoints/customers.py`؛ `customers_bulk.py`؛ `customers_archive.py`؛ `customers_duplicates.py`؛ `customers_merge.py`؛ `imports.py` (قسم العملاء)؛ `exports.py` (قسم العملاء)؛ `saved_views.py` |
| **الخدمات** | `backend/app/services/customer_archive_service.py`؛ `loyalty_service.py` |
| **النماذج والمخططات** | `backend/app/models/customer.py`؛ `member_account.py`؛ `loyalty_ledger.py`؛ `review.py`؛ `activity_log.py`؛ `saved_view.py`؛ `backend/app/schemas/customer.py` |
| **الاختبارات** | Backend: `test_customers.py`، `test_customer_write.py`، `test_customer_merge_fields.py`، `test_customer_restore_conflicts.py`، `test_customer_bulk_aliases.py`، `test_customer_detail_filters.py`، `test_frontdesk_wave_fixes.py`. Frontend: `mergeCustomersDialog.test.tsx`، `duplicatesAlert.test.tsx`، `customerArchive.test.tsx`، `customerInvoiceDetails.test.tsx` |

---

## 2. Dependency Map

### 2.1 الخريطة الخطية

```
Customers.tsx (406 سطرًا)
  → features/customers (Header, Kpis, DuplicatesAlert, ScopeTabs, Toolbar, Table, Cards, Pagination,
                        DetailsDialog, FormDialog, DeleteDialog, MergeDialog, BulkConfirm)
    → useCustomersList  → api.get("/customers") + api.get("/customers/stats")
    → useCustomerDialogs → api.post/put/delete("/customers...") + bulk archive/restore
    → importService → POST /imports/customers
    → exportService → GET /exports/customers/excel
    → SavedViewsMenu → /saved-views?kind=customers
  → REST API (FastAPI)
    → customers.py + customers_bulk.py + customers_archive.py + customers_duplicates.py + customers_merge.py
    → imports.py (العملاء) + exports.py (العملاء) + saved_views.py
      → customer_archive_service (phone conflicts, related tables)
      → loyalty_service (sweep, tier, points)
        → models: Customer, MemberAccount, LoyaltyLedgerEntry, ActivityLog, SavedView
        → جداول تاريخية: appointments, invoices, service_sessions, customer_cancellation_logs,
          waitlist_entries, walk_in_queue, cash_transactions, reviews (فجوة — انظر CUST-03)
          → deps.py (require_any_staff / require_owner / require_shift_operator / require_owner_or_manager)
            → اختبارات backend + اختبارات frontend
```

### 2.2 المكوّنات الرئيسية

| المكوّن | الدور | الملف |
|---|---|---|
| `CustomersInner` | تجميع الحالة والاختيارات والحوارات | `Customers.tsx:49-406` |
| `useCustomersList` | جلب القائمة + الإحصاءات، فلاتر/فرز/تصفح/URL | `features/customers/hooks/useCustomersList.ts:81-268` |
| `useCustomerDialogs` | حالة الحوارات + CRUD + أرشفة فردية/جماعية | `features/customers/hooks/useCustomerDialogs.tsx:12-223` |
| `CustomerTable` / `CustomerCards` | عرضان لنفس الصفوف | `components/CustomerTable.tsx:24-279`؛ `CustomerCards.tsx:16-185` |
| `CustomerToolbar` | بحث + شرائح + تبديل العرض | `components/CustomerToolbar.tsx:16-141` |
| `DuplicatesAlert` | تنبيه التكرارات القادم من `/stats` | `components/DuplicatesAlert.tsx:6-57` |
| `MergeCustomersDialog` | مقارنة الحقول ثم الدمج | `components/MergeCustomersDialog.tsx:76-452` |
| `CustomerDetailsDialog` | ملف عميل سريع/مؤرشف | `components/CustomerDetailsDialog.tsx:30-415` |
| `CustomerPagination` | تصفح مبني على `X-Total-Count` | `components/CustomerPagination.tsx:12-51` |
| `SavedViewsMenu` | حفظ/تطبيق عرض | `features/operational-reports/components/SavedViewsMenu.tsx:33-120` |

### 2.3 نقاط الـ API والصلاحيات

| Method | Path | المستدعي من الصفحة | المعالج | الحارس الفعلي |
|---|---|---|---|---|
| GET | `/customers` | `useCustomersList.ts:200-210` | `customers.py:34-125` | `require_any_staff` — `customers.py:38` |
| GET | `/customers/stats` | `useCustomersList.ts:185` | `customers_duplicates.py:217-250` | `require_any_staff` — `:220` |
| GET | `/customers/duplicates` | `MergeCustomersDialog.tsx:97` | `customers_duplicates.py:253-317` | `require_any_staff` — `:256` |
| POST | `/customers` | `useCustomerDialogs.tsx:94` | `customers.py:220-328` | `require_any_staff` — `:224` |
| PUT | `/customers/{id}` | `useCustomerDialogs.tsx:93` | `customers.py:331-374` | `require_any_staff` — `:336` |
| DELETE | `/customers/{id}` | `useCustomerDialogs.tsx:117-119` | `customers.py:377-439` | `require_owner` — `:383` |
| POST | `/customers/{id}/restore` | `useCustomerDialogs.tsx:129` | `customers_archive.py:68-143` | `require_owner` — `:72` |
| POST | `/customers/bulk/archive` | `useCustomerDialogs.tsx:162` | `customers_bulk.py:41-139` | `require_shift_operator` — `:50` |
| POST | `/customers/bulk/restore` | `useCustomerDialogs.tsx:176-178` | `customers_bulk.py:142-259` | `require_shift_operator` — `:153` |
| POST | `/customers/{source}/merge` | `MergeCustomersDialog.tsx:179-182` | `customers_merge.py:39-222` | `require_owner` — `:46` |
| GET | `/exports/customers/excel` | `useCustomersList.ts:120` | `exports.py:1468-1495` | `require_any_staff` + `_enforce_export_permission` — `exports.py:1477-1479` |
| POST | `/imports/customers` | `importService.ts:15` | `imports.py:19-109` | `require_owner_or_manager` — `imports.py:23` |
| GET/POST | `/saved-views?kind=customers` | `SavedViewsMenu` → `useSavedViews.ts:42,58` | `saved_views.py` (list/create) | `_AUTHENTICATED_ROLES` + `_KIND_ROLES` — `saved_views.py:18-47` |
| GET | `/customers/{id}` + `/appointments?customer_id` + `/invoices?customer_id` + `/activity-logs` | `CustomerDetail.tsx:62-86` عبر `useCustomer.ts:5-67` | `customers.py:206-217` + الوحدات المعنية | `require_any_staff` + حراس الوحدات |

### 2.4 الجداول والاختبارات

| الجدول | العلاقة | يُستخدم في الصفحة |
|---|---|---|
| `customers` | الكيان الأساسي | قائمة/إحصاءات/CRUD/أرشفة/دمج |
| `member_accounts` | 1:1 مع العميل (`member_account.py:28-34`) | تعطيل/تفعيل عند الأرشفة والاستعادة والدمج |
| `loyalty_ledger_entries` | N:1 للعميل (`loyalty_ledger.py:18`) | يُنقل في الدمج |
| `activity_logs` | تدقيق | أرشفة/استعادة/دمج/استيراد/تصدير |
| `appointments`, `invoices`, `service_sessions`, `customer_cancellation_logs`, `waitlist_entries`, `walk_in_queue`, `cash_transactions` | تاريخ العميل | عدّ الأرشفة النهائية + إعادة توجيه الدمج |
| `reviews` | N:1 للعميل (`review.py:13`) | **غير مشمول** في إعادة التوجيه/العدّ — CUST-03 |
| `saved_views` | عروض لكل مستخدم | `SavedViewsMenu` |

**الاختبارات الموجودة:** 6 ملفات backend مخصصة للعملاء + `test_frontdesk_wave_fixes.py` (بحث الهاتف)، و4 اختبارات frontend (حوار الدمج، تنبيه التكرار، صفحة الأرشيف، تبويب الفواتير). لا يوجد أي اختبار لصفحة `/customers` نفسها أو hook القائمة أو الجدول أو النموذج، ولا أي e2e وصولية للعملاء (مجلد `frontend/src/test/a11y/e2e/` يحتوي pos/payroll/login/financial/appointments فقط).

---

## 3. Current State (AS-IS)

### 3.1 تدفق التحميل

1. الراوتر يحمّل `Customers` كسولًا ويحرسه بـ `FRONT_DESK_ACC` (`route-registry.tsx:230,410-425`).
2. **طلبان متوازيان عند التركيب:** `GET /customers?...` و`GET /customers/stats` — `useCustomersList.ts:195-237`.
3. القائمة تُطلب بـ `limit=10&offset=(page-1)*10&q&segment&sort` (`useCustomersList.ts:199-210`؛ `constants.ts:7`).
4. الخادم يذهب للمسار القديم `limit/offset` لأن `page=1` و`size=25` افتراضيان (`customers.py:88-103`)، ويعيد مصفوفة خامًا مع `X-Total-Count` (`customers.py:110-125`).
5. الواجهة تقرأ الإجمالي من الهيدر لبناء الترقيم (`useCustomersList.ts:49-54,213,239`؛ `CustomerPagination.tsx:44-48`).
6. الإحصاءات تُجلب مرة عند التركيب وتُحدَّث فقط عبر `refreshAll` بعد الطفرات (`useCustomersList.ts:225-233`).
7. أثناء التحميل الأولي تظهر صفحة `LoadingState` كاملة (`Customers.tsx:170-180`)؛ بعد ذلك يظهر الجدول/البطاقات مع تعتيم صفوف الجدول فقط (`CustomerTable.tsx:132-135`).

### 3.2 التفاعلات

- **البحث:** debounce 450ms ثم إعادة الصفحة إلى 1 (`useCustomersList.ts:126-132`).
- **الـ URL:** تُكتب `q/segment/page/sort/view` في البحث (`useCustomersList.ts:136-158`) لكن الحالة لا تُقرأ من الـ URL بعد التركيب.
- **الشرائح:** `الكل/VIP/منتظم/جديد` ثوابت عربية (`constants.ts:7`) تُترجم إلى `all/vip/regular/new` (`useCustomersList.ts:20-25`).
- **الفرز:** يتم على الخادم عبر خريطة أعمدة (`customers.py:75-86`) وواجهة `aria-sort` (`CustomerTable.tsx:64-95`).
- **العرض:** افتراضيًا بطاقات، و`view=table` فقط محفوظة في الـ URL (`useCustomersList.ts:91-93,145`).
- **KPIs:** شريط عرضي فقط `StatStrip` بدون `onClick` (`CustomerKpis.tsx:15-29`؛ `StatStrip.tsx:52-69`).
- **التكرارات:** التنبيه من إحصاءات `/stats` (`Customers.tsx:262-267`)؛ حوار الدمج يعيد جلب `/customers/duplicates` عند الفتح (`MergeCustomersDialog.tsx:94-125`).
- **عروض محفوظة:** تُطبَّق على الحالة المحلية مباشرة (`Customers.tsx:241-257`).

### 3.3 الطفرات

| العملية | المسار | ما يحدث بعدها | الدليل |
|---|---|---|---|
| إنشاء/تعديل | POST/PUT `/customers` | `refreshAll` ثم فتح حوار التفاصيل للنتيجة | `useCustomerDialogs.tsx:89-108` |
| أرشفة فردية | DELETE `/customers/{id}` | إزالة محلية فورية + Toast مع Undo؛ لا تحديث للإحصاءات عند النجاح | `useCustomerDialogs.tsx:109-149` |
| أرشفة جماعية | POST `/customers/bulk/archive` | `refreshAll` + Toast مع Undo جماعي | `useCustomerDialogs.tsx:156-201`؛ `Customers.tsx:108,152-161` |
| دمج | POST `/customers/{id}/merge` | `refreshAll` | `MergeCustomersDialog.tsx:179-198`؛ `Customers.tsx:371-375` |
| تصدير/استيراد | GET `/exports/...` / POST `/imports/...` | تنزيل/تحديث القائمة | `useCustomersList.ts:113-124`؛ `CustomerHeader.tsx:32-44,68-76` |

### 3.4 ما لا تفعله الصفحة

- لا تعرض 360° داخل الصفحة: حوار التفاصيل يستقبل فقط `customer` و`loading={false}` ولا يمرر فواتير أو سجل نشاط (`Customers.tsx:341-348`؛ `CustomerDetailsDialog.tsx:40-57`).
- لا يوجد زر CSV رغم دعم `handleExport` للحالتين (`useCustomersList.ts:113-124`؛ `CustomerHeader.tsx:68-76`).
- لا اختصارات لوحة مفاتيح رغم وجود نصوصها في الـ i18n (`i18n/locales/ar/customers.json:165-173`) — لا مستخدم لها في الميزة.
- لا عمود «آخر زيارة» ولا اختيار أعمدة ولا تصدير للمحدد.

### 3.5 تحقق من التقرير السابق

قُرئ `docs/reports/PAGE_AUDIT_CUSTOMERS.md` كسياق فقط، وتم التحقق من الكود الحالي:
- **مؤكد:** العرض المزدوج، حوار الدمج، تبويبات النطاق، الاستيراد/التصدير، العروض المحفوظة، Error Boundary، والتفكيك على شكل Features.
- **غير مؤكد في الكود الحالي:** «Customer KPIs تفاعلية» — `CustomerKpis` لا تمرر `onClick` (`CustomerKpis.tsx:15-29`).
- **مضلِّل:** «Customer 360° Details Dialog … ولاء وملاحظات» — الحوار يدعمها نظريًا لكن الصفحة لا تمررها، والحالة النشطة لا تعرض نقاط الولاء أصلًا (`Customers.tsx:341-348`؛ `CustomerDetailsDialog.tsx:163-213`).
- **ناقص:** التقرير السابق لم يذكر أن BARBER يستطيع الوصول لبيانات العملاء عبر الـ API، ولا تفاوت أذونات الأرشفة الفردية/الجماعية.

---

## 4. UI/UX Findings

### 4.1 القوة

- نظام تصميم موحد وRTL صحيح باستخدام logical properties: `ms-1.5` في `CustomerHeader.tsx:65,74,83,91`، `start-4`/`ps-11` في `CustomerToolbar.tsx:80,83`، و`text-end` في `CustomerTable.tsx:100`.
- أرقام الهاتف تُعرض LTR داخل واجهة RTL: `CustomerTable.tsx:183`؛ `CustomerDetailsDialog.tsx:150-159`.
- عرضان لنفس البيانات (جدول للكثافة وبطاقات للمسح البصري) واستجابة جيدة للشبكات (`CustomerCards.tsx:44`) وجدول قابل للتمرير الأفقي (`CustomerTable.tsx:99-100`).
- تمييز واضح بين الخطأ والفراغ: `InlineNotice` مع إعادة المحاولة (`Customers.tsx:220-237`) و`EmptyState` مع زر مسح الفلاتر (`CustomerTable.tsx:250-273`).
- تأكيدات للإجراءات الهدامة مع سبب للأرشفة الفردية (`CustomerDeleteDialog.tsx:39-92`).
- Undo حقيقي من الخادم للأرشفة الجماعية (`useCustomerDialogs.tsx:165-192`).
- حالات أولية للتحميل (`Customers.tsx:170-180`) و`aria-sort` في الجدول (`CustomerTable.tsx:65-71`).

### 4.2 الضعف

| المشكلة | الدليل | الأثر |
|---|---|---|
| صفوف الجدول/البطاقات هي `role="button"` وتحتوي checkbox وأزرارًا | `CustomerTable.tsx:130-155`؛ `CustomerCards.tsx:52-83` | بنية ARIA غير صالحة، تعارض لوحة المفاتيح، ضجيج لقارئ الشاشة — CUST-07 |
| زر البحث بلا Label (placeholder فقط) | `CustomerToolbar.tsx:81-86` | WCAG 3.3.2 — CUST-22 |
| أزرار تبديل العرض أيقونات فقط مع `title` وبلا `aria-pressed` | `CustomerToolbar.tsx:89-136` | اسم/حالة غير مضمونين — CUST-22 |
| checkbox الصف اسمه «عرض الملف» والبطاقة «السجل» | `CustomerTable.tsx:154`؛ `CustomerCards.tsx:81` | اسم وصولي خاطئ — CUST-22 |
| Labels النموذج غير مرتبطة بالحقول (`htmlFor`/`id` غائبان) | `CustomerFormDialog.tsx:49-52,67-70,88-91` | الضغط على التسمية لا يركز الحقل — CUST-22 |
| لا يوجد مؤشر تحميل في عرض البطاقات؛ `loading` في التولبار غير مستخدم | `Customers.tsx:313-329`؛ `CustomerToolbar.tsx:23,32` | بيانات قديمة تبدو حديثة — CUST-27 |
| صف الجدول القابل للتركيز بلا حلقة تركيز مرئية | `CustomerTable.tsx:130-135` (لا `focus-visible`) | WCAG 2.4.7 — جزء من CUST-07 |
| شرائح الفلترة تعرض أعدادًا System-wide بينما القائمة مفلترة | `CustomerToolbar.tsx:50,73`؛ `Customers.tsx:277-282` | المستخدم قد يظن الأعداد مطابقة للبحث |
| KPI عند فشل الإحصاءات تظهر أصفارًا + تحذير | `useCustomersList.ts:109,182-193`؛ `Customers.tsx:220-222` | قد تُقرأ كـ «لا عملاء» |
| الفراغ يعتمد على `stats.total` حتى لو فشلت الإحصاءات | `Customers.tsx:163-168` | رسالة «لا يوجد عملاء» خاطئة عند فشل `/stats` مع وجود نتائج مصفّاة |

### 4.3 RTL

جيد عمومًا: خصائص منطقية، `dir="ltr"` للهاتف، و`text-end` للجدول. الملاحظات:
- ترتيب أزرار الرأس منطقي لكن الأيقونات تستخدم `ms-1.5` ثابتًا (`CustomerHeader.tsx:65,74,83,91`).
- حوار الدمج جدوله `text-start` مع `min-w-[44rem]` وتمرير أفقي (`MergeCustomersDialog.tsx:289-290`) — مقبول لكنه كثيف على الموبايل.
- شريط التحديد اللاصق `justify-between` مع نص وأزرار (`Customers.tsx:194-219`) يحتاج تحقق 375px.

### 4.4 WCAG 2.2 AA (تقييم ساكن)

| المعيار | الحالة | الدليل |
|---|---|---|
| 1.3.1 Info & Relationships | **Fail** | `tr role="button"` يكسر دلالة الجدول — `CustomerTable.tsx:136` |
| 1.4.3 Contrast | **Needs Testing** | شارات 10px بألوان مثل `text-slate-400` على `bg-slate-400/10` — `utils/customer.ts:39-50`؛ `CustomerTable.tsx:167-175` |
| 2.1.1 Keyboard | **Fail** | Space على checkbox يمر إلى `onKeyDown` للصف — `CustomerTable.tsx:139-155` |
| 2.4.7 Focus Visible | **Fail** | صف الجدول بلا حلقة تركيز — `CustomerTable.tsx:130-135` |
| 2.5.8 Target Size (Minimum) | **Needs Testing** | checkbox افتراضي صغير داخل خلية — `CustomerTable.tsx:146-155` |
| 3.3.2 Labels or Instructions | **Fail** | البحث والنموذج — `CustomerToolbar.tsx:81-86`؛ `CustomerFormDialog.tsx:49-70` |
| 4.1.2 Name, Role, Value | **Fail** | أزرار العرض وcheckbox — `CustomerToolbar.tsx:89-136`؛ `CustomerTable.tsx:154` |
| 4.1.3 Status Messages | **Partial** | Toasts موجودة؛ شريط التحديد وتغيّر القائمة غير معلنين — `Customers.tsx:194-219` |
| 1.4.10 Reflow | **Pass/Needs Testing** | البطاقات متجاوبة، الجدول يتمرر أفقيًا — `CustomerCards.tsx:44`؛ `CustomerTable.tsx:99-100` |

### 4.5 الحالات (Loading / Empty / Error)

- **Loading:** أولي كامل؛ لاحقًا تعتيم جدول فقط. لا skeleton للصفوف ولا للـ KPI، ولا أي إشارة في البطاقات — CUST-27.
- **Empty:** حالتان نصيتان (لا عملاء / لا نتائج) مع مسح فلاتر — `Customers.tsx:163-168`؛ `CustomerTable.tsx:250-273`.
- **Error:** القائمة تعرض الخطأ وزر إعادة المحاولة وتحتفظ بزر؛ الإحصاءات تعرض تحذيرًا. أخطاء الطفرات Toast. Merge dialog يفشل بـ Toast فقط ويغلق مجموعة التأكيد (`MergeCustomersDialog.tsx:188-197`).
- **Partial error:** لا يوجد؛ أي خطأ في القائمة يمسح الصفوف (`useCustomersList.ts:214-220`).

### 4.6 Responsive

- الرأس: `flex-wrap` (`CustomerHeader.tsx:51`).
- التولبار: عمودي ثم صف أفقي عند `lg` (`CustomerToolbar.tsx:46`).
- البطاقات: 1/2/3 أعمدة (`CustomerCards.tsx:44`).
- الجدول: `min-w-[52rem]` داخل `scroll-x` (`CustomerTable.tsx:99-100`).
- الحوارات: `max-h-[min(92dvh,62rem)]` و`w-[min(96vw,72rem)]` (`components/ui/dialog.tsx:44-48`).
- يحتاج تحققًا: شريط التحديد على 375px، وجدول الدمج، وشارات 10px.

### 4.7 Keyboard

- الصف/البطاقة: Enter/Space يفتحان التفاصيل (`CustomerTable.tsx:139-144`؛ `CustomerCards.tsx:61-66`).
- التعارض: Space على checkbox/زر داخل الصف يصل إلى معالج الصف نفسه.
- Tab order: كل صف يضيف 4-5 محطات (row + checkbox + 3 أزرار) — كثيف.
- Escape: مستمع عام يغلق التفاصيل فقط عندما لا يكون التركيز داخل حقل (`useCustomerDialogs.tsx:26-40`)، وRadix يغلق الحوار أصلًا.
- لا اختصارات `/` أو `n` رغم نصوصها.

---

## 5. Frontend Findings

### 5.1 البنية (نقاط قوة)

- تفكيك Feature-based سليم: صفحة رفيعة نسبيًا + مكوّنات/hooks/constants/types/utils في `frontend/src/features/customers/**`.
- `ErrorBoundary` يعزل الصفحة (`Customers.tsx:41-47`).
- أنواع مشتركة في `types.ts` و`CustomerStats` مستوردة من الـ hook (`types.ts:91`).
- استخدام `SavedViewsMenu` المشترك بدل تكرار منطق العروض.

### 5.2 الأنواع و`any`

- `useCustomerDialogs`: `selectedCustomer`, `deleteTarget`, `editingCustomer` كلها `any` (`useCustomerDialogs.tsx:17,20,24`)؛ `customerForm` غير مُنمَّط (`:25`).
- `CustomerFormDialog`: `editing: any`، `form: any`، `setForm: Dispatch<SetStateAction<any>>` (`CustomerFormDialog.tsx:28-30`).
- `Customer` تحمل `[key: string]: unknown` (`types.ts:41`) مما يُضعف التحقق ويعفي المكونات من أخطاء الحقول.
- `customerService` دوال بلا أنواع (`customerService.ts:5-28`).
- `getStatusConfig(status)` و`getInvoiceStatusConfig(invoice)` بلا أنواع (`utils/customer.ts:80,156`).

### 5.3 التكرار

- طبقتا وصول للعملاء: `customerService` (`customerService.ts:4-28`) مقابل استدعاءات `api` المباشرة في الـ hooks (`useCustomersList.ts:200`؛ `useCustomerDialogs.tsx:93-94,117`). `SalonContext` يستخدم الأولى (`SalonContext.tsx:287-289`) والصفحة تستخدم الثانية.
- `customerService.list` الافتراضي `page/page_size` (`customerService.ts:5`) بينما الـ backend يدعم `page/size` أو `limit/offset` (`customers.py:40-45`) — عقد قديم.
- `readTotal` في `useCustomersList.ts:49-54` يكرر منطق `readHeaderCount` غير المُصدَّر في `apiAdapter.ts:27-40`.
- منطق الصف (tier/visits/initials) مكرر بين الجدول والبطاقات (`CustomerTable.tsx:123-128`؛ `CustomerCards.tsx:45-50`).
- `handleExport` يدعم CSV لكن الواجهة لا تعرضه (`useCustomersList.ts:119-123`؛ `CustomerHeader.tsx:68-76`).

### 5.4 الحالة والسباقات

- **CUST-09:** `fetchCustomers` بلا `AbortController` أو رقم طلب؛ أي استجابة متأخرة تكتب فوق الأحدث (`useCustomersList.ts:195-223`). التحميل boolean يُطفأ من آخر استجابة تصل.
- **CUST-08:** الـ URL مكتوب فقط؛ الحالة لا تُزامن عند تغيّر `searchParams` (`useCustomersList.ts:84-106` مقابل `:136-158`)، وdeep link `?page=3` يُعاد إلى 1 بعد 450ms (`:126-132`).
- `fetchCustomers` يستخدم `t` في رسالة الخطأ دون إضافتها للـ dependencies (`:218,223`) — رسالة قد تكون بلغة قديمة بعد تبديل اللغة.
- `refreshAll` قد يتداخل مع جلب القائمة من تأثير آخر (`:231-237`).
- `selectedIds` لا يُعاد ضبطه عند تغيير الصفحة أو الفلتر (`Customers.tsx:64,126-148`) — CUST-18.

### 5.5 الأداء

- 10 صفوف فقط لكل صفحة — جيد.
- لكن كل تحميل للصفحة يشغّل مسح التكرارات الكامل داخل `/stats` (`useCustomersList.ts:227-229`) وفتح حوار الدمج يشغّله مرة أخرى (`MergeCustomersDialog.tsx:94-125`).
- `SortHeader` مكوّن داخلي يُعاد إنشاؤه كل render (`CustomerTable.tsx:64-95`).
- `CustomerPagination` ينشئ paginator داخل `useMemo` بديون فارغة ثم يعدّله بالطفرة (`CustomerPagination.tsx:28-35`) — نمط مضاد.
- `CustomerCards` يغلّف كل بطاقة بـ framer-motion (`CustomerCards.tsx:52-55`) رغم أن الصفحة تعرض 10 فقط؛ الأثر محدود الآن لكنه يكبر مع حجم الصفحة.

### 5.6 i18n

- مفاتيح الحالة/الـ URL/العروض المحفوظة عربية `"الكل"/"منتظم"/"جديد"` (`constants.ts:7`؛ `useCustomersList.ts:20-25`؛ `Customers.tsx:124,244`). الترجمة الإنجليزية تعرض النص الإنجليزي لكن القيمة الداخلية تبقى عربية.
- رسائل أخطاء الـ backend عربية فقط بينما الواجهة تدعم الإنجليزية (مثال: `customers.py:214,242,262`).
- `customers.json` يحتوي على 398 سطرًا ومفاتيح متطابقة ar/en بحسب اختبار الـ i18n (`frontend/src/test/i18n.test.ts:61-80`).

### 5.7 الاختبارات

- مغطى: حوار الدمج (`mergeCustomersDialog.test.tsx:48-100`)، تنبيه التكرار (`duplicatesAlert.test.tsx:7-21`)، صفحة الأرشيف (`customerArchive.test.tsx`)، تبويب فواتير العميل (`customerInvoiceDetails.test.tsx`).
- غير مغطى: الصفحة، `useCustomersList`، الجدول/البطاقات، التولبار، الحوارات (نموذج/حذف/تفاصيل)، URL state، لوحة المفاتيح، axe.

---

## 6. Backend Findings

### 6.1 عقود الـ API

- `GET /customers` يعيد **مصفوفة خامًا** مع هيدرات، وليس غلافًا موحدًا (`customers.py:34-125`؛ `schemas/customer.py:25-43`).
- وجود مسارين داخل نفس المعالج: قديم `limit/offset/skip` وحديث `page/size`؛ الواجهة تستخدم القديم دائمًا (`customers.py:88-103`؛ `useCustomersList.ts:199-210`). هذا يضاعف مسارات الاختبار.
- `GET /customers/stats` و`/customers/duplicates` يعيدان `dict` غير مُنمَّط (`customers_duplicates.py:241-250,314-317`) والواجهة تقرأ يدويًا (`useCustomersList.ts:56-72`؛ `MergeCustomersDialog.tsx:97-99`).
- حالات أخطاء غير متسقة: تكرار الهاتف عند الإنشاء/التعديل **400** (`customers.py:240-247,355-359`) بينما تعارض الاستعادة/الدمج **409** (`customers_archive.py:92-96`؛ `customers_merge.py:204-209`).
- `DELETE /customers/{customer_id}` يتطلب `archive_reason` في body (`customers.py:380`) رغم أن 204 لا يعيد محتوى.
- aliases مزدوجة لكل عملية جماعية (`customers_bulk.py:41-42,142-147,262-267`)؛ ميزة توافق لكنها توسّع السطح وتستهلك اختبارات.
- `DELETE /customers/bulk/permanent` قد يعيد 204 أو JSON 207 (`customers_bulk.py:262-264,362-374`).

### 6.2 التحقق (Validation)

- `CustomerCreate/Update`: `first_name` 1-100، `phone` 5-30 بلا pattern، `email` نص اختياري بلا `EmailStr`، `notes` بلا حد أقصى رغم `String(1000)` في القاعدة (`schemas/customer.py:8-22`؛ `models/customer.py:79`). على PostgreSQL قد يتحول نص طويل إلى 500 بدل 422.
- `last_name` يقبل سلسلة فارغة (`schemas/customer.py:10`) رغم `nullable=False` (`models/customer.py:63`) — القيمة الفارغة مقبولة، لكن `None` مرفوض.
- الاستيراد لا يتحقق من `NaN` في الاسم/الهاتف (`imports.py:66-70`): `str(nan)` = `"nan"` → عميل باسم «nan» وهاتف «nan» (phone_norm فارغ مستثنى من الفهرس الفريد).
- لا حد أقصى لعدد المعرّفات في الحمولات الجماعية (`customers_bulk.py:34-38,57-73`) — قائمة ضخمة قد تتجاوز حدود متغيرات SQLite.
- الدمج يتحقق من `field_choices` (حقول وقيم) بشكل جيد (`customers_merge.py:61-73`).

### 6.3 التفويض (Authorization)

| الطبقة | المسار | الحارس | الأدوار |
|---|---|---|---|
| قراءة/كتابة أساسية | GET list/search/{id}/stats/duplicates، POST، PUT | `require_any_staff` (`deps.py:61`) | cashier, **barber**, manager, admin, owner, accountant |
| أرشفة/استعادة فردية، دمج | DELETE `/{id}`، POST `/{id}/restore`، POST `/{id}/merge` | `require_owner` (`deps.py:36`) | admin, owner |
| أرشفة/استعادة جماعية | POST `/bulk/archive`، `/bulk/restore` | `require_shift_operator` (`deps.py:60`) | cashier, manager, admin, owner |
| حذف نهائي جماعي | DELETE `/bulk/permanent` | `require_owner` | admin, owner |
| الأرشيف | GET `/archive` | `require_owner_or_manager` (`deps.py:37`) | admin, owner, manager, accountant |
| استيراد | POST `/imports/customers` | `require_owner_or_manager` | admin, owner, manager, accountant |
| تصدير | GET `/exports/customers/*` | `require_any_staff` + سياسة | أي موظف، والسياسة افتراضيًا تقصر على owner/admin/manager/accountant (`exports.py:61-80`) |

- الواجهة تحرس `/customers` بـ FRONT_DESK_ACC فقط (`route-registry.tsx:44,412`)؛ BARBER ممنوع في الراوتر لكن مسموح في الـ API.
- `ensure_page_access` (إلغاء صلاحية صفحة لمستخدم بعينه) مُطبَّق في وحدات أخرى (`activity_logs.py:34`، `business_settings.py:380`) وغير مستخدم في مسارات العملاء.
- لا يوجد rate limiting على مسارات العملاء/التصدير رغم توفر البنية (`backend/app/core/rate_limit.py:72-100`) واستخدامها في وحدات أخرى (`attendance.py:106`).

### 6.4 المعاملات والذرّية (Transactions / Idempotency)

- كل معالج يعمل commit واحدًا أساسيًا (`customers.py:322-328`، `customers_merge.py:202-209`، `customers_bulk.py:124`، `imports.py:93`).
- الدمج يقفل الصفين بترتيب ثابت (`customers_merge.py:75-88`) — ممتاز ضد deadlocks.
- تدقيق العمليات الهدامة يأتي **بعد** الـ commit وفي معاملة منفصلة (`customers.py:429-438`؛ `customers_merge.py:202-220`؛ `customers_bulk.py:124-134`)، و`audit_log` يبتلع فشله (`backend/app/core/audit.py:95-120`) → العملية قد تنجح بلا أثر تدقيق.
- الإنشاء/التعديل لا يسجّلان أي تدقيق أصلًا (`customers.py:220-374`؛ لا `audit_log` فيها).
- لا دعم لـ `Idempotency-Key` رغم السماح به في CORS (`main.py:609`)؛ العمليات الحالية idempotent طبيعيًا جزئيًا (الأرشفة تتخطى المكرر، الاستعادة 404 إذا لا شيء).

### 6.5 الأخطاء

- رسائل عربية فقط في `HTTPException` (مثال `customers.py:214,242,262,309`).
- `imports.py` يحوّل `HTTPException(400)` الصادرة عن نقص الأعمدة إلى 500 لأنها داخل `try` ثم `except Exception` (`imports.py:57-60,107-109`).
- الحذف النهائي يعيد 409 عامًا لا يحدد السجل المانع (`customers_archive.py:178-189`).
- `IntegrityError` في الاستيراد يُعاد كـ 500 يحتوي نص قاعدة البيانات (`imports.py:107-109`).

### 6.6 الأداء (ساكن)

- `list_customers` حسّن العدّ بإسقاط الترتيب والعمود الواحد (`customers.py:106-110`).
- `customers_stats` يحمّل حتى 50,000 صف بسبعة أعمدة كل مرة ثم يجمّعها في Python (`customers_duplicates.py:19,37-54`).
- البحث `%q%` على 6 أعمدة لا يمكنه استخدام فهارس B-tree (`customers.py:52-63`؛ `models/customer.py:29-59`).
- تصدير العملاء يحمّل كل الصفوف النشطة ككائنات ORM + كل المواعيد والفواتير مجمّعة، ثم يفلتر في Python (`exports.py:463-549`).

---

## 7. Database Findings

### 7.1 العلاقات

- `customers` هو الأب لـ: `appointments` (`appointment.py:92`)، `invoices` (`invoice.py:74`)، `service_sessions` (`service_session.py:29`)، `customer_cancellation_logs` (`customer_cancellation_log.py:14`)، `waitlist_entries` (`waitlist_entry.py:19`)، `walk_in_queue` (`walk_in_queue.py:28`)، `loyalty_ledger_entries` (`loyalty_ledger.py:18`)، `cash_transactions` (`cash_transaction.py:98` — nullable)، `reviews` (`review.py:13` — nullable)، و`member_accounts` 1:1 (`member_account.py:28-34`).
- `Customer` يعرّف علاقات ORM للمواعيد والفواتير والجلسات وحساب العضو (`models/customer.py:101-110`) لكن ليس للمراجعات أو دفتر الولاء.

### 7.2 الفهارس

الموجود في النموذج (`models/customer.py:29-59`):
`ix_customers_phone_is_deleted`، `ix_customers_deleted_archived`، `ix_customers_deleted_at`، `ix_customers_is_deleted_created_at`، `ix_customers_visits`، `ix_customers_deleted_visits`، والفهرس الفريد الجزئي `uq_customers_phone_norm_active`، إضافة إلى `phone`, `second_phone`, `second_phone_norm`, `email`, `created_at`, `is_deleted` المفردة.

- **ممتاز:** الفهرس الجزئي يمنع تكرار الهاتف بين النشطين ويسمح بتكراره في الأرشيف ومع placeholder `0000000000` (`models/customer.py:41-58`).
- **ناقص:** لا يوجد trigram/FTS لدعم `ILIKE '%...%'`؛ `reviews.customer_id` بلا فهرس (`review.py:13`)؛ لا قيد/trigger يضمن `phone_norm = normalize_phone(phone)` — الصيانة تعتمد على أحداث ORM (`models/customer.py:113-127`) ويمكن تجاوزها بـ bulk update (الاختبار نفسه يفعل ذلك: `test_customers.py:22-24`).
- **Scalability:** لا عمود tenant/salon_id في `customers` — افتراض صالون واحد، وأي تحول إلى multi-tenant يمس كل الاستعلامات.

### 7.3 الاستعلامات

- القائمة: عدّ بسيط + حد/إزاحة (`customers.py:106-124`)؛ تصفح الإزاحة يتأثر بالإدخالات المتزامنة (سكيب/تكرار صفوف) لكنه مقبول لحجم الصفحة 10.
- الإحصاءات: استعلام تجميعي واحد + تحميل هوية كل العملاء + تجميع Python (`customers_duplicates.py:224-250`).
- التكرارات: يحمّل أعمدة الهوية فقط (جيد) لكنه يعيد المسح الكامل عند كل فتح للحوار (`:265-266`).
- التصدير: `db.query(Customer).all()` + `group_by` على المواعيد والفواتير (`exports.py:476-502`).
- البحث: OR على 6 أعمدة `ilike` مع `%` في الطرفين (`customers.py:52-63`).

### 7.4 سلامة البيانات

- **CUST-03:** `reviews` غير مشمولة في `RELATED_COUNT_SOURCES` (`customer_archive_service.py:19-31`) → الدمج يترك مراجعات على الصف المؤرشف، والحذف النهائي يفشل بـ FK.
- **CUST-04:** نقل `loyalty_ledger_entries` مع بقاء `balance_after` يخص المصدر (`loyalty_ledger.py:20-22`؛ `customers_merge.py:117-127`).
- **CUST-32:** placeholder Walk-in قد يُؤرشف ثم يعيد POS استخدامه لأنه يبحث بالاسم دون `is_deleted` (`invoices.py:1346-1354`؛ `pos_checkout_service.py:366-379`).
- الأرشفة الناعمة تحتفظ بكل PII بلا سياسة احتفاظ (`models/customer.py:96-99`).

---

## 8. Security Findings

| المرجع | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|
| **CUST-01** | PII لكل العملاء + كتابة بياناتهم | موظف BARBER (أو مستخدم أُلغيت صلاحية صفحته) يستخدم التوكن مباشرة لقراءة/تعديل قائمة العملاء الكاملة؛ ومع غياب rate limit يمكنه التعداد بسرعة | `deps.py:61`؛ `customers.py:38,162,210,224,336`؛ `route-registry.tsx:44,412`؛ غياب `ensure_page_access`/rate limit | **High** | توحيد مصفوفة أدوار واحدة للواجهة والـ API، تطبيق `ensure_page_access`، وrate limit على القوائم/البحث |
| **CUST-02** | بيانات العملاء (أرشفة/استعادة) | CASHIER أو MANAGER يؤرشف جماعيًا (ويسترجع جماعيًا) بينما الأرشفة الفردية للمالك فقط؛ الواجهة تمنحه الشريط الجماعي | `customers.py:383`؛ `customers_bulk.py:50,153`؛ `Customers.tsx:56-60,194-219` | **High** | قرار سياسة واحد + اختبار مصفوفة لكل مسار |
| **CUST-05** | PII (الاسم/الهاتف/الإنفاق/البريد للأرشيف) | تصدير كامل إلى Excel بلا حد صفوف ولا تفصيل تدقيق؛ إن أُطفئت سياسة التصدير يصل CASHIER/BARBER إليه | `exports.py:463-549,1468-1520`؛ `deps.py:61`؛ `exports.py:61-80` | **High** | حد أقصى للصفوف، تصدير بالمحدد، تدقيق المستخدم/الفلاتر/العدد، watermark، rate limit |
| **CUST-15** | سجل التدقيق | تعديل هاتف/بريد عميل لا يُسجَّل؛ وفشل تدقيق الأرشفة/الدمج لا يمنع العملية | `customers.py:220-374,429-438`؛ `customers_merge.py:202-220`؛ `audit.py:95-120` | **Medium** | `audit_log_atomic` داخل المعاملة + diff مُنقّى من PII |
| **CUST-25** | PII في القاعدة والسجلات | الاحتفاظ الأبدي بالعملاء المؤرشفين ونسخ الاسم/الهاتف في ActivityLog يعرقل حق النسيان PDPL/GDPR ويضاعف سطح التسريب | `models/customer.py:96-99`؛ `customers_archive.py:146-189`؛ `customers.py:414`؛ `customers_archive.py:162-165` | **Medium** | سياسة احتفاظ، إخفاء/تجهيل بعد مدة، حذف نهائي قابل للتنفيذ، تنقيح السجلات، أداة DSAR |
| **CUST-06** | سلامة قاعدة العملاء | ملف استيراد فيه خانات فارغة ينشئ عملاء «nan» أو يفشل كليًا برسالة 500 | `imports.py:66-70,84,107-109`؛ `models/customer.py:63` | **High** | تحقق صفّي (NaN/هاتف/طول)، تقرير أخطاء لكل صف، وسياسة commit جزئي/كلي واضحة |
| **CUST-16** | هوية العميل | هاتف «abcde» مقبول من الـ API، والواجهة تقطع إلى 11 رقمًا وترفض +20؛ البريد/الملاحظات بلا حدود | `schemas/customer.py:8-22`؛ `CustomerFormDialog.tsx:71-85` | **Medium** | Validator مشترك (E.164/مصري) + قيود Pydantic مطابقة للقاعدة |

### ضوابط إيجابية مؤكدة

- JWT + refresh مع إبطال، وtoken versioning في `member_accounts` عند الأرشفة/الاستعادة (`customers.py:397-406`؛ `customers_archive.py:103-119`).
- حارس أدوار مركزي في `deps.py:36-63`، وفهرس فريد جزئي على الهاتف (`models/customer.py:46-58`).
- استعلامات ORM مُعاملة (لا SQL string concatenation)، وفرز عبر whitelist (`customers.py:75-86`).
- تحقق من ملفات الاستيراد (MIME/حجم/اسم) عبر `validate_data_sheet` (`imports.py:26`).
- عروض محفوظة مقيّدة بمالكها (`saved_views.py:61-69`).
- React يهرّب النصوص المعروضة؛ لا حقن XSS من حقول العملاء في هذه الصفحة.

**ملاحظة تشفير:** لا يوجد تشفير على مستوى الحقل أو التطبيق لبيانات العميل في مسار العملاء؛ يعتمد السرية على تشفير القرص/قاعدة البيانات الخارجي (غير ممثل في الكود) — [Likely].

---

## 9. ERP Logic Findings

### 9.1 كشف التكرارات

- الخوارزمية تُجمّع بترتيب قوة الهوية: هاتف كامل → آخر 9 أرقام → اسم مطابق → اسم ضبابي (threshold 0.88) (`customers_duplicates.py:57-188,25`).
- كل عميل يُسند لمجموعة واحدة فقط (`:67-85`) — يمنع تداخل التوصيات لكنه قد يخفي احتمالًا ثانيًا (مشاركة رقم عائلي مثلًا).
- محدودية: 50,000 صف مسح، 50 مجموعة، 6 أعضاء لكل مجموعة (`:19,257-258`)؛ التنبيه يعرض الإجمالي بينما الحوار يعرض المحدود، والحوار يتجاهل `truncated` العام (`MergeCustomersDialog.tsx:97-99`؛ `customers_duplicates.py:314-317`) — CUST-29.
- المسح يعمل O(N) على الصفوف + مقارنات ضبابية محدودة الكتل (`:134-186`)؛ يعاد في كل تحميل صفحة وفي كل فتح للحوار — CUST-10.

### 9.2 الدمج

- إعادة توجيه 8 جداول + حساب العضو (`customers_merge.py:117-122,170-182`) وجمع الزيارات/الإنفاق/الإلغاءات/النقاط (`:124-127`).
- محمي بقفل مرتب، وفحص تعارض الهاتف قبل التغيير، وrollback عند IntegrityError (`:75-113,202-209`).
- **الفجوات:** مراجعات لا تُنقل (CUST-03)؛ دفتر ولاء غير متسق وتاريخ انتهاء النقاط لا يُدمج (CUST-04)؛ الدمج من الواجهة ينفذ POST لكل مصدر على حدة فقد ينجح بعضها ويفشل الباقي (CUST-19)؛ القيم الافتراضية في الحوار ترسل `target` لكل الحقول فيمنع تعبئة الفارغ من المصدر (CUST-20)؛ تحديث الفئة يتوقف إذا كان نظام الولاء معطلاً (`loyalty_service.py:240-242`).

### 9.3 الأرشفة والاستعادة

- الأرشفة = soft delete مع سبب ومدقق + تعطيل حساب العميل العام وإبطال توكناته (`customers.py:392-427`).
- الاستعادة تفحص تعارض الهاتف مسبقًا وتعيد تفعيل الحساب (`customers_archive.py:68-143`).
- الحذف النهائي محجوب تاريخيًا بوجود سجلات مرتبطة (`customers_archive.py:146-197`؛ `customers_bulk.py:262-375`).
- **تفاوت السياسة:** فردي = owner؛ جماعي = shift operator (يشمل cashier/manager)؛ الحذف النهائي = owner (CUST-02).
- **فقدان سياق:** الأرشفة الجماعية لا تطلب سببًا وتكتب `"bulk archive"` ثابتًا (`customers_bulk.py:94`) بينما الفردية تطلب سببًا (`CustomerDeleteDialog.tsx:53-72`).

### 9.4 الولاء

- نقاط تُكتسب عند الدفع، وتنتهي بعد `points_expiry_months` من آخر كسب (`loyalty_service.py:119-146,183-231`).
- **المسح يحدث أثناء قراءة العملاء** (list/search/get) ويقوم بـ commit داخل GET (`customers.py:97-98,121-122,199-200,215-216`؛ `loyalty_service.py:149-165`) → عرض الصفحة قد يغيّر الأرصدة ويكتب في دفتر الولاء. وبلا قفل قد يسجّل طلبان متزامنان نقطتين سلبيتين («expire») لنفس الرصيد (CUST-26).
- الفئة تُحسب من عدد الزيارات (`_tier_for_visits` — `loyalty_service.py:168-180`) لا من النقاط، وهذا يفسر ازدواجية معنى VIP (CUST-12).

### 9.5 سجل الزيارات

- `visits_count` عدّاد مخزّن يزداد عند الدفع (`loyalty_service.py:196-202,226`) ويُجمع عند الدمج (`customers_merge.py:124`).
- تصدير العملاء يعيد حساب الزيارات من جدول المواعيد (`exports.py:483-494,529-531`)، والصفحة تعرض العدّاد المخزّن (`CustomerTable.tsx:126`).
- **الأثر:** قد يختلف «عدد الزيارات» في الصفحة عن التصدير عن سجل المواعيد إذا لم تتزامن المصادر (مواعيد بلا دفع، دفع بلا موعد، تعديل يدوي، أو دمج).

### 9.6 الشرائح ومتوسط الإنفاق

- `VIP = visits_count > 10`، `منتظم = 2..10`، `جديد <= 1` (`customers.py:64-70`؛ `customers_duplicates.py:226-229`)، بينما شارة الفئة تعرض `current_tier` (gold/silver/bronze) (`CustomerTable.tsx:124,167-175`).
- «متوسط الإنفاق» = متوسط `lifetime_spend` لكل عميل وليس لكل زيارة (`customers_duplicates.py:230,246`).
- KPI والشرائح إجمالية على مستوى النظام، لكن الصفحة لا توضح ذلك بجانب القائمة المفلترة (`CustomerKpis.tsx`؛ `CustomerToolbar.tsx:50`).

### 9.7 عميل Walk-in النظامي

- POS ينشئ/يعيد استخدام عميل «Walk-in Customer» بهاتف `0000000000` (`invoices.py:1346-1354`؛ `pos_checkout_service.py:366-379`).
- القائمة والإحصاءات لا تستثنيه (`customers.py:51`؛ `customers_duplicates.py:232`) → يظهر في CRM ويحسب ضمن الإجمالي؛ وإذا أُرشف قد تُربط فاتورة جديدة بصف مؤرشف لأن البحث بالاسم لا يفلتر `is_deleted`.

---

## 10. Redesign Level

**المستوى المختار: 2 — UX Redesign**

| المستوى | التعريف | لماذا لا/نعم |
|---|---|---|
| 1 — Visual Refresh | تحسين بصري فقط | لا يكفي: مشاكل لوحة المفاتيح، الـ URL، التفويض، وسلامة الدمج ليست بصرية |
| **2 — UX Redesign** | إعادة هندسة التفاعلات والحالات والبنية المعلوماتية داخل نفس الصفحة والوحدات | **نعم:** البنية الحالية صحيحة (قائمة، فلاتر، KPIs، تكرارات، دمج، أرشفة، عروض محفوظة) لكن التفاعلات والحالات والوصولية والاتساق تحتاج إعادة تصميم |
| 3 — Full Enterprise Redesign | إعادة تصميم معمارية المنتج/البيانات والوحدات | يتجاوز نطاق صفحة واحدة ويستلزم قرارات مالك المنتج حول CRM/الاحتفاظ/الولاء |

**ما يشمله المستوى 2:** توحيد مصفوفة الأدوار، إصلاح حالات الجلب والـ URL، وصولية الصفوف والنماذج، Drawer 360، شريط تحديد صريح، دمج ذرّي بمراجعة تعارضات، وتصدير/استيراد مؤمّنين. **ما لا يشمله:** بناء نظام CRM كامل أو multi-tenant.

---

## 11. Design A | Enterprise Professional و Design B | Modern Premium 2026

### Design A | Enterprise Professional

**الوصف:** سطح مكتب إداري كثيف وهادئ: جدول بيانات هو المحور، شريط KPI رفيع، فلاتر واضحة، Drawer جانبي للسياق، وشريط إجراءات جماعية لاصق. كل الأزرار تتبع صلاحية واحدة صريحة.

```
(RTL: يُعكس الاتجاه بصريًا)
┌──────────────────────────────────────────────────────────────────────────────┐
│ [Users] سجل العملاء                         [استيراد] [تصدير] [الأرشيف] [+ عميل] │
│ إدارة قاعدة البيانات وبناء علاقات ولاء مستدامة                                   │
├──────────────────────────────────────────────────────────────────────────────┤
│ إجمالي 1,248 │ VIP 96 │ منتظم 412 │ جديد 740 │ متوسط الإنفاق 312 ج  ⚠ 3 مكرر │
├──────────────────────────────────────────────────────────────────────────────┤
│ [نشط|مؤرشف]  (الكل 1,248)(VIP 96)(منتظم 412)(جديد 740)  [بحث…………] [عروض][▦|☰] │
├──────────────────────────────────────────────────────────────────────────────┤
│ ☐  العميل                      التواصل        الزيارات  الإنفاق   الإجراءات      │
│ ────────────────────────────────────────────────────────────────────────────── │
│ ☐  (أحمد) أحمد محمد [ذهبي] #1042  0100… 0101…     12    4,500 ج   [👁][🕘][🗑]   │
│ ☐  (سارة) سارة علي  [فضي]  #1043  0101…            5    1,200 ج   [👁][🕘][🗑]   │
│ ☐  (نور) نور حسن    [برونزي]#1044  0102…            0        0 ج   [👁][🕘][🗑]   │
│ …                                                                              │
├──────────────────────────────────────────────────────────────────────────────┤
│ عرض 10 من 1,248 · صفحة 1 من 125                          ‹ 1 2 3 … 125 ›        │
└──────────────────────────────────────────────────────────────────────────────┘
[شريط لاصق عند التحديد: 3 محددون | إلغاء | أرشفة (سبب) | تصدير المحدد]
```

**Drawer 360 (يُفتح من الصف):**

```
                                      ┌────────────────────────────────────────┐
                                      │ (أحمد) أحمد محمد [ذهبي] #1042      ✕   │
                                      │ 0100… · 0101… · ahmed@example.com       │
                                      │ [نظرة][المواعيد][الفواتير][الولاء][النشاط] │
                                      │ 12 زيارة · 4,500 ج · 320 نقطة · آخر زيارة │
                                      │ آخر مواعيد/فواتير …                    │
                                      │ [تعديل] [حجز جديد] [أرشفة]              │
                                      └────────────────────────────────────────┘
```

**النموذج (Dialog):**

```
┌ إضافة/تعديل عميل ─────────────────────────────────┐
│ الاسم الأول* [………………]   اسم العائلة [………………]     │
│ الهاتف*      [010XXXXXXXX] هاتف إضافي [………………]    │
│ البريد       [………………]   ملاحظات      [………………]     │
│ ⚠ خطأ تحت كل حقل + ملخص أعلى النموذج               │
│                              [إلغاء]  [حفظ]       │
└───────────────────────────────────────────────────┘
```

**الحالات:**
- **الجدول:** Skeleton 10 صفوف أول مرة؛ عند التحديث تبقى البيانات مع شريط تقدم رفيع و`aria-busy`؛ رأس ثابت عند التمرير.
- **النموذج:** تحقق Right-to-left لكل حقل، زر حفظ معطّل حتى صحة الحد الأدنى، حماية من الإغلاق مع تغييرات غير محفوظة.
- **التحميل:** KPI placeholder، تعطيل الأزرار المرتبطة، لا مسح للبيانات السابقة.
- **الخطأ:** InlineNotice فوق الجدول + إعادة المحاولة + الاحتفاظ بآخر بيانات مع وسم «قد تكون قديمة»؛ تحذير مستقل للإحصاءات.
- **الفراغ:** «لا يوجد عملاء» + CTA إضافة/استيراد، أو «لا نتائج» + مسح الفلاتر.

**المزايا التشغيلية:** كثافة بيانات عالية، مسح بصري سريع، مسار مفاتيح واضح، طباعة/تصدير أسهل، وتكلفة أقل في الحركة.

---

### Design B | Modern Premium 2026

**الوصف:** مساحة عمل علائقية: قائمة + معاينة حية، شرائح ذكية، أوامر سريعة، وبطاقات عميل غنية بالسياق (آخر زيارة، الولاء، الإجراء التالي). الجدول يبقى متاحًا لمن يريده.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Customers               ⌘K ابحث عن عميل، فاتورة، إجراء…          [+ سريع]     │
│ [نشط][مؤرشف]  (جديد)(VIP)(منتظم)(خامل 60ي)(نقاط تنتهي) + شريحة  [بطاقات|جدول] │
├────────────────────────────────┬─────────────────────────────────────────────┤
│ 1,248 عميل · 96 VIP            │ ╭ معاينة حية ─────────────────────────────╮ │
│ ┌────────────────────────────┐ │ │ (أحمد) أحمد محمد [ذهبي] #1042             │ │
│ │ (أحمد) أحمد محمد [ذهبي]    │ │ │ آخر زيارة منذ 5 أيام · 4,500 ج · 320 نقطة │ │
│ │ 0100… · 12 زيارة · 4,500 ج │ │ │ التالي: تذكير واتساب                     │ │
│ │ [فتح] [حجز]                │ │ │ [فتح 360°] [حجز] [رسالة]                 │ │
│ └────────────────────────────┘ │ ╰──────────────────────────────────────────╯ │
│ ┌────────────────────────────┐ │ ╭ اعمل على هذه القائمة ────────────────────╮ │
│ │ (سارة) سارة علي [فضي]      │ │ │ • 3 مجموعات مكررة (5 عملاء) [مراجعة]     │ │
│ │ 0101… · 5 زيارات            │ │ │ • 18 عميلًا لم يزوروا 60 يومًا [شريحة]    │ │
│ └────────────────────────────┘ │ │ • 4 عملاء نقاطهم تنتهي هذا الشهر [عرض]   │ │
│ …                              │ ╰──────────────────────────────────────────╯ │
└────────────────────────────────┴─────────────────────────────────────────────┘
```

**موبايل:**

```
┌──────────────────────────────┐
│ [بحث العملاء……]       [+ عميل] │
│ [نشط][مؤرشف] (جديد)(VIP)… ▸   │
│ ┌──────────────────────────┐ │
│ │ (أحمد) أحمد محمد [ذهبي]   │ │
│ │ 0100… · 12 زيارة · 4,500 │ │
│ │ [فتح] [حجز] [⋯]           │ │
│ └──────────────────────────┘ │
│ [عملاء] [حجز] [POS] [المزيد]  │
└──────────────────────────────┘
```

**الحالات:**
- **الجدول/القائمة:** Skeleton بطاقات Shimmer؛ تحديث متفائل بعد الطفرات مع Rollback عند الفشل.
- **النموذج:** تعديل سريع Inline + Sheet كامل للبيانات الغنية؛ تحقق فوري.
- **التحميل:** معاينة Skeleton منفصلة عن القائمة؛ لا تجميد للصفحة.
- **الخطأ:** Banner «غير متصل» + إعادة محاولة + بيانات مخزنة مؤقتًا؛ أخطاء الطفرات Toast مع إجراء.
- **الفراغ:** إجراءات موجّهة (استيراد CSV، إضافة أول عميل، تجربة شريحة) بدل نص فقط.

**المزايا التشغيلية:** سياق علائقي أسرع، إجراءات أقل نقرات، تجربة موبايل أفضل، وتوسّع أسهل نحو CRM وتسويق وولاء.

---

### مقارنة A/B

| المعيار | Design A — Enterprise | Design B — Modern Premium |
|---|---|---|
| **الوضوح** | 9/10 — الجدول والفلاتر والـ KPIs في مسح واحد | 8/10 — المعاينة الجانبية رائعة لكنها تزيد عناصر الشاشة |
| **خطوات المهمة** | ~4: بحث → صف → Drawer → إجراء | ~3: بحث → معاينة → إجراء سريع |
| **كثافة البيانات** | عالية جدًا — مناسبة للمراجعة والتصدير | متوسطة — مناسبة للعلاقات والبطاقات |
| **الأداء المتوقع (تقدير)** | أفضل: حركة أقل، جدول افتراضي، طلبات عند الطلب | جيد: معاينة + قائمة قد تطلب بيانات إضافية عند كل تحديد |
| **قابلية التطوير** | عالية للـ ERP والإجراءات الجماعية والتقارير | عالية للـ CRM والتسويق والولاء والموبايل |
| **تكلفة التنفيذ** | M — إعادة استخدام معظم المكونات الحالية | L — تخطيط Master/Detail، شرائح ذكية، حالات تفاؤلية جديدة |

**التوصية:** **Design A كأساس تشغيلي** لأن مستخدمي الصفحة (كاشير/مدير/مالك/محاسب) يعملون على بيانات كثيفة وإجراءات جماعية وتصدير، مع **استعارة عناصر B** محددة: Drawer 360، Command Palette، شرائح مفيدة، وبطاقات موبايل. هذا يحقق المستوى 2 بأقل مخاطرة تشغيلية.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعيات | الجهد |
|---|---|---|---|---|
| 1 | Drawer 360 مع تبويبات Lazy | رؤية المواعيد/الفواتير/الولاء/النشاط دون مغادرة القائمة | `GET /customers/{id}` + hooks الموجودة (`useCustomer.ts`) | M |
| 2 | مسح تكرارات مؤجّل/مخزّن + شارة | إزالة المسح الكامل من كل تحميل | refactor `customers_duplicates` + جدول/cache + scheduler | M |
| 3 | Endpoint دمج مجموعة ذرّي | منع الدمج الجزئي وإظهار تعارضات الحقول | `customers_merge` service + tests | M/L |
| 4 | مراجعة دمج محسّنة | عرض `truncated` العام، تعارض الهاتف، واختيار القيمة الافتراضية غير الفارغة | MergeDialog + duplicates response | S |
| 5 | تدقيق PII + سجل وصول | تتبع من عدّل/قرأ بيانات العميل | ActivityLog/audit + adds to create/update | M |
| 6 | تصدير مؤمّن بالمحدد والحدود | تقليل تسريب PII | exports + policy + audit | M |
| 7 | استيراد بمعاينة وتقرير أخطاء لكل صف | جودة بيانات أعلى | imports + Frontend upload dialog | M |
| 8 | مصفوفة أدوار واحدة للواجهة والخادم | إزالة التفاوت والثغرات | deps + route-registry + tests | M |
| 9 | Saved Segments (زيارات/إنفاق/آخر زيارة/ولاء) | CRM فعلي وعروض قابلة للتكرار | saved_views payload + query params | L |
| 10 | لوحة ولاء في القائمة/التفاصيل + إصلاح الدفتر والانتهاء | اتساق ERP للولاء | loyalty_service + UI | M |
| 11 | سياسة احتفاظ وتجهيل وأداة DSAR | امتثال PDPL/GDPR | جدول/وظيفة خلفية + تدقيق | L |
| 12 | اختصارات `/` و`n` (النصوص موجودة) | سرعة ووصولية | hook واحد في الصفحة | S |
| 13 | نموذج تحديد عبر الصفحات صريح | منع أرشفة صفوف مخفية بالخطأ | Customers.tsx | S |
| 14 | اختيار أعمدة + عمود آخر زيارة + كثافة | تخصيص الجدول | CustomerTable | S |
| 15 | معالجة عميل Walk-in كنظامي | إحصاءات CRM صحيحة ومنع ربط فاتورة بأرشيف | model flag + POS resolution + stats | S/M |
| 16 | Validator هاتف مشترك | هوية موحدة | schemas + frontend | S |

---

## 13. Before / After

| المحور | Before (بالدليل) | After (متوقع نوعيًا، بلا أرقام) |
|---|---|---|
| **تفويض الـ API** | BARBER يقرأ ويكتب كل العملاء؛ صلاحيات الصفحة لا تُطبق على الـ API (`deps.py:61`؛ `customers.py:38,224,336`) | مصفوفة واحدة، رفض واضح، اختبارات لكل دور، و`ensure_page_access` |
| **الأرشفة** | فردي owner فقط، جماعي cashier/manager، سبب جماعي ثابت (`customers.py:383`؛ `customers_bulk.py:50,94`) | سياسة واحدة صريحة، سبب اختياري/إلزامي، وتأكيد موحد |
| **الدمج** | المراجعات تبقى على المصدر، دفتر الولاء غير متسق، ودمج المجموعة غير ذرّي (`customers_merge.py:117-127,202`؛ `MergeCustomersDialog.tsx:163-198`) | كل السجلات تُنقل، الدفتر والانتهاء متسقان، ودمج المجموعة إما كامل أو لا شيء |
| **الاستيراد** | NaN ينشئ «nan»، عمود ناقص يعطي 500، وملف سيئ يرجع الكل (`imports.py:66-70,84,107-109`) | تحقق صفّي، رسالة 400 دقيقة، تقرير أخطاء، وسياسة جزئي/كلي |
| **الوصولية** | `role=button` على الصفوف مع عناصر تفاعلية متداخلة؛ Labels مفقودة (`CustomerTable.tsx:130-155`؛ `CustomerFormDialog.tsx:49-70`) | صفوف دلالية، هدف واحد، أسماء وحالات صحيحة، واختبارات axe/لوحة مفاتيح |
| **حالة الـ URL** | الحالة تُكتب إلى الـ URL ولا تُقرأ منه بعد التركيب (`useCustomersList.ts:84-106,136-158`) | الـ URL مصدر الحقيقة؛ back/forward وdeep links تعمل |
| **الأداء** | مسح تكرارات كامل في كل تحميل + ILIKE بلا فهرس + تصدير كل الصفوف (`customers_duplicates.py:238`؛ `customers.py:52-63`؛ `exports.py:476`) | مسح مؤجل، فهارس trigram/FTS، وتصدير محدد/محدود |
| **الاحتفاظ بالـ PII** | أرشيف دائم + سجلات تحمل الاسم/الهاتف (`models/customer.py:96-99`؛ `customers.py:414`) | سياسة احتفاظ، تجهيل، وتنقيح سجلات |
| **الولاء** | مسح/commit داخل GET بلا قفل؛ الدمج لا ينقل الانتهاء (`customers.py:97-98`؛ `customers_merge.py:124-127`) | مسح مجدول مقفل/idempotent، ودمج كامل لأرصدة الولاء |
| **الاختبارات** | لا اختبار لصفحة القائمة أو الوصولية (`frontend/src/test/...`) | اختبارات صفحة/hook/جدول/نموذج + e2e axe |

---

## 14. Scores /10

| المحور | الدرجة | أساس التقييم |
|---|---|---|
| **UI** | **7/10** | Design system وRTL واستجابة جيدة (`CustomerHeader.tsx:65`؛ `CustomerToolbar.tsx:80-83`؛ `CustomerCards.tsx:44`)؛ خصم لخطوط 10-11px، ازدحام الإجراءات، وغياب حالات تحميل في البطاقات |
| **UX** | **6/10** | ميزات عميقة (بحث/فلاتر/عروض/تكرارات/دمج/أرشفة) لكن توجد فجوات URL، تحديد مخفي، سياسة أدوار متضاربة، و360 ناقص في القائمة |
| **Frontend** | **6/10** | تفكيك Feature-based ممتاز لكن `any` واسع، جلب يدوي بدل TanStack المتاح، سباقات، وتكرار طبقة الخدمة |
| **Backend** | **6.5/10** | تطبيع هاتف وفهرس جزئي وقفل دمج وعدّ محسّن؛ مقابل تفويض واسع، غياب تدقيق للكتابة، واستيراد هش |
| **Database** | **7/10** | فهارس مركبة وجزئية جيدة وعلاقات واضحة؛ ناقص trigram، تغطية `reviews`، اتساق دفتر الولاء، وسياسة احتفاظ |
| **Security** | **5/10** | ضوابط هوية قوية (JWT/أدوار/فهرس فريد) لكن فجوات A01 (BARBER، التفاوت الجماعي)، تصدير PII، غياب تدقيق القراءة/الاحتفاظ، وبلا rate limit على العملاء |
| **Performance** | **6/10** | ترقيم على الخادم 10 صفوف وعدّ محسّن؛ لكن مسح تكرارات كامل لكل تحميل، ILIKE بلا فهرس، وتصدير كل الصفوف. تقدير ساكن — لا قياسات |
| **Maintainability** | **6/10** | ميزة منظمة وi18n منفصل وأنواع backend جيدة؛ مقابل `any`، تسمية عربية كمفاتيح حالة، فحص أدوار خام، طبقتا عميل، واختبارات ناقصة |
| **ERP Logic** | **6.5/10** | كشف تكرار ودمج وأرشفة بمفاهيم قوية؛ مقابل ازدواجية VIP/الفئة، دفتر الولاء، المراجعات، الدمج الجزئي، وWalk-in |
| **Runtime verification** | **N/A** | لم يُشغَّل سيرفر أو اختبار أو profiling في هذه المرحلة (READ-ONLY) |

---

## 15. Prioritized Findings

**توزيع الشدات:** Critical 0 · High 7 · Medium 19 · Low 7 · **الإجمالي 33**

لا توجد مشكلة **Critical** مؤكدة: لا مسار غير مصادق أو IDOR بين مستأجرين (التطبيق أحادي الصالون)، وأخطر المسارات تتطلب توكن موظف مصادق.

### High

#### CUST-01 · تفويض الـ API أوسع من الواجهة (BARBER + صلاحيات الصفحة + غياب Rate Limit)
- **الصفحة:** `/customers` و`/api/v1/customers*`
- **التصنيف:** Security / Authorization (OWASP A01، API5)
- **الشدة:** High
- **حالة الدليل:** Verified
- **الدليل:** `backend/app/api/deps.py:61` (require_any_staff يشمل barber)؛ `backend/app/api/v1/endpoints/customers.py:38,162,210,224,336`؛ `frontend/src/app/route-registry.tsx:44,412` (الواجهة تستثني barber)؛ `backend/app/api/deps.py:77-93` (`ensure_page_access` غير مستخدم في مسارات العملاء)؛ `backend/app/core/rate_limit.py:72-100` (البنية موجودة بلا تطبيق هنا)
- **السبب الجذري:** حارس عام (`require_any_staff`) أُعيد استخدامه للقراءة والكتابة الحساسة، والواجهة هي خط الدفاع الوحيد لبعض القيود.
- **أثر الأعمال:** موظف حلاق أو مستخدم أُلغيت صلاحية صفحته يستطيع قراءة/تعديل بيانات جميع العملاء عبر الـ API؛ غياب rate limit يجعل التعداد والتصدير أسرع.
- **الحل:** تعريف مصفوفة `CUSTOMERS_READ / CUSTOMERS_WRITE` صريحة، تطبيق `ensure_page_access(current_user, "/customers")` في كل مسار، وإضافة rate limit لمسارات القائمة/البحث/التصدير.
- **الجهد النسبي:** S–M
- **الاعتماديات:** CUST-02 (قرار السياسة)، CUST-21 (اختبارات)
- **التحقق:** pytest لكل دور على كل مسار (barber 403، cashier حسب السياسة)، واختبار 429 عند تجاوز الحد.

#### CUST-02 · تفاوت أذونات الأرشفة/الاستعادة بين الفردي والجماعي
- **الصفحة:** `/customers` + `/api/v1/customers*`
- **التصنيف:** Security / Business Flow (OWASP A01، API6) + ERP Policy
- **الشدة:** High
- **حالة الدليل:** Verified
- **الدليل:** `customers.py:377-384` (`require_owner` للأرشفة الفردية)؛ `customers_bulk.py:41-51` (`require_shift_operator` للجماعية)؛ `customers_bulk.py:142-154` (الاستعادة الجماعية للكاشير/المدير)؛ `customers_archive.py:68-73` (الاستعادة الفردية owner فقط)؛ `frontend/src/pages/cashier/Customers.tsx:56-60,194-219` (شريط جماعي للكاشير/المدير)
- **السبب الجذري:** مساران كتبا بسياسيتين مختلفتين؛ تعليق الباك إند يعترف بذلك مقابل وصف «mirroring the single DELETE exactly».
- **أثر الأعمال:** موظف مكتب أمامي يستطيع أرشفة مجموعة كاملة (سبب ثابت) واستعادتها، بينما لا يستطيع أرشفة عميل واحد؛ تفاوت يُربك المستخدمين ويوسّع سطح المخاطر.
- **الحل:** قرار مالك المنتج: إما `OWNER/ADMIN/MANAGER` للفردي والجماعي، وإما `shift operator` للاثنين مع سبب إلزامي. ثم توحيد الواجهة والخادم والاختبارات.
- **الجهد النسبي:** S
- **الاعتماديات:** CUST-01
- **التحقق:** اختبار مصفوفة (cashier/manager/owner) لكل من single delete, bulk archive, single restore, bulk restore, permanent.

#### CUST-03 · الدمج لا ينقل المراجعات، والحذف النهائي لا يعدّها
- **الصفحة:** `/customers` (الدمج) + `/owner/customers/archive` (الحذف النهائي)
- **التصنيف:** Data Integrity / ERP Logic
- **الشدة:** High
- **حالة الدليل:** Verified
- **الدليل:** `backend/app/services/customer_archive_service.py:19-31` (RELATED_COUNT_SOURCES بلا Review)؛ `backend/app/models/review.py:13` (FK للعميل)؛ `customers_merge.py:117-122` (إعادة توجيه الجداول المدرجة فقط)؛ `customers_archive.py:146-189` (الحذف النهائي)
- **السبب الجذري:** أُضيف جدول `reviews` لاحقًا ولم يُضف إلى مجموعة «كل ما يبقي العميل حيًا».
- **أثر الأعمال:** بعد دمج عميلين تبقى مراجعات أحدهم على السجل المؤرشف (تاريخ مبعثر وتقييمات مفقودة في صفحة الهدف)، والحذف النهائي لعميل لديه مراجعة يفشل برسالة 409 عامة غير قابلة للتنفيذ.
- **الحل:** إضافة Review إلى RELATED_COUNT_SOURCES (أو معالجة صريحة)، واختبار دمج/حذف مع مراجعة، وسكربت إصلاح بيانات للسجلات المبعثرة.
- **الجهد النسبي:** S–M
- **الاعتماديات:** CUST-19 (اختبارات الدمج)
- **التحقق:** اختبار: إنشاء مراجعة للمصدر → دمج → المراجعة تشير للهدف؛ حذف نهائي لعميل بمراجعة يعطي رسالة محددة أو ينجح حسب السياسة.

#### CUST-04 · دمج الولاء غير متسق (دفتر النقاط + تاريخ الانتهاء + الفئة)
- **الصفحة:** `/customers` (الدمج)
- **التصنيف:** ERP Logic / Data Integrity
- **الشدة:** High
- **حالة الدليل:** Verified
- **الدليل:** `customers_merge.py:124-127` (جمع النقاط) و`:117-122` (نقل دفتر الولاء) و`:168` (تحديث الفئة)؛ `backend/app/models/loyalty_ledger.py:20-22` (`entry_type`/`points`/`balance_after`)؛ `backend/app/services/loyalty_service.py:119-146` (الانتهاء يعتمد `loyalty_points_earned_at`)
- **السبب الجذري:** الدمج يعالج الرصيد كرقم واحد بينما الولاء سلسلة قيود لها `balance_after` وتاريخ انتهاء.
- **أثر الأعمال:** تقارير/إيصالات الولاء قد تعرض رصيدًا لا يطابق الدفتر؛ نقاط مدمجة قد تنتهي مبكرًا (أو لا تنتهي أبدًا)؛ الفئة قد تبقى قديمة إذا كان نظام الولاء معطلاً.
- **الحل:** عند الدمج: تحديث `balance_after` للقيود المنقولة أو تسجيل قيد adjust، أخذ `max(loyalty_points_earned_at)`، واحتساب الفئة دائمًا (حتى مع تعطيل الولاء) أو توضيح السياسة.
- **الجهد النسبي:** M
- **الاعتماديات:** CUST-19
- **التحقق:** اختبار وحدة: مصدر 30 نقطة بتاريخ حديث + هدف 10 بتاريخ قديم → بعد الدمج الرصيد 40، التاريخ الأحدث، والدفتر قابل للتسوية؛ واختبار فئة.

#### CUST-05 · تصدير PII غير محدود وبلا تدقيق كافٍ
- **الصفحة:** `/customers` (زر التصدير)
- **التصنيف:** Security / Privacy (API4 Resource Consumption، A09)
- **الشدة:** High
- **حالة الدليل:** Verified
- **الدليل:** `backend/app/api/v1/endpoints/exports.py:463-549` (تحميل كل العملاء + تجميع كل المواعيد/الفواتير ثم فلترة Python)؛ `:1468-1520` (بلا `_guard_export_size` وبلا تفصيل عدد/فلاتر في التدقيق)؛ `:61-80` (السياسة قابلة للإطفاء)؛ `deps.py:61` (أي موظف يمرر الحارس)
- **السبب الجذري:** التصدير أُعيد استخدامه من مسار التقارير المالية دون حد صفوف أو تدقيق ثري، والسياسة إعداد وليس تشفير صلاحية.
- **أثر الأعمال:** إخراج قاعدة العملاء كاملة في ملف واحد بضغطة، مع سجل لا يبيّن ماذا خرج ولا كم صفًا؛ يزداد الخطر إن أُطفئت السياسة أو سُرقت جلسة مدير.
- **الحل:** حد أقصى للصفوف، تصدير المحدد أولًا، تسجيل (المستخدم/الفلاتر/عدد الصفوف/الوقت)، علامة مائية أو رقم إصدار في الملف، وrate limit.
- **الجهد النسبي:** M
- **الاعتماديات:** CUST-01، CUST-25
- **التحقق:** اختبار صلاحية (owner/manager/accountant/cashier)، اختبار حد الصفوف 422، واختبار ActivityLog يحوي العدد والفلاتر.

#### CUST-06 · الاستيراد: NaN يُنشئ عملاء وهميين، عمود ناقص يعطي 500، والملف كله يرجع
- **الصفحة:** `/customers` (زر الاستيراد)
- **التصنيف:** Data Integrity / Backend Error Handling
- **الشدة:** High
- **حالة الدليل:** Verified
- **الدليل:** `backend/app/api/v1/endpoints/imports.py:66-70` (`str(row[...])` بلا فحص `pd.isna`)؛ `:84` (`last_name=None` ممكن)؛ `backend/app/models/customer.py:63` (nullable=False)؛ `imports.py:57-60` رفع 400 داخل `try` ثم `:107-109` تحويله إلى 500؛ `:93` commit واحد
- **السبب الجذري:** لا تحقق صفّي قبل الإنشاء، ومعالجة الأخطاء العامة تبتلع أخطاء الـ HTTP وتلغي التمييز.
- **أثر الأعمال:** خلية اسم فارغة تُنشئ «nan»؛ خلية اسم عائلة فارغة تفشل الملف كله بـ 500؛ المستخدم لا يعرف الصف المخطئ ولا يستطيع حفظ الصفوف الصحيحة.
- **الحل:** فحص NaN وتحويله لخطأ صف، حدود طول/هاتف، إبقاء `HTTPException` تمر، تقرير `{imported, skipped, errors:[row,reason]}`، وخيار commit جزئي موثق.
- **الجهد النسبي:** S–M
- **الاعتماديات:** CUST-16
- **التحقق:** pytest: ملف فيه last_name NaN → 400/تقرير لا 500؛ missing column → 400؛ صفوف مكررة داخل الملف → skip؛ ملف صالح → العدد الصحيح.

#### CUST-07 · تفاعل متداخل غير صالح في الجدول والبطاقات (ARIA + لوحة مفاتيح)
- **الصفحة:** `/customers`
- **التصنيف:** Accessibility / Frontend
- **الشدة:** High
- **حالة الدليل:** Verified (الكود) — يحتاج تأكيدًا آليًا بـ axe/user-event
- **الدليل:** `frontend/src/features/customers/components/CustomerTable.tsx:130-155` (`tr role="button" tabIndex=0 onKeyDown` + checkbox) و`:206-244` (أزرار داخل الصف)؛ `CustomerCards.tsx:52-83` (نفس النمط)؛ غياب `focus-visible` في `CustomerTable.tsx:132-135`
- **السبب الجذري:** جعل الصف نفسه زرًا بدل وضع إجراء واحد داخله.
- **أثر الأعمال:** مستخدم الكيبورد لا يستطيع تبديل checkbox بمسافة دون فتح الحوار؛ قارئ الشاشة يفقد دلالة الجدول ويسمع أسماء خاطئة؛ امتثال WCAG 2.2 AA مكسور.
- **الحل:** إعادة الصف إلى `role="row"`، رابط/زر واضح في خلية الاسم للفتح، checkbox باسم صحيح، فصل الأزرار، وإضافة focus ring وحل لتعارض Space.
- **الجهد النسبي:** S–M
- **الاعتماديات:** CUST-22، CUST-21
- **التحقق:** اختبار Vitest: Space على checkbox لا يفتح الحوار؛ Enter على الرابط يفتح؛ axe بلا انتهاكات serious/critical.

### Medium

**CUST-08 · الـ URL مكتوب فقط (Back/Forward وDeep links) · Medium · [Verified]**
- **التصنيف:** State/UX · **الدليل:** `useCustomersList.ts:84-106,126-132,136-158`
- **السبب الجذري:** الحالة تُهيأ من `searchParams` مرة واحدة، ثم يُشتق الـ URL من الحالة فقط.
- **أثر الأعمال:** زر الرجوع يعيد كتابة نفس الصفحة؛ `?q=&page=3` يعود للصفحة 1 بعد 450ms؛ معلمات غير معروفة تُحذف.
- **الحل:** اعتماد `useSearchParams` مصدر حقيقة، أو مزامنة محمية عند تغيّر الـ URL.
- **الجهد/الاعتماديات:** S / CUST-21 · **التحقق:** Vitest MemoryRouter: deep link، back، forward.

**CUST-09 · سباق جلب القائمة (Stale response) · Medium · [Likely]**
- **التصنيف:** Frontend/Data Fetching · **الدليل:** `useCustomersList.ts:195-223` بلا `AbortController`/request id.
- **السبب الجذري:** كل تغيير في التبعيات يبدأ طلبًا جديدًا دون إلغاء السابق.
- **أثر الأعمال:** صفوف صفحة سابقة قد تظهر فوق صفحة أحدث؛ مؤشر التحميل يُطفأ من استجابة قديمة.
- **الحل:** TanStack Query (موجود أصلًا) أو AbortController + seq.
- **الجهد/الاعتماديات:** S / CUST-21 · **التحقق:** اختبار بمحاكاة استجابتين معكوستين.

**CUST-10 · مسح التكرارات الكامل في كل تحميل وفي كل فتح للحوار · Medium · [Verified]**
- **التصنيف:** Performance · **الدليل:** `customers_duplicates.py:19,37-54,217-250,253-266`؛ `useCustomersList.ts:227-233`؛ `MergeCustomersDialog.tsx:94-125`
- **السبب الجذري:** `/stats` يحسب مجموعات التكرار المتزامنة مع كل قراءة.
- **أثر الأعمال:** زمن تحميل الصفحة وفتح حوار الدمج ينمو مع عدد العملاء (تقدير ساكن، غير مقاس).
- **الحل:** مسح مؤجل/مخزّن بجدول أو cache، وإرجاع العدادات جاهزة.
- **الجهد/الاعتماديات:** M / CUST-21 · **التحقق:** اختبار زمني اصطناعي أو عدّ استعلامات؛ مراقبة p95.

**CUST-11 · البحث `%q%` على 6 أعمدة بلا Trigram/FTS · Medium · [Verified]**
- **التصنيف:** Performance/Database · **الدليل:** `customers.py:52-63`؛ `models/customer.py:29-59`
- **السبب الجذري:** wildcard في الطرفين يمنع B-tree.
- **أثر الأعمال:** بطء مع القواعد الكبيرة (تقدير، غير مقاس).
- **الحل:** `pg_trgm` + GIN للاسم/الهاتف، أو FTS، أو بحث مؤجل.
- **الجهد/الاعتماديات:** S (فهرس) / M (FTS) / قرار DBA · **التحقق:** `EXPLAIN ANALYZE` قبل/بعد على نسخة بيانات اختبار.

**CUST-12 · «VIP» له معنيان: زيارات أم فئة ولاء · Medium · [Verified]**
- **التصنيف:** ERP Logic/UX · **الدليل:** `customers.py:64-70`؛ `customers_duplicates.py:226-229`؛ `CustomerTable.tsx:124,174`؛ `utils/customer.ts:68-73`
- **السبب الجذري:** شريحة `vip` مبنية على `visits_count` بينما شارة العميل من `current_tier`.
- **أثر الأعمال:** عميل ذهبي بزيارات قليلة يغيب عن VIP، وآخر بزيارات كثيرة يظهر VIP وهو برونزي؛ قرارات تسويق/خصومات مربكة.
- **الحل:** تسمية الشريحة «كثيف الزيارات» أو توحيدها مع الفئة، وإظهار البعدين.
- **الجهد/الاعتماديات:** S · **التحقق:** اختبار يثبت أن عميل gold بزيارات 3 يظهر تحت الفئة الصحيحة.

**CUST-13 · الفئات المخصصة تُعرض كبرونزي · Medium · [Verified]**
- **التصنيف:** ERP Logic/UI · **الدليل:** `utils/customer.ts:61-66` (`return "bronze"` كافتراضي)
- **السبب الجذري:** `normalizeTier` يعرف ثلاث فئات فقط بينما الإعدادات تقبل أسماء مخصصة (`loyalty_service.py:14-30`).
- **أثر الأعمال:** عميل «Platinum» يظهر «برونزي» على البطاقة والتفاصيل.
- **الحل:** fallback محايد يعرض الاسم الخام، أو خريطة فئات ديناميكية من الإعدادات.
- **الجهد/الاعتماديات:** S / لا شيء · **التحقق:** اختبار لاسم مخصص.

**CUST-14 · الأرشيف قابل للقراءة والتعديل عبر `GET/PUT /customers/{id}` · Medium · [Verified]**
- **التصنيف:** Backend/Authorization · **الدليل:** `customers.py:206-217,331-374` بلا شرط `is_deleted`.
- **السبب الجذري:** مسارات التفاصيل لا تميز النشط من المؤرشف.
- **أثر الأعمال:** فتح رابط `/customers/{archivedId}` يعرضه كأنه نشط ويسمح بتعديله؛ التعديل قد يصطدم بالفهرس الفريد.
- **الحل:** 404/410 للأرشيف في المسار العام، أو استجابة أرشيف خاصة، ومنع PUT على المؤرشف.
- **الجهد/الاعتماديات:** S · **التحقق:** pytest بصف مؤرشف → 404/410 PUT 409.

**CUST-15 · تدقيق ناقص: الكتابة على PII بلا سجل، والعمليات الهدامة تُدقّق خارج المعاملة · Medium · [Verified]**
- **التصنيف:** Security/Logging (A09) · **الدليل:** `customers.py:220-374` بلا `audit_log`؛ `:429-438` بعد commit؛ `customers_merge.py:202-220`؛ `customers_bulk.py:124-134`؛ `audit.py:95-120` يبتلع الفشل.
- **السبب الجذري:** التدقيق أُضيف لبعض مسارات الحذف فقط كطبقة لاحقة.
- **أثر الأعمال:** تغيير الهاتف/البريد لا يُتبع، وفشل التدقيق لا يوقف الحذف/الدمج.
- **الحل:** `audit_log_atomic` داخل المعاملة لكل mutation مع diff مُنقّى.
- **الجهد/الاعتماديات:** M / CUST-25 · **التحقق:** اختبار يحاكي فشل التدقيق → rollback.

**CUST-16 · تحقق هاتف/بريد/ملاحظات غير متطابق بين الواجهة والخادم · Medium · [Verified]**
- **التصنيف:** Validation/Data Quality · **الدليل:** `schemas/customer.py:8-22`؛ `CustomerFormDialog.tsx:71-85,92-106`؛ `models/customer.py:64,78-79`
- **السبب الجذري:** لا مخطط تحقق مشترك؛ الواجهة تقطع 11 رقمًا والخادم يقبل أي 5-30 حرفًا.
- **أثر الأعمال:** هواتف غير صالحة/مكررة بكتابة مختلفة، ورفض أرقام دولية صالحة من الواجهة؛ احتمال 500 على Postgres لنص طويل.
- **الحل:** Validator مشترك + قيود Pydantic (`pattern`, `EmailStr`, `max_length`) مطابقة للقاعدة.
- **الجهد/الاعتماديات:** S / CUST-06 · **التحقق:** اختبارات حدود 422 + واجهة تقبل +20.

**CUST-17 · فحص أدوار بنصوص خام بدل `normalizeRole` · Medium · [Verified]**
- **التصنيف:** Frontend/Maintainability + Authorization UI · **الدليل:** `Customers.tsx:53-60`؛ `CustomerArchive.tsx:52-58`؛ `CustomerScopeTabs.tsx:27`؛ بينما `lib/access/roles.ts:36-75` يوفر التطبيع والـ aliases.
- **السبب الجذري:** مقارنات `user.role === "owner"` محلية.
- **أثر الأعمال:** دور `SUPER_ADMIN` أو `OWNER` بحروف كبيرة يمر عبر الراوتر لكن تختفي عنه أزرار الدمج/الأرشيف/الجماعي.
- **الحل:** `hasRoleAccess`/`isOwnerLike` من الملف المشترك.
- **الجهد/الاعتماديات:** S / CUST-01 · **التحقق:** اختبار بأدوار uppercase وalias.

**CUST-18 · تحديد عبر الصفحات بلا نطاق صريح أو زر مسح · Medium · [Verified]**
- **التصنيف:** UX/ERP
- **الدليل:** `Customers.tsx:64,126-148,194-219` — `selectedIds` لا يُعاد ضبطه عند تغيير الصفحة/الفلتر، وزر الشريط يبدّل «تحديد الكل/إلغاء» فقط عندما يكون الحجم مساويًا لعدد الصفحة.
- **السبب الجذري:** نموذج تحديد ضمني بلا تمثيل للنطاق (صفحة/فلاتر/الكل).
- **أثر الأعمال:** أرشفة صفوف من صفحات أخرى دون رؤيتها؛ عند تحديد جزئي لا يوجد زر «إلغاء» واضح.
- **الحل:** شريط يوضح «محدد من الصفحة/من كل النتائج» + إلغاء دائم، وإعادة الضبط عند تغيير الفلتر.
- **الجهد/الاعتماديات:** S · **التحقق:** اختبار: تحديد صفحة 1 → الانتقال لصفحة 2 → الشريط يوضح النطاق والأرشفة تحترمه.

**CUST-19 · دمج المجموعة سلسلة commits مستقلة (Partial merge) · Medium · [Verified]**
- **التصنيف:** ERP Logic/Transactions · **الدليل:** `MergeCustomersDialog.tsx:163-198` (POST لكل مصدر)؛ `customers_merge.py:202-203` (commit لكل طلب).
- **السبب الجذري:** الحلقة على المصادر في الواجهة بدل معاملة واحدة في الخلف.
- **أثر الأعمال:** إذا فشل مصدر ثالث بعد نجاح الأولين، المجموعة تبقى نصف مدموجة والرسالة تقول فشل.
- **الحل:** endpoint `POST /customers/merge-group` بمعاملة واحدة، أو خطة دمج تُرسل مرة واحدة.
- **الجهد/الاعتماديات:** M / CUST-04 · **التحقق:** محاكاة فشل المصدر الثاني → لا تغييرات.

**CUST-20 · اختيارات الحقول الافتراضية في الدمج تمنع تعبئة الفارغ من المصدر · Medium · [Verified]**
- **التصنيف:** ERP Logic/UX · **الدليل:** `MergeCustomersDialog.tsx:100-114` (الافتراضي target لكل الحقول)؛ `:171-182` (يرسل target صريحًا)؛ `customers_merge.py:143-166` (target الصريح يمنع التعبئة).
- **السبب الجذري:** الحوار يرسل قرارًا صريحًا لكل حقل حتى لو لم يمسّه المستخدم.
- **أثر الأعمال:** دمج عميل بلا بريد مع آخر لديه بريد ينتج هدفًا بلا بريد إن لم ينتبه المستخدم.
- **الحل:** الافتراضي اختيار القيمة غير الفارغة، أو عدم إرسال الحقول غير المعدلة.
- **الجهد/الاعتماديات:** S / CUST-19 · **التحقق:** اختبار: target email فارغ، source email موجود → بعد الدمج target يحمل البريد.

**CUST-21 · تغطية اختبارات أمامية غائبة لصفحة العملاء · Medium · [Verified]**
- **التصنيف:** Testing · **الدليل:** `frontend/src/test/` يحتوي فقط `mergeCustomersDialog` و`duplicatesAlert` و`customerArchive` و`customerInvoiceDetails`؛ لا اختبار للصفحة/hook/الجدول/النموذج؛ `frontend/src/test/a11y/e2e/` بلا customers.
- **السبب الجذري:** الاختبارات ركزت على مكونات ثانوية بدل المسار الرئيسي.
- **أثر الأعمال:** أي إعادة تصميم قد تكسر البحث/الترقيم/الوصولية بلا اكتشاف.
- **الحل:** اختبارات صفحة وhook وa11y + e2e axe.
- **الجهد/الاعتماديات:** M · **التحقق:** `npm run test:run` و`npm run playwright:a11y`.

**CUST-22 · أسماء ووصول وتسميات مفقودة للعناصر التفاعلية · Medium · [Verified]**
- **التصنيف:** Accessibility · **الدليل:** `CustomerToolbar.tsx:81-136` (لا label/aria-pressed)؛ `CustomerFormDialog.tsx:49-70` (labels غير مرتبطة)؛ `CustomerTable.tsx:154` و`CustomerCards.tsx:81` (أسماء checkbox خاطئة).
- **السبب الجذري:** التركيز على الشكل دون عقد الوصولية.
- **أثر الأعمال:** مستخدمو قارئات الشاشة لا يعرفون وظيفة الأزرار/الحقول.
- **الحل:** labels مرتبطة، `aria-pressed` لأزرار العرض، أسماء checkbox صحيحة، وأيقونات `aria-hidden`.
- **الجهد/الاعتماديات:** S / CUST-07 · **التحقق:** axe + testing-library `getByRole`.

**CUST-23 · تباين/حجم خطوط 10-11px يحتاج تحقق AA · Medium · [Needs Testing]**
- **التصنيف:** Accessibility/Visual · **الدليل:** `utils/customer.ts:39-50` (`text-slate-400` على `bg-slate-400/10`)؛ `CustomerTable.tsx:167-175` (شارة 10px)؛ أحجام `text-[10px]/[11px]` واسعة (مثل `CustomerToolbar.tsx:58`).
- **السبب الجذري:** أحجام مطلقة صغيرة وألوان شارات منخفضة التباين.
- **أثر الأعمال:** صعوبة قراءة على الشاشات الملوّنة/الضعيفة البصر، واحتمال فشل 1.4.3.
- **الحل:** رفع الحجم الأدنى إلى 12px، تعيين tokens بتباين AA، وفحص axe/Color Contrast.
- **الجهد/الاعتماديات:** S / CUST-21 · **التحقق:** axe + قياس تباين يدوي.

**CUST-24 · النصوص العربية مفتاح حالة/URL/عرض محفوظ · Medium · [Verified]**
- **التصنيف:** i18n/Maintainability · **الدليل:** `constants.ts:7`؛ `useCustomersList.ts:20-25,74-79`؛ `Customers.tsx:124,244-251`
- **السبب الجذري:** استخدام التسمية المعروضة كهوية منطقية.
- **أثر الأعمال:** تغيير ترجمة أو لغة يكسر الفلترة/العروض المحفوظة؛ الـ URL يعتمد العربية.
- **الحل:** enum مستقر `all|vip|regular|new` في الحالة والـ URL والعرض، والترجمة عند العرض فقط.
- **الجهد/الاعتماديات:** S/M · **التحقق:** اختبار تبديل اللغة يحافظ على الفلتر والعرض المحفوظ.

**CUST-25 · احتفاظ دائم بـ PII ونسخها في السجلات · Medium · [Verified]**
- **التصنيف:** Privacy/Compliance · **الدليل:** `models/customer.py:96-99` (soft delete)؛ `customers_archive.py:146-189` (الحذف النهائي محجوب بالعلاقات)؛ `customers.py:414` و`customers_archive.py:127` (الاسم/الهاتف في الوصف)؛ `customers_archive.py:162-165,190-196` (snapshot الهاتف في التدقيق).
- **السبب الجذري:** لا سياسة احتفاظ/تجهيل، والتدقيق يخزن PII خامًا.
- **أثر الأعمال:** طلب حذف بيانات عميل قد لا ينفذ، وتتراكم نسخ PII في السجلات.
- **الحل:** مدة احتفاظ، تجهيل الحقول عند الانتهاء، purge وظيفي، تنقيح السجلات، وأداة DSAR.
- **الجهد/الاعتماديات:** L / قرار المالك · **التحقق:** اختبار وظيفة purge + مراجعة سجلات.

**CUST-26 · مسح نقاط الولاء داخل GET بلا قفل (Race) · Medium · [Verified]**
- **التصنيف:** ERP Logic/Concurrency · **الدليل:** `customers.py:97-98,121-122,199-200,215-216`؛ `loyalty_service.py:119-165`
- **السبب الجذري:** كتابة مشتقة من حالة مقروءة أثناء طلب قراءة.
- **أثر الأعمال:** صفحة عرض قد تصفّر نقاطًا وتكتب قيود expire؛ طلبان متزامنان قد يسجّلان خصمين لنفس الرصيد.
- **الحل:** مهمة مجدولة بقفل صف/idempotent، وإزالة الكتابة من GET.
- **الجهد/الاعتماديات:** M / CUST-04 · **التحقق:** اختبار توازٍ أو محاكاة طلبين + قيد واحد.

### Low

**CUST-27 · تغذية تحميل غير متسقة · Low · [Verified]**
- **التصنيف:** UI/UX · **الدليل:** `CustomerToolbar.tsx:23,32` (loading غير مستخدم)؛ `Customers.tsx:313-329` (البطاقات بلا حالة)؛ `CustomerTable.tsx:134` (تعتيم فقط).
- **السبب/الأثر:** لا مؤشر أثناء تحديث عرض البطاقات → بيانات قديمة تبدو حديثة ونقر مزدوج.
- **الحل/الجهد:** حالة Busy موحدة/Overlay + تعطيل الإجراءات — S · **التحقق:** اختبار يوقف الاستجابة ويرى المؤشر.

**CUST-28 · إحصاءات قديمة بعد أرشفة فردية · Low · [Verified]**
- **التصنيف:** State/Consistency · **الدليل:** `useCustomerDialogs.tsx:109-149` (إزالة محلية فقط، بلا `refreshAll` عند النجاح)؛ `useCustomersList.ts:225-233`.
- **السبب/الأثر:** العدادات والـ KPIs لا تنقص حتى إعادة تحميل.
- **الحل/الجهد:** تحديث الإحصاءات أو خصم متفائل — S · **التحقق:** اختبار: أرشفة → total ينقص.

**CUST-29 · اقتطاع مجموعات التكرار غير معروض في حوار الدمج · Low · [Verified]**
- **التصنيف:** UX/ERP · **الدليل:** `MergeCustomersDialog.tsx:97-99` (يقرأ groups فقط)؛ `customers_duplicates.py:267,314-317` (`max_groups`/`truncated`).
- **السبب/الأثر:** التنبيه يقول عدد المجموعات الكلي والحوار يعرض 50 فقط → يظن المستخدم أنه أنهى كل التكرار.
- **الحل/الجهد:** عرض `truncated` العام + زر «مزيد» — S · **التحقق:** استجابة truncated تظهر النص.

**CUST-30 · أرشفة جماعية بلا سبب وبنجاح «0 عميل» · Low · [Verified]**
- **التصنيف:** UX/Audit · **الدليل:** `Customers.tsx:377-403` (لا حقل سبب)؛ `customers_bulk.py:94` (سبب ثابت)؛ `useCustomerDialogs.tsx:165-170` (Toast يظهر حتى عند 0).
- **السبب/الأثر:** فقدان سياق التدقيق ورسالة نجاح مضللة عند كل المعرّفات متخطاة.
- **الحل/الجهد:** سبب اختياري في الحوار + رسالة تفرق بين المؤرشف والمتخطى — S · **التحقق:** اختبار: كل المعرّفات مؤرشفة → رسالة «لا شيء» لا نجاح.

**CUST-31 · واجهة غير موصولة: أقسام التفاصيل، تصدير CSV، والاختصارات · Low · [Verified]**
- **التصنيف:** Maintainability · **الدليل:** `Customers.tsx:341-348` (الحوار بلا logs/invoices وloading=false)؛ `CustomerHeader.tsx:68-76` (Excel فقط) مقابل `useCustomersList.ts:119-123`؛ `customers.json:165-173` بلا أي مستخدم.
- **السبب/الأثر:** كود وميزات تبدو موجودة لكنها غير قابلة للوصول؛ صيانة مربكة وتوقعات كاذبة.
- **الحل/الجهد:** توصيلها أو حذفها — S · **التحقق:** اختبار وجود زر CSV/التبويبات أو حذف المكونات.

**CUST-32 · عميل Walk-in النظامي داخل CRM · Low · [Verified]**
- **التصنيف:** ERP Logic/Data · **الدليل:** `invoices.py:1346-1354`؛ `pos_checkout_service.py:366-379`؛ `customers.py:51` و`customers_duplicates.py:232` (لا استثناء).
- **السبب/الأثر:** عميل تقني يُعد ويظهر ضمن الإجمالي؛ البحث بالاسم بلا `is_deleted` قد يعيد صفًا مؤرشفًا وترتبط به فاتورة جديدة.
- **الحل/الجهد:** علم `is_system` واستثناؤه من CRM والإحصاءات + حل دائم للنشط — S/M · **التحقق:** اختبار: لا يظهر Walk-in في القائمة، وفاتورة جديدة ترتبط دائمًا بنشط.

**CUST-33 · طفرة على paginator داخل useMemo · Low · [Verified]**
- **التصنيف:** Frontend/Maintainability · **الدليل:** `CustomerPagination.tsx:28-35`.
- **السبب/الأثر:** `useMemo` بديون فارغة ثم تعديل كائن — نمط مضاد قد يفسد عند تغيير الـ props بدون إعادة تركيب.
- **الحل/الجهد:** تمرير الحالة مباشرة للمكوّن المشترك أو إعادة إنشاء الـ paginator — S · **التحقق:** اختبار تغيير totalCount/page.

---

## 16. Implementation Impact

| الحزمة | الواجهة | الخادم | الجداول/الترحيلات | العقود | المخاطر |
|---|---|---|---|---|---|
| **A. مصفوفة الأدوار** | `Customers.tsx`, `CustomerArchive.tsx`, `CustomerScopeTabs.tsx`, `route-registry.tsx` | `deps.py`, `customers.py`, `customers_bulk.py`, `customers_archive.py`, `customers_merge.py`, `exports.py`, `imports.py` | لا شيء | لا كسر إن أبقينا aliases؛ قد نضيف حراسًا أدق | S–M؛ يتطلب قرار مالك المنتج |
| **B. سلامة الدمج/الأرشيف** | `MergeCustomersDialog.tsx` | `customer_archive_service.py`, `customers_merge.py`, `customers_bulk.py`, `customers_archive.py` | `reviews`, `loyalty_ledger_entries` (بيانات فقط؛ لا migration) | endpoint دمج مجموعة جديد اختياري | M؛ يحتاج سكربت إصلاح بيانات |
| **C. اتساق الولاء** | `CustomerDetailsDialog.tsx`, `MergeCustomersDialog.tsx` | `loyalty_service.py`, `customers_merge.py` | `loyalty_ledger_entries`, `customers.loyalty_points_earned_at` | لا تغيير عام | M–H؛ يتطلب قفل/idempotency |
| **D. الاستيراد/التصدير** | `CustomerHeader.tsx`, `importService.ts`, `useCustomersList.ts` | `imports.py`, `exports.py` | لا شيء (حدود فقط) | قد يتغير شكل تقرير الاستيراد (إضافي) | M؛ اختبارات ملفات |
| **E. الوصولية** | `CustomerTable.tsx`, `CustomerCards.tsx`, `CustomerToolbar.tsx`, `CustomerFormDialog.tsx` | لا شيء | لا شيء | لا شيء | S–M؛ اختبارات axe |
| **F. الحالة والجلب** | `useCustomersList.ts` (استبدال يدوي بـ TanStack Query أو Abort) | لا شيء | لا شيء | لا شيء | M؛ إعادة كتابة سلوك الصفحة |
| **G. الأداء** | عرض معاينة/مؤشرات | `customers_duplicates.py` + cache/job | جدول cache/job + فهارس trigram (migration اختيارية) | لا كسر | M–L؛ تحتاج قياسًا قبل/بعد |
| **H. التدقيق والاحتفاظ** | سجل نشاط العميل | `customers.py`, `customers_merge.py`, `customers_bulk.py`, `audit.py` | `activity_logs` (بيانات)، وظيفة purge | إضافة أحداث تدقيق | M–L؛ قرار امتثال |
| **I. الاختبارات** | 4 ملفات جديدة على الأقل | ملفات pytest جديدة | لا شيء | لا شيء | M؛ يجب أن تسبق أي تغيير |

**ملفات لا تحتاج تغييرًا:** `apiAdapter.ts`, `api.ts` (إلا إن أردنا استبدال الجلب بـ TanStack)، `member_account.py`، `saved_view.py`.

---

## 17. Tests & Rollback

### 17.1 اختبارات القبول المقترحة (لم تُنفذ)

| # | الاختبار | النوع | ما يثبته |
|---|---|---|---|
| 1 | `test_customer_access_matrix.py` | pytest | BARBER 403 على كل مسار؛ كل دور حسب المصفوفة الجديدة؛ single/bulk متسقان |
| 2 | `test_customer_merge_integrity.py` | pytest | مراجعة + دفتر ولاء + `loyalty_points_earned_at` تُنقل/تتسق؛ فشل مصدر لا يترك أثرًا |
| 3 | `test_customer_import_errors.py` | pytest | NaN → خطأ صف/400 لا 500؛ missing column 400؛ تقرير صفوف؛ ملف صالح |
| 4 | `test_customer_export_security.py` | pytest | سياسة التصدير؛ حد الصفوف؛ ActivityLog يحوي العدد والفلاتر |
| 5 | `test_customer_archive_metadata.py` | pytest | archived GET/PUT ممنوع أو مميز؛ restore conflict 409 |
| 6 | `customersPage.test.tsx` | Vitest | تحميل/خطأ/فراغ/بحث debounced/ترقيم من الهيدر |
| 7 | `customersUrlState.test.tsx` | Vitest + MemoryRouter | deep link، back، forward، حفظ الفلتر بعد تبديل اللغة |
| 8 | `customersA11y.test.tsx` | Vitest + axe | بلا انتهاكات serious/critical؛ Space على checkbox لا يفتح الحوار؛ أسماء الأدوار |
| 9 | `customers-a11y.spec.ts` | Playwright + axe | فحص الصفحة الحقيقية بأدوار cashier وowner |
| 10 | `test_customer_stats_query_budget.py` | pytest | `/stats` لا يحمّل كل الأعمدة/الصفوف أكثر من الحد المقبول (أو يستخدم cache) |

### 17.2 الانحدار القائم

- Backend: `test_customers.py`, `test_customer_write.py`, `test_customer_merge_fields.py`, `test_customer_restore_conflicts.py`, `test_customer_bulk_aliases.py`, `test_customer_detail_filters.py`, `test_frontdesk_wave_fixes.py`, `test_authorization_audit.py`.
- Frontend: `mergeCustomersDialog.test.tsx`, `duplicatesAlert.test.tsx`, `customerArchive.test.tsx`, `customerInvoiceDetails.test.tsx`, `i18n.test.ts`.
- أوامر التحقق (تُنفَّذ لاحقًا بإذن، لا الآن): `cd backend && pytest ...`؛ `cd frontend && npm run test:run` و`npm run typecheck` و`npm run lint:a11y` و`npm run playwright:a11y`.

### 17.3 Rollback

1. **لا migrations هدّامة:** كل التغييرات الأساسية كود + بيانات؛ فهارس trigram اختيارية ومتاحة `DROP INDEX` في ترحيل تراجعي.
2. **Feature flags/مكوّنات قديمة:** إبقاء `CustomerTable`/`CustomerToolbar` القديمة خلف علم حتى يثبت الجديد (خاصة Drawer 360).
3. **توافق الـ API:** الإبقاء على aliases القديمة وعدم كسر شكل الاستجابة؛ إضافة `merge-group` دون حذف `/{id}/merge`.
4. **إصلاح بيانات آمن:** سكربتات idempotent مع `--dry-run` ونسخة احتياطية قبل أي تحديث لمراجعات/دفتر ولاء.
5. **معايير التراجع:** فشل اختبارات الأدوار أو الدمج، أو تدهور زمن الصفحة p95 بعد القياس، أو زيادة أخطاء 5xx → إعادة العلم للقديم.
6. **لا حذف PII في مرحلة التنفيذ الأولى:** سياسة الاحتفاظ تُطبّق بعد موافقة صريحة فقط.

---

## 18. Approval Required

**لا يبدأ التنفيذ قبل حسم القرارات التالية:**

1. **اعتماد المستوى 2 (UX Redesign)** — recommended default: نعم.
2. **اتجاه التصميم:** Design A كأساس مع عناصر B (موصى به) أم B كاملة؟
3. **سياسة الأدوار:** من يملك الأرشفة والاستعادة؟
   - الخيار الموصى به: `OWNER/ADMIN/MANAGER` للأرشفة والاستعادة الفردية والجماعية، `OWNER/ADMIN` للحذف النهائي.
   - بديل تشغيلي: إبقاء CASHIER للأرشفة الجماعية مع زر Undo فقط، ومنعه من الاستعادة في الأرشيف.
4. **BARBER:** تأكيد منعه من كل مسارات العملاء (القراءة والكتابة) — التوصية: نعم، مع استثناء قراءة الحجز الخاص إن احتاج.
5. **مبدأ الصفحات المخصصة:** هل يُطبَّق `ensure_page_access` على العملاء (يوافق عليه؟) — التوصية: نعم.
6. **الاحتفاظ بالـ PII:** مدة الاحتفاظ بعد الأرشفة، ما يُجهَّل، ومن يحق له الحذف النهائي (PDPL/GDPR). التوصية: مدة صريحة + تجهيل + أداة DSAR.
7. **التحقق من الهاتف:** مصري فقط (11 رقمًا) أم E.164 دولي؟ التوصية: تخزين E.164 مع عرض محلي.
8. **سياسة الاستيراد:** commit جزئي للصفوف الصحيحة أم ملف كامل أو لا شيء؟ التوصية: تقرير صفّي مع افتراضي «كل شيء أو لا شيء» وخيار صريح للجزئي.
9. **الأداء:** هل نعتمد مسح التكرارات المؤجل (cache/job) الآن أم لاحقًا؟ هل نضيف trigram migration؟
10. **تغييرات العقود:** الموافقة على إضافة تقرير استيراد منسق، سبب للأرشفة الجماعية، وendpoint دمج مجموعة.
11. **التدقيق:** الموافقة على إلزام تدقيق كل تعديل PII (سيزيد حجم `activity_logs`).
12. **إذن التنفيذ:** لا يُعدّل أي ملف مصدر حتى موافقة صريحة وبدء جلسة تنفيذ منفصلة.

---

*نهاية التقرير — أُعدّ في مرحلة READ-ONLY، دون تشغيل اختبارات أو سيرفرات أو تعديل بيانات.*

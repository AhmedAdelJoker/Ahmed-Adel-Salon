# تدقيق هندسي شامل — صفحة `/invoices` (الفواتير)

| البند | القيمة |
|---|---|
| المشروع | Salon Management Pro |
| التاريخ | 2026-12-15 |
| الفرع / الـ commit | `security/postgres-hardening` / `288d485` |
| النطاق | صفحة `/invoices` فقط، مع تتبّع تبعياتها حتى الـ API والخدمات والجداول والصلاحيات والاختبارات |
| المنهج | READ-ONLY: قراءة كود فقط. لم تُشغّل اختبارات، ولا سيرفرات، ولا migrations، ولم تُعدّل أي ملفات عدا هذا التقرير |
| قاعدة الأدلة | كل ادعاء جوهري مسنود بـ `file:line` من الكود الحالي عند الـ commit أعلاه |
| وسيلة الإثبات | `[Verified]` من الكود، `[Likely]` مسار كود + سلوك منصة معروف يحتاج تشغيلًا، `[Needs Testing]` يحتاج تنفيذًا، `[Recommendation]` تحسين مقترح |

> التقرير السابق `docs/reports/PAGE_AUDIT_INVOICES.md` قُرئ كسياق فقط. تحقّقتُ من كل ادعاء وارد هنا من جديد في الكود الحالي، وبعض ادعاءات التقرير السابق (مثل QR في حوار التفاصيل، أو أن بطاقات الإحصاء قابلة للنقر) لا يسندها الكود الحالي.

---

## الملخص التنفيذي

الصفحة ناضجة وظيفيًا: قائمة من جهة الخادم، ملخص للفترة كاملة، فلاتر محفوظة في الـ URL، تصدير CSV مقسّم لصفحات، تحديد متعدد، طباعة حرارية وA4، توليد PDF وإرسال WhatsApp، وسير عمل طلبات تعديل بموافقة مدير. الضوابط الخلفية الجيدة (Idempotency, قفل الشهر, قفل الوردية, فصل مقدم الطلب عن الموافق) موجودة فعلًا.

أهم ثلاث مخاطر بعد التدقيق:

1. **INV-01 (High):** دور `ACCOUNTANT` المفروض أنه read-only يستطيع إنشاء طلبات تعديل فاتورة (خصم/طريقة دفع/إلغاء) عبر endpoint كتابة يستخدم بوابة قراءة، والواجهة تعرض له الإجراء أيضًا.
2. **INV-02 (High):** فحص قفل الشهر في مسار التعديلات يستخدم الشهر بـ UTC بدل توقيت الصالون، خلافًا لمكان آخر في نفس المشروع يعالج المشكلة صراحة؛ ما يسمح بتجاوز/رفض خاطئ عند حدود الشهر.
3. **INV-03 (High):** الموافقة على `partial_return` أو تغيير طريقة الدفع تعدّل `invoices` فقط ولا تلمس صفوف `invoice_payments` التي هي المصدر المعتمد لنقد الدرج والإيراد المحصّل؛ فينحرف الدرج والتقارير بمقدار المبلغ المرتجع.

الدرجات المختصرة: UI 7.5 · UX 6.5 · Frontend 6.5 · Backend 7 · Database 7.5 · Security 6.5 · Performance 7 · Maintainability 6 · ERP Logic 6.

---

## 1. Page Identity

| البند | الوصف |
|---|---|
| الاسم | الفواتير — `Invoices` |
| المسار | `/invoices` (`frontend/src/app/route-registry.tsx:427`) |
| الوظيفة | سجل الفواتير النهائية للفترة المحددة: عرض/بحث/فلترة/ترتيب/ترقيم من الخادم، ملخص مبيعات، تفاصيل فاتورة، إعادة طباعة حرارية أو A4، تنزيل/عرض PDF، إرسال PDF عبر WhatsApp، طلب تعديل (خصم/طريقة دفع/إلغاء)، تحديد متعدد وتصدير CSV، والانتقال إلى الأرشيف ومركز الموافقات ونقطة البيع |
| المستخدمون | `OWNER`, `ADMIN`, `MANAGER`, `CASHIER`, `ACCOUNTANT` عبر `ROLES.FRONT_DESK_ACC` (`route-registry.tsx:44`, `:429`). لا يشمل `BARBER` |
| ملف الصفحة | `frontend/src/pages/cashier/Invoices.tsx` (482 سطرًا) |
| ملفات مرتبطة | `frontend/src/features/invoices/**` (hook + toolbar + table + pagination + dialogs + utils + print), `frontend/src/features/invoice-archive/**`, `frontend/src/services/invoiceService.ts`, `frontend/src/lib/print/receipt.ts`, `frontend/src/lib/print/a4.ts` |
| الـ API | `backend/app/api/v1/endpoints/invoices.py`, `backend/app/api/v1/endpoints/invoice_adjustment_requests.py` |
| الخدمات | `invoice_number_service.py`, `pdf_service.py`, `pos_checkout_service.py`, `manager_approval_service.py`, `loyalty_service.py`, `inventory_service.py`, `cash_settlement_service.py`, `financial_policy.py` |
| الجداول الرئيسية | `invoices`, `invoice_items`, `invoice_payments`, `invoice_adjustment_requests`, `invoice_counters`, `month_closures`, `customers`, `employees`, `users`, `notifications`, `cash_transactions`, `loyalty_ledger_entries`, `inventory_logs` |

---

## 2. Dependency Map

| الطبقة | العنصر | الموقع |
|---|---|---|
| Page | `Invoices` composition | `frontend/src/pages/cashier/Invoices.tsx:41-460` |
| Components | `InvoicesToolbar` | `frontend/src/features/invoices/components/InvoicesToolbar.tsx` |
| Components | `InvoicesTable` + `RowActions` + `LoadingSkeleton` | `frontend/src/features/invoices/components/InvoicesTable.tsx` |
| Components | `InvoicesPagination` | `frontend/src/features/invoices/components/InvoicesPagination.tsx` |
| Components | `InvoiceDetailsDialog`, `AdjustmentRequestDialog` | `frontend/src/features/invoices/components/InvoicesDialogs.tsx` |
| Components | `SavedViewsMenu` | `frontend/src/features/operational-reports` |
| Hook / State | `useInvoicesData` (URL state, fetching, filters, sort, selection, export, actions) | `frontend/src/features/invoices/hooks/useInvoicesData.ts` |
| Services | `api` (axios) مباشرة، `apiAdapter.adaptList` | `frontend/src/services/api.ts`, `frontend/src/services/apiAdapter.ts` |
| Services | `invoiceService.ts` (موجود لكن غير مستخدم في هذه الصفحة) | `frontend/src/services/invoiceService.ts:4-44` |
| API | `GET /api/v1/invoices` | `backend/app/api/v1/endpoints/invoices.py:1115-1261` |
| API | `GET /api/v1/invoice-adjustment-requests` | `backend/app/api/v1/endpoints/invoice_adjustment_requests.py:479-505` |
| API | `POST /api/v1/invoices/{invoice_id}/adjustment-requests` | `invoice_adjustment_requests.py:508-590` |
| API | `GET /api/v1/invoices/{invoice_id}/pdf` | `invoices.py:1303-1315` |
| API | `POST /api/v1/invoices/{invoice_id}/send-whatsapp-pdf` | `invoices.py:1317-1337` |
| API (تبعية) | `POST /invoice-adjustment-requests/{id}/approve|reject` | `invoice_adjustment_requests.py:691-708` |
| Backend service | `generate_invoice_no` | `backend/app/services/invoice_number_service.py:20-92` |
| Backend service | `generate_invoice_pdf` | `backend/app/services/pdf_service.py:29-...` |
| Backend service | `PosCheckoutService` (تسعير/إجماليات/دفع عند الإنشاء من POS) | `backend/app/services/pos_checkout_service.py` |
| Backend service | `consume_manager_approval` | `backend/app/services/manager_approval_service.py:175-...` |
| Backend service | `update_customer_loyalty`, `reverse_invoice_loyalty`, `reverse_partial_invoice_loyalty` | `backend/app/services/loyalty_service.py:183, 385, 447` |
| Backend service | `restore_stock_for_invoice` | `backend/app/services/inventory_service.py:390-437` |
| Backend service | `invoice_shift_is_settled` | `backend/app/services/cash_settlement_service.py:151-158` |
| Permissions (FE) | `ROLES.FRONT_DESK_ACC` | `route-registry.tsx:44`, `:429` |
| Permissions (BE) | `require_cashier_manager_owner_read` | `backend/app/api/deps.py:53` |
| Permissions (BE) | `require_cashier_manager_owner_write` | `backend/app/api/deps.py:54` |
| Permissions (BE) | `require_cashier_manager_owner` = read gate | `backend/app/api/deps.py:55` |
| Permissions (BE) | `require_archive_manager`, `require_owner_or_admin`, `require_adjustment_reviewer` | `deps.py:46`, `:38`, `invoice_adjustment_requests.py:30` |
| Tests (BE) | `test_invoices.py`, `test_invoice_create.py`, `test_invoice_archive.py`, `test_invoice_void_reversal.py`, `test_invoice_quote.py`, `test_p0_security_regressions.py`, `test_daily_summary.py` | `backend/tests/` |
| Tests (FE) | `invoicesFeature.test.tsx` | `frontend/src/test/invoicesFeature.test.tsx` |

---

## 3. Current State (AS-IS)

1. **الدخول والحالة الأولية:** `useInvoicesData` يقرأ `from/to/month/q/payment/status/page/sort/order` من `useSearchParams`، والافتراضي آخر 30 يومًا (`useInvoicesData.ts:120-166`). الفترة الافتراضية rolling وليست الشهر الحالي، بقرار موثّق في `:131-134`.
2. **الجلب:** `GET /invoices` بـ `skip/limit=20` وكل الفلاتر والترتيب (`:407-462`). الترقيم والفلترة والترتيب والملخص كلها من الخادم، وتوجد حماية تسلسل `requestSeq` ضد استجابة قديمة تتجاوز أحدث استجابة (`:306`, `:434-462`).
3. **الملخص:** نفس الاستجابة تحمل `summary {count,total,average,closed}` محسوبًا على كامل الفترة المفلترة من الخادم (`invoices.py:1198-1215`, `:1250-1260`)، وتعرضه الصفحة في hero (`Invoices.tsx:220-285`).
4. **مزامنة الـ URL:** كل تغيير في الفلاتر/الترتيب/الصفحة يُكتب في `searchParams` بـ `replace` (`useInvoicesData.ts:365-391`).
5. **الفلاتر:** presets زمنية، نطاق مخصص، بحث مؤجل 350ms، دفع، حالة، منتقي أعمدة، تصدير CSV (`InvoicesToolbar.tsx`).
6. **الجدول:** نسخة جدول على `lg+` ونسخة بطاقات على الموبايل (`InvoicesTable.tsx:380-674`)، مع skeleton للتحميل (`:231-273`)، وحالة خطأ مع retry (`:313-330`)، وحالة فراغ عادية أو مفلترة (`:332-364`)، وترقيم في تذييل `TableCard` (`Invoices.tsx:388-397`).
7. **التفاصيل:** النقر على صف يفتح `InvoiceDetailsDialog` ببيانات الصف نفسها (بدون طلب تفاصيل إضافي) — بنود، مدفوعات، خصم، ضريبة، طباعة، PDF (`Invoices.tsx:441-450`, `InvoicesDialogs.tsx:79-276`).
8. **التعديلات:** إجراء "طلب تعديل" يفتح حوارًا لثلاثة أنواع فقط: خصم، طريقة دفع، إلغاء (`InvoicesDialogs.tsx:306-310`)، ثم `POST /invoices/{id}/adjustment-requests` (`useInvoicesData.ts:641-707`).
9. **الإجراءات الجماعية:** تحديد صفوف/صفحة، شريط إجراءات، طباعة A4 مجمعة وتصدير CSV للمحدد (`Invoices.tsx:318-353`, `useInvoicesData.ts:195-303`).
10. **الصلاحيات:** المسار يسمح بالخمسة أدوار؛ الواجهة تخفي "فاتورة جديدة" عن `ACCOUNTANT`/`BARBER` (`Invoices.tsx:109-112`) وتخفي زر "طلبات التعديل" عن غير المدراء (`:101-103`, `:182-197`). الخادم يفرّق read/write (`deps.py:53-54`).

---

## 4. UI/UX Findings

### 4.1 نقاط القوة

- **RTL سليم:** استخدام خصائص منطقية `ms/me/ps/pe/start/end` في الصفحة والجدول والأدوات (`Invoices.tsx:189`, `InvoicesTable.tsx:189`, `InvoicesToolbar.tsx:182`)، و`dir="ltr"` لأرقام الفواتير (`InvoicesTable.tsx:492`, `InvoicesDialogs.tsx:113`).
- **حالات واضحة:** skeleton منفصل للديسكتوب والموبايل (`InvoicesTable.tsx:231-273`)، خطأ كامل مع retry (`:313-330`)، تنبيه inline عند وجود بيانات قديمة مع خطأ (`Invoices.tsx:400-404`)، وفراغ مفلتر مع "مسح الفلاتر" أو فراغ افتراضي مع "إنشاء من نقطة البيع" (`InvoicesTable.tsx:332-364`).
- **اختصارات وعرض:** `aria-pressed` للـ presets (`InvoicesToolbar.tsx:163`)، `aria-sort` على `th` لا على الزر (`InvoicesTable.tsx:298-302`, `:398-448`)، `aria-label` لأزرار الأيقونات، وصف قابل للتنشيط بلوحة المفاتيح (`InvoicesTable.tsx:460-468`).
- **responsive:** جدول غني على الشاشات الكبيرة وبطاقات على الموبايل، وطي فلاتر الدفع/الحالة على الشاشات الصغيرة (`InvoicesToolbar.tsx:422-462`).
- **كثافة مناسبة لـ ERP:** hero + toolbar + جدول + bulk bar + حوارات، بلا زخرفة زائدة.

### 4.2 نقاط الضعف

- **دلالات الجدول مكسورة لقارئ الشاشة:** الصف `<tr>` يحمل `role="button"` (`InvoicesTable.tsx:463`)، ما يلغي دلالة row/table في ARIA ويجعل سياق الأعمدة غير متاح.
- **تسميات نماذج ناقصة:** `SelectTrigger` لطريقة الدفع والحالة بلا `aria-label`/`label` برمجي (`InvoicesToolbar.tsx:302-339`)، وحقول حوار التعديل (`textarea` و`Input`) تستخدم `<label>` بصريًا فقط دون `htmlFor/id` أو wrapping (`InvoicesDialogs.tsx:485-517`).
- **عدم تطابق الأرقام:** شارة عدد السجل في `TableCard` تعرض `totalCount` شامل الفواتير الملغاة (`Invoices.tsx:355-357`)، بينما hero يعرض `summary.count` بلا الملغاة و`summary.closed` منفصلًا (`Invoices.tsx:258-283`, `invoices.py:1206-1215`). المستخدم يرى رقمين مختلفين لنفس الفترة.
- **الروابط العميقة لا تعمل للصفحة:** تأثير الـ debounce يعيد `currentPage` إلى 1 عند أول mount حتى لو جاء `?page=3` من الـ URL (`useInvoicesData.ts:357-363` مقابل `:152-155`).
- **نوافذ الطباعة/PDF قد تُحجب:** `openInvoicePdf` ينتظر طلب الـ API ثم `window.open` (`useInvoicesData.ts:585-611`)، و`printThermalReceipt` ينتظر `QRCode.toDataURL` قبل `window.open` (`receipt.ts:33`, `:155`, `:455`). المتصفحات تحجب popup بعد await عادةً.
- **زر "إنشاء من نقطة البيع" يظهر لـ ACCOUNTANT** في حالة الفراغ رغم أن `/pos` غير متاح له أصلًا (`Invoices.tsx:434`, `InvoicesTable.tsx:356-360`, `route-registry.tsx:346-348`, `:44`).
- **لا واجهة للإرجاع الجزئي** رغم دعم الخادم له (`InvoicesDialogs.tsx:306-310` مقابل `invoice_adjustment_requests.py:27`, `:166-204`)، ولا عرض للكميات المرتجعة في تفاصيل الفاتورة.
- **تخصيص العرض لا يُحفظ:** إظهار/إخفاء الأعمدة وحجم الصفحة يضيعان عند reload (`useInvoicesData.ts:168-180`).
- **check-all بلا حالة indeterminate** عند تحديد جزئي (`InvoicesTable.tsx:386-395`).
- **Skeleton بلا نص بديل:** الحاوية `role="status"` عند التحميل (`InvoicesTable.tsx:381`) لكن المحتوى `aria-hidden` بلا `sr-only` يعلن "جارٍ التحميل".
- **مؤشر الترتيب غير الظاهر لا يظهر أبدًا:** `group-hover/th` مستخدم (`InvoicesTable.tsx:155`) بلا `group/th` على الـ `th`.

### 4.3 الحالات والوصول (WCAG 2.2 AA)

| المحور | التقييم | الدليل |
|---|---|---|
| Loading | جزئي | skeleton جيد بصريًا؛ لا نص لقارئ الشاشة (`InvoicesTable.tsx:231-273`, `:381`) |
| Empty | جيد | تمييز مفلتر/افتراضي وإجراءات مناسبة — لكن إجراء POS غير متاح لـ ACCOUNTANT (`InvoicesTable.tsx:332-364`) |
| Error | جيد | حالة كاملة + retry، وتنبيه inline مع بيانات قديمة (`:313-330`, `Invoices.tsx:400-404`) |
| RTL | جيد | logical properties و`dir=ltr` للأرقام |
| Keyboard | جيد/جزئي | الصف يعمل بـ Enter/Space، لكن `role=button` على `tr` يضعف الدلالة (`InvoicesTable.tsx:366-378`, `:460-468`) |
| Forms | ضعيف | labels غير مرتبطة برمجيًا (`InvoicesDialogs.tsx:485-517`) |
| Contrast | N/A | لم تُقس الألوان فعليًا (لا تشغيل ولا أداة قياس في هذه المرحلة) |
| Print | جيد | حراري + A4 مجمّع (`receipt.ts`, `printSelected.ts`) |

---

## 5. Frontend Findings

1. **بنية feature-based جيدة:** الصفحة composition فقط، والمنطق في hook، والعرض في مكونات منفصلة (`features/invoices/index.ts:1-9`).
2. **`useInvoicesData` أحادي ضخم (769 سطرًا):** fetching + URL + filters + sort + selection + export + PDF + WhatsApp + adjustment + bulk. يخلط server state وUI state وside effects؛ قابل للتفكيك إلى `useInvoicesList`, `useInvoiceFilters`, `useInvoiceSelection`, `useInvoiceDocuments`, `useAdjustmentRequest`.
3. **النوع `InvoiceRecord` هجين:** عشرات الحقول القديمة (`invoice_no|invoiceNo|number`, `total_amount|totalAmount|total|net_total`) مع `[key: string]: unknown` (`utils/invoice.ts:47-96`). يحمي التوافق لكنه يلغي فائدة TypeScript في مسار critical مالي.
4. **`any` ضمن مسار الطباعة:** `printThermalReceipt(invoice: Record<string, any>, settings: Record<string, any>)` (`receipt.ts:33`)؛ والتوابع تستخدم `any` متكررًا.
5. **تجاوز طبقة الخدمة:** `invoiceService.ts` موجود (list/createManual/getById/update/getPdfUrl/downloadPdf/sendWhatsappPdf) لكن الصفحة تنادي `api` مباشرة (`useInvoicesData.ts:438`, `:590`, `:619`, `:689`). عقدان للـ API يمكن أن ينحرفا.
6. **تكرار منطق CSV:** باني CSV للتصدير الحالي وللمحدد مكرر تقريبًا حرفيًا (`useInvoicesData.ts:265-303` مقابل `:511-583`).
7. **Race conditions:** الجلب الرئيسي محمي بـ seq (`:306`, `:434-462`)؛ لكن `fetchAdjustments` بلا حماية/إلغاء (`:464-491`) والطلبات القديمة لا تُلغى بـ AbortController، فهي تستهلك شبكة لكن لا تكتب حالة قديمة في الجلب الرئيسي.
8. **طلبات زائدة مقصودة:** تصدير CSV يتجول على كل الصفحات بحجم 500 (`:511-535`) لتفادي اقتطاع 1000 صف من الخادم. سليم وظيفيًا لكنه يضاعف الضغط على `/invoices` لكل تصدير.
9. **أداء الواجهة:** عرض الجدول والبطاقات معًا (CSS يخفي أحدهما) يضاعف DOM لكل صفحة (`InvoicesTable.tsx:382-673`)؛ مقبول لـ20 صفًا لكنه ليس مجانيًا.
10. **`InvoicesPagination` يعدّل كائنًا memoized بعد إنشائه** بـ `useMemo(..., [])` ثم mutation مباشرة (`InvoicesPagination.tsx:30-44`) — نمط هش ويتعارض مع قواعد React.
11. **لا TanStack Query في هذه الصفحة** رغم وجوده في الحزمة؛ لا caching، ولا dedupe، ولا retry، ولا invalidation مركزية. الحالة كلها useState/useEffect يدويًا.
12. **`old_values` يُرسل من العميل لكنه يُهمل في الخادم:** `AdjustmentRequestCreate` لا يحتوي الحقل (`invoice_adjustment_requests.py:33-37`)، وPydantic يتجاهله افتراضيًا؛ الكود في `useInvoicesData.ts:675-688` يوحي بأنه ذو أثر.
13. **اختبارات الواجهة محدودة:** فقط utils + سلوك لوحة المفاتيح للجدول (`invoicesFeature.test.tsx:21-135`)؛ لا اختبار لـ hook، ولا للفلاتر/الـ URL، ولا للحوارات.

---

## 6. Backend Findings

### 6.1 ما يعمل جيدًا

- **Idempotency حقيقي على الكتابة:** `Idempotency-Key` إلزامي على `/invoices/manual` (`invoices.py:234-246`) و`/drafts/{id}/finalize` (`:1471-1489`)، مع `request_hash` وفحص ملكية المفتاح للمستخدم (`:288-307`)، وقيود DB فريدة (`models/invoice.py:34-38`)، ومعالجة IntegrityError بإرجاع نفس الفاتورة (`invoices.py:453-481`, `:1647-1660`).
- **الترقيم مركزي وذرّي:** `generate_invoice_no` يستخدم upsert على `invoice_counters` لكل SQLite/PostgreSQL مع `max/greatest` (`invoice_number_service.py:20-92`)، ونفس الخدمة تُستخدم من مسار المواعيد (`invoices.py:92-95`).
- **الملخص والفلاتر على الخادم:** `total` + `summary` من نفس الاستعلام المفلتر (`invoices.py:1198-1215`).
- **تقييد الحقول:** sort map whitelist (`:1217-1227`)، `limit` بحد أقصى 1000 (`:1129`)، بحث LIKE مهروب (`:1187-1196`).
- **قيود الحالة:** منع التعديل بعد قفل الشهر/الوردية/تسوية الدرج/ساعة الإصدار (`invoice_adjustment_requests.py:465-476`, `:521-531`, `:634-645`), ومنع مراجعة الطلب من صاحبه (`:614-615`) مع claim ذري للطلب (`:617-631`) وقفل صف الفاتورة على PostgreSQL (`:348-351`).

### 6.2 المشكلات

- **INV-01 بوابة كتابة باسم قراءة:** `create_invoice_adjustment_request` يستخدم `require_cashier_manager_owner` (`invoice_adjustment_requests.py:516`) وهو alias لبوابة القراءة التي تشمل `accountant` (`deps.py:53-55`). تعليق deps نفسه ينص أن المحاسب read-only للفواتير (`deps.py:47-52`).
- **INV-02 توقيت قفل الشهر:** `_month_is_locked` يقارن `MonthClosure.year/month` بـ `invoice.created_at.year/month` الخام (`invoice_adjustment_requests.py:76-92`)، بينما `created_at` مخزّن UTC. الملف الآخر يعالج نفس المشكلة صراحة بـ `utc_to_salon_naive` (`invoices.py:778-791`, `core/clock.py:215-229`).
- **INV-03 تعديل الفاتورة لا يعكس `InvoicePayment`:** فرع `payment_method` يغيّر `invoice.payment_method` فقط (`:370-376`)، وفرع `partial_return` لا يكتب أي صف دفع تعويضي (`:397-458`). `InvoicePayment` هو المصدر المعتمد لنقد الوردية (`pos_shift_service.py:28-65`, `:214-225`) وللمحصّل (`financial_summary.py:335-372`).
- **INV-04 الإلغاء بعد الإرجاع الجزئي:** الإرجاع يستعيد كمية بند ويقيّد `return_reversal`؛ الإلغاء يستدعي `restore_stock_for_invoice` الذي يحمي فقط ضد تكرار `invoice_void` (`inventory_service.py:390-437`), و`reverse_invoice_loyalty` يعكس كامل النقاط المكتسبة (`loyalty_service.py:385-444`), و`void_cash_transactions_by_reference` يلغي كل صفوف النقد المرجعية بما فيها صف الإرجاع (`core_business.py:782-820`).
- **INV-06 تعديل فاتورة ملغاة:** فرع الخصم/طريقة الدفع لا يفحص `invoice.is_voided` أو `is_draft` عند الإنشاء (`:144-164`)، ولا عند التطبيق (`:358-376`)؛ فحص `is_voided` موجود فقط لنوع `void` (`:206-208`).
- **INV-12 غياب قيد فريد "طلب معلق واحد" في DB:** الفحص تطبيقي فقط (`:533-545`)، ولا يوجد unique partial index في النموذج (`models/invoice_adjustment_request.py:10-19`). طلبان متزامنان يمكن أن يمرّا.
- **INV-15 تحقق مدخلات ضعيف:** `from_date/to_date` غير الصالحة تُتجاهل بصمت (`clock.py:175-205` تعيد `None`, `invoices.py:1170-1175` تتجاهلها)، ولا تحقق `from > to`، وفلتر `payment_method` يستخدم `ilike` بدون هروب `%/_` (`invoices.py:1177-1178`).
- **INV-14 أموال كـ float في الـ API:** `_serialize_invoice` يحول `Decimal` إلى `float` (`invoices.py:695-702`, `:729-732`)؛ ثم `asNumber`/`toFixed` في الواجهة (`utils/invoice.ts:110-117`).
- **INV-17 أثر جانبي في GET:** `GET /{invoice_id}/pdf` قد يولّد PDF ويكتب `pdf_path` ويـ commit داخل طلب GET (`invoices.py:193-231`, `:1303-1315`)، مع احتمال تسابق على نفس الملف لنفس رقم الفاتورة.
- **INV-05 PDF قديم:** `_ensure_invoice_pdf_path` يعيد الملف الموجود إن وُجد (`:193-197`)، ولا يمسح `pdf_path` عند أي تعديل، و`send-whatsapp-pdf` يرسل المسار المخزن مباشرة (`:1317-1337`).
- **INV-18 لقطة حذف مسودة خاطئة:** `snapshot` يقرأ `draft.invoice_number` و`draft.total` وهما غير موجودين في النموذج (`invoices.py:1704-1709` مقابل `models/invoice.py:52`, `:100`)، فالتدقيق يسجل `null/0` دائمًا.
- **INV-23 كتم أخطاء:** `except Exception: pass` حول فرض متطلبات الوردية (`invoices.py:259-281`) قد يتجاوز الفرض عند أي خطأ غير HTTPException.
- **INV-22 فلتر كاشير بمقارنة حرفية:** `current_user.role == "cashier"` (`invoice_adjustment_requests.py:493-496`) بدل `normalize_role` (`core/roles.py:23-26`).
- **INV-19 بلا rate limiting:** لا حدّ على توليد PDF أو إرسال WhatsApp (`invoices.py:1303-1337`)، مع أن بنية limiter موجودة ومستخدمة في مسارات أخرى (`manager_approval_service.py:74-107`).
- **توقيتات مختلطة:** `closed_at` و`reviewed_at` يُكتبان بـ aware `datetime.now(timezone.utc)` (`invoice_adjustment_requests.py:379-380`, `:650`) بينما بقية المشروع يستخدم `utc_now_naive`؛ على SQLite يخزّن اختلافًا في التمثيل.

---

## 7. Database Findings

### 7.1 قوة

- **فهارس مركبة مدروسة** على `invoices`: `(created_at, is_draft)`, `(is_draft, created_at)`, `(is_draft, is_voided, created_at)`, `(barber_id, is_draft, is_voided, created_at)`, `(customer_id, created_at)` (`models/invoice.py:10-33`).
- **قيود سلامة:** `invoice_no` unique (`:52`)، `appointment_id` unique nullable لضمان فاتورة واحدة لكل موعد (`:73`)، `(created_by_user_id, idempotency_key)` unique (`:34-38`)، وCheckConstraint للمبالغ غير السالبة (`:42-48`).
- **`month_closures`:** unique على `(year, month)` + CheckConstraint للشهر والسنة (`models/month_closure.py:18-22`).
- **`invoice_counters`:** `counter_date` مفتاح أساسي (`models/invoice_counter.py:8-12`).
- **`invoice_adjustment_requests`:** فهارس status/created/requested_by/approved_by (`models/invoice_adjustment_request.py:10-19`).

### 7.2 فجوات

- **INV-12:** لا unique partial index يمنع طلبين معلقين لنفس الفاتورة؛ الفحص التطبيقي عرضة للسباق.
- **لا invariant يربط مجموع `invoice_payments` بـ `invoices.total_amount`:** لا قيد DB ولا إعادة حساب موحدة بعد التعديلات؛ الإرجاع الجزئي يثبت الانحراف فعليًا.
- **`invoice_adjustment_requests.status` و`request_type` نصوص حرة** بلا CheckConstraint (`models/invoice_adjustment_request.py:27`, `:34`)؛ القيم الصالحة موزعة بين النموذج والـ endpoint والـ Literal.
- **`requested_values/old_values` JSON بلا مخطط** (`:31-32`)، فشكل `lines` في الإرجاع الجزئي غير محمي إلا بكود التطبيق.
- **`invoice_payments.amount` بلا CheckConstraint ≥ 0** (`models/invoice_payment.py:23`).
- **البحث النصي `q`** يستخدم `ILIKE %term%` على 4 أعمدة مع join للعميل (`invoices.py:1187-1196`)؛ لا trigram/GIN، ما يحدّ من التوسع مع حجم بيانات كبير.
- **`Invoice.created_at` مخزّن باصطلاح UTC ساذج**، لكن بعض الكتابات الحديثة aware (`invoice_adjustment_requests.py:379`)، ما يخلق تمثيلين في نفس العمود على SQLite.
- **لا قيد يمنع فاتورة نهائية مع `is_draft=True` و`invoice_no` نهائي أو العكس**؛ يعتمد على الكود.
- **`invoice_no` unique يضمن التسلسل، لكن `invoice_counters` قد يتخلف عن `max(invoice_no)`** عند استعادة نسخة احتياطية أو إدخال يدوي؛ الخدمة تعالج ذلك بالمسح اليومي (`invoice_number_service.py:27-35`) لكنه O(n) يوميًا.

---

## 8. Security Findings (OWASP Top 10 / API Top 10)

### 8.1 المصفوفة

| الخطر | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|
| **A01 Broken Access Control** — INV-01 | سير عمل تعديل الفواتير | محاسب (قراءة فقط) ينشئ طلب خصم/إلغاء، ثم يقنع مديرًا بالموافقة؛ سجل التدقيق يظهر منفذًا غير مخوّل | `invoice_adjustment_requests.py:516`، `deps.py:53-55`، `InvoicesTable.tsx:219-225`، `Invoices.tsx:420-426` | High | بوابة كتابة مخصصة `require_adjustment_requester` = cashier/manager/admin/owner؛ إخفاء الإجراء في الواجهة؛ اختبار 403 |
| **A04 Insecure Design** — INV-02 | قفل الشهر المالي | تعديل فاتورة تخص شهرًا مقفلًا لأن `created_at` UTC يقع في شهر سابق، أو رفض تعديل مشروع | `invoice_adjustment_requests.py:76-92` مقابل `invoices.py:778-791` | High | تحويل موحّد إلى salon wall-clock قبل المقارنة؛ helper مشترك |
| **A04 Insecure Design** — INV-04 | عكس الإلغاء | إرجاع جزئي ثم إلغاء: إعادة مخزون مزدوجة، عكس نقاط مزدوج، فقدان أثر رد النقد | `invoice_adjustment_requests.py:377-458`، `inventory_service.py:390-437`، `loyalty_service.py:385-444` | High | منع الإلغاء بعد إرجاع معتمد أو حساب المتبقي فقط؛ إعادة تصميم دورة credit note |
| **API4 Unrestricted Resource Consumption** — INV-19 | PDF/WhatsApp | مستخدم مصادق يكرر توليد PDF (CPU/قرص) أو إرسال WhatsApp (تكلفة مزود) | `invoices.py:1303-1337` | Low | تطبيق limiter الموجود لكل مستخدم/IP |
| **A09 Logging & Monitoring** — INV-18 | تدقيق حذف المسودة | لقطة التدقيق تسجل `null/0` فلا يمكن إثبات ماذا حُذف | `invoices.py:1704-1709`، `models/invoice.py:52`, `:100` | Low | استخدام `invoice_no` و`total_amount`؛ اختبار |
| **API1 BOLA** | قراءة/PDF لأي فاتورة بالمعرّف | أي دور قراءة يقرأ أي فاتورة بالـ id | `invoices.py:1294-1315` | Low (مستأجر واحد) | عند تعدد الفروع/POS: ربط الفاتورة بالفرع/المستخدم أو صلاحية صريحة؛ حاليًا متسق مع سجل مشترك |
| **A03 Injection** | بحث/طباعة/CSV | حقن SQL أو CSV formula أو HTML في الطباعة | `invoices.py:1187-1196` (parameterized + escape)، `useInvoicesData.ts:114-118` (CSV guard)، `printSelected.ts:63-86` (escapeHtml) | لا مشكلة مؤكدة | الحفاظ على الهروب؛ اختبارات تسمم CSV/XSS |
| **A05 Security Misconfiguration** | الاستجابة العامة | رؤوس أمان موجودة | `main.py:585` (TrustedHost), `:685` (X-Frame-Options), `:694-701` (CSP) | ضابط إيجابي | مراجعة CSP دوريًا |
| **A08 Data Integrity** | Idempotency | مفتاح مطلوب + hash + unique constraint | `invoices.py:234-307`, `models/invoice.py:34-38` | ضابط إيجابي | إبقاءه واختباره لكل مسار مالي جديد |

### 8.2 تفصيل أعلى المخاطر

**INV-01 — تعديل مالي بحساب قراءة فقط.** الأصل: القدرة على إنشاء طلب تعديل على فاتورة. المسار: `ACCOUNTANT` يدخل `/invoices` (مسموح في `route-registry.tsx:44`)، يرى إجراء "طلب تعديل" في قائمة الصف (`InvoicesTable.tsx:219-225`) لأن `Invoices.tsx:420-426` يتحقق فقط من قابلية التعديل الزمنية، ثم يمر الطلب من `invoice_adjustment_requests.py:516` المربوط ببوابة القراءة `deps.py:53-55`. الضرر: كسر سياسة least privilege وsegregation المستندة إلى تعليق المشروع نفسه (`deps.py:47-52`)، وإمكانية دفع مدير للموافقة على خصم/إلغاء منشئه غير المخوّل. التخفيف الحالي: الموافقة بيد مدير، ولا يمكن للمنشئ الموافقة على طلبه (`invoice_adjustment_requests.py:614-615`). الإصلاح الدفاعي: بوابة كتابة مخصصة + إخفاء الإجراء + تدقيق رفض 403.

**INV-02 — قفل الشهر على توقيت خاطئ.** الأصل: ضمان عدم تعديل فواتير شهر مقفل. `created_at` UTC ساذج (تعليق `invoices.py:781-786`). مقارنة `invoice.created_at.year/month` مباشرة تضع فاتورة الساعة 00:30 بتوقيت الصالون (UTC+2/+3) في الشهر السابق. النتيجة: قد يمر تعديل على شهر مقفل (تجاوز ضابط)، أو يُرفض تعديل في شهر مفتوح (تعطيل أعمال). الإصلاح: `utc_to_salon_naive` أو helper مشترك كما في `invoices.py:790-791`.

---

## 9. ERP Logic Findings

### 9.1 ترقيم الفواتير

- **التصميم:** `INV-YYYYMMDD-NNNN` بتوقيت الصالون، عداد يومي في `invoice_counters`، upsert ذرّي، ومصدر واحد لمساري POS والمواعيد (`invoice_number_service.py:20-92`). `invoice_no` unique على الجدول (`models/invoice.py:52`).
- **التقييم:** سليم. النقص الوحيد مسح كل أرقام اليوم لحساب `last_existing` قبل الـ upsert (`:27-35`) — كلفة O(n) يومية، وليست مشكلة صحة. الفجوات الممكنة بعد rollback تُعالج لأن العداد في نفس الـ transaction.
- **مسودات:** ترقيم منفصل `DRAFT-...` مع فحص تكرار (`invoices.py:137-154`) ثم استبدال بالرقم النهائي عند finalize (`:1587`).

### 9.2 التعديلات والإلغاء

- سير عمل بطلب + موافقة + رفض + سبب + ملاحظة، مع منع تقييم الطلب من صاحبه (`invoice_adjustment_requests.py:593-688`)، وتسجيل audit وapproval event (`:662-685`).
- قيود: شهر مقفل، درج مسوّى، نافذة ساعة، طلب معلق واحد (تطبيقيًا)، وليس الفاتورة الملغاة لنوع الخصم (INV-06).
- **الإلغاء (`void`)** يعكس النقد والمخزون والولاء (`:377-396`)، لكنه لا يعكس/يعالج صفوف الدفع ولا أثر إرجاعات سابقة (INV-04).
- **تغيير طريقة الدفع** لا يحدّث `invoice_payments` ولا الحركات النقدية (INV-03).
- **الخصم** يعيد حساب الإجماليات (`recompute_invoice_totals`) لكنه يستبدل `discount_amount` الذي قد يشمل loyalty + redemption، بينما `points_redeemed` و`redemption_discount_amount` يبقيان كما هما (`:358-369`) — احتمال تضارب بين الحقول المحاسبية. `[Needs Testing]`

### 9.3 المرتجعات

- `partial_return` يدعم بنودًا وكميات، يتحقق من المتبقي بعد الإرجاعات المعتمدة (`:115-135`, `:166-204`)، يستعيد المخزون بنسب الكمية (`:211-280`)، يعكس الولاء نسبيًا (`loyalty_service.py:447-502`)، ويكتب حركة نقد خارجة موزعة على طرق الدفع للفاتورة المقسومة (`invoice_adjustment_requests.py:283-333`).
- **الفجوات:** لا يعالج `InvoicePayment` (INV-03)، لا يُصدر credit note ولا يعلّم الفاتورة كمرتجع جزئيًا (INV-13)، لا يبطل PDF (INV-05)، ويسمح لاحقًا بالإلغاء الكامل (INV-04).

### 9.4 المدفوعات الجزئية والذمم

- **N/A على هذه الصفحة:** كل فاتورة نهائية تُحصّل لحظة الإنشاء (دفعة واحدة أو split) ولا يوجد `paid_amount`/`outstanding` على `Invoice`؛ لا AR ولا تقسيط ولا دفع لاحق. `split` مدعوم عبر صفوف `InvoicePayment`. أي ميزة "دفع جزئي/ذمم" تتطلب نموذجًا جديدًا وليست نقصًا في الصفحة الحالية.

### 9.5 القيود والأثر المالي

- **إلغاء فاتورة:** يعكس `cash_transactions` عبر المرجع، المخزون، والولاء؛ يبقى `InvoicePayment` لكن الفاتورة تُستبعد من الوردية (`pos_shift_service.py:158-165`) والملخص المالي (`financial_summary.py:164-170`).
- **إرجاع جزئي:** يقلل `total_amount` ويعيد مخزونًا ويخرج نقدًا، لكن صفوف الدفع تبقى بالأصل. بمعطيات موجودة في الاختبار: بيع 100 نقدًا ثم إرجاع وحدة من وحدتين → الفاتورة 50 والدرج 50 (`test_invoice_void_reversal.py:179-204`)، بينما `cash_sales` و`collected` يبقيان 100، و`outstanding = revenue - collected = 50 - 100 = -50` (`pos_shift_service.py:28-65`, `financial_summary.py:335-343`). هذه نتيجة حتمية من الكود، وتحتاج تأكيدًا تشغيليًا.
- **PDF:** يبقى يمثل الإجمالي قبل التعديل، ويمكن إرساله للعميل بعد الإلغاء (INV-05).

---

## 10. Redesign Level

**Level 2 — UX Redesign.**

السبب: البنية المعلوماتية والتدفقات الأساسية (قائمة من الخادم، ملخص، فلاتر، تفاصيل، تعديلات، طباعة/تصدير) سليمة وتستحق البناء عليها؛ لا يوجد ما يبرر Level 3 (إعادة تصميم مؤسسية كاملة للنطاق والوحدات). لكن Level 1 (تجميل بصري) لا يكفي لأن المشكلات الجوهرية تفاعلية ودلالية: دلالات الجدول، تسميات النماذج، إعادة تعيين الصفحة، نوافذ الطباعة/PDF، غياب الإرجاع الجزئي، وعدم اتساق الدرج/التقارير بعد التعديلات. لذلك إعادة تصميم UX مع تحسين بصري محافظ.

---

## 11. Design A | Enterprise Professional وDesign B | Modern Premium 2026

> الوصفان نصيان (wireframes نصية). لا توجد لقطات أو معاينات صور، ولا أرقام حقيقية؛ القيم بين `⟨…⟩` تمثل حقول API.

### 11.1 Design A | Enterprise Professional

**الفكرة:** سجل مالي كثيف، ثابت، قابل للتدقيق، يشبه "دفتر أستاذ" لا لوحة تسويق. المعلومات أولًا، والحركة قليلة.

**التخطيط والمناطق (RTL):**
- رأس مضغوط: العنوان + badge + إجراءات أساسية (فاتورة جديدة، أرشيف، موافقات، عروض محفوظة).
- شريط KPI واحد بلا أيقونات كبيرة: صافي المبيعات، العدد، المتوسط، الملغاة، الطلبات المعلقة.
- شريط فلاتر كامل العرض: presets، نطاق، بحث، دفع، حالة، أعمدة، تصدير.
- جدول هو بطل الصفحة، بارتفاع صفوف كثيف، رأس ثابت، وأعمدة منظمة.
- Drawer جانبي للتفاصيل بتبويبات (نظرة عامة | بنود | مدفوعات | تعديلات | تدقيق).
- شريط تحديد متعدد لاصق أعلى الجدول عند الحاجة.
- حوار تعديل منفصل ونموذج مكتوب.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ الفواتير [badge]                      [عروض محفوظة] [الموافقات] [الأرشيف] [+]
├────────────────────────────────────────────────────────────────────────────┤
│ صافي المبيعات ⟨summary.total⟩   العدد ⟨count⟩   المتوسط ⟨average⟩   الملغاة ⟨closed⟩   المعلقة ⟨pending⟩
├────────────────────────────────────────────────────────────────────────────┤
│ [اليوم][أسبوع][30 يوم][هذا الشهر][الشهر الماضي]  [⟨from⟩ — ⟨to⟩]  [⟲]
│ [بحث ⟨q⟩……………………………] [الدفع ▾] [الحالة ▾] [الأعمدة] [تصدير CSV]
│ chips: ⟨payment⟩ ×   ⟨status⟩ ×   مسح الكل
├────────────────────────────────────────────────────────────────────────────┤
│ السجل [⟨total⟩]                                       آخر تحديث ⟨time⟩ [⟳]
│ ┌──┬───────────────┬──────────────────┬──────────┬────────┬────────┬────────┬───┐
│ │☐ │ رقم الفاتورة   │ العميل / الحلاق    │ التاريخ  │ الدفع   │ الحالة │ الإجمالي│ ⋯ │
│ ├──┼───────────────┼──────────────────┼──────────┼────────┼────────┼────────┼───┤
│ │☐ │ INV-…         │ ⟨customer⟩        │ ⟨date⟩   │ ⟨pay⟩  │ ⟨st⟩   │ ⟨amt⟩  │ ⋯ │
│ │☐ │ …             │ ⟨barber⟩          │ ⟨time⟩   │        │        │        │   │
│ └──┴───────────────┴──────────────────┴──────────┴────────┴────────┴────────┴───┘
│ صف محدد: [طباعة المحدد] [تصدير المحدد] [إلغاء التحديد]                      │
│ تذييل: ⟨عرض 1-20 من total⟩                                           [⟨ ⟩ ⟨ ⟩]
└────────────────────────────────────────────────────────────────────────────┘
Drawer: [نظرة عامة] [البنود] [المدفوعات] [التعديلات] [التدقيق]
Dialog: نوع التعديل (خصم | دفع | إلغاء) + القيمة + السبب* + ملاحظات + [إرسال]
```

**الحالات:**
- **الجدول/التحميل:** skeleton بصفوف كثيفة + `aria-busy` + نص `sr-only`.
- **الخطأ:** بطاقة خطأ كاملة مع retry، أو شريط تحذير فوق بيانات قديمة.
- **الفراغ:** "لا فواتير في الفترة" + مسح الفلاتر، أو "ابدأ البيع" حسب الصلاحية.
- **النموذج:** labels مرتبطة، تحقق inline، زر إرسال معطّل حتى الصحة، أخطاء الخادم تحت الحقل/الحوار.
- **التفاصيل:** Drawer لا يقطع سياق الجدول، وتبويب "التعديلات" يعرض التاريخ والحالة والمنفذ.

**المزايا التشغيلية:** كثافة عالية، تدقيق سهل، طباعة/تصدير قريبة، مناسبة للمحاسب والمدير، سلوك متوقع بلا حركة.

### 11.2 Design B | Modern Premium 2026

**الفكرة:** تجربة "قيادة أولًا" (command-first) حديثة: ملخص واضح، بحث مهيمن، صفوف قابلة للتوسيع، وبطاقات على الموبايل، مع حوارات sheet جانبية وحركة دقيقة.

**التخطيط والمناطق:**
- رأس عائم مع عنوان كبير وبحث موحد `⌘K`.
- Hero ملخص بصري: صافي المبيعات كبير + شريط صغير للاتجاه (فقط إذا وفر الـ API بيانات مقارنة؛ غير متاح حاليًا) + شرائح صغيرة للعدد/المتوسط/الملغاة/المعلقة.
- شريط فلاتر على شكل شرائح segmented + نطاق مخصص + فلاتر في popover.
- قائمة "حركات" على شكل بطاقات/صفوف قابلة للتوسيع بدل جدول صارم؛ كل صف يعرض الرقم، العميل، الوقت، حالة الدفع، الحالة، والإجمالي، وأزرارًا سريعة.
- Sheet جانبي للتفاصيل مع timeline للتعديلات.
- Bulk bar عائم أسفل الشاشة.
- على الموبايل: بطاقة لكل فاتورة، والتفاصيل sheet كامل الارتفاع.

```
┌────────────────────────────────────────────────────────────────────────────┐
│  الفواتير                                   ⌘K بحث        [عروض] [⋯] [+]
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │  صافي المبيعات ⟨summary.total⟩         ⟨range label⟩                 │  │
│  │  ▁▂▃▅▂▆ (فقط إن وجدت سلسلة من API)                                    │  │
│  │  ⟨count⟩ فاتورة · متوسط ⟨average⟩ · ملغاة ⟨closed⟩ · معلقة ⟨pending⟩  │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│  [اليوم] [أسبوع] [30 يوم] [هذا الشهر] [الشهر الماضي]  [⟨from⟩–⟨to⟩]         │
│  [بحث ⟨q⟩…………………………………] [الدفع] [الحالة] [أعمدة] [تصدير]                 │
│  ┌──────────────────────────────────────────────────────────────────────┐  │
│  │ ⟨invoiceNo⟩ · ⟨customer⟩ · ⟨time⟩        [⟨payment⟩] [⟨status⟩]      │  │
│  │ ⟨total⟩                                      [طباعة] [PDF] [⋯]       │  │
│  │  ↳ توسيع: ⟨barber⟩ · ⟨discount⟩ · ⟨tax⟩ · بنود مختصرة                 │  │
│  ├──────────────────────────────────────────────────────────────────────┤  │
│  │ ⟨invoiceNo⟩ · …                                                       │  │
│  └──────────────────────────────────────────────────────────────────────┘  │
│  [عائم عند التحديد] ⟨n⟩ محدد   [طباعة] [تصدير] [إلغاء]                     │
└────────────────────────────────────────────────────────────────────────────┘
Sheet: تفاصيل الفاتورة + Timeline (طلب → موافقة → تعديل → إعادة طباعة)
```

**الحالات:**
- **التحميل:** بطاقات هيكلية مع shimmer خفيف، ونص status.
- **الخطأ:** inline banner مع retry، والحفاظ على آخر بيانات.
- **الفراغ:** illustration خفيفة + CTA واحد مناسب للصلاحية.
- **النموذج:** حوار sheet بخطوات مصغرة، حقول مرتبطة، معاينة أثر الخصم على الإجمالي قبل الإرسال.
- **الجدول:** يتحول إلى بطاقات على الموبايل، وتوسيع صف واحد في كل مرة.

**المزايا التشغيلية:** تعلم أسرع للمستخدم الجديد، عرض أقل ازدحامًا، تفاعل ممتع، ممتاز للموبايل والشاشات اللمسية، ويبرز "ما يحتاج انتباهي" أكثر من "كل شيء".

### 11.3 مقارنة A/B

| المعيار | Design A | Design B |
|---|---|---|
| الوضوح | أعلى للبيانات المالية الكثيرة والتدقيق | أعلى للمستخدم العرضي وأول استخدام |
| خطوات المهمة | أكثر دقة للفلاتر المتقدمة؛ خطوات أقل للطباعة الجماعية | بحث/توسيع أسرع؛ خطوات أكثر للفلاتر الدقيقة |
| كثافة البيانات | عالية (مناسبة لـ ERP) | متوسطة (بطاقات/توسيع) |
| الأداء المتوقع | تقديري: مماثل؛ نفس عدد الصفوف والطلبات | تقديري: أفضل إن جُلبت التفاصيل عند الطلب؛ أسوأ إن أضيفت رسوم كثيرة |
| قابلية التطوير | أعلى: أعمدة/فلاتر/تصدير تُضاف للجدول | متوسطة: تحتاج مكونات بطاقة/توسيع واختبارات جديدة |
| تكلفة التنفيذ | M | M–L |
| المخاطر | تكرار الواجهة الحالية دون حل مشاكل الدلالات | أن تصبح المظهر على حساب الكثافة المالية |

**التوصية:** اعتماد **Design A كأساس** لصفحة ERP مالية، مع استعارة عناصر B محددة: بطاقات الموبايل الحالية أصلًا، Sheet للتفاصيل بدل Dialog على الشاشات الكبيرة، بحث موحد `⌘K`، وشريط KPI بصري أخف. هذا يعالج الوضوح والأداء والتكلفة معًا، ولا يخاطر بتحويل السجل المالي إلى واجهة تسويقية.

---

## 12. Features Proposal

| الميزة | الفائدة | التبعيات |
|---|---|---|
| تبويب "التعديلات/التدقيق" في تفاصيل الفاتورة | يرى المستخدم دورة الطلب والحالة والمنفذ والملاحظة دون مغادرة الصفحة | `GET /invoice-adjustment-requests?invoice_id=` أو تضمينها في تفاصيل الفاتورة |
| واجهة `partial_return` مع الكميات المتبقية لكل بند | تستفيد من قدرة الخادم الحالية وتمنع الإدخال اليدوي الخاطئ | تعديل `InvoicesDialogs.tsx` + بيانات البنود والمرتجعات |
| Credit Note / مرتجع كوثيقة مستقلة | سلامة محاسبية وأثر تدقيقي واضح بدل تعديل الفاتورة الأصلية | نموذج جديد + ترقيم + PDF + التقارير |
| إعادة توليد/إبطال PDF بعد كل تعديل + watermark للإلغاء | يمنع إرسال وثيقة قديمة للعميل | `pdf_service` + `pdf_path` invalidation + WhatsApp |
| مؤشر "الدرج/الوردية" وحالة القفل على الفاتورة | يفسر للمستخدم لماذا زر التعديل معطّل | `invoice_shift_is_settled` + `PosShift.status` |
| حفظ تخطيط الأعمدة وحجم الصفحة لكل مستخدم | تقليل إعادة الضبط في كل زيارة | `localStorage` أو إعدادات المستخدم |
| شريط تحديد متعدد لاصق | إجراءات جماعية بدون تمرير للأعلى | CSS sticky فقط |
| فلتر "يحتاج مراجعة" (طلبات معلقة) | تركيز المدير على الاستثناءات | `pendingAdjustments` + `status=pending` |
| اختصارات لوحة مفاتيح (`/` بحث، `?` مساعدة، `Enter` فتح) | سرعة إدخال للصراف | مراقبة focus + a11y |
| تصدير CSV مع سجل تدقيق للتصدير | يثبت من صدّر ماذا ومتى | `audit_log` + endpoint أو حدث عميل |
| تقرير أعمار/ذمم للفاتورة غير المحصلة | مستقبلي؛ يتطلب نموذج دفع جزئي/AR | تصميم نطاق جديد |
| E-invoicing/ZATCA لاحقًا | امتثال ضريبي إقليمي | نطاق خارج هذا التدقيق |

---

## 13. Before / After

> لا قياسات مختلقة؛ "بعد" هي نتيجة متوقعة من إصلاح السبب الجذري، تُثبتها اختبارات القسم 17.

| الحالة قبل (بدليل) | بعد الإصلاح (متوقع) |
|---|---|
| محاسب يستطيع إرسال طلب تعديل (`INV-01`) | `403` لأي دور قراءة فقط، والإجراء غير ظاهر |
| قفل الشهر يُحسب بتوقيت UTC (`INV-02`) | قرار القفل يتبع يوم الصالون، بلا تجاوز أو رفض خاطئ عند الحدود |
| إرجاع جزئي يترك `InvoicePayment` كاملًا (`INV-03`) | مجموع الدفعات المعروض/التقارير يطابق صافي الفاتورة أو يعكس فروقًا صريحة |
| إلغاء بعد إرجاع يعيد المخزون كاملًا (`INV-04`) | منع الإلغاء أو عكس المتبقي فقط مع الحفاظ على أثر الإرجاع |
| PDF مخزن لا يتحدث بعد تعديل (`INV-05`) | PDF مطابق أو مبطَل مع ماء "ملغاة/مرتجعة"، ورسالة WhatsApp صحيحة |
| `?page=3` يعود إلى 1 بعد 350ms (`INV-09`) | الرابط يعيد الفلترة/الصفحة كما هي |
| طباعة/PDF قد تُحجب (`INV-10`) | نافذة تُفتح قبل الطلب أو بديل inline موثوق |
| Accountant يرى "إنشاء من POS" في الفراغ (`INV-11`) | إجراء يتكيف مع الصلاحية |
| لا واجهة إرجاع جزئي (`INV-13`) | إرجاع بنود بكميات متبقية من نفس الصفحة |
| لا اختبار لتحديث الدرج بعد الإرجاع | اختبار انحدار يثبت الصافي |

---

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| **UI** | 7.5 | تصميم متسق، RTL سليم، responsive، حالات واضحة؛ خصم بسبب تنافس hero/table، عدم تطابق العدادات، ودلالات جدول ضعيفة |
| **UX** | 6.5 | فلاتر/presets/bulk/saved views قوية؛ لكن deep-link يُعاد ضبطه، نوافذ قد تُحجب، إجراء غير مصرح به لمحاسب، غياب الإرجاع الجزئي وعرض المرتجعات |
| **Frontend** | 6.5 | feature-based، أنواع مساعدة، حماية seq؛ لكن hook 769 سطرًا، نوع هجين، تكرار CSV، تجاوز `invoiceService`، لا Query cache، واختبارات قليلة |
| **Backend** | 7 | idempotency، ترقيم ذرّي، ملخص/فلاتر خادم، أقفال؛ لكن بوابة كتابة باسم قراءة، توقيت قفل، أثر GET، float، وكتم أخطاء |
| **Database** | 7.5 | فهارس مركبة وقيود قوية؛ لكن لا unique للطلب المعلق، لا invariant للدفع، حقول حالة نصية، وJSON غير مخطط |
| **Security** | 6.5 | RBAC عام سليم، CSP/TrustedHost، هروب SQL/CSV/HTML؛ خصم على INV-01، غياب rate limiting، وقراءة كائنات بلا نطاق عند تعدد الفروع |
| **Performance** | 7 | ترقيم وفهرسة وبحث على الخادم، تجميع مرة واحدة، bulk fetch؛ خصم على PDF داخل معاملة الطلب، eager-load items/payments للقائمة، مسح أرقام اليوم، وغياب caching |
| **Maintainability** | 6 | فصل features جيد؛ لكن الملفات الضخمة، ازدواج عقود API، تكرار بُناة CSV، وتغطية اختبارات ضعيفة للواجهة |
| **ERP Logic** | 6 | الترقيم/الإلغاء/الولاء/المخزون وضوابط القفل نقاط قوة؛ لكن تعديلات لا تعكس المدفوعات، إلغاء بعد إرجاع، PDF قديم، وغياب دورة credit note/حالة إرجاع |

**ملاحظات N/A:** تباين الألوان الفعلي، وأداء الاستعلامات المقاس، وسلوك popup في متصفحات محددة، والتكامل مع مزود WhatsApp لم تُختبر في هذه المرحلة (READ-ONLY)؛ الدرجات المتعلقة بها تقديرية من البنية.

---

## 15. Prioritized Findings

> كل البنود على الصفحة `/invoices`. الجهد نسبي: S ≤ يوم، M أيام قليلة، L أسبوع أو أكثر.

| ID | الشدة | الحالة | التصنيف | الدليل (file:line) | السبب الجذري → أثر الأعمال | الإصلاح | الجهد | الاعتماديات | التحقق |
|---|---|---|---|---|---|---|---|---|---|
| **INV-01** | High | Verified | Security / Authorization | `invoice_adjustment_requests.py:516`; `deps.py:53-55`; `InvoicesTable.tsx:219-225`; `Invoices.tsx:420-426` | بوابة قراءة تستخدم لكتابة → محاسب (read-only) ينشئ طلبات خصم/إلغاء، كسر least privilege | بوابة كتابة مخصصة + إخفاء الإجراء + 403 | S | قرار السياسة | اختبار دور ACCOUNTANT |
| **INV-02** | High | Verified | ERP / Month lock | `invoice_adjustment_requests.py:76-92`; `invoices.py:778-791`; `clock.py:215-229` | مقارنة `created_at` UTC بشهر الحائط → تجاوز قفل أو رفض خاطئ عند الحدود | تحويل salon-local قبل المقارنة | S | لا | اختبار فاتورة 00:30 محليًا |
| **INV-03** | High | Verified | ERP / Reconciliation | `invoice_adjustment_requests.py:370-376`, `:397-458`; `pos_shift_service.py:28-65`, `:214-225`; `financial_summary.py:335-372` | تعديل الفاتورة دون `InvoicePayment` → نقد الدرج والإيراد المحصّل ينحرفان (مثال: فاتورة 50 ودفعة 100) | صفوف تعويضية/تحديث متسق + إعادة حساب التقارير | M | قرار محاسبي | `shift_window_totals` + `financial_summary` قبل/بعد |
| **INV-04** | High | Verified | ERP / Inventory | `invoice_adjustment_requests.py:377-458`; `inventory_service.py:390-437`; `loyalty_service.py:385-444`; `core_business.py:782-820` | لا يوجد حارس لإرجاعات سابقة عند الإلغاء → مخزون مزدوج وعكس نقاط مزدوج وفقدان أثر النقد | منع الإلغاء بعد إرجاع معتمد أو حساب المتبقي فقط | M | credit note policy | اختبار إرجاع ثم إلغاء: كمية/نقاط/نقد |
| **INV-05** | High | Verified | ERP / Document integrity | `invoices.py:193-197`, `:1317-1337`; `invoice_adjustment_requests.py` (لا مسح لـ pdf_path) | PDF مخزن يُعاد استخدامه بعد أي تعديل → عميل يستلم وثيقة بإجمالي قديم أو ملغاة كأنها سارية | invalidate/regenerate + watermark | S–M | INV-03/04 | اختبار تعديل ثم تنزيل/إرسال PDF |
| **INV-06** | Medium | Verified | Validation / ERP | `invoice_adjustment_requests.py:144-164`, `:206-208`, `:358-369` | فحص is_voided/is_draft غير موجود للخصم وطريقة الدفع → تعديل فاتورة ملغاة | رفض موحد لكل الأنواع | S | INV-01 | اختبار طلب على فاتورة ملغاة |
| **INV-07** | Medium | Verified | UI/UX / A11y | `InvoicesTable.tsx:460-468` | `role=button` على `tr` يلغي دلالة الصف → قارئ الشاشة يفقد رؤوس الأعمدة والسياق | إبقاء دلالة الصف + رابط/زر داخلي أو تفعيل بلا تغيير الدور | S | لا | axe + قراءة NVDA/VoiceOver |
| **INV-08** | Medium | Verified | A11y | `InvoicesToolbar.tsx:302-339`; `InvoicesDialogs.tsx:485-517` | الاعتماد على placeholder/label بصري → حقول بلا اسم برمجي (WCAG 1.3.1/3.3.2/4.1.2) | `aria-label`/`htmlFor` + `aria-describedby` للأخطاء | S | لا | axe + مراجعة يدوية |
| **INV-09** | Medium | Verified | Frontend / State | `useInvoicesData.ts:357-363` مقابل `:152-155` | debounce يعمل عند mount ويعيد الصفحة 1 → يبطل deep links `?page=N` | تخطي إعادة الضبط عند أول تشغيل/مقارنة القيمة السابقة | S | لا | اختبار hook أو E2E `?page=3` |
| **INV-10** | Medium | Likely | Frontend / UX | `useInvoicesData.ts:585-611`; `receipt.ts:33`, `:155`, `:455-459` | `window.open` بعد `await` → حجب popup شائع | فتح نافذة مسبقًا أو عرض inline/canvas | S | لا | اختبار يدوي مع popup blocker |
| **INV-11** | Medium | Verified | UX / Permissions | `Invoices.tsx:434`; `InvoicesTable.tsx:356-360`; `route-registry.tsx:44`, `:346-348` | إجراء عام لا يراعي الدور → محاسب يُدفع إلى مسار غير مصرح | تمرير صلاحية `canCreateInvoice` للفراغ | S | لا | اختبار أدوار |
| **INV-12** | Medium | Verified | Database / Integrity | `invoice_adjustment_requests.py:533-545`; `models/invoice_adjustment_request.py:10-19` | فحص-ثم-إدراج بلا قيد فريد → طلبان معلقان، وإرجاع زائد محتمل عند اعتمادهما لأن فرع الإرجاع لا يعيد التحقق من الكمية المتبقية | unique partial index للطلب المعلق + إعادة فحص المتبقي تحت قفل عند الاعتماد | S–M | migration | اختبار تزامن/قيد DB + اعتماد طلبين متتاليين |
| **INV-13** | Medium | Verified | ERP / Feature gap | `InvoicesDialogs.tsx:306-310`; `invoice_adjustment_requests.py:27`, `:166-204` | الخادم يدعم الإرجاع والواجهة لا → ميزة محاسبية موجودة غير قابلة للاستخدام؛ ولا عرض كميات مرتجعة | إضافة نوع الإرجاع وواجهة بنود + عمود "مرتجع" | M | INV-03/04/05 | اختبار إنشاء واعتماد إرجاع من UI |
| **INV-14** | Medium | Verified | Backend / Money | `invoices.py:695-702`, `:729-732`; `utils/invoice.ts:110-117` | `Decimal` → `float` → `toFixed` → احتمال انحراف تقريب في الإجماليات والتصدير | serialization كسلسلة Decimal أو minor units | M | توافق API | اختبارات دقة + مقارنة CSV |
| **INV-15** | Medium | Verified | API / Validation | `clock.py:175-205`; `invoices.py:1170-1178` | تواريخ غير صالحة تُتجاهل بصمت، `from>to` غير مفحوص، `ilike` بلا هروب | 422 للصيغة الخاطئة + تطبيع + هروب `%/_` | S | لا | اختبارات حدود API |
| **INV-16** | Low | Verified | A11y | `InvoicesTable.tsx:381`, `:386-395`, `:155`, `:231-273` | لا نص status للتحميل، لا indeterminate، ومؤشر hover لـ group غير موجود | sr-only + indeterminate + إزالة/إضافة group | S | لا | axe + مراجعة بصرية |
| **INV-17** | Low | Verified | Backend / REST | `invoices.py:193-231`, `:1303-1315` | GET يولّد ويكتب ويـ commit → أثر جانبي وسباق ملف | POST للتوليد أو stream بدون كتابة، أو job خلفي | S | INV-05 | اختبار تزامن/أثر جانبي |
| **INV-18** | Low | Verified | Backend / Audit | `invoices.py:1704-1709` مقابل `models/invoice.py:52`, `:100` | حقول لقطة غير موجودة → audit بلا قيمة | استخدام invoice_no/total_amount | S | لا | اختبار لقطة الحذف |
| **INV-19** | Low | Recommendation | Security / Abuse | `invoices.py:1303-1337`; `manager_approval_service.py:74-107` | لا حدّ لطلبات PDF/WhatsApp المكلفة | تطبيق limiter الموجود لكل مستخدم/IP | S | إعداد الحدود | اختبار 429 |
| **INV-20** | Low | Verified | Frontend / Maintainability | `invoiceService.ts:4-44`; `useInvoicesData.ts:438`, `:464-491`, `:590`, `:619`, `:675-688`, `:689`, `:265-303`, `:511-583`; `InvoicesPagination.tsx:30-44`; `utils/invoice.ts:47-96`; `invoice_adjustment_requests.py:33-37` | طبقتا خدمة، تكرار CSV، mutation بعد useMemo، نوع هجين، جلب تعديلات بلا حماية seq/إلغاء، وpayload `old_values` غير مقبول في الخادم → انحراف عقود وصيانة أصعب وحالة قديمة محتملة | توحيد الخدمة، استخراج CSV مشترك، إصلاح الترقيم، حماية/إلغاء الجلب، تضييق الأنواع، حذف الحقول غير المرسلة | M | لا | typecheck + اختبارات وحدات |
| **INV-21** | Low | Verified | UX / Persistence | `useInvoicesData.ts:168-180` | الأعمدة وحجم الصفحة لا يُحفظان → إعادة ضبط متكررة | حفظ التخطيط في localStorage/إعدادات المستخدم | S | لا | اختبار reload |
| **INV-22** | Low | Likely | Security / Scoping | `invoice_adjustment_requests.py:493-496`; `roles.py:23-26` | مقارنة دور حرفية بدل تطبيع → دور كبير الحروف قد يرى طلبات الجميع | `normalize_role` | S | لا | اختبار دور "CASHIER" |
| **INV-23** | Low | Verified | Backend / Robustness | `invoices.py:259-281` | `except Exception: pass` حول فرض الوردية → تعطيل صامت للضابط | تسجيل الخطأ وعدم الابتلاع إلا لحالات محددة | S | لا | اختبار فشل محاكى |
| **INV-24** | Low | Verified | UX / Consistency | `Invoices.tsx:104-108`, `:258-283`, `:355-357`, `:427-432`; `useInvoicesData.ts:134`; `invoices.py:1198-1215` | "مسح الفلاتر" يطبق `month` بينما الافتراضي `last30`، وعدّاد الجدول يشمل الملغاة بينما hero لا، وبطاقات hero غير تفاعلية | توحيد preset الافتراضي وتسمية العدادات + جعل البطاقات أزرارًا | S | لا | اختبار UX/لقطات |

---

## 16. Implementation Impact

| مجموعة الإصلاح | الملفات المتأثرة | الجداول/العقود | ملاحظات |
|---|---|---|---|
| الصلاحيات (INV-01) | `backend/app/api/v1/endpoints/invoice_adjustment_requests.py`، `frontend/.../InvoicesTable.tsx`, `Invoices.tsx`, اختبارات | عقد `POST /invoices/{id}/adjustment-requests` (403) | لا migration |
| قفل الشهر (INV-02) | `invoice_adjustment_requests.py`، helper في `core/clock.py` أو `services` مشترك | لا | اختبار حدود زمنية |
| تسوية المدفوعات (INV-03) | `invoice_adjustment_requests.py`، `pos_shift_service.py`/`cash_settlement_service.py`، `financial_summary.py`، `invoice_payment`، اختبارات | مجموع `invoice_payments` مقابل `invoices.total_amount` | قرار محاسبي أولًا |
| دورة الإرجاع/الإلغاء (INV-04/05/13) | `invoice_adjustment_requests.py`، `inventory_service.py`، `loyalty_service.py`، `pdf_service.py`، `invoices.py`، الواجهة | `pdf_path`, `invoice_adjustment_requests`, `inventory_logs`, `loyalty_ledger_entries` | أكبر حزمة؛ يفضّل credit note |
| قيود DB (INV-12) | `models/invoice_adjustment_request.py` + migration | unique partial index `(invoice_id) where status='pending'` | يجب تنظيف التكرارات قبل الإنشاء |
| الواجهة (INV-07/08/09/10/11/16/20/21/24) | `useInvoicesData.ts`، `InvoicesTable.tsx`، `InvoicesToolbar.tsx`، `InvoicesDialogs.tsx`، `Invoices.tsx`، `InvoicesPagination.tsx`، `invoiceService.ts` | عقد الـ hook والـ URL params | يمكن تقسيمها إلى PRs صغيرة |
| الـ API (INV-14/15/17/18/22/23) | `invoices.py`، `invoice_adjustment_requests.py`، schemas | شكل JSON (money)، تحقق التواريخ، GET PDF | تغيير serialization يحتاج تدرجًا |
| الأمان/الموارد (INV-19) | `invoices.py` + `core/limiter` | لا | حدود لكل مستخدم/IP |

**عقود لا يجب كسرها:** `GET /invoices` (`items`, `total`, `skip`, `limit`, `summary`), `POST /invoices/manual` (Idempotency-Key والاستجابة `InvoiceRead`), `POST /invoices/{id}/adjustment-requests` (شكل `requested_values` لكل نوع), و`GET /invoices/{id}/pdf` (media type).

---

## 17. Tests & Rollback

### 17.1 اختبارات قبول مقترحة (لم تُشغّل)

| # | الاختبار | المتوقع |
|---|---|---|
| T1 | `ACCOUNTANT` → `POST /invoices/{id}/adjustment-requests` | `403` |
| T2 | فاتورة بـ `created_at` = 2026-01-31T22:30Z (صالون UTC+2) وشهر يناير مقفل | يُمنع التعديل بقفل يناير |
| T3 | نفس الفاتورة وشهر فبراير مقفل فقط | لا يُمنع بسبب فبراير |
| T4 | بيع 100 نقدي، إرجاع نصف الكمية، ثم `shift_window_totals` | `cash_sales` = 50 وليس 100 |
| T5 | نفس السيناريو ثم `financial_summary._collected_for_period` | `collected` = 50، و`outstanding` غير سالب |
| T6 | إرجاع جزئي ثم طلب إلغاء | يُرفض أو يعكس المتبقي فقط؛ المخزون لا يتجاوز الأصل |
| T7 | تعديل خصم/إلغاء ثم تنزيل PDF وإرساله | PDF مطابق أو مبطَل؛ لا إجمالي قديم |
| T8 | فتح `/invoices?page=3` والانتظار >350ms | تبقى الصفحة 3 |
| T9 | فتح PDF/طباعة حرارية مع popup blocker | تعمل عبر بديل inline أو نافذة مسبقة |
| T10 | `ACCOUNTANT` يفتح الفراغ | لا يظهر "إنشاء من POS" |
| T11 | `from_date=garbage` | `422` بدل تجاهل صامت |
| T12 | axe على `/invoices` (ديسكتوب/موبايل) | لا مخالفات حرجة جديدة |

### 17.2 اختبارات انحدار إلزامية

```text
backend: tests/test_invoices.py
backend: tests/test_invoice_create.py
backend: tests/test_invoice_archive.py
backend: tests/test_invoice_void_reversal.py
backend: tests/test_invoice_quote.py
backend: tests/test_p0_security_regressions.py
backend: tests/test_daily_summary.py
frontend: src/test/invoicesFeature.test.tsx
frontend: src/test/routesResolve.test.ts
frontend: src/test/a11y/financial-a11y.spec.ts (إن غطّت /invoices)
```

### 17.3 خطة التراجع (Rollback)

1. **قبل أي migration:** نسخة احتياطية للـ DB (SQLite/PostgreSQL dump) وتشغيل استعلام كشف طلبات معلقة مكررة.
2. **الـ unique partial index (INV-12):** ترك migration `up/down` واضحين؛ التراجع بإسقاط الفهرس فقط (لا فقدان بيانات).
3. **تسوية المدفوعات (INV-03):** إن أُضيفت صفوف تعويضية، يجب أن تكون قابلة للتمييز (`reference_no`/type) مع سكربت عكسي يحذفها أو يعيدها؛ لا حذف مباشر لصفوف أصلية.
4. **PDF invalidation:** قابلة للعكس بإعادة `pdf_path` القديم من نسخة؛ لا حذف ملفات أصلية فورًا (احتفظ بأرشيف).
5. **الواجهة:** كل تغيير في PR صغير منفصل، والتراجع git revert لا يمس الخادم.
6. **مراقبة بعد النشر:** عدد الفواتير بفرق `sum(payments) != total_amount`، وعدد طلبات `processing` العالقة، وعدد أخطاء PDF/WhatsApp.

---

## 18. Approval Required

لا يبدأ أي تنفيذ قبل قرارات المستخدم التالية:

- [ ] **INV-01:** تأكيد أن `ACCOUNTANT` ممنوع من إنشاء طلبات التعديل (التوصية: نعم) أم مسموح له عمدًا؟
- [ ] **INV-03:** السياسة المحاسبية للإرجاع الجزئي: تعديل صفوف `InvoicePayment`/إضافة صفوف تعويضية، أم إصدار **credit note** منفصل وعدم تعديل الفاتورة الأصلية؟
- [ ] **INV-04:** هل يُسمح بالإلغاء بعد إرجاع جزئي؟ إن نعم، ما معادلة عكس المتبقي (نقد/مخزون/ولاء)؟
- [ ] **INV-05:** سياسة الوثيقة: إعادة توليد PDF بنفس الفاتورة، أم watermark "ملغاة/مرتجعة"، أم الاحتفاظ بالأصل وإصدار مستند ائتمان؟
- [ ] **INV-02:** تأكيد أن توقيت الصالون (`salon_timezone`) هو مصدر الحقيقة لقفل الشهر والتقارير.
- [ ] **INV-07:** اعتماد نهج الوصول للصف: رابط/زر داخل الخلية الأولى أم صف تفاعلي بدلالة row؟
- [ ] **INV-13:** أولوية بناء واجهة الإرجاع الجزئي الآن أم بعد إصلاح المحاسبة؟
- [ ] **INV-19:** حدود rate limiting المطلوبة لـ PDF/WhatsApp.
- [ ] **INV-14:** هل نغيّر شكل JSON للمبالغ (Decimal string/minor units) الآن أم في إصدار API جديد؟
- [ ] **التصميم:** اعتماد Recommendation (Design A + عناصر B) وLevel 2 قبل أي عمل واجهة.

---

### ملحق: منهج الشدة

- **Critical:** تأثير فوري واسع على المال/البيانات أو تجاوز كامل للصلاحيات دون تخفيف. لا يوجد بند مؤكد بهذه الشدة في الكود الحالي.
- **High:** خرق ضابط مالي/أمني مؤكد مع تخفيف جزئي أو أثر محاسبي/مخزوني واضح.
- **Medium:** خلل سلوكي أو وصولي مؤكد بأثر محدود/قابل للتحايل، أو فجوة تغطية مهمة.
- **Low:** تدقيق/اتساق/صيانة/مصادقة موارد محدودة الأثر.

**حدود التدقيق:** لم يُشغّل أي سيرفر أو اختبار أو migration، ولم تُفحص ملفات `.env` أو أسرار، ولم يُقَس الأداء فعليًا. الأحكام المتعلقة بسلوك المتصفح أو بالتزامن على SQLite موسومة `Likely`/`Needs Testing` حيث لا يمكن إثباتها بالقراءة وحدها.

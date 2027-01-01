# POS-20 / POS-24 (Low) — إغلاق بقايا قابلية الصيانة

**التاريخ:** 2026-12-21
**المرجع:** `AUDIT_V3.1/PAGE_AUDITS/pos.md` (POS-20: 542-548، POS-24: 574-580)
**السياق السابق:** `AUDIT_V3.1/AGENT_REPORTS/pos-low-remaining.md` (POS-20 جزئي، POS-24 ممنوع)
**النطاق:** `frontend/src/services/sessionService.ts`، `frontend/src/features/pos/**`،
`frontend/src/pages/cashier/POS/**`، `backend/app/services/invoice_number_service.py`، اختبارات POS.
**لم يُلمس:** `invoices.py`، `invoiceService.ts`، `frontend/tsconfig.json`، أي migration، أي حزمة.

---

## 1) جدول الحصيلة

| البند | الحالة | ما نُفّذ | الملفات | التحقق |
|---|---|---|---|---|
| POS-24 · طبقة `sessionService` الميتة | ✅ fixed | `grep` لكل `sessionService`/`services/session` (استيراد ثابت أو ديناميكي) لم يجد أي مستورد → حُذف الملف | `frontend/src/services/sessionService.ts` (محذوف) | `grep` + `tsc` |
| POS-24 · فحص أرقام اليوم لكل بيع | ✅ fixed | العداد صار المصدر الوحيد؛ فحص جدول الفواتير يحدث مرة واحدة يوميًا فقط عند غياب صف العداد (seed)، والزيادة على الصف الموجود ذرّية | `backend/app/services/invoice_number_service.py`، `backend/tests/test_pos_invoice_numbering.py` (جديد) | 4 pytest جديدة + 61 قديمة |
| POS-24 · PDF داخل المعاملة + `invoiceService.createManual` الميتة | ⏸️ deferred | مملوكة لدفعة الفواتير المتوازية؛ `invoices.py` و`invoiceService.ts` في قائمة الممنوع | لا شيء | — |
| POS-20 · `POSRecord = any` | ✅ fixed | `POSRecord = Record<string, unknown>`، وتوسيع الأنواع المسمّاة واستخدامها على كل حدود POS | `frontend/src/features/pos/types.ts` + 19 ملف واجهة (القائمة في §3) | `npx tsc --noEmit` → 0 |
| POS-20 · `any` في `usePOSLogic.ts:614` و`SessionsQueue.tsx:43-47,184-186` | ✅ refuted (مُصلح في دفعة سابقة) | المواضع الحالية مكتوبة: `SessionsQueue` تستقبل `ReadyAppointmentRecord`، و`takeSaleSnapshot` يبني `HeldSaleSnapshot` مسمّى | `SessionsQueue.tsx`، `usePOSLogic.ts` | `grep` لا `any` + `tsc` |
| POS-20 · `noImplicitAny` عام | ⏸️ deferred بقيد المهمة | `frontend/tsconfig.json` لم يُعدّل (ممنوع). الخطر المتبقي خارج POS قائم لكنه خارج النطاق | لا شيء | — |

---

## 2) POS-24 · حذف `sessionService.ts`

**الدليل قبل الحذف:**
- `grep -r "sessionService|services/session"` على `frontend/` لم يجد إلا:
  - تعريفه داخل `frontend/src/services/sessionService.ts`,
  - إشارة في `frontend/tsconfig.tsbuildinfo` (ملف بناء مولّد، ليس استيرادًا).
- لا `import(...)` ديناميكي ولا `require(...)` لنفس المسار في أي ملف.
- لا barrel file في `frontend/src/services/` يعيد تصديره.

**الإصلاح:** حُذف الملف. (خدمة `app/services/session_service.py` في الخادم وحدة مختلفة ومستخدمة — لم تُمس.)

**التراجع:** إعادة إنشاء الملف من الـ commit السابق؛ لا مستورد له فلا شيء آخر يتأثر.

---

## 3) POS-20 · تقوية العقود

### ما تغيّر
- `POSRecord` لم يعد `Record<string, any>` بل `Record<string, unknown>`: أي قراءة لحقل غير مسمّى تحتاج تضييقًا صريحًا قبل استخدامها.
- توسيع الأنواع المسمّاة لتوثّق ما تقرأه الشاشات فعلًا، وإضافة عقدين جديدين:
  - `CatalogItemRecord`: الصف القابل للبيع (خدمة/منتج/عرض) كما تقرأه الشبكة والسلة.
  - `AppointmentServiceRecord`: بند خدمة داخل موعد الطابور.
  - حقول مضافة: `LoyaltySettingsRecord`، حقول الهاتف/الزيارات/النقاط في `CustomerRecord`، `serviceIds` في `BarberRecord`، إعدادات الضرائب/الرسوم/الخصم/الدفع الافتراضي في `BusinessSettingsRecord`، `ShiftUserRecord` وحقول الوردية، وحقول إيصال `InvoiceItemRecord`/`InvoiceRecord`.
- حدود POS صارت تستخدم الأنواع المسمّاة بدل `POSRecord` الخام:
  - `POSContextValue`: `currentShift: ShiftRecord`، `lastInvoice: InvoiceRecord`، `filteredItems: CatalogItemRecord[]`، `addToCart(item: CatalogItemRecord)`.
  - hooks: الكتالوج (`ServiceRecord`/`ProductRecord`/`OfferRecord`/`CategoryRecord`/`BarberRecord`/`BusinessSettingsRecord`)، الطابور (`ReadyAppointmentRecord`)، الوردية (`ShiftRecord`)، العميل (`CustomerRecord`).
  - domain: `cart.ts`، `pricing.ts`، `barcode.ts`، و`utils.ts`.
  - مكوّنات: `BarberSelector`، `CartItemsList`، `SessionsQueue`، `ItemSelection`، `ShiftSidebar`، `SuccessOverlay`.
- `ShiftSidebar`: أُزيلت `any` المحلية (`Record<string, any>` للتاريخ، `as any` للاستجابة والتقرير) واستُبدلت بـ`ShiftRecord`/`POSRecord`.

### `any` المتبقي
`grep` بنمط `:\s*any\b|<any>|as any|any\[\]|Record<string, any>` على
`frontend/src/features/pos/**` و`frontend/src/pages/cashier/POS/**` → **لا نتائج**.

الموضعان المذكوران في التدقيق تحديدًا:
- `usePOSLogic.ts:614` الحالي هو `customerPhone` داخل `takeSaleSnapshot` (بناء `HeldSaleSnapshot` المسمّى) — لا `any`.
- `SessionsQueue.tsx:43-47` هي `handleLoadAppointment(appointment: ReadyAppointmentRecord)`، و`184-186` هي props الـ`SessionCard` بالمثل — لا `any`.

### الحد المتبقي
`noImplicitAny` ما زال `false` في `frontend/tsconfig.json` لأن المهمة تمنع تعديله. `POSRecord` ما زال يُستخدم كأساس للأنواع المسمّاة وللحمولات غير المهيكلة (مثل `data` في `shiftReport.ts`)، لكنه لم يعد `any` فلا تمر قراءة حقل إلى الاستخدام بلا تضييق.

---

## 4) POS-24 · ترقيم الفواتير

**العيب على القرص (قبل):** `invoice_number_service.py:27-35` كان يجلب **كل** أرقام فواتير اليوم من قاعدة البيانات في كل عملية بيع لحساب `last_existing` (O(n) لكل بيع).

**الإصلاح:**
- استُخرج الفحص إلى `_last_existing_number(db, today_prefix)` بنفس المنطق حرفيًا (تجاهل اللاحقة غير الرقمية).
- `generate_invoice_no` يقرأ صف العداد أولًا (`SELECT counter_date ...` عبر مفتاح أساسي):
  - الصف موجود → لا فحص لجدول الفواتير إطلاقًا.
  - الصف غائب (أول بيع بعد الترحيل/استرجاع نسخة/حذف صف) → يُحسب `last_existing` مرة واحدة كـ seed.
- على SQLite/PostgreSQL صار التحديث عند التعارض `last_number = last_number + 1` بدل `max(last_number, last_existing) + 1` بعد أن أصبح `last_existing = 0` عند وجود الصف؛ الزيادة ذرّية في كل الديالكتات.
- فرع الديالكت العام (قراءة مقفلة `with_for_update`) لم يتغيّر سلوكه: `max(counter.last_number, last_existing) + 1`.

**ما لم يتغيّر:** الصيغة `INV-YYYYMMDD-NNNN`، العداد اليومي الواحد لكل مسارات الإصدار، الفهرس الفريد `ix_invoices_invoice_no`، والترتيب التسلسلي في التشغيل الطبيعي.

**مقايضة موثقة:** لو انحرف صف العداد يدويًا (تعديل قاعدة بيانات خارج التطبيق أو استرجاع جدول فواتير دون جدول العدادات) فالعداد الآن هو المرجع — كما يوصي التدقيق "الاعتماد على العداد" — بدل أن يرفعه فحص O(n). في التشغيل الطبيعي كل مسارات إصدار الفواتير تمر بهذه الخدمة فالانحراف لا يحدث.

**ملاحظة:** قِراءة القيمة النهائية لا تزال عبر كائن ORM كما كانت؛ لم يتغيّر هذا السلوك.

**الاختبار الجديد:** `backend/tests/test_pos_invoice_numbering.py` — 4:
1. أول رقم في اليوم يتابع بعد فاتورة موجودة (`0007` → `0008`).
2. اللاحقة غير الرقمية (`manual`) لا توقف الـ seed.
3. صف عداد موجود → لا استدعاء لـ`_last_existing_number` (monkeypatch يفشل الاختبار إن استُدعي).
4. إصداران متتاليان يعطيان `0001` ثم `0002` (زيادة ذرّية).

**التراجع:** إرجاع `invoice_number_service.py` إلى النسخة الماسحة، وحذف ملف الاختبار. لا تغيير schema ولا بيانات.

---

## 5) الاختبارات المشغّلة

| الأمر | النتيجة |
|---|---|
| `cd frontend && npx vitest run` على 19 ملف POS/offline/i18n/a11y (`pos*` + `currency` + `offlineQueueDialog` + `recentInvoicesDialog` + `design-tokens`) | **19 ملفًا / 120 اختبارًا ناجحًا** (15/79 ثم 4/41) |
| إعادة `npx vitest run src/test/a11y/pos.test.tsx` بعد آخر تعديل | **17 ناجحًا** |
| `cd frontend && npx tsc --noEmit` | **exit 0** |
| `cd backend && .venv\Scripts\python.exe -m pytest tests/test_pos_invoice_numbering.py -q` | **4 passed** |
| `cd backend && .venv\Scripts\python.exe -m pytest tests/test_invoice_create.py tests/test_invoice_quote.py tests/test_invoices.py tests/test_appointment_invoice_unification.py tests/test_pos_low_remaining.py tests/test_pos_remaining_fixes.py tests/test_pos_medium_fixes.py tests/test_pos_concurrency_sqlite.py -q` | **61 passed** |

لم تُشغَّل السويتة الكاملة، ولا Playwright/e2e، ولا dev servers.

---

## 6) التحقق من الحالة على القرص

بعد آخر تعديل أُعيد التحقق من العلامات في كل ملف معدّل (POSRecord = Record<string, unknown>، CatalogItemRecord، ShiftRecord، has_counter، اختبار العداد…) وكلها موجودة. أثناء العمل ظهر خطأ `tsc` عابر في `frontend/src/features/customers/components/CustomerDetails360.tsx` (`UserRound`) ثم اختفى عند إعادة قراءة الملف (البيئة أعادت الملف لحالة أحدث)؛ الملف خارج النطاق ولم يُلمس، والتحقق النهائي `tsc` نظيف.

## 7) خطة التراجع العامة

- POS-24 حذف الخدمة: إعادة ملف `frontend/src/services/sessionService.ts` الواحد.
- POS-24 ترقيم: إرجاع `backend/app/services/invoice_number_service.py` وحذف `backend/tests/test_pos_invoice_numbering.py`.
- POS-20: إرجاع الملفات المعدّلة (تغييرات أنواع فقط، بلا أثر تشغيلي). قائمة الملفات:
  - `frontend/src/features/pos/{types,utils,shiftReport}.ts`
  - `frontend/src/features/pos/domain/{barcode,cart,pricing}.ts`
  - `frontend/src/features/pos/components/{BarberSelector,CartItemsList}.tsx`
  - `frontend/src/features/pos/hooks/{usePOSCatalogQuery,usePOSCatalogSearch,usePOSCustomerLookup,usePOSLogic,usePOSQueueQuery,usePOSShiftQuery,useShiftStats}.ts`
  - `frontend/src/pages/cashier/POS/index.tsx`
  - `frontend/src/pages/cashier/POS/components/{ItemSelection,ShiftSidebar,SuccessOverlay}.tsx`
- لا migrations ولا تغييرات بيانات في كل ما سبق.

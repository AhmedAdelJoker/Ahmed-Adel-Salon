# إصلاحات POS متوسطة — POS-05 / POS-06 / POS-07

> النطاق: صفحة `/pos` فقط، وفق `AUDIT_V3.1/PAGE_AUDITS/pos.md`.
> لم تُعدَّل أي ملفات في `AUDIT_V3.1` غير هذا التقرير. لا migrations، لا تثبيت حزم، لا تشغيل خدمات أو dev servers.

---

## POS-05 · الولاء على صف Walk-in المشترك

**السبب الجذري**
كل بيع بلا هاتف يُنسب إلى صف `Walk-in` واحد (`pos_checkout_service.py:resolve_customer`)، ثم يُحدَّث ولاؤه لكل بيع (`invoices.py` → `update_customer_loyalty`) ويُسعَّر خصم المستوى من `visits_count` لنفس الصف (`loyalty_service.py:calculate_loyalty_discount`). فيتراكم `visits_count` و`loyalty_points` عبر زوّار مجهولين ويُمنح الخصم لأي زائر لاحق.

**الإصلاح (اتبع توصية التقرير: استثناء Walk-in من كسب/استبدال الولاء)**
- أُضيف `is_walk_in_customer(customer)` في `loyalty_service.py` يعرّف الصف المشترك بـ `first_name == "Walk-in"` (نفس مفتاح تعريفه المستخدم أصلًا في `resolve_customer` و`create_draft_invoice`).
- حُرِّم الصف من:
  - `update_customer_loyalty` → لا نقاط، لا زيارات، لا `lifetime_spend`، لا ترقية مستوى.
  - `calculate_loyalty_discount` → لا خصم حتى لو كان على الصف رصيد زيارات قديم.
  - `calculate_points_redemption` و`redeem_customer_points` → لا استبدال نقاط عليه.
  - `reverse_invoice_loyalty` و`reverse_partial_invoice_loyalty` → لا عكس على صف لم يتراكم عليه شيء (منعًا لإفساد رصيده عند إلغاء فاتورة ضيف).
- الفاتورة تظل تحمل `customer_id` للصف المشترك (شرط FK) والاسم المطبوع يبقى snapshot الكاشير. العميل الحقيقي (هاتف/سجل) لم يتغير سلوكه.

**الملفات المتغيرة**
- `backend/app/services/loyalty_service.py`
- `backend/tests/test_pos_medium_fixes.py` (جديد)

---

## POS-06 · بند خدمة بدون موظف مقبول على الخادم

**السبب الجذري**
`validate_line_employee` كان يعيد `None` فورًا عند غياب `employee_id`، فتُقبل بنود الخدمة والعروض الخدمية بلا مقدّم خدمة → عمولة صفر وسجل خدمة غير منسوب وتقارير أجور خاطئة. الواجهة وحدها كانت تمنع ذلك.

**الإصلاح (حرفيًا وفق توصية التقرير: 422 لبند خدمة/عرض خدمي بلا موظف مع استثناء عروض المنتجات)**
- `validate_line_employee` صار يرفض `422`:
  - أي بند `service` بلا موظف.
  - أي بند `offer` بلا موظف إذا كان العرض يضم خدمات (`OfferService` موجودة) — عبر `offer_has_service_lines`.
  - عروض المنتجات (بلا سطور خدمات) تبقى مسموحة بلا موظف، وكذلك بنود المنتجات.
- `resolve_items` يمرر الآن `offer_id` للتحقق، فينطبق الشرط على مساري `POST /invoices/manual` و`POST /invoices/quote` معًا.

**الملفات المتغيرة**
- `backend/app/services/pos_checkout_service.py`
- `backend/tests/test_pos_medium_fixes.py` (جديد)

---

## POS-07 · مسح السلة بصمت عند startSaleMode/loadSession

**السبب الجذري**
`startSaleMode` و`loadSession` (وزر التبويب الذي يستدعي `resetPOS` من `POSHeader.tsx:97-105`) كانا يمسحان حالة البيع مباشرة، بينما `startQuickSale` و`resumeHeldSale` يعلّقان البيع الجاري أولًا.

**الإصلاح (سياسة موحّدة: تعليق تلقائي park للسلة غير الفارغة بدل حوار تأكيد)**
- استُخرج `parkCurrentSale()` — يعلّق البيع الجاري كـ held sale دون لمس حالة الشاشة — ويستخدمه الآن:
  - `holdCurrentSale` و`resumeHeldSale` (بدل تكرار المنطق).
  - `startSaleMode`: تعلّق السلة قبل بدء وضع جديد.
  - `loadSession`: تعلّق البيع السابق قبل تحميل جلسة مختلفة؛ وإعادة النقر على الجلسة المحمّلة نفسها صارت no-op حتى لا تُمسح تعديلات السلة ولا تُنشأ نسخة معلّقة مكررة.
  - `resetPOS`: خيار جديد `park: true` تستخدمه `POSHeader` عند الرجوع لتبويب الجلسات؛ إعادة الضبط بعد البيع المكتمل تبقى hard reset بلا park.
- المفتاح الترجمي `held.auto_held_toast` أُضيف إلى `ar` و`en` (لا نصوص hardcoded).
- صيغة تخزين المبيعات المعلقة (`pos.heldSales.v1:<user>`) لم تتغير.

**الملفات المتغيرة**
- `frontend/src/features/pos/hooks/usePOSLogic.ts`
- `frontend/src/features/pos/types.ts` (توقيع `resetPOS` يقبل `park`)
- `frontend/src/pages/cashier/POS/components/POSHeader.tsx`
- `frontend/src/i18n/locales/ar/pos.json`
- `frontend/src/i18n/locales/en/pos.json`
- `frontend/src/test/posSaleTransitions.test.ts` (جديد)

---

## الاختبارات وأوامرها ونتائجها

| الأمر | النتيجة |
|---|---|
| `cd backend && .venv\Scripts\python.exe -m pytest tests/test_pos_medium_fixes.py -q` | **7 passed** — بيعان مجهولان متتاليان لا يغيّران نقاط/زيارات/صرف Walk-in ولا يمنحان خصمًا، منع استبدال نقاطه، بقاء ولاء العميل الحقيقي، 422 لخدمة بلا موظف (create + quote)، 422 لعرض خدمي بلا موظف، 200 لعرض منتجات بلا موظف |
| `cd backend && .venv\Scripts\python.exe -m pytest tests/test_invoice_create.py tests/test_invoice_quote.py tests/test_split_loyalty.py tests/test_loyalty_tier_resolution.py tests/test_loyalty_expiry.py tests/test_invoice_void_reversal.py tests/test_pos_cashier_contract.py -q` | **45 passed** (انحدار) |
| `cd frontend && npx vitest run src/test/posSaleTransitions.test.ts src/test/posWorkingHours.test.ts src/test/posProductOffers.test.ts src/test/posPricing.test.ts src/test/posDefaultPayment.test.ts src/test/posCatalogSearch.test.ts src/test/posCart.test.ts src/test/posBarcode.test.ts src/test/offlineInvoiceQueue.test.ts src/test/a11y/pos.test.tsx` | **10 files / 71 tests passed** — منها 7 اختبارات جديدة لـ POS-07 (park عند startSaleMode/loadSession/resetPOS park، no-op للجلسة نفسها، hard reset بعد البيع، park عند quick sale) |
| `cd frontend && npx tsc --noEmit` | **نجح (exit 0)** |

لم تُشغَّل السويتة الكاملة ولا e2e/playwright ولا dev servers.

## التحقق من التعديلات على القرص

أُعيد قراءة كل الملفات المعدّلة بعد تشغيل الاختبارات (loyalty_service، pos_checkout_service، usePOSLogic، types، POSHeader، ملفي الترجمة) وتأكد وجود كل التغييرات. لم تُرجع البيئة أي ملف لحالته القديمة في هذه الجلسة.

## خطة التراجع

- **POS-05:** `revert` لحراسات `is_walk_in_customer` في `loyalty_service.py` فقط. لا تغيير schema ولا بيانات؛ أرصدة Walk-in القديمة تبقى كما هي.
- **POS-06:** `revert` لرفع 422 في `validate_line_employee` وتمرير `offer_id` في `resolve_items`. قد يبقى عملاء قدامى يرسلون بنود خدمة بلا موظف يعملون كما قبل.
- **POS-07:** `revert` لـ `usePOSLogic.ts` (park wiring)، `POSHeader.tsx`، مفتاح `held.auto_held_toast`، وتوقيع `resetPOS`. لا migration ولا تغيير في صيغة التخزين المحلي للمبيعات المعلقة، فالمبيعات المعلقة القائمة تُقرأ كما هي.
- **الاختبارات:** حذف `backend/tests/test_pos_medium_fixes.py` و`frontend/src/test/posSaleTransitions.test.ts` عند التراجع الكامل (ملفان جديدان فقط، لا تعديل على اختبارات قائمة).

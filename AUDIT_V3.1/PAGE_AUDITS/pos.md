# تدقيق صفحة `/pos` — نقطة البيع (POS)

> **النطاق:** صفحة واحدة فقط: `/pos`.
> **الطريقة:** قراءة كود فقط (READ-ONLY). لم يُعدَّل أي ملف مصدر أو إعداد أو قاعدة بيانات، ولم تُثبَّت حزم ولم تُشغَّل اختبارات أو خدمات.
> **قاعدة الأدلة:** كل ادعاء جوهري مرفق بـ `file:line`. الحالات: `Verified` (مؤكد من الكود)، `Likely` (استنتاج قوي يحتاج تشغيلًا)، `Needs Testing`، `Recommendation`.
> **سياق سابق:** `docs/reports/PAGE_AUDIT_POS.md` قُرئ كسياق فقط. بعض ادعاءاته غير مدعومة بالكود الحالي — مثل «فواتير موقّعة محليًا» في طابور الأوفلاين: الطابور في الواقع `localStorage` نصّي غير موقّع (`frontend/src/lib/offline/invoiceQueue.ts:41-72`).

---

## 1) Page Identity — هوية الصفحة

| الحقل | القيمة |
|---|---|
| الاسم | نقطة البيع — POS |
| المسار | `/pos` (`frontend/src/app/route-registry.tsx:345-361`) |
| الأدوار المسموحة | `ROLES.FRONT_DESK` = `OWNER/ADMIN/MANAGER/CASHIER` (`route-registry.tsx:43`) |
| الوظيفة | إصدار فواتير بيع مباشرة (خدمات من جلسات الاستقبال، منتجات وعروض منتج)، إدارة وردية الدرج، إعادة طبع، طلب إلغاء/إرجاع جزئي، بيع أوفلاين مؤجّل، مبيعات معلّقة |
| المستخدم الأساسي | الكاشير (front desk). المدير/المالك للاعتمادات وإغلاق الوردية والتدقيق |
| غير المسموح | `barber` و`accountant` لا يصلان للصفحة (`route-registry.tsx:43`)، والمحاسب مستبعد من كتابة الفواتير في الخلفية (`backend/app/api/deps.py:53-55`) |
| نمط الواجهة | ERP كثيف، عربي RTL أولًا مع i18n كامل (`frontend/src/i18n/index.ts:177` يضبط `dir`)، دعم ثيم/كثافة عبر «Royal OS» (`DESIGN.md`) |

**الملفات المرتبطة بالصفحة**

- الصفحة: `frontend/src/pages/cashier/POS/index.tsx`، `POSContext.tsx` (shim)، `components/*` (14 مكوّنًا).
- الميزة: `frontend/src/features/pos/**` (hooks، domain، api keys، components، types، shiftReport، utils).
- الخدمات: `frontend/src/services/posShiftService.ts`، `managerApprovalService.ts`، `api.ts`؛ و`invoiceService.ts`/`sessionService.ts` موجودة لكن غير مستوردة من أي ملف (`grep` يجد تعريفها فقط).
- الأوفلاين: `frontend/src/lib/offline/invoiceQueue.ts`، `useOfflineSync.ts`.
- الخلفية: `backend/app/api/v1/endpoints/invoices.py`، `pos_shifts.py`، `appointments.py`، `customers.py`، `products_catalog.py`، `offers.py`، `invoice_adjustment_requests.py`، `auth.py`؛ الخدمات `pos_checkout_service.py`، `pos_shift_service.py`، `invoice_number_service.py`، `loyalty_service.py`، `manager_approval_service.py`، `inventory_service.py`.

---

## 2) Dependency Map — خريطة التبعيات

**سلسلة التتبع:** Component → Hook/State → Service → API → Backend Handler → Backend Service → Model/Table → Permission → Test.

| طبقة | العنصر | الدليل |
|---|---|---|
| Component | `POSLayout` + `POSHeader/SessionsQueue/ItemSelection/CheckoutBar/SuccessOverlay/ManagerApprovalModal/POSBottomNav` | `pages/cashier/POS/index.tsx:48-374` |
| State | `POSProvider` = ثلاث Contexts مفصولة (catalog/queue/sale) فوق `usePOSLogic` | `features/pos/POSContext.tsx:19-133`، `features/pos/hooks/usePOSLogic.ts:52-917` |
| Hooks | `usePOSCatalogQuery`، `usePOSQueueQuery`، `usePOSShiftQuery`، `useShiftStats`، `usePOSCustomerLookup`، `usePOSCatalogSearch`، `useBarcodeScanner` | `features/pos/hooks/*` |
| Domain | `pricing.ts` (معاينة المال)، `cart.ts` (قواعد السلة)، `barcode.ts`، `workingHours.ts` | `features/pos/domain/*` |
| Service | `api` (axios + interceptors)، `posShiftService`، `managerApprovalService` | `frontend/src/services/*` |
| Offline | `invoiceQueue` (localStorage) + `useOfflineSync` | `lib/offline/*` |

**واجهات API التي تستدعيها الصفحة فعلًا**

| Method/Path | المستدعي | Handler | الصلاحية |
|---|---|---|---|
| GET `/services?limit=1000` | `usePOSCatalogQuery` | `services.py` | any staff |
| GET `/employees/pos` | `usePOSCatalogQuery` | `employees.py:619-632` | any staff |
| GET `/service-categories`, `/business-settings` | `usePOSCatalogQuery:34-47` | — | any staff (`business_settings.py:375-378`) |
| GET `/products?limit=1000` و`?q=` | `usePOSCatalogQuery:50-56`، `usePOSCatalogSearch:45-48` | `products_catalog.py:55-69` | cashier/manager/owner/accountant |
| GET `/offers/active` | `usePOSCatalogQuery:58-61` | `offers.py:285-297` | any staff |
| GET `/appointments/ready-for-payment` | `usePOSQueueQuery:22-30` | `appointments.py:878-918` | any staff |
| GET `/pos-shifts/current` | `usePOSShiftQuery:24-29` | `pos_shifts.py:97-109` | shift operator |
| GET `/pos-shifts/current/stats` | `useShiftStats:37-49` | `pos_shifts.py:111-194` | shift operator |
| GET `/customers/search?phone=` | `usePOSCustomerLookup:103-105` | `customers.py:157-205` | any staff |
| GET `/customers/{id}` | `usePOSCustomerLookup:155` | `customers.py:206-...` | any staff |
| POST `/invoices/quote` | `CheckoutBar.tsx:292` | `invoices.py:621-674` | cashier/manager/admin/owner |
| POST `/invoices/manual` + `Idempotency-Key` | `CheckoutBar.tsx:299-301`، `invoiceQueue.ts:220-222` | `invoices.py:234-618` | cashier/manager/admin/owner |
| GET `/invoices/today` | `RecentInvoicesDialog.tsx:51-60` | `invoices.py:739-...` | + accountant |
| POST `/invoices/{id}/adjustment-requests` | `RecentInvoicesDialog.tsx:81-84, 117-121` | `invoice_adjustment_requests.py:508-590` | cashier/manager/owner |
| POST `/invoice-adjustment-requests/{id}/approve|reject` | شاشة الموافقات (خارج POS) | `invoice_adjustment_requests.py:691-708` | owner/admin/manager |
| POST `/pos-shifts/open` | `ShiftSidebar.tsx:110` | `pos_shifts.py:200-301` | shift operator |
| POST `/pos-shifts/{id}/close` | `ShiftSidebar.tsx:147-151` | `pos_shifts.py:303-488` | shift operator |
| GET `/pos-shifts`، `/{id}/stats` | `ShiftSidebar.tsx:104, 208, 225` | `pos_shifts.py:1942-1951, 490-543` | cashier (own) / manager+ (all) |
| GET `/pos-shifts/total-balance` | `SalonContext.tsx:207, 275` | `pos_shifts.py:1954-1983` | cashier/manager/owner |
| POST `/auth/manager-approval` | `ManagerApprovalModal.tsx:52-56`، `ShiftSidebar.tsx:133-137` | `auth.py` | أي مستخدم مصادق، ببيانات مدير |

**الجداول/النماذج المتأثرة:** `invoices`، `invoice_items`، `invoice_payments`، `pos_shifts`، `customers`، `loyalty_ledger_entries`، `products`، `inventory_logs`، `offers`، `services`، `employees`، `appointments`، `appointment_services`، `invoice_counter`، `invoice_adjustment_requests`، `cash_transactions`، `expenses`، `business_settings`، `notifications`، `revoked_tokens`/`audit_logs`.

**الاختبارات المرتبطة:** خلفية: `test_invoice_create.py`، `test_invoice_quote.py`، `test_invoice_void_reversal.py`، `test_pos_shifts.py`، `test_pos_close_policy.py`، `test_pos_security_hardening.py`، `test_pos_cashier_contract.py`، `test_pos_concurrency_sqlite.py`، `test_shift_money_integrity.py`، `test_split_loyalty.py`، `test_loyalty_*`. أمامية: `posPricing`، `posCart`، `posBarcode`، `posCatalogSearch`، `posProductOffers`، `posWorkingHours`، `posDefaultPayment`، `offlineInvoiceQueue`، `a11y/pos.test.tsx`، `e2e/pos.spec.ts`، `a11y/e2e/pos-a11y.spec.ts`.

---

## 3) Current State (AS-IS)

**التخطيط** (`index.tsx:309-351`): ثلاث حالات متجاوبة —
- `xl`: ثلاثة أعمدة `جلسات | كتالوج | فاتورة` (`xl:grid-cols-[...]`, سطر 312).
- `lg`: عمودان `كتالوج | فاتورة` مع درج جلسات (`index.tsx:293-307, 354-363`).
- موبايل: لوحة واحدة عبر شريط سفلي بثلاث تبويبات `ops/items/cart` (`POSBottomNav.tsx:8-12`)، والتبديل يتبع وضع البيع (`index.tsx:77-81`).

**أوضاع البيع** (`SaleMode = idle|products|session`، `types.ts:29`):
- `products`: بيع المنتجات وعروض المنتج فقط، بلا حلاق (`usePOSLogic.ts:266-276, 300-309`).
- `session`: عند تحميل بطاقة جلسة استقبال؛ العميل مقفل والإبر/الخدمات من الحجز (`usePOSLogic.ts:553-607`).
- لا يوجد بيع خدمة walk-in يدوي (قرار تصميم موثّق `types.ts:18-28`).
- عند فتح الصفحة يبدأ وضع المنتجات تلقائيًا (`index.tsx:83-93`).

**الكتالوج:** تحميل مرحلتين عبر React Query: المرحلة 1 حاجزة (خدمات/موظفو POS/فئات/إعدادات)، المرحلة 2 خلفية (منتجات/عروض) (`usePOSCatalogQuery.ts:18-131`). بحث محلي تحت حرفين، وخادمي بعد 300ms عند ≥2 أحرف (`usePOSCatalogSearch.ts:108-139`). الشبكة والطابور مُحصّنان عبر `@tanstack/react-virtual` (`ItemSelection.tsx:90-122`، `SessionsQueue.tsx:50-61`).

**تدفق الجلسة:** بطاقة جلسة → `loadSession` → عربة خدمات + عميل + باربر → `CheckoutBar` يتحقق ويبني payload (`CheckoutBar.tsx:247-280`) → `POST /invoices/quote` لمقارنة الإجمالي (`CheckoutBar.tsx:292-297`) → `POST /invoices/manual` بمفتاح idempotency (`CheckoutBar.tsx:284, 299-301`) → نجاح → `resetPOS` + تحديث الطابور (`CheckoutBar.tsx:305-314`) → `SuccessOverlay` للطبع (`SuccessOverlay.tsx:64-72, 182-226`).

**الدفع والخصم:** طرق `cash/card/wallet/bank_transfer` أو `split` مع سطور متعددة؛ التحقق من مجموع القسمة في الواجهة والخادم (`CheckoutTotals.tsx:400-523`، `invoices.py:422-428`). الخصم اليدوي محدود بسقف الكاشير من إعدادات المالك؛ تجاوزه 403 (`pos_checkout_service.py:495-505`). اعتماد المدير مطلوب فقط عند تجاوز سقف قيمة الفاتورة (`invoices.py:365-380`) وعند إغلاق وردية بفارق كبير (`pos_shifts.py:380-407`) وطلبات التعديل (`invoice_adjustment_requests.py`).

**الوردية:** فتح/إغلاق من حوار رأس الصفحة (`POSHeader.tsx:250-272, 289-304`) عبر `ShiftSidebar`؛ عدّاد نقدي، فارق متوقع/فعلي، ملاحظة واعتماد مدير عند تجاوز الحد، ثم طبع تقرير (`ShiftSidebar.tsx:124-191, 265-266`). الوردية واحدة على مستوى الصالون (فهرس فريد جزئي `pos_shift.py:38-49`).

**الميزات التشغيلية:** اختصارات F2/F3/F4/F8/F9/F10 وCtrl+Enter (`index.tsx:150-206`)، ماسح باركود (burst + Enter) (`useBarcodeScanner.ts:32-59`)، مبيعات معلّقة في localStorage لكل مستخدم (`usePOSLogic.ts:169-193, 678-784`)، طابور أوفلاين بـ idempotency (`invoiceQueue.ts`)، إعادة طبع وطلب إلغاء/إرجاع من فواتير اليوم (`RecentInvoicesDialog.tsx`)، وطباعة حرارية عبر المتصفح/الأصلي (`SuccessOverlay.tsx:182-215`).

---

## 4) UI/UX Findings

**قوة**
- نظام تصميم متسق بالـ semantic tokens، بلا ألوان خام في صفحة POS (`features/pos/README.md:9-28`).
- RTL أولي بالخصائص المنطقية `ms/me/ps/pe/start/end` (نفس المرجع)؛ الاختبار `rtl-logical-spacing.test.ts` يفرض ذلك.
- أهداف لمس ≥44px عبر `.touch-target` (`frontend/src/styles/base.css:610-613`)، أزرار كتالوج كاملة قابلة للتفعيل (`ItemSelection.tsx:155-170`).
- تنقل كيبوردي شامل + تلميح اختصارات (`ShortcutsHelp.tsx:61`)، حوارات Radix (focus trap/Escape) (`SuccessOverlay.tsx:29-37`).
- حالات تحميل/خطأ صريحة في البداية: spinner عند التحميل و`ErrorState` عند موت الكتالوج بدل شبكة فارغة مضللة (`index.tsx:208-235`).

**ضعف**
- **تبويبات الشريط السفلي**: `role="tablist"` مع أزرار `role="tab"` بلا `tabpanel`/`aria-controls` وبلا تنقل بالأسهم — نمط ARIA ناقص (POS-19).
- **ازدحام رأس الصفحة على الموبايل**: 7+ أزرار إجراءات في صف واحد قابل للتمرير الأفقي (`POSHeader.tsx:170-286`)، مع إخفاء نصوص بعضها على الشاشات الصغيرة.
- **اختصارات عامة تعمل أثناء الحوارات**: معالج `keydown` على `window` بلا فحص لحالة الحوار/التركيز (`index.tsx:167-206`)؛ F8 يمكن أن ينقر زر الدفع الموجود تحت الحوار (POS-19).
- **رسائل خطأ مضللة**: عند فشل طلب الإلغاء/الإرجاع يعرض النص الاحتياطي رسالة النجاح نفسها (`RecentInvoicesDialog.tsx:92, 130`)، ووصف الحوار يعرض نص «لا فواتير» دائمًا (`RecentInvoicesDialog.tsx:144`).
- **بطاقات الوردية مكررة الدلالة**: «vault linked» و«vault total» يعرضان تقريبًا نفس الرقم بمصدرين متقاربين (`ShiftSidebar.tsx:432-447`)؛ وأحدهما لا يخصم النثريات النقدية (`pos_shifts.py:1972-1980`).
- **تفاوت التوقيت**: `isShopOpen` في الواجهة يحسب بساعة المتصفح وساعات العمل فقط، بينما الخادم يستخدم ساعة الصالون والعطلات (`workingHours.ts:29-60` مقابل `pos_shift_service.py:69-75` و`core/working_hours.py:134-150`) — قد تعطل الواجهة فتح وردية يسمح بها الخادم أو العكس.
- **كثافة رسائل**: `console.error` في مسارات فشل الإنتاج (`CheckoutBar.tsx:316`، `usePOSLogic.ts:627`).
- **WCAG 2.2 AA**: أهداف اللمس والحوارات جيدة؛ ما لم يُتحقق منه: نسب التباين (لم تُقس)، نمط التبويبات، وحالة تتبع إغلاق الحوارات وإعادة التركيز بعد الطبع. المشروع يعلن هدف 2.1 AA (`DESIGN.md`) لا 2.2.

---

## 5) Frontend Findings

**قوة**
- فصل مسؤوليات حقيقي: contexts مفصولة بـ `useMemo` لتقليل إعادة الرسم (`POSContext.tsx:9-18, 31-44, 81-124`)، منطق نقي قابل للاختبار في `domain/`، مفاتيح استعلام مركزية مع بادئات تُبطلها WebSocket (`posQueryKeys.ts:1-18`، `lib/queryKeys.ts:26`).
- حماية من السباقات في تبديل الجلسات عبر `sessionCustomerRequest` ref (`usePOSCustomerLookup.ts:64, 152-165`، `usePOSLogic.ts:524, 576-600`).
- virtualized grid/list مع قياس ديناميكي للارتفاع (`ItemSelection.tsx:108-117`، `SessionsQueue.tsx:50-61`).
- طابور أوفلاين بمفاتيح idempotency، مقيد بالمستخدم، وقفل replay بين التبويبات، ولا يحذف سجل مالي مرفوض (`invoiceQueue.ts:9-20, 129-150, 159-178, 199-251`).
- فصل الأصوات الناجحة/الفاشلة بـ WebAudio بلا أصول خارجية (`CheckoutBar.tsx:87-143`).

**ضعف**
- **الأنواع**: `POSRecord = Record<string, any>` (`types.ts:5`)، و`noImplicitAny: false` في `tsconfig` يسمح بمعالجات غير مهيكلة (`usePOSLogic.ts:614`، `SessionsQueue.tsx:43-47, 178-187`) (POS-20).
- **تكرار المنطق**: معادلة الأسعار المُعاينة تعيد تنفيذ منطق الخادم يدويًا (`pricing.ts:47-168` مقابل `pos_checkout_service.py:475-571`)؛ وطبقة الخدمة `invoiceService.createManual` ميتة لأن `CheckoutBar` ينادي `api.post` مباشرة (POS-24).
- **Effect بلا تبعيات**: مستمع `pos:approval-saved` يعاد تسجيله كل render (`CheckoutBar.tsx:368-374`)، وتكرار الأصوات داخل نفس المكوّن (POS-12).
- **طلبات زائدة**: مستمع WebSocket خاص في `usePOSLogic.ts:613-633` بجانب إبطال الاستعلامات المركزي (`lib/queryKeys.ts:26`)، واستطلاع كل 60 ثانية للوردية والإحصاءات (`useShiftStats.ts:51-59`) — مقبول لكنه مكرر.
- **فقدان حالة السلة**: `startSaleMode` و`loadSession` يمسحان السلة دون حفظ/تأكيد، بخلاف `startQuickSale`/`resumeHeldSale` الذين يحفظان البيع الحالي (POS-07).
- **`useSocket?.()`**: استدعاء hook بصيغة اختيارية (`usePOSLogic.ts:54`) — شكل يخالف قواعد Hooks حتى لو كان الدالة معرّفة دائمًا (POS-23).
- **الاعتماد على `window` event bus**: تدفق الاعتماد يعتمد على حدث `pos:approval-saved` (`ManagerApprovalModal.tsx:60-61` ← `CheckoutBar.tsx:368-374`) بدل تمرير حالة صريح (POS-12).
- **ملاحظات أنواع/`any` في حدود الواجهة**: استجابات الوردية والتاريخ تُصبّ في `any` (`ShiftSidebar.tsx:208, 232`)، و`POSRecord` يخفي عقد الـ API الفعلي.

---

## 6) Backend Findings

**قوة**
- الأسعار دائمًا من الكتالوج، و`unit_price` من العميل للعرض فقط (`pos_checkout_service.py:1-12, 101-145`؛ اختبار `test_quote_uses_server_prices_not_client_prices`).
- Idempotency إلزامي مع فريد `(created_by_user_id, idempotency_key)` ومقارنة `request_hash` (409 عند اختلاف الطلب) (`invoices.py:282-307`، `invoice.py:34-38`؛ `test_invoice_create.py:411-437, 587`).
- اعتماد المدير: JWT قصير العمر 5 دقائق، غرض محدد، مربوط بالطالب، يُستهلك مرة واحدة ويُبطَل داخل معاملة البيع (`manager_approval_service.py:175-231`، `invoices.py:374-380`)، مع منع الكاشير من إصدار token لنفسه (`test_pos_security_hardening.py:90`).
- التحقق من مجموع القسمة في الخادم (`invoices.py:422-428`، اختبار `test_split_invoice_rejects_mismatched_total`).
- قفل الشهر، منع فاتورتين لحجز واحد (فهرس فريد + معالجة IntegrityError)، وسقف الخصم للكاشير (`invoices.py:309-319, 453-481`، `pos_checkout_service.py:495-505`).
- إقفال الوردية ذري بـ conditional UPDATE + row lock، واعتماد المدير عند تجاوز الفارق، وتسجيل settlement audit (`pos_shifts.py:315-319, 380-452, 454-462`؛ `test_pos_close_policy.py:94-291`).
- سير عمل التعديل/الإلغاء/الإرجاع لا يسمح بمراجعة طلب أنشأه نفس المستخدم، ويقفل الفاتورة قبل التطبيق ويعكس النقد/المخزون/الولاء في نفس المعاملة (`invoice_adjustment_requests.py:283-333, 336-352, 614-615`).
- أسرار: لا كلمة مرور مدير في أي payload؛ فقط `/auth/manager-approval` يستقبلها ويبادلها بـ token (`managerApprovalService.ts:23-43`، `invoice.py:85-89`)؛ والاختبار `test_invoice_response_carries_no_credential_material` يغطي التسريب.

**ضعف**
- **ترتيب بوابة الوردية قبل Idempotency**: إعادة إرسال فاتورة نُفذت فعلًا قد تُرفض 400 إذا أُغلقت/أُغلق تلقائيًا الوردية، فلا يعمل الـ replay (POS-02) (`invoices.py:247-281` قبل `282-307`).
- **استناد الوردية غير متسق**: `get_current_active_shift` يسمح للمدير بالبيع باستخدام وردية غيره (`deps.py:110-136`)، لكن `_current_shift_for` يبحث عن وردية المستخدم نفسه فقط (`pos_checkout_service.py:194-202`، `invoices.py:329`) → `shift_id = NULL` للفاتورة والدفعات (POS-03).
- **بند خدمة بدون موظف مقبول**: `validate_line_employee` يعيد `None` إذا لم يُرسل `employee_id`، فلا عمولة ولا إسناد (`pos_checkout_service.py:148-173, 404-410`) (POS-06).
- **Walk-in مشترك**: إعادة استخدام صف `Walk-in` الواحد (`pos_checkout_service.py:363-379`) مع منح ولاء لكل بيع عليه (`invoices.py:493-495`، `loyalty_service.py:183-231`) (POS-05).
- **إنشاء عميل متزامن**: `db.flush()` لعميل جديد غير محمي بمعالجة `IntegrityError` (`pos_checkout_service.py:353-362`) → 500 محتمل عند تزامن رقمين متطابقين (POS-11).
- **الاعتماد غير مربوط بالفاتورة**: التوكن يتحقق من الغرض والطالب فقط (`manager_approval_service.py:195-203`)، ويبقى في حالة POS بعد فشل المحاولة (`usePOSLogic.ts:503-525`) (POS-04).
- **تجاوزات صامتة**: حظر الوردية محاط بـ `try/except Exception: pass`، ففشل تحميل الإعدادات يعطّل الشرط دون أثر (`invoices.py:259-281`)؛ ومقارنات الأدوار تخلط `normalize_role` مع `.lower()` الخام (`pos_shifts.py:219, 388, 413`، `deps.py:123`) (POS-23).
- **مخزون سالب/كمية كبيرة**: `quantity: gt=0` بلا حد أقصى، ورفض نفاد المخزون يحدث متأخرًا عبر استثناء 400 من `remove_stock` (`inventory_service.py:113-115`)؛ ليس عيبًا أمنيًا لكنه رسالة خطأ متأخرة بعد بناء الفاتورة.
- **PDF داخل المعاملة**: توليد الفاتورة PDF قبل `commit` يطيل القفل ويترك ملفًا يتيمًا عند التراجع (`invoices.py:545-559`) (POS-25).
- **`GET /ready-for-payment` يكتب**: إصلاح جلسات فارغة ثم `commit` داخل GET (`appointments.py:897-916`).
- **لا rate limit على المسارات المالية**: `/invoices/manual` و`/invoices/quote` بلا dependency تحفيظ، ونظام `rate_limit` مستخدم في auth/attendance فقط (`invoices.py:234-246, 621-626`؛ `core/rate_limit.py`) (POS-15).

---

## 7) Database Findings

**قوة**
- فهارس مقصودة على `invoices` (باربر/تاريخ/درافت/void)، وقيود عدم سالبية مبالغ الفاتورة، وفريد `(creator, idempotency_key)` وفريد `appointment_id` (`invoice.py:10-49, 73, 111-112`).
- `pos_shifts`: فهرس فريد جزئي «وردية مفتوحة واحدة على مستوى الصالون» + فهارس `status` و`opened_at` و`closed_at` (`pos_shift.py:9-50`؛ اختبار `test_open_shift_blocked_when_any_shift_open_salon_wide`).
- `invoice_payments` مفهرسة على `(shift_id, received_at)` و`(invoice_id, received_at)` (`invoice_payment.py:12-17`).
- عداد أرقام الفواتير ذري لكل يوم مع upsert حسب الـ dialect (`invoice_number_service.py:37-92`).

**ضعف**
- `invoice_payments.amount` بلا `CHECK >= 0` وبلا قيد عملة/دقة (POS-16) (`invoice_payment.py:19-30`).
- `shift_id` في الدفعات/Nثريات بلا `ondelete` صريح؛ حذف وردية (إن سُمح) قد يفشل أو يترك مراجع معلقة.
- **الاستدامة على SQLite**: `synchronous=NORMAL` قد يفقد آخر commit عند انقطاع الكهرباء (`session.py:79-82`) — مقايضة موثقة لكنها حساسة لنظام مالي.
- الحقول المجمّعة على العميل (`lifetime_spend`, `visits_count`, `loyalty_points`) تُحدَّث incrementally (`loyalty_service.py:196-210`) بلا سياسة إعادة احتساب دورية؛ أي فشل جزئي سابق يثبت الخطأ.
- `shift_window_totals` يحمّل كائنات الفواتير والدفعات إلى Python (`pos_shift_service.py:179-207`) بدل تجميع SQL؛ مقبول لحجم وردية لكنه ينمو خطيًا مع عدد الفواتير، والنسخة batch موجودة للتقارير (`pos_shift_service.py:270-501`).
- `_generate_invoice_no` يفحص كل أرقام اليوم في كل بيع (`invoice_number_service.py:27-35`) ثم يستعلم العداد مجددًا (`:86-92`).

---

## 8) Security Findings

**سياق الأصول:** جلسة الكاشير = JWT في `localStorage` (`services/api.ts:81-88, 93`)، الدرج النقدي، بيانات عملاء (هاتف/ولاء)، واعتماد المدير.

| الخطر | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|
| إعادة استخدام اعتماد مدير لغرض آخر | صلاحية الاعتماد المالي | مدير يوافق على فاتورة 600؛ تفشل المحاولة لأي سبب؛ الكاشير يغيّر السلة ويستخدم نفس التوكن قبل انتهائه (5د) | `manager_approval_service.py:195-203`؛ `usePOSLogic.ts:503-525`؛ `invoices.py:365-380` | Medium | ربط التوكن بـ `request_hash`/الإجمالي/معرّف مسودة البيع، ومسحه بعد كل محاولة، وإبطاله عند تغيّر السلة |
| XSS في نافذة طبع تقرير الوردية | جلسة JWT في localStorage | اسم موظف يحتوي HTML/JS يُدرج بلا escaping في `document.write` لنافذة same-origin لها opener | `shiftReport.ts:102-178` (خاصة :133)؛ CSP في `main.py:694-701` قد يخفف inline script حسب بيئة الخدمة | Medium | `escapeHtml` لكل قيمة (نفس نمط `receipt.ts:23`)، وإزالة inline script لصالح طباعة صريحة |
| PII وtoken اعتماد في localStorage | بيانات العملاء/السجل المالي | أي شخص على الجهاز المشترك أو أي XSS يقرأ طابور الفواتير النصي (اسم، هاتف، بنود، `approval_token`) | `invoiceQueue.ts:41, 129-150`؛ `usePOSLogic.ts:169-193` | Low | IndexedDB مشفّر أو تجاهل الحقول الحساسة، وتقصير عمر التوكن، ومسح عند الخروج |
| غياب تحفيظ على الدفع | توفر/سلامة السجل | إغراق `/invoices/manual`/`/quote` أو تخمين idempotency keys | `invoices.py:234-246, 621-626`؛ `core/rate_limit.py` موجود لكنه غير مستخدم هنا | Low | `rate_limit` لكل مستخدم/IP على المسارات المالية |
| صلاحيات على مستوى الكائن | فواتير/ورديات الآخرين | كاشير يحاول قراءة وردية أو إغلاقها لغيره | `pos_shifts.py:318-319, 504-505`؛ `invoice_adjustment_requests.py:493-496` | Low (مُقيد جيدًا) | الإبقاء والتحقق الاختباري الدوري |
| تسريب أسرار | كلمات مدير | لا توجد كلمة مرور في payloads؛ التوكن فقط | `invoice.py:85-89`؛ `test_pos_security_hardening.py:119` | Low (مُتحقق) | الاستمرار في منع التسجيل/الطبع |
| BOLA / تعدد مستأجرين | بيانات صالون آخر | لا توجد `salon_id` في النماذج — التطبيق أحادي الصالون، فلا يوجد فصل مستأجرين أصلًا | `grep salon_id` في `backend/app/models` = لا نتائج | N/A | توثيق النشر أحادي المستأجر |
| SQLi / CSRF | قاعدة البيانات/الطلب | استعلامات ORM مُعاملة، والجلسة Bearer في Header (لا كوكي) | `pos_checkout_service.py` كله ORM؛ `api.ts:91-98` | Low | الاستمرار |

**ملاحظات اعتماد:** `POST /auth/manager-approval` له تحفيظ ومحاسبة محاولات (`manager_approval_service.py:74`+)، ومنع الكاشير من إصدار توكن (`test_pos_security_hardening.py:90`)، ومنع استخدام approval token كـ access token (`:74`).

---

## 9) ERP Logic Findings

- **الدرج والنقدية:** `expected_closing_cash = opening + cash_sales − cash_expenses` (`pos_shift_service.py:249-251`). الإرجاع الجزئي المعتمد ينشئ حركة نقد خارجية (`invoice_adjustment_requests.py:283-333`) ولا يعدّل صفوف الدفع (`:397-458`)، بينما `cash_sales` تُحسب من صفوف الدفع (`pos_shift_service.py:214-225`) → الدرج يُظهر عجزًا وهميًا بمقدار المبلغ المرجع بعد كل إرجاع نقدي جزئي (POS-01). هذا يمس تسوية الوردية والعهدة اليومية.
- **الوردية:** فتح خارج الدوام مدعوم في الخلفية بشرط سبب وصلاحية (`pos_shifts.py:209-228`) لكن الواجهة تمنعه بالكامل (`ShiftSidebar.tsx:94-98, 311-356`)؛ ولا مسار في الواجهة لإغلاق وردية الكاشير من حساب مدير رغم سماح الخادم بذلك (`pos_shifts.py:318-319`). إن بقيت وردية مفتوحة بلا صاحبها، تنحصر التسوية (POS-08).
- **الاستناد:** الفواتير التي تُنشأ على وردية شخص آخر لا تحمل `shift_id` نقديًا، فتغيب عن إغلاق صندوق الوردية (`pos_checkout_service.py:194-202`؛ `pos_shift_service.py:166-177, 190-201`) (POS-03).
- **الخصومات والاعتماد:** سقف الخصم يُفرض على الخادم فقط لدور cashier؛ التوكن لا يرفع السقف (POS-21). توكن الاعتماد قابل لإعادة الاستخدام ضمن نافذة صلاحيته على بيع مختلف (POS-04).
- **الولاء:** العملاء المجهولون بلا هاتف يتشاركون صف Walk-in، فيتراكم visits/points ويُمنح الخصم لاحقًا لأي زائر مجهول (POS-05). استبدال النقاط محكم على الخادم (`loyalty_service.py:289-343, 346-382`).
- **الإلغاء والإرجاع:** الإلغاء/الإرجاع لا يتم مباشرة من POS، بل كطلب يمر على مدير (`invoice_adjustment_requests.py:508-590, 691-708`)، وهذا سلوك ERP سليم. العيب في تتبع النقد للإرجاع الجزئي (أعلاه) وقصر نافذة التعديل بساعة (`:465-476`) دون إشعار واضح للكاشير قبل الطلب.
- **الأوفلاين:** البيع مؤجل بمفتاح idempotency، لكن replay لا يمر على quote، وقد تُغيّر الأسعار أو تُغلق الوردية قبل المزامنة (`invoiceQueue.ts:199-251`؛ `invoices.py:247-307`) (POS-02/POS-09). الطابور localStorage فقط: مسح بيانات المتصفح يفقد سجلًا ماليًا لم يصل الخادم بعد (POS-13).
- **أثر تشغيلي على الصالون:** عجز وهمي في الدرج → وقت تسوية أطول ونزاعات مع الموظفين؛ فواتير غير مؤكدة في الطابور → احتمال بيع مزدوج للعميل؛ Walk-in بخصومات متزايدة → تسرب إيراد.

---

## 10) Redesign Level

**المستوى المختار: 2 — UX Redesign** (مع الإبقاء على الهوية البصرية الحالية).

**السبب:** النظام البصري ناضج (tokens، RTL، كثافة، virtualization، حوارات Radix) ولا يحتاج استبدالًا كاملًا (ليس المستوى 3)؛ والمشاكل الفعلية تتركّز في تدفق العمل وإدارة الحالة: ملكية الوردية، مسح السلة عند تبديل الوضع/الجلسة، ربط الاعتماد بالبيع، استرداد النقد، وحالات الأوفلاين. تحسين تجربة هذه المسارات دون إعادة بناء الهوية البصرية هو أنسب استثمار. المستوى 1 (تجميل فقط) لا يعالج أيًا من المخاطر المالية العالية.

---

## 11) Design A | Enterprise Professional و Design B | Modern Premium 2026

### Design A | Enterprise Professional

**التوصيف:** تخطيط عملي كثيف ثلاثي المناطق (جلسات | كتالوج | فاتورة) مع شريط وردية دائم صغير أعلى الصفحة، وأرقام مالية كبيرة، وأولويات بصرية واضحة: الكتالوج للاختيار، الفاتورة للتحقق، وزر اعتماد واحد. مخصص لوردية 8 ساعات وكيبورد وشاشة لمس.

**Wireframe نصي (سطح المكتب ≥1280):**

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│ [⊙ صالون برو]  [جلسات | منتجات]   [وردية: مفتوحة ● 09:12]  [⏸ معلّقة 2] [🧾 فواتير] [🕒] │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ ⚠ أوفلاين: فاتورتان مؤجلتان                                   [إرسال الآن]                 │
├────────────────────┬────────────────────────────────────────────┬─────────────────────────┤
│ طابور الجلسات (3)  │ الكتالوج                                   │ الفاتورة                │
│ [🔍 بحث] [تحديث]   │ [🔍 بحث F2] [الكل][عروض][منتجات][فئة…]      │ ♙ العميل: [الاسم] [📞]   │
│ ┌────────────────┐ │ ┌─────────┐ ┌─────────┐ ┌─────────┐        │ [جلسة #1024 🔒]         │
│ │#1024 أحمد 14:30│ │ │ قصة 150 │ │ صبغة 300│ │ شامبو 80│        │─────────────────────────│
│ │سامي · 250 [فتح]│ │ └─────────┘ └─────────┘ └─────────┘        │ 1 قصة      سامي   150   │
│ └────────────────┘ │ ┌─────────┐ ┌─────────┐ ┌─────────┐        │ 2 صبغة     نورة  300   │
│ ┌────────────────┐ │ │ منتج    │ │ عرض     │ │ خدمة     │        │─────────────────────────│
│ │#1031 منى  15:00│ │ └─────────┘ └─────────┘ └─────────┘        │ الإجمالي الفرعي    450  │
│ └────────────────┘ │   (صفوف مُحصّنة افتراضيًا)                   │ خصم [__] سبب [____]     │
│                    │                                            │ ولاء −20  نقاط [__]     │
│                    │                                            │ ضريبة 14%        +63    │
│                    │                                            │ الإجمالي         493    │
│                    │                                            │ [نقدي][بطاقة][محفظة][بنك][مقسوم]│
│                    │                                            │ نقد مستلم [__] الباقي 7  │
│                    │                                            │ [ ⚡ اعتماد الدفع  F8 ]  │
└────────────────────┴────────────────────────────────────────────┴─────────────────────────┘
```

**المناطق:** شريط سياق علوي ثابت (وضع البيع + الوردية + إجراءات نادرة في قائمة «…»)؛ درج أوفلاين/أخطاء؛ عمود جلسات قابل للطي؛ كتالوج بتبويبات وبحث؛ ركيزة فاتورة ثابتة بإجماليات ودفع.

**الحالات**
- **الجدول/القائمة:** تحميل = skeleton لبطاقتين؛ فراغ = «لا جلسات جاهزة» + تلميح؛ خطأ = شريط خطأ + إعادة محاولة مع بقاء البيانات المخزنة؛ كثرة = virtualization.
- **النموذج:** عميل = تحقق فوري (اسم 3 مقاطع/هاتف ≥7) مع `aria-invalid` و`role=alert`؛ خصم = سبب إلزامي يظهر عند >0؛ قسمة = مجموع/متبقٍ بألوان دلالية.
- **التحميل:** إقلاع = spinner مع نص «جارٍ التهيئة»؛ إرسال = زر بدوّار + تعطيل مزدوج.
- **الخطأ:** كتالوج ميت = ErrorState مانع؛ وردية غير مؤكدة = InlineNotice؛ 403 = حوار اعتماد؛ 400 = نص الخادم.
- **الفراغ:** سلة فارغة، لا نتائج بحث، لا فواتير اليوم.

**المزايا التشغيلية:** كثافة معلومات عالية بلا تنقل، توافق كيبورد كامل، مساحات ثابتة لا تقفز أثناء الإدخال، مناسبة للشاشات 1366×768 القديمة.

### Design B | Modern Premium 2026

**التوصيف:** لوحة عمل أوّلية موجّهة بالسياق: شريط أوامر عام (⌘K) + «الجلسة القادمة» + مساحة واحدة تتكيف (بدل ثلاثة أعمدة دائمًا)، وبطاقات جلسات أفقية قابلة للسحب، ولوحة فاتورة جانبية (side sheet) على التابلت، وشريط حالة درج حي. إحساس منتج SaaS حديث مع احتفاظ ERP بالكثافة.

**Wireframe نصي (سطح المكتب ≥1280):**

```
┌──────────────────────────────────────────────────────────────────────────────────┐
│ صالون برو    ⌘K ابحث أو نفّذ أمرًا…                        ◐ الدرج 1,240 ج.م   │
│ ● متصل   [وردية 09:12 · متبقٍ 3 س]   [3 جلسات جاهزة]                     [المستخدم]│
├──────────────────────────────────────────────────────────────────────────────────┤
│ ⟡ التالي: أحمد محمد #1024 · سامي · 14:30 · 250 ج.م               [بدء البيع →]  │
├───────────────────────────────────────────────────┬──────────────────────────────┤
│ مساحة العمل                                       │ السلة الحية (side sheet)     │
│ ┌─────┐ ┌─────┐ ┌─────┐ ┌─────┐  ← بطاقات أفقية  │ أحمد محمد · 2 بنود · 450     │
│ │#1024│ │#1031│ │#1034│ │ +12 │                   │──────────────────────────────│
│ └─────┘ └─────┘ └─────┘ └─────┘                   │ قصة ........ سامي ... 150    │
│                                                   │ صبغة ...... نورة ... 300    │
│ [الأكثر مبيعًا] [بحث فوري] [عروض] [فئات]           │──────────────────────────────│
│ ┌───────┐ ┌───────┐ ┌───────┐ ┌───────┐            │ خصم + ولاء + ضريبة .... +43 │
│ │ منتج  │ │ عرض   │ │ خدمة  │ │ خدمة  │            │ الإجمالي          493       │
│ └───────┘ └───────┘ └───────┘ └───────┘            │ [نقدي][بطاقة][مقسوم]         │
│                                                   │ [     اعتماد الدفع      ]   │
└───────────────────────────────────────────────────┴──────────────────────────────┘
      (موبايل: بطاقة الجلسة → سلة bottom-sheet → اعتماد؛ الكتالوج يبقى خلفها)
```

**المناطق:** شريط علوي موحّد للحالة والأوامر؛ شريط «التالي» ذكي؛ مساحة قابلة للتبديل بين الجلسات والكتالوج؛ سلة كـ side sheet / bottom sheet؛ HUD للدرج.

**الحالات**
- **القائمة:** بطاقات أفقية مع scroll snap، حالة فراغ إيجابية («كل الجلسات تم بيعها ✓»)، خطأ كبطاقة inline قابلة لإعادة المحاولة.
- **النموذج:** حقول ذكية مع اقتراح عميل من الهاتف، خصم كـ slider مع سبب إلزامي، قسمة كـ chips.
- **التحميل:** shimmer خفيف للكتالوج، وعدم إخفاء السلة أثناء إعادة تحميل الجلسات.
- **الخطأ:** نفس التدرج (مانع للكتالوج فقط)، ورسائل عربية/إنجليزية موحّدة.
- **الفراغ:** دعوة لإجراء («ابدأ بيعًا سريعًا» / «امسح باركود»).

**المزايا التشغيلية:** تقليل خطوات البيع التالي، أوامر كيبورد موحدة بدل اختصارات متفرقة، مرونة شاشة واحدة للتابلت والموبايل، شريط درج دائم يقلل فتح الحوارات.

### مقارنة A/B

| المعيار | Design A | Design B |
|---|---|---|
| الوضوح | أعلى: كل المناطق ظاهرة دائمًا وموقع المال ثابت | جيد لكن تقسيم «التالي/السلة/الكتالوج» يحتاج تعلمًا أوليًا |
| خطوات المهمة | 3-5 خطوات (جلسة → عربة → دفع) بلا تنقل | 2-4 خطوات عند نجاح «التالي»، لكن قد يزداد فتح/إغلاق الـ sheets على التابلت |
| كثافة البيانات | عالية جدًا مناسبة للوردية الطويلة | متوسطة، اختيارية التكثيف |
| الأداء المتوقع (تقدير) | ممتاز: نفس عدد الطلبات تقريبًا مع إعادة رسم أقل (أعمدة ثابتة) | جيد؛ الـ sheets والانتقالات تضيف تركيب/إعادة رسم، وتحتاج حذرًا مع الـ virtualization |
| قابلية التطوير | عالية: مناطق مستقلة يُضاف لكل منها مكوّن | عالية أيضًا لكن تبعية أعلى بين «التالي» و«السلة» |
| تكلفة التنفيذ | متوسطة: إعادة تنظيم المكوّنات الحالية مع State جديد | أعلى: مكوّنات جديدة (command bar، side sheet، HUD) + حالات جديدة |

**التوصية:** **Design A كاتجاه أساسي واجهةُ الكاشير**، مع استعارة عنصرين من B: بطاقة «التالي» وشريط الأوامر ⌘K. المبرر: بيئة الكاشير الحقيقية كثيفة، كيبوردية، تحتاج كل المال في مجال النظر في وقت واحد؛ B تناسب لوحات المالك/الداشبورد والتابلت الاستقبالي أكثر. أي تعديل بنيوي في A يجب أن يخدم Findings المرتفعة (الوردية/السلة/الاعتماد) لا التجميل.

---

## 12) Features Proposal

| # | الميزة | الفائدة | التبعيات |
|---|---|---|---|
| F1 | عدّاد فئات نقدية في حوار الإغلاق (backend يدعمه) | تسوية أسرع وأقل خطأ يدوي | واجهة فقط؛ `PosShiftClose.denominations_json` (`pos_shift.py:86-89`) |
| F2 | استرداد السلة/البيع المعلّق عبر IndexedDB مع نسخة دورية | لا فقدان بيع عند انقطاع أو مسح تخزين | `invoiceQueue` جديد، لا backend |
| F3 | ربط اعتماد المدير بـ hash السلة والإجمالي وإبطاله عند التغيير | يغلق POS-04 | backend token claims + frontend state |
| F4 | إغلاق/تسليم وردية من المدير + رؤية وردية الصالون في الواجهة | يمنع وردية معلقة بلا مالك | `pos_shifts.py` موجود، واجهة + `/current` salon-wide اختياري |
| F5 | إصلاح استرداد النقد في stats الوردية (صفوف دفعات/حركات إرجاع) | يزيل العجز الوهمي | POS-01 |
| F6 | Walk-in بلا ولاء (كيان مجهول لا يراكم نقاطًا/زيارات) | يمنع تسرب الخصم | `resolve_customer` + `calculate_loyalty_discount` |
| F7 | شاشة عميل ثانية (Customer/Pole Display) | شفافية سعر وثقة | عتاد + WebSocket/بث محلي |
| F8 | تكامل طرفية دفع (EMV/NFC) | دفع فعلي بدل تسجيل يدوي | عتاد/مزود + adapter |
| F9 | فاتورة إلكترونية (Egypt ETA QR) بدل ZATCA غير المنطبق | امتثال ضريبي مصري | تكامل مزود + شهادة + حقل QR على الفاتورة |
| F10 | Quick Keys للمنتجات الأكثر مبيعًا | سرعة بيع | إعدادات + واجهة |
| F11 | تعدد الدفع لنفس البيع (نقد + بطاقة + نقاط ولاء) | حالات واقعية | القسمة موجودة؛ إضافة نقاط كسطر |
| F12 | عارض سجل التدقيق داخل POS (إلغاء/إرجاع/اعتماد) | نزاعات أقل | قراءة `audit_logs` من endpoint مضبوط |
| F13 | بحث عميل بالاسم/الهاتف مع نتائج فورية | يقلل كتابة الاسم اليدوي | `customers` endpoints موجودة |
| F14 | مبيعات معلّقة مشتركة بين الأجهزة (اختياري) | استمرارية بين المحطات | backend table جديدة |

---

## 13) Before / After (متوقع نوعيًا، بلا قياسات مُختلقة)

| المحور | قبل (الحالي) | بعد (بعد المعالجات المقترحة) |
|---|---|---|
| تسوية الوردية | عجز وهمي بعد الإرجاع الجزئي النقدي | expected يطابق الدرج فعليًا |
| أوفلاين | replay قد يُرفض بعد إغلاق الوردية؛ بلا إعادة تسعير | replay آمن فوق بوابة الوردية + تحقق سعري قبل الالتزام |
| الوردية | وردية محصورة بمالكها؛ لا إغلاق من مدير من POS | وردية الصالون ظاهرة، إغلاق/تسليم من المخوّل |
| اعتماد المدير | توكن صالح لبيع آخر ضمن 5 دقائق | توكن مربوط بالبيع ومُستهلك مرة واحدة فقط |
| الولاء | خصم يتراكم على Walk-in | ولاء مرتبط بهوية العميل فقط |
| السلة | تُمسح عند تبديل الوضع/الجلسة | تُحفظ/تُستأنف دائمًا |
| الإرجاع | نقد خارجي غير مرئي للإغلاق | حركة الإرجاع مطروحة من الدرج المتوقع |
| واجهة العميل | لا شيء | شاشة عميل اختيارية |
| البيانات المحلية | PII نصي في localStorage | تخزين محمي/محدود العمر |

---

## 14) Scores /10

| البعد | الدرجة | أساس التقييم |
|---|---|---|
| UI | 8 | نظام tokens متسق، RTL، أهداف لمس، حوارات؛ خصم: تبويبات ARIA ناقصة وازدحام رأس الصفحة |
| UX | 7.5 | مسارات كاشير حقيقية (kbd/باركود/أوفلاين/معلّقة/جلسات)؛ خصم: مسح السلة، ملكية الوردية، تسوية الإرجاع |
| Frontend | 8 | فصل contexts، react-query، domain نقي، virtualization، طابور أوفلاين محكم؛ خصم: `any`/`noImplicitAny=false`، effect بلا deps، تكرار منطق |
| Backend | 8 | تسعير خادمي، idempotency، اعتماد مربوط بالغرض والطالب، سير عمل تعديل محكم؛ خصم: ترتيب بوابة الوردية، بند بلا موظف، Walk-in |
| Database | 8 | فهارس وقيود مقصودة (فريد الوردية/الفاتورة/Idempotency)؛ خصم: قيد مبلغ الدفعات، استدامة NORMAL، تجميع في Python |
| Security | 7.5 | صلاحيات واضحة، منع الكاشير من إصدار توكن مدير، لا أسرار في المخرجات؛ خصم: ربط التوكن، XSS الطبع، localStorage، لا rate limit |
| Performance | 7.5 | virtualization + عدّة مراحل تحميل + batch totals؛ خصم: 1000 صف لكل كتالوج، PDF داخل المعاملة، استطلاع 60ث |
| Maintainability | 8 | README معماري، اختبارات domain وa11y وe2e، وحدات صغيرة نسبيًا؛ خصم: hook 920 سطرًا، خدمات ميتة، ازدواجية التسعير |
| ERP Logic | 7.5 | انضباط وردية/درج/اعتماد/إلغاء، settlement audit؛ خصم: استرداد النقد، Walk-in، استناد الوردية، replay |
| **الإجمالي التقديري** | **7.8** | — |

**N/A (لم يُفحص):** نسب تباين الألوان الفعلية، أزمنة استجابة مقاسة، تكاملات العتاد (طابعة مالية/طرفية دفع/شاشة عميل)، ZATCA (غير منطبق على مصر)، والموقع العام للحجوزات.

---

## 15) Prioritized Findings

> التنسيق: بطاقة لكل مشكلة بالحقول المطلوبة. لا توجد مشاكل Critical (لا يوجد تجاوز صلاحيات أو حقن SQL أو تحايل سعري مباشر مثبت).

### High

**POS-01 · High · ERP / Cash Reconciliation · Verified**
`backend/app/api/v1/endpoints/invoice_adjustment_requests.py:283-333, 397-458` ← `backend/app/services/pos_shift_service.py:214-251`
- **السبب الجذري:** الإرجاع الجزئي يُنشئ `cash_transaction` خارجية ويقلّص حقول الفاتورة، لكن صفوف `invoice_payments` تبقى كما هي؛ و`expected_closing_cash` يُحسب من صفوف الدفع لا من الحركات النقدية.
- **أثر الأعمال:** عجز وهمي في الدرج بمقدار المبلغ المُرجَع بعد كل إرجاع جزئي نقدي؛ تأخير تسوية، نزاعات مع الكاشير، واحتمال اعتماد تسوية خاطئة.
- **الحل:** إما تعديل/توليد صفوف دفع سالبة أو تسوية عند الإرجاع، أو احتساب حركات `invoice_return` في `shift_window_totals` (مع قفل الفاتورة الموجود).
- **الجهد/الاعتماديات:** M · لا migration إن عُدّل الاستعلام؛ اختبار تكاملي مع إرجاع جزئي.
- **التحقق:** فاتورة نقدية 100 → إرجاع جزئي 30 معتمد → `/pos-shifts/current/stats` ثم إغلاق: `expected` يجب أن يقل 30.

**POS-02 · High · Backend / ERP · Verified (الترتيب) / Likely (الأثر)**
`backend/app/api/v1/endpoints/invoices.py:247-307` ← `frontend/src/lib/offline/invoiceQueue.ts:199-251`
- **السبب الجذري:** يعمل `auto_close_expired_shifts` وبوابة «وردية مفتوحة» قبل فحص Idempotency، فإعادة إرسال طلب سبق أن نُفذ على الخادم قد تُرفض 400 إن أُغلقت الوردية (يدويًا أو تلقائيًا).
- **أثر الأعمال:** فاتورة مؤجلة نُفذت فعلًا تبقى عالقة؛ الكاشير قد يحذفها أو يعيد البيع → ازدواج محتمل أو سجل مفقود من التصوّر الذهني للمستخدم.
- **الحل:** نقل فحص الـ Idempotency (إعادة إرجاع الفاتورة الموجودة) قبل بوابة الوردية، أو استثناء replay المطابق من البوابة.
- **الجهد/الاعتماديات:** S-M · تغيير ترتيب داخل handler + اختبار.
- **التحقق:** طلب ينشئ فاتورة → إغلاق الوردية → إعادة نفس الطلب بنفس المفتاح → يجب أن يعيد 200 بنفس الفاتورة.

**POS-03 · High · ERP / Shift Attribution · Verified (الكود) / Likely (الأثر التشغيلي)**
`backend/app/api/deps.py:110-136` ← `backend/app/api/v1/endpoints/pos_shifts.py:97-109` ← `backend/app/services/pos_checkout_service.py:194-202` ← `backend/app/api/v1/endpoints/invoices.py:329`
- **السبب الجذري:** ثلاثة مصادر للحقيقة: بوابة تسمح للمدير بالبيع على وردية أخرى، و`/current` يعرض وردية المستخدم فقط، و`_current_shift_for` يختم بوردية المستخدم فقط → `shift_id=NULL`.
- **أثر الأعمال:** مبيعات نقدية لا تُحتسب في إغلاق الدرج؛ ومدير لا يستطيع إغلاق وردية كاشير من POS فيبقى الدرج مقفلًا بلا صاحب.
- **الحل:** توحيد دالة «الوردية النشطة» في الخلفية والواجهة؛ عرض وردية الصالون لكل المخوّلين؛ السماح بإغلاق وردية الغير للمدير مع تدقيق؛ منع البيع بلا الوردية المعنية أو ختمه بها.
- **الجهد/الاعتماديات:** M · `pos_shifts` + `POSHeader/ShiftSidebar` + اختبارات.
- **التحقق:** مدير على وردية كاشير → بيع → `invoice.shift_id` يجب أن يساوي الوردية المفتوحة؛ وإغلاق من حساب المدير ينجح.

### Medium

**POS-04 · Medium · Security / Approval Integrity · Verified (التصميم) / Likely (الاستغلال)**
`backend/app/services/manager_approval_service.py:195-203` ← `backend/app/api/v1/endpoints/invoices.py:365-380` ← `frontend/src/features/pos/hooks/usePOSLogic.ts:503-525`
- **السبب الجذري:** التوكن يثبت الغرض والطالب فقط، لا البيع/المبلغ؛ ويبقى في الحالة بعد فشل المحاولة.
- **أثر الأعمال:** مدير يعتمد سقفًا لفاتورة معينة ثم يُستخدم التوكن لبيع آخر معدّل قبل انتهاء 5 دقائق → تجاوز روح الاعتماد.
- **الحل:** ربط التوكن بـ request_hash/الإجمالي/معرّف السلة أو بمسودة بيع، ومسحه بعد أي محاولة/تعديل.
- **الجهد/الاعتماديات:** M · claims في `manager_approval_service` + تمرير hash من الواجهة.
- **التحقق:** إصدار توكن لبيع A ثم إرسال بيع B مختلف بالمبلغ → 403.

**POS-05 · Medium · ERP / Loyalty · Verified**
`backend/app/services/pos_checkout_service.py:363-379` ← `backend/app/api/v1/endpoints/invoices.py:493-495` ← `backend/app/services/loyalty_service.py:183-231, 250-286`
- **السبب الجذري:** كل بيع بلا هاتف يُنسب لصف Walk-in واحد، فيتراكم عليه `visits_count` و`loyalty_points` ويُطبق عليه خصم المستوى.
- **أثر الأعمال:** خصومات ولاء متزايدة تُمنح لزوّار مجهولين، وتشويه قاعدة الولاء.
- **الحل:** استثناء Walk-in من كسب/استبدال الولاء أو استخدام صف مجهول افتراضي غير متراكم/عدم ربط الفاتورة بصف ولاء.
- **الجهد/الاعتماديات:** S · `resolve_customer` + `calculate_loyalty_discount`.
- **التحقق:** بيعان مجهولان متتاليان بلا هاتف → لا زيادة في نقاط/خصم الصف المجهول.

**POS-06 · Medium · Backend Validation / ERP · Verified**
`backend/app/services/pos_checkout_service.py:148-173, 404-410`
- **السبب الجذري:** `employee_id` اختياري للخدمات في الخادم؛ الواجهة فقط تمنع.
- **أثر الأعمال:** بيع خدمة بلا حلاق → صفر عمولة، وسجل خدمة غير منسوب، وتقارير أجور خاطئة.
- **الحل:** رفض 422 لبند خدمة/عرض خدمي بلا موظف (مع استثناء عروض المنتجات).
- **الجهد/الاعتماديات:** S · قد يكسر عملاء قدامى/اختبارات.
- **التحقق:** POST بند خدمة بلا `employee_id` → 422.

**POS-07 · Medium · UX / Data Loss · Verified**
`frontend/src/features/pos/hooks/usePOSLogic.ts:537-544, 553-607` ← `frontend/src/pages/cashier/POS/components/POSHeader.tsx:97-105`
- **السبب الجذري:** `startSaleMode` و`loadSession` يمسحان الحالة دون park/تأكيد، بينما `startQuickSale`/`resumeHeldSale` يحفظان.
- **أثر الأعمال:** كاشير يفقد سلة مبنية بالخطأ عند فتح جلسة أو تبديل الوضع.
- **الحل:** توحيد سياسة: park تلقائيًا للسلة غير الفارغة أو حوار تأكيد.
- **الجهد/الاعتماديات:** S · منطق واحد في `clearSaleState`.
- **التحقق:** سلة غير فارغة + فتح جلسة → يجب ظهر بيع معلّق.

**POS-08 · Medium · UX / ERP Operations · Verified**
`frontend/src/pages/cashier/POS/components/ShiftSidebar.tsx:94-98, 311-356` ← `frontend/src/services/posShiftService.ts:24-30` ← `backend/app/api/v1/endpoints/pos_shifts.py:209-228, 318-319`
- **السبب الجذري:** الواجهة لا ترسل `override_hours/override_reason` وتحجب قبل الطلب، ولا تعرض إغلاق وردية شخص آخر.
- **أثر الأعمال:** وردية لا تُفتح عند الحاجة، أو تبقى مفتوحة إن غادر صاحبها.
- **الحل:** إظهار زر override للمدير مع سبب، وزر إغلاق وردية الصالون للمخوّل.
- **الجهد/الاعتماديات:** S-M · واجهة + إعادة استخدام endpoints قائمة.
- **التحقق:** فتح خارج الدوام من حساب مدير بسبب → 200؛ إغلاق وردية كاشير من مدير → 200.

**POS-09 · Medium · Offline / ERP · Verified**
`frontend/src/lib/offline/invoiceQueue.ts:199-251` ← `frontend/src/pages/cashier/POS/components/CheckoutBar.tsx:288-301`
- **السبب الجذري:** replay يرسل الـ payload الأصلي مباشرة بلا quote؛ الخادم يعيد التسعير وقت المزامنة.
- **أثر الأعمال:** مبلغ مختلف عن المعروض للعميل؛ أو رفض دائم بعد تغيير إعدادات/وردية.
- **الحل:** quote قبل الالتزام في replay، وإظهار فرق السعر بوضوح، وإعادة التسعير بموافقة صريحة.
- **الجهد/الاعتماديات:** S-M · `invoiceQueue` + endpoint قائم.
- **التحقق:** تعديل سعر منتج بعد enqueue ثم replay → يجب رفض/تأكيد وليس خصمًا صامتًا.

**POS-10 · Medium · Frontend Pricing · Verified**
`frontend/src/features/pos/domain/pricing.ts:124-146` ← `backend/app/services/financial_policy.py:340-351`
- **السبب الجذري:** heuristic «أقل من أو يساوي 1 = كسر» بينما الخادم يعتبره دائمًا نسبة مئوية؛ عند rate=1 الواجهة تعرض 100%.
- **أثر الأعمال:** معاينة خاطئة؛ حارس quote يمنع الدفع لكنه يظهر كرفض مربك «السعر تغيّر».
- **الحل:** اتباع تطبيع واحد صريح مع الخادم (نسبة دائمًا) أو دالة مشتركة موثقة؛ أو إزالة heuristic.
- **الجهد/الاعتماديات:** S · `pricing.ts` + اختبار.
- **التحقق:** tax=1 → المعاينة تساوي 1% مثل الخادم.

**POS-11 · Medium · Backend Concurrency · Likely**
`backend/app/services/pos_checkout_service.py:353-362`
- **السبب الجذري:** `db.flush()` لعميل جديد بلا معالجة قيد الهاتف الفريد/تكرار متزامن.
- **أثر الأعمال:** 500 للكاشير الثاني في ذروة البيع، والسلة تبقى (لا ضرر مالي) لكن التجربة تفشل.
- **الحل:** `find_active_phone_conflict` أو SAVEPOINT مع إعادة قراءة العميل عند `IntegrityError` (نمط `remove_stock:144-150`).
- **الجهد/الاعتماديات:** S.
- **التحقق:** اختبار تزامن بطلبين لنفس الهاتف الجديد.

**POS-14 · Medium · Security / Print · Verified (sink) / Needs Testing (CSP)**
`frontend/src/features/pos/shiftReport.ts:102-178` (خاصة :133) ← `backend/app/main.py:694-701`
- **السبب الجذري:** `document.write` HTML يضم قيمًا من قاعدة البيانات بلا escaping، مع inline script.
- **أثر الأعمال:** XSS في نافذة same-origin (ومع JWT في localStorage = سطو حساب) إن احتوى اسم الموظف/البيانات حمولة؛ والـ CSP قد يمنع inline script في بيئة الإنتاج فيتعطل الطبع البديل. في تطبيق Electron (origins من نوع `file://`) لا ينطبق ترويس CSP القادم من الخادم أصلًا.
- **الحل:** escaping لكل المتغيرات، وإزالة inline script لصالح زر طباعة.
- **الجهد/الاعتماديات:** S.
- **التحقق:** اسم بحمولة `<img onerror>` → يجب أن يظهر نصًا.

### Low

**POS-12 · Low · Frontend Robustness · Verified**
`frontend/src/pages/cashier/POS/components/CheckoutBar.tsx:87-143, 368-374`
- **السبب الجذري:** effect بلا مصفوفة تبعيات + event bus + تكرار مولدي الصوت.
- **أثر الأعمال:** إعادة تسجيل مستمع كل render، وسلوك retry هشّ، وصيانة أصعب.
- **الحل:** `useEffectEvent`/ref للدالة مع deps صحيحة، وhook صوت واحد، واستدعاء retry صريح.
- **الجهد/الاعتماديات:** S.
- **التحقق:** عدد add/remove listener ثابت لكل mount؛ اختبار retry بعد الاعتماد.

**POS-13 · Low · Offline Storage / Privacy · Verified**
`frontend/src/lib/offline/invoiceQueue.ts:41-72, 129-150` ← `frontend/src/features/pos/hooks/usePOSLogic.ts:169-193`
- **السبب الجذري:** localStorage نصي مشترك على الجهاز، دون تشفير أو انتهاء صلاحية.
- **أثر الأعمال:** كشف PII/توكن اعتماد لأي مستخدم/برنامج على الجهاز؛ فقدان السجل عند مسح التخزين.
- **الحل:** IndexedDB مع تشفير/تقييد، وتجاهل `approval_token` عند التخزين، ومسح عند تسجيل الخروج.
- **الجهد/الاعتماديات:** S-M.
- **التحقق:** فحص محتوى التخزين بعد بيع أوفلاين؛ اختبار بعد reload.

**POS-15 · Low · Security / API · Verified**
`backend/app/api/v1/endpoints/invoices.py:234-246, 621-626`
- **السبب الجذري:** لا `rate_limit` dependency على المسارات المالية.
- **أثر الأعمال:** إساءة استخدم/إغراق ممكنة عبر حساب مصادق.
- **الحل:** `rate_limit("pos_checkout", ...)` لكل مستخدم/IP.
- **الجهد/الاعتماديات:** S · `core/rate_limit.py`.
- **التحقق:** 429 بعد العتبة.

**POS-16 · Low · Database Integrity · Verified**
`backend/app/models/invoice_payment.py:19-30`
- **السبب الجذري:** لا CHECK على `amount >= 0` ولا `ondelete` للوردية.
- **أثر الأعمال:** أخطاء دفعات سالبة/مراجع معلقة لا يمنعها المتجر.
- **الحل:** CheckConstraint + ondelete SET NULL أو RESTRICT + migration.
- **الجهد/الاعتماديات:** S-M · migration.
- **التحقق:** `alembic upgrade` + محاولة إدخال سالب → رفض.

**POS-17 · Low · Database / Durability · Verified**
`backend/app/db/session.py:79-82`
- **السبب الجذري:** `PRAGMA synchronous=NORMAL` مقايضة موثقة.
- **أثر الأعمال:** انقطاع كهرباء قد يفقد آخر commit (بيع).
- **الحل:** `FULL` لملفات الإنتاج المالي أو نسخ/WAL checkpoint منضبط.
- **الجهد/الاعتماديات:** S · إعداد بيئة.
- **التحقق:** اختبار انقطاع (يصعب آليًا) + توثيق.

**POS-18 · Low · Shift Stats Consistency · Verified**
`backend/app/api/v1/endpoints/pos_shifts.py:144-150` مقابل `:343-350`؛ و`:1972-1980`
- **السبب الجذري:** الإحصاء الحي يعمل بنافذة المستخدم بلا `shift_id` بينما الإغلاق يمرر `shift_id`؛ و`total-balance` يهمل النثريات النقدية.
- **أثر الأعمال:** رقم «متوقع» مختلف عن رقم الإغلاق في حواف نادرة؛ وبلاطة الدرج متفائلة.
- **الحل:** توحيد الاستدعاء بين الحي والإغلاق، وخصم النثريات في الرصيد.
- **الجهد/الاعتماديات:** S.
- **التحقق:** نفس الأرقام من `/current/stats` و`/{id}/stats` لنفس الوردية.

**POS-19 · Low · Accessibility · Likely / Needs Testing**
`frontend/src/pages/cashier/POS/components/POSBottomNav.tsx:36-39, 63-107` ← `frontend/src/pages/cashier/POS/index.tsx:167-206`
- **السبب الجذري:** `tablist/tab` بلا `tabpanel/aria-controls` أو أسهم؛ اختصارات window لا تراعي الحوار/التركيز.
- **أثر الأعمال:** قارئ شاشة يعلن نمطًا غير مكتمل؛ F8 أثناء حوار قد ينفذ إجراءً خفيًا.
- **الحل:** `nav` + `aria-current` أو إكمال نمط tabs؛ تجاهل الاختصارات عند `dialog[open]`/`input`.
- **الجهد/الاعتماديات:** S.
- **التحقق:** axe + مراجعة يدوية بلوحة المفاتيح.

**POS-20 · Low · Frontend Maintainability · Verified**
`frontend/src/features/pos/types.ts:5` ← `frontend/tsconfig.json` (`noImplicitAny:false`) ← `frontend/src/features/pos/hooks/usePOSLogic.ts:614` ← `frontend/src/pages/cashier/POS/components/SessionsQueue.tsx:43-47, 184-186`
- **السبب الجذري:** `POSRecord = Record<string, any>` وعدم فرض `noImplicitAny`.
- **أثر الأعمال:** أخطاء حقول (snake/camel) تُكتشف في التشغيل لا البناء؛ إعادة هيكلة أصعب.
- **الحل:** أنواع صريحة لاستجابات الـ API المتداولة (POSRecord كـ union أو generics)، وتشديد TS تدريجيًا.
- **الجهد/الاعتماديات:** M · قد يحتاج تعديل ملفات كثيرة.
- **التحقق:** `npm run typecheck` مع `noImplicitAny` على ملفات POS.

**POS-21 · Low · UX / Approval** · Verified
`frontend/src/pages/cashier/POS/components/CheckoutBar.tsx:351-357` ← `backend/app/services/pos_checkout_service.py:495-505`
- **السبب الجذري:** أي 403 يفتح حوار الاعتماد، لكن 403 سقف الخصم لا يُحل بالتوكن.
- **أثر الأعمال:** الكاشير يدخل بيانات مدير عبثًا.
- **الحل:** تمييز `code` (MANAGER_APPROVAL_REQUIRED) عن 403 السقف، وفتح الحوار الأيمن فقط.
- **الجهد/الاعتماديات:** S.
- **التحقق:** خصم فوق السقف → رسالة إرشادية بلا حوار اعتماد.

**POS-22 · Low · i18n / UX Copy · Verified**
`frontend/src/pages/cashier/POS/components/RecentInvoicesDialog.tsx:92, 130, 144` ← `frontend/src/lib/offline/useOfflineSync.ts:49-59`
- **السبب الجذري:** نصوص احتياطية تستخدم مفاتيح النجاح؛ وصف حوار ثابت؛ رسائل أوفلاين عربية مضمّنة تتجاوز i18n.
- **أثر الأعمال:** رسالة «تم الإرسال» عند الفشل + عدم تعريب إنجليزي.
- **الحل:** مفاتيح خطأ صحيحة، وصف ديناميكي، ونقل النصوص إلى `pos.json`.
- **الجهد/الاعتماديات:** S.
- **التحقق:** اختبار واجهة بلغتين.

**POS-23 · Low · Backend Hardening nits · Verified**
`backend/app/api/v1/endpoints/invoices.py:259-281` ← `backend/app/api/v1/endpoints/pos_shifts.py:219, 388, 413` ← `backend/app/api/deps.py:123` ← `frontend/src/features/pos/hooks/usePOSLogic.ts:54`
- **السبب الجذري:** ابتلاع استثناءات بوابة الوردية؛ مقارنة أدوار خام مقابل `normalize_role`؛ استدعاء hook بصيغة `?.`.
- **أثر الأعمال:** سلوك صلاحيات غير حتمي مع تهجئة دور مختلفة؛ تعطيل صامت لشرط الوردية.
- **الحل:** توحيد `normalize_role`، عدم ابتلاع الاستثناء (تسجيل + فشل واضح)، إزالة `?.` من استدعاء الـ hook.
- **الجهد/الاعتماديات:** S.
- **التحقق:** اختبار دور "Manager"/"CASHIER" بأحرف مختلفة.

**POS-24 · Low · Maintainability / Perf · Verified**
`frontend/src/services/invoiceService.ts:1-44` ← `frontend/src/services/sessionService.ts:1-22` ← `backend/app/api/v1/endpoints/invoices.py:545-559` ← `backend/app/services/invoice_number_service.py:27-35`
- **السبب الجذري:** طبقة خدمات ميتة بينما الدفع ينادي `api` مباشرة؛ توليد PDF داخل المعاملة؛ فحص أرقام اليوم لكل بيع.
- **أثر الأعمال:** ازدواجية صيانة، قفل معاملة أطول، وكلفة O(n) لكل بيع.
- **الحل:** إما توحيد الاستدعاء في الخدمة أو حذف الميت؛ توليد PDF بعد commit (async/طابور) مع رابط لاحق؛ الاعتماد على العداد.
- **الجهد/الاعتماديات:** S-M.
- **التحقق:** قياس زمن POST خلفي (مخبريًا) + عدم وجود مراجع ميتة.

---

## 16) Implementation Impact

**Frontend**
- `CheckoutBar.tsx`: ربط الاعتماد بالبيع، رسائل 403 الصحيحة، إزالة effect بلا deps، توحيد الأصوات.
- `usePOSLogic.ts`: سياسة park عند تبديل الوضع/الجلسة، مسح التوكن، أنواع أحداث WebSocket.
- `ShiftSidebar.tsx`: override خارج الدوام، إغلاق وردية الصالون، عدّاد الفئات.
- `POSBottomNav.tsx` / `index.tsx`: نمط ARIA وحواجز الاختصارات.
- `pricing.ts`: توحيد تطبيع النسب.
- `invoiceQueue.ts` / `useOfflineSync.ts`: تخزين محمي، replay مع quote، إزالة التوكن من التخزين.
- `shiftReport.ts`: escaping وإزالة inline script.
- `RecentInvoicesDialog.tsx`: رسائل ونصوص.

**Backend**
- `invoices.py`: ترتيب بوابة الوردية/Idempotency، (اختياري) إلزام موظف للخدمة.
- `pos_checkout_service.py`: Walk-in/الولاء، معالجة تزامن العميل، إسناد الوردية.
- `pos_shift_service.py`: احتساب حركات الإرجاع أو تعديل صفوف الدفعات.
- `invoice_adjustment_requests.py`: مزامنة الدفعات/الحركات مع الإرجاع الجزئي.
- `manager_approval_service.py`: claims إضافية (hash/amount).
- `pos_shifts.py`: وردية الصالون للواجهة، رصيد الدرج الصافي، توحيد stats.
- `deps.py`: توحيد `normalize_role` في بوابة الوردية.
- `invoice_payment.py` + migration: قيد المبلغ.
- `session.py`: إعداد استدامة SQLite للإنتاج.

**العقود/الجداول:** `POST /invoices/manual` (سلوك replay)، `POST /pos-shifts/{id}/close` (denominations)، `GET /pos-shifts/current` (اختياري salon-wide)، `invoice_payments`، `pos_shifts`، `customers`، `loyalty_ledger_entries`، `cash_transactions`.

---

## 17) Tests & Rollback

**اختبارات قبول (مقترحة)**
1. إرجاع جزئي نقدي → `expected_closing_cash` يقل بقيمة الاسترداد، وإغلاق الوردية بلا فارق.
2. Idempotent replay بعد إغلاق الوردية → 200 بنفس الفاتورة (لا 400).
3. مدير على وردية كاشير → الفاتورة تحمل `shift_id` الصحيحة؛ مدير يغلق الوردية → 200.
4. توكن اعتماد لبيع A لا يصلح لبيع B → 403.
5. بيع مجهول بلا هاتف مرتين → لا نقاط/خصم ولاء متزايد.
6. بند خدمة بلا موظف → 422.
7. فتح جلسة وسلة غير فارغة → تُحفظ معلّقة.
8. فتح وردية خارج الدوام بسبب من المدير → 200.
9. Rate limits على checkout → 429.
10. Tax=1% → معاينة = خادم.

**اختبارات انحدار إلزامية:** `test_invoice_create.py`، `test_invoice_quote.py`، `test_pos_close_policy.py`، `test_pos_security_hardening.py`، `test_shift_money_integrity.py`، `test_split_loyalty.py`، `test_pos_concurrency_sqlite.py`، وواجهة `posPricing/posCart/offlineInvoiceQueue/a11y/pos/e2e pos`.

**خطة التراجع**
- الواجهة: إعادة نشر الحزمة السابقة (لا تغيير عقود خارجية إن بقي الـ payload).
- الخلفية: الميزات مقسمة commits صغيرة؛ كل تغيير سلوكي (ترتيب البوابة، stats) قابل للعكس بـ revert مستقل.
- قاعدة البيانات: قيد `invoice_payments` عبر migration مع `downgrade` صريح؛ لا تعديل بيانات تدميري. أي إصلاح بيانات لصفوف دفع سالبة يجب أن يكون بـ migration مراجعة يدويًا ونسخة احتياطية قبلها.
- الطابور الأوفلاين: لا تفريغ قسري؛ إن تغيّر schema التخزين، versioning (`version: 1`) مع قارئ للنسخة القديمة.

---

## 18) Approval Required

قبل أي تنفيذ، أحتاج قراراتك:

1. **نموذج الوردية:** هل «وردية واحدة للصالون» قرار نهائي؟ إن نعم، هل يُسمح للمدير بالبيع/الإغلاق عليها؟
2. **الإرجاع الجزئي:** أنعتمد تصحيح الإحصاءات أم تعديل صفوف الدفعات أم سياسة إرجاع نقدي مختلفة؟
3. **Idempotency:** الموافقة على نقلها قبل بوابة الوردية (سلوك replay فقط).
4. **اعتماد المدير:** ربط التوكن بالبيع/المبلغ — نعم/لا؟ وما مدة الصلاحية؟
5. **الولاء:** استبعاد Walk-in من كسب/استبدال النقاط نهائيًا؟
6. **إلزام الحلاق:** رفض بنود الخدمة بلا موظف من الخادم؟
7. **الأوفلاين:** تخزين IndexedDB مشفر بدل localStorage؟ وسياسة إعادة التسعير؟
8. **اتجاه التصميم:** Design A أساسًا (توصيتي) أم Design B، وما أولوية عناصر B المستعارة؟
9. **الترتيب:** أعلى أولوية الآن: POS-01 ثم POS-02 ثم POS-03 أم ترتيب آخر حسب ألم التشغيل الفعلي؟

لا يبدأ أي تنفيذ قبل موافقتك؛ هذه المرحلة بقيت READ-ONLY بالكامل ولم تُكتب إلا هذا التقرير.

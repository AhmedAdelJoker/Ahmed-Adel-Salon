# إصلاحات POS متوسطة (الجولة الثانية) — POS-08 / POS-09

> النطاق: صفحة `/pos` فقط، وفق `AUDIT_V3.1/PAGE_AUDITS/pos.md`.
> لم تُعدَّل أي ملفات في `AUDIT_V3.1` غير هذا التقرير. لا migrations، لا تثبيت حزم، لا تشغيل خدمات أو dev servers، ولا عمليات git.

---

## POS-08 · الوردية محصورة بمالكها والواجهة تمنع الفتح خارج الدوام

**السبب الجذري**
- `ShiftSidebar` كان يحجب الفتح قبل الطلب عند `!isShopOpen` ولا يرسل `override_hours/override_reason` رغم أن `POST /pos-shifts/open` يقبلهما للمشرفين بشرط سبب (`pos_shifts.py:209-231`).
- `GET /pos-shifts/current` كان يعيد وردية المستخدم الحالي فقط، بينما `get_current_active_shift` في `deps.py` يسمح للمدير/المالك/الأدمن بالعمل على وردية مفتوحة لشخص آخر. النتيجة: مدير لا يرى وردية الكاشير المفتوحة، فلا يستطيع إغلاقها من POS وتبقى الدرج معلّقًا بلا صاحب.

**الإصلاح**
- الخلفية: `_current_shift_for()` مشتركة بين `/current` و`/current/stats` — وردية المستخدم أولًا، وإن لم توجد وكان الدور `manager/owner/admin` (عبر `normalize_role`) تُعاد وردية الصالون المفتوحة. الكاشير لا يرى وردية غيره أبدًا (والخادم يرفض إغلاقه لها أصلًا 403).
- الواجهة:
  - المدير/المالك/الأدمن يرى زر «فتح الوردية رغم خارج الدوام» مع حقل سبب إلزامي؛ الإرسال يذهب لـ `POST /pos-shifts/open` مع `override_hours: true` و`override_reason`.
  - الكاشير يبقى محجوبًا خارج الدوام كما هو (حقل السبب لا يظهر، الزر معطّل).
  - عند وجود وردية مفتوحة لموظف آخر تظهر ملاحظة «وردية موظف آخر مفتوحة — يمكن للمدير أو المالك إغلاقها من هنا»، وزر الإغلاق يعمل على `shiftId` للوردية المعروضة (الخادم يتحقق من الصلاحية).
- `posShiftService.open()` لا يمرر حقلي override، وهو خارج النطاق المسموح؛ لذلك مسار خارج الدوام ينادي `api.post` مباشرة، بينما مسار الدوام الرسمي بقي على الخدمة كما كان.

**الملفات المتغيرة**
- `backend/app/api/v1/endpoints/pos_shifts.py`
- `frontend/src/pages/cashier/POS/components/ShiftSidebar.tsx`
- `backend/tests/test_pos_shift_override.py` (جديد)
- `frontend/src/test/posShiftOverride.test.tsx` (جديد)

---

## POS-09 · replay الفاتورة المؤجلة يرسل السعر القديم بلا إعادة تسعير

**السبب الجذري**
`replayOfflineQueue` كان يرسل `payload` كما هو إلى `POST /invoices/manual`؛ الخادم يسعّر وقت المزامنة من الكتالوج الحالي. إن تغيّر سعر منتج/خدمة بعد الحفظ، تُخصم من العميل قيمة لم يرها، أو يُرفض الطلب نهائيًا بعد تغيير إعدادات.

**الإصلاح (وفق توصية التقرير: quote قبل الالتزام + إظهار الفرق + إعادة تسعير بموافقة صريحة)**
- عند الحفظ: `CheckoutBar` يمرر `finalTotal` (الإجمالي المعروض للعميل) إلى `enqueueOfflineInvoice` ويُخزن كـ `expectedTotal` (مع backfill للعناصر القديمة عند إعادة الحفظ بنفس المفتاح).
- عند الـ replay: يُستدعى `POST /invoices/quote` أولًا (قراءة فقط، لا يستهلك اعتماد مدير):
  - إن طابق الإجمالي المسعّر `expectedTotal` (فرق ≤ 0.01) يُرسل الطلب الأصلي بنفس `Idempotency-Key`.
  - إن اختلف: لا يُرسل شيء، تُخزن `priceReview { expectedTotal, quotedTotal, quotedAt }` ويبقى العنصر في الطابور.
  - إن عاد quote بخطأ شبكة يتوقف الـ replay (سلوك موجود)؛ وإن عاد بخطأ خادم يُحفظ السبب في `lastError` ولا يُحذف السجل المالي.
- عناصر عليها `priceReview` لا تُرسل تلقائيًا في أي replay لاحق. حوار الطابور يعرض «تغيّرت الأسعار» مع المبلغ وقت الحفظ والمبلغ الحالي، وزر «اعتماد السعر الجديد» (`approveOfflineInvoiceReprice`) يحرّك خط الأساس إلى السعر المسعّر ويمسح المراجعة — والـ replay التالي يعيد quote مجددًا، فإن تغيّر السعر مرة أخرى يُعلَّم من جديد.

**الملفات المتغيرة**
- `frontend/src/lib/offline/invoiceQueue.ts`
- `frontend/src/pages/cashier/POS/components/CheckoutBar.tsx`
- `frontend/src/pages/cashier/POS/components/OfflineQueueDialog.tsx`
- `frontend/src/test/offlineInvoiceQueue.test.ts`
- `frontend/src/test/offlineQueueDialog.test.tsx`

> **ملاحظة i18n:** مفاتيح النصوص الجديدة (`override_reason_label`، `approve_reprice`، ...) استُخدمت بصيغة `t(key, { defaultValue })` الموجودة أصلًا في المشروع، لأن ملفات `i18n/locales/**` خارج النطاق المسموح. النصوص عربية RTL افتراضيًا وجاهزة لإضافة المفاتيح لاحقًا دون تغيير سلوك.

---

## الاختبارات وأوامرها ونتائجها

| الأمر | النتيجة |
|---|---|
| `cd backend && ..\.venv\Scripts\python.exe -m pytest tests/test_pos_shift_override.py -q` | **5 passed** — فتح خارج الدوام بمدير + سبب، رفض بلا سبب (400)، رفض الكاشير (403)، مدير يرى/يغلق وردية الكاشير عبر `/current` و`/current/stats`، كاشير لا يرى ولا يغلق وردية غيره |
| `cd backend && ..\.venv\Scripts\python.exe -m pytest tests/test_pos_shifts.py tests/test_pos_close_policy.py -q` | **16 passed** (انحدار) |
| `cd backend && ..\.venv\Scripts\python.exe -m pytest tests/test_pos_cashier_contract.py tests/test_pos_security_hardening.py tests/test_shift_money_integrity.py -q` | **21 passed** (انحدار) |
| `cd backend && ..\.venv\Scripts\python.exe -m pytest tests/test_shift_lifecycle.py tests/test_pos_auto_lock.py -q` | **15 passed** (انحدار) |
| `cd frontend && npx vitest run src/test/posShiftOverride.test.tsx src/test/offlineInvoiceQueue.test.ts src/test/offlineQueueDialog.test.tsx` | **3 files / 26 tests passed** — منها 4 جديدة لـ POS-08 و5 محدثة/جديدة لـ POS-09 (تأجيل عند اختلاف السعر، منع الإرسال حتى الاعتماد، الاعتماد ثم الإرسال، quote قبل manual، فشل الشبكة) |
| `cd frontend && npx vitest run src/test/pos src/test/a11y/pos.test.tsx` | **10 files / 60 tests passed** (كل اختبارات POS الأمامية + axe للصفحة) |
| `cd frontend && npx tsc --noEmit` | **نجح (exit 0)** |

لم تُشغَّل السويتة الكاملة ولا e2e/playwright ولا dev servers.

## التحقق من التعديلات على القرص

أُعيد قراءة كل الملفات المعدّلة بعد تشغيل الاختبارات (`pos_shifts.py`، `ShiftSidebar.tsx`، `CheckoutBar.tsx`، `OfflineQueueDialog.tsx`، `invoiceQueue.ts` وملفات الاختبار) وتأكد وجود التغييرات عبر `git status`؛ لم تُرجع البيئة أي ملف لحالته القديمة في هذه الجلسة.

## خطة التراجع

- **POS-08 خلفية:** `revert` لـ `_current_shift_for` واستدعائه في `/current` و`/current/stats` — تعود الوردية محصورة بمستخدمها. لا schema ولا بيانات.
- **POS-08 واجهة:** `revert` لـ `ShiftSidebar.tsx` — يعود الحجب الكامل خارج الدوام ولا يظهر زر override/ملاحظة الوردية الأخرى.
- **POS-09:** `revert` لـ `invoiceQueue.ts` و`CheckoutBar.tsx` و`OfflineQueueDialog.tsx`. عناصر الطابور المخزنة بصيغة `version: 1` تبقى مقروءة: الحقول الجديدة اختيارية (`expectedTotal`، `priceReview`، `needsReview`) والسلوك القديم يعمل عند غيابها. لا تفريغ قسري للطابور.
- **الاختبارات:** حذف `backend/tests/test_pos_shift_override.py` و`frontend/src/test/posShiftOverride.test.tsx`، و`revert` لملفي اختبار الطابور.

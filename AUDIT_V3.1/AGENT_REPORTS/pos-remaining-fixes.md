# إصلاحات POS المتبقية (Verified) — POS-10/12/13/14/15/18/20/21/22/23/24

> **النطاق:** صفحة `/pos` فقط، وفق `AUDIT_V3.1/PAGE_AUDITS/pos.md`.
> **قاعدة الحالة:** نُفّذت البنود `Verified` فقط. البنود `Likely`/`Needs Testing` تُركت. البنود التي يقع جذرها خارج النطاق المسموح نُفّذ منها ما هو داخل النطاق فقط وذُكر الباقي صراحة.
> **POS-04** كان قد نُفّذ سابقًا في `IMPLEMENTATION_BATCH_26.md` (ربط توكن الاعتماد بمفتاح Idempotency عبر `binding`) — لم يُعد إليه.
> لم تُعدّل ملفات `AUDIT_V3.1` غير هذا التقرير. لا migrations، لا تثبيت حزم، لا تشغيل خدمات أو dev servers.

---

## ملخص الحالة

| البند | الحالة | ملاحظة |
|---|---|---|
| POS-10 | ✅ منفّذ | تطبيع النسب مئة دائمًا في المعاينة والعرض |
| POS-12 | ✅ منفّذ | hook صوت واحد + مستمع اعتماد ثابت |
| POS-13 | 🟡 جزئي | إزالة `approval_token` من التخزين والتنظيف؛ IndexedDB المشفرة ومسح عند الخروج خارج النطاق |
| POS-14 | ✅ منفّذ (sink) | escaping وإزالة inline script؛ فرع CSP نفسه يبقى Needs Testing |
| POS-15 | ✅ منفّذ | تحفيظ على `/invoices/manual` و`/invoices/quote` |
| POS-18 | ✅ منفّذ | توحيد `shift_id` في الإحصاء الحي و`/{id}/stats` وخصم النثريات/المرتجعات من الرصيد |
| POS-20 | 🟡 جزئي | أنواع صريحة لمواضع `any` المذكورة؛ `POSRecord` و`tsconfig` خارج النطاق |
| POS-21 | ✅ منفّذ | كود `DISCOUNT_LIMIT_EXCEEDED` + فتح حوار الاعتماد للبوابة فقط |
| POS-22 | 🟡 جزئي | نصوص ووصف الحوار؛ نصوص `useOfflineSync` خارج النطاق |
| POS-23 | ✅ منفّذ (داخل النطاق) | عدم ابتلاع استثناء بوابة الوردية + توحيد `normalize_role` + `useSocket()`؛ `deps.py` خارج النطاق |
| POS-24 | 🟡 جزئي | توليد PDF بعد commit؛ طبقة الخدمات الميتة وفحص أرقام اليوم خارج النطاق |

**تُركت كما هي (Likely/Needs Testing):** POS-11 (تزامن العميل الجديد — Likely)، POS-19 (ARIA/اختصارات — Likely/Needs Testing).
**خارج النطاق المسموح:** POS-16 (`invoice_payment.py` + migration)، POS-17 (`db/session.py`).

---

## POS-10 · هيوريستيك النسبة في المعاينة الأمامية

**السبب:** `pricing.ts` كان يفسّر أي نسبة `<= 1` ككسر، بينما الخادم يقسم على 100 دائمًا (`pos_checkout_service.py:605`)؛ فبـ `tax=1` تعرض الواجهة 100% والخادم يحتسب 1%.

**الإصلاح:** أُزيل الهيوريستيك: `taxRate / 100` و`serviceChargeRate / 100` دائمًا، مع تعليق صريح. `CheckoutTotals.tsx` يعرض النسبة كما هي (وهي مئوية أصلًا) بدل `taxRate * 100` عندما تكون ≤ 1.

**الملفات:** `frontend/src/features/pos/domain/pricing.ts`، `frontend/src/features/pos/components/CheckoutTotals.tsx`، `frontend/src/test/posPricing.test.ts` (اختبار محدث: 0.14 = 0.14% و1 = 1%).

**الاختبار:** ضمن تشغيل POS الأمامي المجمّع — ناجح.
**التراجع:** إرجاع الملفات الثلاثة إلى القيمة السابقة (لا بيانات ولا schema).

---

## POS-12 · effect بلا deps + تكرار مولدي الصوت

**السبب:** مستمع `pos:approval-saved` يُسجَّل ويُزال في كل render (effect بلا مصفوفة تبعيات)، ومولدا الصوت نسختان شبه متطابقتين داخل `CheckoutBar`.

**الإصلاح:**
- `useApprovalRetry(onApprovalSaved)` جديد: مستمع واحد لكل mount، ويقرأ آخر handler عبر `ref` مع effect تبعيات صحيحة → لا churn للـ add/remove.
- `useCheckoutSounds()` جديد: تنفيذ واحد للنغمتين (success/error) مع no-op عند غياب الصوت.
- `CheckoutBar` يستخدم الـ hookين، وحُذفت النسخ المكررة.

**الملفات:** `frontend/src/features/pos/hooks/useApprovalRetry.ts` (جديد)، `frontend/src/features/pos/hooks/useCheckoutSounds.ts` (جديد)، `frontend/src/pages/cashier/POS/components/CheckoutBar.tsx`، `frontend/src/test/posCheckoutHooks.test.ts` (جديد: ثبات المستمع عبر إعادة الرسم، وأحدث handler، وتنظيف عند unmount، وعدد النغمات، وعدم الرمي بلا WebAudio).

**الاختبار:** `posCheckoutHooks.test.ts` — 3 ناجحة ضمن التشغيل المجمّع.
**التراجع:** إرجاع `CheckoutBar.tsx` وحذف الـ hookين والاختبار.

---

## POS-13 · PII/توكن اعتماد في localStorage

**السبب:** طابور الأوفلاين يُخزّن الـ payload النصي كما هو، بما فيه `approval_token` (بيانات اعتماد مالية) على طرفية مشتركة.

**الإصلاح (داخل النطاق):** `invoiceQueue.ts` يجرّد `approval_token`/`approvalToken` (بشكل متداخل) عند الحفظ، وينظّف مرة واحدة عند القراءة العناصر القديمة المخزنة مسبقًا. بقية الـ payload تبقى سليمة.

**ما لم يُنفّذ ولماذا:** التحويل إلى IndexedDB مشفرة ومسح الطابور عند تسجيل الخروج يحتاجان ملفات/تصميمًا خارج النطاق (`useOfflineSync`، `AuthContext`) وتغيير تخزين أكبر. أثر متبقٍ: الـ PII (اسم/هاتف/بنود) ما زالت نصية في localStorage على الطرفية.

**الملفات:** `frontend/src/lib/offline/invoiceQueue.ts`، `frontend/src/test/offlineInvoiceQueue.test.ts` (اختباران جديدان: عدم تخزين التوكن، وتنظيف عنصر قديم).

**الاختبار:** `offlineInvoiceQueue.test.ts` — ناجح ضمن التشغيل المجمّع.
**التراجع:** إرجاع `invoiceQueue.ts`؛ العناصر المخزنة لا تتأثر (التنظيف غير تدميري للبيانات غير الاعتمادية).

---

## POS-14 · XSS في نافذة طباعة تقرير الوردية

**السبب:** `document.write` HTML يضم قيمًا من قاعدة البيانات (اسم الكاشير، هوية المحل) بلا escaping، مع inline script قد تحجبه CSP (أو لا ينفذ في `file://` على Electron)، فيتعطل الطبع البديل.

**الإصلاح:**
- `escapeHtml()` يهرّب `& < > " '` لكل قيمة/نص مترجم/عملة تُدرج في المستند.
- حُذف `<script>` كاملًا؛ الطباعة صارت صريحة من النافذة الأم: `win.focus(); win.print();`.
- فحص `win == null` (popup محجوب) يعرض خطأ بدل رمي استثناء.

**الملفات:** `frontend/src/features/pos/shiftReport.ts`، `frontend/src/test/posShiftReport.test.ts` (جديد: اسم بحمولة `<img onerror>` يظهر نصًا، لا `<script>` في المستند، الطباعة تُستدعى، وحالة popup المحجوب لا ترمي).

**الاختبار:** `posShiftReport.test.ts` — ناجح ضمن التشغيل المجمّع.
**التراجع:** إرجاع `shiftReport.ts` وحذف الاختبار. ملاحظة: فرع CSP في التقرير بقي `Needs Testing` (لا تحقق متصفح هنا).

---

## POS-15 · لا تحفيظ على المسارات المالية

**السبب:** `/invoices/manual` و`/invoices/quote` بلا dependency تحفيظ رغم وجود `core/rate_limit.py`.

**الإصلاح:** `rate_limit_pos_checkout` (60/دقيقة) و`rate_limit_pos_quote` (120/دقيقة) على نفس نافذة الإعداد، مطبقة عبر `dependencies=[Depends(...)]`. الحصص أعلى بمقدار رتبة من الاستخدام الواقعي (فاتورة/دقيقة كحد أقصى تقريبًا) فلا تعطّل الوردية، وتحدّ من الإغراق أو الحلقة المفرطة. إعادة replay الأوفلاين يستهلك quote واحدًا لكل فاتورة، ضمن الحد.

**الملفات:** `backend/app/api/v1/endpoints/invoices.py`، `backend/tests/test_pos_remaining_fixes.py` (اختبار وجود الـ dependency على المسارين).

**الاختبار:** ضمن 90 اختبار خلفي ناجح.
**التراجع:** حذف الـ limiters والـ dependencies (لا schema).

---

## POS-18 · عدم اتساق إحصاء الوردية والرصيد الصافي

**السبب:** `/current/stats` (و`/{id}/stats`) يحسبان النافذة بـ `user_id` فقط بلا `shift_id` بينما الإغلاق يمرره، ففاتورة صادرة عن مستخدم آخر على نفس الوردية تظهر في الإغلاق وتغيب عن المعاينة. و`/total-balance` كان يجمع الافتتاح + مبيعات نقدية فقط دون خصم النثريات النقدية أو المرتجعات.

**الإصلاح:**
- تمرير `shift_id=shift.id` في `/current/stats` و`/{id}/stats` (نفس استدعاء `close_shift`).
- `total-balance` يحسب لكل وردية `expected_closing_cash` من نفس دالة الحساب المشتركة (مع `opening_cash` و`shift_id`) ويجمعها → صافي النقدية الحقيقي في الدرج.

**الملفات:** `backend/app/api/v1/endpoints/pos_shifts.py`، `backend/tests/test_pos_remaining_fixes.py` (اختبار تطابق `/current/stats` مع `/{id}/stats` لفاتورة صادرة عن مستخدم آخر على الوردية، واختبار 100 افتتاح + 200 مبيعات − 50 نثريات − 30 مرتجع = 220).

**الاختبار:** ضمن 90 اختبار خلفي ناجح.
**التراجع:** إرجاع استدعاءي `shift_window_totals` وجسم `get_total_cash_balance`.

---

## POS-20 · أنواع ضمنية و`any` في حدود الواجهة (جزئي)

**السبب:** `POSRecord = Record<string, any>` مع `noImplicitAny: false` يخفي أخطاء حقول في حدود الـ API.

**الإصلاح (داخل النطاق):**
- `usePOSLogic.ts`: معالج رسائل WebSocket صار `(event: MessageEvent)`.
- `SessionsQueue.tsx`: `handleLoadAppointment(appointment: POSRecord)` وخصائص `SessionCard` (`appt: POSRecord`) بدل `any`.

**ما لم يُنفّذ ولماذا:** تحويل `POSRecord` إلى نوع صريح وإغلاق `noImplicitAny` يحتاج `frontend/tsconfig.json` وملفات كثيرة خارج النطاق (المشروع كله)؛ التقرير نفسه يصنّفه M. أثر متبقٍ: أغلب استجابات الـ API ما زالت `POSRecord`.

**الملفات:** `frontend/src/features/pos/hooks/usePOSLogic.ts`، `frontend/src/pages/cashier/POS/components/SessionsQueue.tsx`.
**الاختبار:** `tsc --noEmit` نجح، وكل اختبارات POS الأمامية ناجحة.
**التراجع:** إرجاع المعاملات إلى الشكل السابق.

---

## POS-21 · 403 سقف الخصم يفتح حوار الاعتماد

**السبب:** سقف الخصم كان يرمي 403 بنص عادي، و`CheckoutBar` يفتح حوار الاعتماد لأي 403 — لكن توكن المدير لا يرفع سقف الخصم (فقط طلب خصم معتمد).

**الإصلاح:**
- الخادم: `http_error(403, "DISCOUNT_LIMIT_EXCEEDED", ...)` عند تجاوز سقف الكاشير.
- الواجهة: `checkoutGate(error)` نقي يقرأ الكود: `MANAGER_APPROVAL_REQUIRED` → حوار اعتماد، `DISCOUNT_LIMIT_EXCEEDED` → رسالة إرشادية بلا حوار، أي 403 آخر → رسالة عادية. لا حوار اعتماد إلا للبوابة التي يحلها توكن.

**الملفات:** `backend/app/services/pos_checkout_service.py`، `frontend/src/features/pos/utils.ts`، `frontend/src/pages/cashier/POS/components/CheckoutBar.tsx`، `frontend/src/test/posCheckoutGate.test.ts` (جديد)، `backend/tests/test_pos_remaining_fixes.py` (اختبار الكود البنيوي).

**الاختبار:** ضمن التشغيلين الأمامي والخلفي الناجحين.
**التراجع:** إرجاع الأربعة (لا schema).

---

## POS-22 · نصوص خطأ مضللة ووصف حوار ثابت

**السبب:** الرسالة الاحتياطية لفشل الإلغاء/الإرجاع كانت مفتاح النجاح نفسه (`void_sent`/`return_sent`)، ووصف الحوار يعرض «لا فواتير» دائمًا.

**الإصلاح:**
- مفاتيح فشل صحيحة `recent.void_failed` و`recent.return_failed` عبر `t(key, { defaultValue })` (ملفات i18n خارج النطاق).
- وصف ديناميكي: عدد فواتير اليوم عند وجودها، ونص الفراغ فقط عند الفراغ.

**ما لم يُنفّذ ولماذا:** النصوص العربية المضمّنة في `useOfflineSync.ts` خارج النطاق المسموح.

**الملفات:** `frontend/src/pages/cashier/POS/components/RecentInvoicesDialog.tsx`، `frontend/src/test/recentInvoicesDialog.test.tsx` (جديد: وصف الفراغ مقابل العدد).

**الاختبار:** `recentInvoicesDialog.test.tsx` — ناجح ضمن التشغيل المجمّع.
**التراجع:** إرجاع المكوّن وحذف الاختبار.

---

## POS-23 · تسريب استثناءات البوابة وأدوار غير موحدة و`useSocket?.()`

**السبب:** `except Exception: pass` حول بوابة الوردية يعطّل الشرط بصمت عند فشل قراءة الإعدادات؛ مقارنات أدوار خام (`.lower()`) بجانب `normalize_role`؛ واستدعاء hook بصيغة `?.`.

**الإصلاح (داخل النطاق):**
- `invoices.py`: فشل تقييم بوابة الوردية → `logger.exception` + 503 واضح بدل المتابعة الصامتة (إغلاق الوردية التلقائي يبقى متسامحًا لأنه صيانة لا بوابة).
- `pos_shifts.py`: `normalize_role` في مقارنات فتح خارج الدوام، ومراجعة فارق الإغلاق، وقائمة الورديات، واعتماد التسوية.
- `usePOSLogic.ts`: `const socketContext = useSocket();`.

**ما لم يُنفّذ ولماذا:** توحيد `deps.py` خارج الملفات المسموحة (وقد نُفّذ فعليًا عليه `normalize_role` في `get_current_active_shift` سابقًا).

**الملفات:** `backend/app/api/v1/endpoints/invoices.py`، `backend/app/api/v1/endpoints/pos_shifts.py`، `frontend/src/features/pos/hooks/usePOSLogic.ts`، `backend/tests/test_pos_remaining_fixes.py` (اختبار دور `" Manager "` بمسافات يُقبل للتجاوز، واختبار فشل الإعدادات → 503 ولا فاتورة).

**الاختبار:** ضمن 90 اختبار خلفي ناجح + typecheck أمامي.
**التراجع:** إرجاع كتلة الاستثناء إلى `pass`، ومقارنات الأدوار إلى `.lower()`، و`useSocket?.()`.

---

## POS-24 · PDF داخل المعاملة (جزئي)

**السبب:** توليد PDF قبل `commit` يطيل قفل المعاملة ويترك ملفًا يتيمًا عند التراجع (وكان الحقل يُحفظ ضمن نفس المعاملة).

**الإصلاح (داخل النطاق):** نُقل توليد PDF إلى ما بعد `db.commit()` و`db.refresh()`؛ الفشل يُسجَّل ولا يمس البيع (يظل `/pdf` قادرًا على التوليد عند الطلب عبر `_ensure_invoice_pdf_path`)، وحفظ `pdf_path` يتم في commit ثانٍ مستقل مع rollback آمن عند فشله.

**ما لم يُنفّذ ولماذا:** توحيد/حذف طبقة الخدمات الميتة `invoiceService/sessionService` خارج النطاق (وأي توحيد مع `invoiceService.createManual` كان سيُفسد ربط POS-04/POS-09 لأنه يولّد مفتاح idempotency خاصًا به)، وتقليل فحص أرقام اليوم في `invoice_number_service.py` خارج النطاق.

**الملفات:** `backend/app/api/v1/endpoints/invoices.py`، `backend/tests/test_pos_remaining_fixes.py` (اختبار: التوليد يرى الفاتورة ملتزمة من جلسة أخرى = بعد commit).

**الاختبار:** ضمن 90 اختبار خلفي ناجح.
**التراجع:** إعادة كتلة توليد PDF إلى ما قبل commit.

---

## الاختبارات وأوامرها ونتائجها

| الأمر | النتيجة |
|---|---|
| `cd backend && ..\.venv\Scripts\python.exe -m pytest tests/test_pos_shifts.py tests/test_pos_shift_override.py tests/test_pos_close_policy.py tests/test_pos_cashier_contract.py tests/test_pos_security_hardening.py tests/test_shift_money_integrity.py tests/test_invoice_create.py tests/test_invoice_quote.py tests/test_pos_medium_fixes.py tests/test_manager_approval_tokens.py tests/test_invoice_void_reversal.py tests/test_pos_remaining_fixes.py -q` | **90 passed** — منها 7 جديدة في `test_pos_remaining_fixes.py` |
| `cd frontend && npx vitest run src/test/pos src/test/offline src/test/recentInvoicesDialog.test.tsx src/test/a11y/pos.test.tsx` | **16 files / 94 tests passed** — منها اختبارات جديدة: `posCheckoutHooks` (3)، `posShiftReport` (2)، `posCheckoutGate` (3)، `recentInvoicesDialog` (2)، واختباران في `offlineInvoiceQueue` |
| `cd frontend && npx tsc --noEmit` | **نجح (exit 0)** |

لم تُشغَّل السويتة الكاملة ولا e2e/playwright ولا dev servers.

> ملاحظة خارجية عن التعديلات: `test_invoices.py` و`test_invoice_archive.py` يفشلان عند تشغيلهما منفردين بسبب عدم تسجيل mapper `EmployeeTimeOff` (خطأ SQLAlchemy قبل أي كود POS)؛ عند تشغيلهما مع حزمة تستورد النموذج (`test_invoice_create.py`) تمرّ كلها: **41 passed**. لم يتغيّر هذا السلوك بسبب هذه الإصلاحات.

## التحقق من التعديلات على القرص

بعد انتهاء التعديلات فُحصت 21 ملفًا معدّلًا/جديدًا ببحث نصي عن بصمة كل تعديل: جميعها موجودة (`OK`). لم تُرجع البيئة أي ملف لحالته القديمة بعد إعادة التشغيل الأخيرة، ولم يُحتَج إلى إعادة تطبيق.

## خطة التراجع العامة

- لا تغييرات schema ولا بيانات ولا migrations → التراجع `revert` للملفات فقط.
- كل بند مستقل: إرجاع ملفاته المذكورة أعلاه يعيد السلوك السابق دون أثر على بيانات الوردية أو الطابور (حقول الطابور الجديدة اختيارية، والتنظيف لا يحذف سجلًا ماليًا).
- الاختبارات الجديدة: حذف `backend/tests/test_pos_remaining_fixes.py` وملفات `frontend/src/test/{posCheckoutHooks,posShiftReport,posCheckoutGate,recentInvoicesDialog}.test.*` عند التراجع الكامل.

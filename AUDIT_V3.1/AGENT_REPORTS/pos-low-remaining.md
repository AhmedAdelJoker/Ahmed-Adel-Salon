# بنود POS المتبقية (Low) — POS-13/16/17/20/22/24 + مراجعة 14/15/18/21/23

**التاريخ:** 2026-12-20
**المرجع:** `AUDIT_V3.1/PAGE_AUDITS/pos.md`
**النطاق:** صفحة `/pos` فقط. لا migrations، لا git، لا حزم، لا dev servers، لا Playwright.
**قيود الدفعة:** `invoices.py` و`invoiceService.ts` ممنوعان (دفعة الفواتير تعمل بالتوازي) — لم يُلمسا. `backend/app/db/session.py` لم يُلمس (POS-17).

---

## 1) جدول الحصيلة

| ID | الحالة | الحصيلة | الملفات | الاختبار |
|---|---|---|---|---|
| POS-13 | ✅ منفّذ (مع حدود موثقة) | خزنة مشفّرة للطابور + مسح عند الخروج فقط بعد تأكيد الختم، واسترجاع قبل replay | `frontend/src/lib/offline/offlineQueueVault.ts` (جديد)، `invoiceQueue.ts`، `useOfflineSync.ts`، `frontend/src/test/offlineQueueVault.test.ts` (جديد) | 8 اختبارات |
| POS-16 | ✅ منفّذ (كود) | حارس ORM + حارس خدمة + `deferred-migration` للقيد والـ ondelete | `backend/app/models/invoice_payment.py`، `backend/app/services/pos_checkout_service.py`، `backend/tests/test_pos_low_remaining.py` (جديد) | 4 اختبارات |
| POS-17 | ⏸️ needs-data | قرار بيئة (SQLite `synchronous`)، لم يُغيّر أي إعداد | لا شيء | لا اختبار |
| POS-20 | 🟡 جزئي | عقود سجلات مسمّاة + استخدامها في حدود POS؛ `POSRecord` و`noImplicitAny` مؤجلان | `frontend/src/features/pos/types.ts`، `usePOSLogic.ts`، `SessionsQueue.tsx`، `RecentInvoicesDialog.tsx` | `tsc --noEmit` |
| POS-22 | ✅ منفّذ | نقل نصوص `useOfflineSync` إلى i18n (ar/en) + إكمال مفاتيح حوار الفواتير | `useOfflineSync.ts`، `RecentInvoicesDialog.tsx`، `frontend/src/i18n/locales/{ar,en}/pos.json` | 2 + i18n parity |
| POS-24 | 🚫 ممنوع هذه الدفعة | لم يُلمس (يشمل `invoices.py`/`invoiceService.ts`) | لا شيء | لا اختبار |
| POS-14 | ✅ refuted (مُصلح سابقًا) | escaping لكل القيم + حذف inline script + الطباعة من النافذة الأم | `frontend/src/features/pos/shiftReport.ts` | `posShiftReport.test.ts` |
| POS-15 | ✅ refuted (مُصلح سابقًا) | `rate_limit_pos_checkout` و`rate_limit_pos_quote` مطبقان على المسارين | `backend/app/api/v1/endpoints/invoices.py` (لم نلمسه) | `test_pos_remaining_fixes.py` |
| POS-18 | ✅ refuted (مُصلح سابقًا) | `/current/stats` يمرر `shift_id`، و`/total-balance` يستخدم `expected_closing_cash` (نثريات ومرتجعات) | `backend/app/api/v1/endpoints/pos_shifts.py` (لم نلمسه) | `test_pos_remaining_fixes.py` |
| POS-21 | ✅ refuted (مُصلح سابقًا) | `checkoutGate` يفرّق `MANAGER_APPROVAL_REQUIRED` عن `DISCOUNT_LIMIT_EXCEEDED` | `features/pos/utils.ts`، `CheckoutBar.tsx` | `posCheckoutGate.test.ts` |
| POS-23 | ✅ refuted (مُصلح سابقًا) | `useSocket()` بلا `?.`، `normalize_role` في مسارات الوردية، وفشل بوابة الوردية صار 503 مسجّلًا | `usePOSLogic.ts`، `pos_shifts.py`، `invoices.py` (لم نلمسه) | `test_pos_remaining_fixes.py` + tsc |

---

## 2) POS-13 · PII في طابور الفواتير الأوفلاين

**السبب:** الطابور يعيش في `localStorage` نصًا صريحًا (اسم/هاتف العميل والبنود)، على طرفية مشتركة. أُزيل `approval_token` سابقًا لكن الـ PII بقي.

**الإصلاح:**
- `offlineQueueVault.ts` (جديد): مرآة مشفّرة AES-GCM‑256 في IndexedDB. المفتاح `CryptoKey` غير قابل للتصدير (`extractable=false`) ومخزّن في IndexedDB أيضًا؛ لا مفتاح خام في أي storage.
- `invoiceQueue.ts`: بعد كل كتابة ناجحة للطابور تُكتب المرآة المشفّرة (سلسلة كتابة لكل مالك تمنع ترتيبًا معكوسًا). عند الخروج تُزال نسخة `localStorage` **فقط** إذا كانت مطابقة حرفيًا لآخر ختم مؤكد؛ وإلا تبقى. لا تُحذف فاتورة غير مرسلة أبدًا.
- `useOfflineSync.ts`: عند mount يستعيد المرآة ويدمجها (بالمعرّف، دون استبدال حي) قبل replay؛ وعند unmount (الخروج/مغادرة الصفحة) ينفذ المسح الآمن. فشل الختم أو غياب IndexedDB/WebCrypto = لا مسح، والسلوك القديم كما هو.

**الحدود (مهمة):**
- المفتاح في نفس الأصل؛ هذا يحمي من قراءة التخزين على القرص/DevTools، لا من XSS يستطيع استدعاء `crypto.subtle` بنفسه.
- المبيعات المعلّقة `pos.heldSales.v1:<user>` ليست طابور الفواتير ولم تُنقل إلى الخزنة — متابعة مقترحة.
- عناصر قديمة بلا `userId` لا تُنسب لأحد فلا تُمسح.
- المسح best-effort: إن أُجهض تنقل الخروج قبل اكتمال الختم تبقى النسخة النصية (آمن ماليًا).

**الاختبار:** `offlineQueueVault.test.ts` — 8: round-trip بلا PII نصية، مفتاح غير قابل للتصدير، رفض مالك آخر/سجل معبث، طابور فارغ، مسح+استرجاع، فشل الختم لا يمسح، غياب الخزنة يحتفظ، وقفل replay يُزال، والمسح عند unmount.

**التراجع:** حذف `offlineQueueVault.ts` وإرجاع استيرادات/دوال `invoiceQueue.ts` و`useOfflineSync.ts`؛ لا تغيير على عقد `localStorage` (الخزنة إضافية). قاعدة IndexedDB `salonpos.offline.vault` يمكن حذفها بعد استرجاع أي أرشيف معلّق.

---

## 3) POS-16 · قيود `invoice_payments`

**السبب:** لا `CHECK(amount >= 0)` ولا `ondelete` صريح لـ `shift_id` على مستوى القاعدة.

**المنفّذ (كود فقط، بلا migration):**
- `InvoicePayment._validate_amount` عبر `@validates("amount")`: يرفض القيم السالبة وغير المحدودة (NaN/Infinity) عند أي كتابة ORM.
- `PosCheckoutService.record_payments.record_one`: المبلغ السالب صار `HTTPException 400`؛ الصفر يبقى متخطّى.
- المستوى الحالي أصلًا: `SplitPaymentItem.amount` عليه `gt=0`، و`normalize_money` يرفض السالب.

**deferred-migration (مطلوب لاحقًا):**

PostgreSQL:
```sql
-- راجع أولًا، لا تعدّل صفوفًا سالبة تلقائيًا:
SELECT id, invoice_id, shift_id, amount, payment_method
FROM invoice_payments WHERE amount < 0;

ALTER TABLE invoice_payments
  ADD CONSTRAINT ck_invoice_payments_amount_non_negative CHECK (amount >= 0);

-- الاسم الفعلي للـ FK يُقرأ من pg_constraint:
ALTER TABLE invoice_payments
  DROP CONSTRAINT invoice_payments_shift_id_fkey;
ALTER TABLE invoice_payments
  ADD CONSTRAINT invoice_payments_shift_id_fkey
  FOREIGN KEY (shift_id) REFERENCES pos_shifts(id) ON DELETE SET NULL;
```

SQLite (Alembic `batch_alter_table`، مع نسخة احتياطية قبلها):
```python
with op.batch_alter_table("invoice_payments", recreate="always") as batch:
    batch.create_check_constraint(
        "ck_invoice_payments_amount_non_negative", "amount >= 0"
    )
    batch.drop_constraint("fk_invoice_payments_shift_id", type_="foreignkey")
    batch.create_foreign_key(
        "fk_invoice_payments_shift_id",
        "pos_shifts",
        ["shift_id"],
        ["id"],
        ondelete="SET NULL",
    )
```

**ملاحظات:** `amount` أصلًا `NUMERIC(10,2)` (الدقة مقيدة؛ التطبيق أحادي العملة فلا عمود عملة لكل صف). أي صفوف سالبة موجودة تُراجع يدويًا مع نسخة احتياطية قبل القيد، ولا تُصفّر آليًا. `received_by_user_id` يمكن أن يأخذ `ON DELETE SET NULL` في نفس الـ migration (اختياري).

**الاختبار:** `backend/tests/test_pos_low_remaining.py` — 4 passed (رفض السالب وNaN، قبول صفر/موجب، ورفض أطراف القسمة السالبة/الصفرية في الـ schema).

**التراجع:** إزالة `@validates` وشرط `record_one` وحذف الاختبار؛ لا schema ولا بيانات.

---

## 4) POS-17 · استدامة SQLite

**الحالة:** needs-data (قرار بيئة) — لم يُغيّر أي إعداد.
**الدليل:** `backend/app/db/session.py:79-82` يضبط `PRAGMA synchronous=NORMAL` (مقايضة موثقة بين الأداء والاستدامة).
**القرار المطلوب:** إن كانت نسخة الإنتاج تعمل على SQLite لملف مالي، فالخيار الآمن `synchronous=FULL` (أو `EXTRA`) مع WAL/checkpoint ونسخ احتياطي منضبط، ويقاس الأثر على زمن الالتزام قبل الاعتماد. إن كانت الإنتاج PostgreSQL فالبنود غير منطبقة أصلًا. لا تغيير بلا قرار.

---

## 5) POS-20 · عقد `POSRecord`

**المنفّذ:**
- `types.ts`: عقد مسمّى فوق `POSRecord` لكل ما يُقرأ فعليًا: `CustomerRecord`، `ServiceRecord`، `ProductRecord`، `OfferRecord`، `CategoryRecord`، `BarberRecord`، `ReadyAppointmentRecord`، `BusinessSettingsRecord`، `ShiftRecord`، `InvoiceItemRecord`، `InvoiceRecord`، مع تعليق صريح يوثق أن `POSRecord` يبقى مؤقتًا.
- استُخدمت في `POSContextValue` (الكتالوج/الطابور/العميل)، و`HeldSaleSnapshot` للعميل، و`loadSession` و`SessionsQueue` و`RecentInvoicesDialog`.

**المؤجل:** تحويل `POSRecord` نفسه إلى `Record<string, unknown>` أو union وإغلاق `noImplicitAny: false` في `frontend/tsconfig.json` يحتاج إصلاحًا عبر المشروع كله (M)، ويخالف نطاق هذه الدفعة. `POSRecord` لم يتغيّر سلوكه.

**التحقق:** `npx tsc --noEmit` exit 0.
**التراجع:** إرجاع `types.ts` والملفات الأربعة؛ تغيير أنواع فقط بلا أثر تشغيلي.

---

## 6) POS-22 · نصوص i18n

**المنفّذ:**
- `useOfflineSync.ts` لم يعد يحتوي نصوصًا عربية مضمّنة: `offline_queue.replay_success_one`، `replay_success_many`، `replay_rejected`.
- `RecentInvoicesDialog.tsx`: إزالة `defaultValue` بعد إضافة `recent.description` و`void_failed` و`return_failed` فعليًا إلى `ar/en`.
- اختبار الحوار يقرأ الآن ملف ar الحقيقي بدل mock يعيد المفاتيح.

**التحقق:** `recentInvoicesDialog.test.tsx` (2) + `i18n.test.ts` (تطابق المفاتيح والعناصر النائبة بين ar/en) ضمن التشغيل المجمّع.
**التراجع:** إرجاع الملفات الأربعة؛ لا أثر تشغيلي غير النصوص.

---

## 7) POS-24 · ممنوع

لم يُنفَّذ شيء: البند يشمل `backend/app/api/v1/endpoints/invoices.py` و`frontend/src/services/invoiceService.ts` المملوكين لدفعة الفواتير المتوازية. طبقة الخدمات الميتة وتوليد PDF بعد commit وفحص أرقام اليوم تبقى في تقرير الفواتير. لم يُلمس أي منهما في هذه الدفعة.

---

## 8) مراجعة POS-14/15/18/21/23

| ID | الحكم | الدليل على القرص |
|---|---|---|
| POS-14 | refuted — مُصلح | `shiftReport.ts:17-24` escapeHtml على كل القيم، لا `<script>`، `win.print()` من النافذة الأم (:193-204) |
| POS-15 | refuted — مُصلح | `invoices.py` فيه `rate_limit_pos_checkout`/`rate_limit_pos_quote` كـ dependencies (لم يُعدّل هنا) |
| POS-18 | refuted — مُصلح | `pos_shifts.py` يمرر `shift_id=shift.id` في `/current/stats`، و`/total-balance` يجمع `expected_closing_cash` |
| POS-21 | refuted — مُصلح | `features/pos/utils.ts:164-169` `checkoutGate` يقرأ الكود البنيوي؛ الخادم يرسل `DISCOUNT_LIMIT_EXCEEDED` |
| POS-23 | refuted — مُصلح | `usePOSLogic.ts:54` `useSocket()`؛ `pos_shifts.py` يستخدم `normalize_role`؛ بوابة الوردية في `invoices.py` تعيد 503 مسجلة بدل الابتلاع الصامت |

---

## 9) الاختبارات المشغّلة

| الأمر | النتيجة |
|---|---|
| `cd frontend && npx vitest run` على 21 ملف POS/offline/i18n/a11y | **21 files / 130 tests passed** — منها `offlineQueueVault` (8) و`recentInvoicesDialog` (2) |
| `cd frontend && npx tsc --noEmit` | **نجح (exit 0)** |
| `cd backend && ..\.venv\Scripts\python.exe -m pytest tests/test_pos_low_remaining.py tests/test_invoice_create.py tests/test_invoice_quote.py tests/test_split_loyalty.py tests/test_shift_money_integrity.py tests/test_pos_remaining_fixes.py tests/test_pos_medium_fixes.py tests/test_refund_netting.py tests/test_shift_cash_refunds.py -q` | **60 passed** — منها 4 جديدة في `test_pos_low_remaining.py` |

لم تُشغَّل السويتة الكاملة ولا e2e/Playwright ولا dev servers.

## 10) التحقق من التعديلات على القرص

بعد تشغيل الاختبارات أُعيدت قراءة الملفات المعدلة/الجديدة (invoiceQueue، useOfflineSync، offlineQueueVault، types، usePOSLogic، SessionsQueue، RecentInvoicesDialog، pos.json ar/en، invoice_payment.py، pos_checkout_service.py، الاختبارين الجديدين) وكلها تحمل التعديلات. لم تُرجع البيئة أي ملف لحالته القديمة.

## 11) خطة التراجع العامة

- لا migrations ولا تغييرات بيانات ولا schema في هذه الدفعة → التراجع إرجاع ملفات فقط.
- POS-13: إرجاع `invoiceQueue.ts` و`useOfflineSync.ts` وحذف `offlineQueueVault.ts` واختباره. الطابور الحالي في `localStorage` لا يتأثر (الخزنة مرآة إضافية).
- POS-16: إرجاع حارس النموذج وشرط الخدمة وحذف الاختبار.
- POS-20/22: إرجاع الملفات المذكورة أعلاه.
- POS-14/15/17/18/21/23/24 لم تُعدّل هنا أصلًا.

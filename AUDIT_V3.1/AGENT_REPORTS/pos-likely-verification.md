# تدقيق بنود POS ذات حالة Likely / Needs Testing

> **النطاق:** صفحة `/pos` فقط، وفق `AUDIT_V3.1/PAGE_AUDITS/pos.md`.
> **البنود المشمولة:** كل بند حالته `Likely` أو `Needs Testing`: POS-02، POS-03، POS-04، POS-11، POS-14 (فرع CSP)، POS-19.
> **البنود Verified المستبعدة:** POS-01/05/06/07/08/09/10/12/13/15/16/17/18/20/21/22/23/24 (نُفّذت في جولات سابقة).
> لم تُعدّل ملفات `AUDIT_V3.1` غير هذا التقرير. لا migrations، لا تثبيت حزم، لا git، لا dev server.
> **التحقق من التعديلات على القرص:** بعد تشغيل الاختبارات أُعيد فحص كل تعديل (بصمة نصية في كل ملف) وهو موجود؛ لم تُرجع البيئة أي ملف لحالته القديمة في هذه الجلسة.

---

## 1) جدول الحسم

| ID | الحكم النهائي | الدليل (file:line) | الإصلاح | الاختبارات |
|---|---|---|---|---|
| POS-02 | **Refuted** — الكود الحالي يعالج الأثر | قراءة Idempotency وإعادة الفاتورة الموجودة أصبحت أول الـ handler قبل الإغلاق التلقائي وبوابة الوردية وقفل الشهر: `backend/app/api/v1/endpoints/invoices.py:283-313`. الترتيب القديم كان بوابة الوردية ثم Idempotency. | لا (منفذ سابقًا في `IMPLEMENTATION_BATCH_14`) | `test_invoice_create.py::test_idempotent_replay_survives_a_closed_shift` (`test_invoice_create.py:441-478`) — ناجح |
| POS-03 | **Refuted** — الكود الحالي يعالج الأثر التشغيلي | `_current_shift_for` يفضّل وردية المستخدم ثم يعيد وردية الصالون المفتوحة للمشرف عبر `normalize_role`: `backend/app/api/v1/endpoints/pos_shifts.py:96-121`؛ وتُختم الفاتورة والدفعات بنفس الوردية: `invoices.py:378, 497`. البوابة نفسها `backend/app/api/deps.py:116-142`. إدارة المدير لوردية الكاشير (رؤية/إغلاق من POS) منفذة أيضًا: `pos_shifts.py` + `ShiftSidebar.tsx`. | لا (منفذ سابقًا في `IMPLEMENTATION_BATCH_14` + جولة POS-08) | `test_invoice_create.py::test_manager_sale_on_cashiers_open_shift_is_attributed` (`:481-520`)؛ وانحدار `test_pos_shift_override.py` — كلها ناجحة |
| POS-04 | **Refuted** — إعادة الاستخدام على بيع آخر ممنوعة الآن | التوكن يحمل `binding` ويُرفض عند عدم المطابقة: `backend/app/services/manager_approval_service.py:208-213`؛ الخادم يستهلكه بـ `binding=idempotency_key`: `invoices.py:423-429`؛ الواجهة تثبّت مفتاح Idempotency خلال المحاولة وترسله عند الإصدار: `CheckoutBar.tsx:244-246`، `ManagerApprovalModal.tsx:53-60`. | لا (منفذ سابقًا في `IMPLEMENTATION_BATCH_26`) | `test_manager_approval_tokens.py::test_token_binding_pins_it_to_one_operation` (`:128-158`) — ناجح |
| POS-11 | **Verified** — مؤكدة من الكود — **أُصلحت** | `db.flush()` لعميل جديد كان بلا معالجة، والفهرس الفريد الجزئي `uq_customers_phone_norm_active` على `phone_norm` هو القيد الحقيقي (`backend/app/models/customer.py:41-57`)؛ و`IntegrityError` غير المعالجة تنتهي 500 عبر `main.py:658-674`. | **SAVEPOINT + إعادة قراءة**: استُخرج البحث الهاتفي إلى `_find_customer_by_phone` (`pos_checkout_service.py:332-351`) وأُعيد استخدامه؛ إدخال العميل الجديد داخل `db.begin_nested()` وفي حال `IntegrityError` تُقرأ الفاتورة الرابحة من قاعدة البيانات بدل فشل البيع كله: `pos_checkout_service.py:423-440`. | `backend/tests/test_pos_likely_verification.py::test_pos11_new_customer_insert_race_reuses_the_winner_row` (محاكاة حتمية لسباق: قراءة قديمة تعيد None مرة واحدة) — ناجح |
| POS-14 | **Refuted (فرع CSP)** — الفرع الذي كان Needs Testing لم يعد قابلاً للحدوث | لا يوجد inline script في مستند الطباعة بعد الآن؛ الطباعة تُستدعى صراحة من النافذة الأم: `frontend/src/features/pos/shiftReport.ts:193-204`؛ وكل قيمة من قاعدة البيانات تمر عبر `escapeHtml` (`:17-24` ثم كل الاستخدامات). سياسة CSP هي `script-src 'self'` (بلا inline) في `backend/app/core/config.py:174` — وهي بالضبط ما كان يمكن أن يحجب الـ script القديم؛ اليوم لا يوجد script لتحجبه. الـ sink نفسه كان Verified وأُصلح سابقًا. | لا | `posShiftReport.test.ts` (اسم بحمولة `<img onerror>` يظهر نصًا، لا `<script>`، الطباعة تُستدعى، popup المحجوب لا يرمي) — ناجح |
| POS-19 | **Verified** — مؤكدة من الكود — **أُصلحت** | الشريط السفلي كان `role="tablist"` مع `role="tab"` بلا `tabpanel/aria-controls` ولا تنقل بالأسهم (`POSBottomNav.tsx`)، ومعالج `keydown` على `window` كان ينفذ F8/Ctrl+Enter حتى أثناء حوار مفتوح أو أثناء الكتابة في حقل (`index.tsx:167-206` القديم). | **ARIA:** استُبدل النمط الناقص بـ `nav` + `aria-label` + `aria-current="page"` للعنصر النشط (`POSBottomNav.tsx:35-38, 69`). **الاختصارات:** حارس نقي جديد `shouldIgnorePOSShortcut` يتجاهل الاختصارات عند وجود حوار مفتوح (Radix `[role=dialog][data-state=open]`/`dialog[open]`/`[aria-modal]`) ويحجب مفاتيح الأموال أثناء الكتابة في حقل مع إبقاء F2/F3/F4 لنقل التركيز (`features/pos/utils.ts:259-306`)، ويُستدعى أول المعالج (`POS/index.tsx:172`). | `posShortcutGuard.test.ts` (9) و`posBottomNav.test.tsx` (2) — ناجحة؛ وحُدّث `a11y/pos.test.tsx` ليتحقق من `nav` + `aria-current` بدل tablist الناقص |

**ملاحظة متبقية على POS-04 (لا تغيّر الحكم):** الـ binding هو مفتاح Idempotency، لا hash محتوى السلة. توكن صادر لمحاولة فاشلة يظل صالحًا لنفس المحاولة إذا عدّل الكاشير السلة قبل إعادة الإرسال (التوكن لا يُمسح إلا في `clearSaleState` بعد نجاح/تأجيل البيع: `usePOSLogic.ts:504-527`). إعادة الاستخدام على **بيع آخر** (مفتاح آخر) ممنوعة ومختبرة؛ تشديد الربط بـ request_hash قرار منتج خارج نطاق هذه المهمة.

---

## 2) الاختبارات المشغَّلة والنتائج

| الأمر | النتيجة |
|---|---|
| `cd backend && .venv\Scripts\python.exe -m pytest tests/test_pos_likely_verification.py -q` | **1 passed** (اختبار POS-11 الجديد) |
| `cd backend && .venv\Scripts\python.exe -m pytest "tests/test_invoice_create.py::test_idempotent_replay_survives_a_closed_shift" "tests/test_invoice_create.py::test_manager_sale_on_cashiers_open_shift_is_attributed" tests/test_manager_approval_tokens.py -q` | **8 passed** (دليل POS-02/03/04) |
| `cd backend && .venv\Scripts\python.exe -m pytest tests/test_pos_likely_verification.py tests/test_invoice_create.py tests/test_invoice_quote.py tests/test_invoice_void_reversal.py tests/test_pos_shifts.py tests/test_pos_close_policy.py tests/test_pos_security_hardening.py tests/test_pos_cashier_contract.py tests/test_pos_concurrency_sqlite.py tests/test_shift_money_integrity.py tests/test_split_loyalty.py tests/test_pos_medium_fixes.py tests/test_pos_remaining_fixes.py tests/test_pos_shift_override.py tests/test_manager_approval_tokens.py -q` | **95 passed** (انحدار POS/الفواتير/الورديات) |
| `cd frontend && npx vitest run` على 18 ملف POS/offline/invoices/a11y | **18 files / 105 tests passed** (منها 11 جديدة) |
| `cd frontend && npx tsc --noEmit` | **نجح (exit 0)** |

لم تُشغَّل السويتة الكاملة ولا e2e/playwright ولا dev servers.

---

## 3) الملفات المتغيرة

- `backend/app/services/pos_checkout_service.py` — POS-11 (savepoint + إعادة قراءة).
- `backend/tests/test_pos_likely_verification.py` (جديد) — POS-11.
- `frontend/src/features/pos/utils.py` — POS-19 (حارس الاختصارات).
- `frontend/src/pages/cashier/POS/index.tsx` — POS-19 (استدعاء الحارس).
- `frontend/src/pages/cashier/POS/components/POSBottomNav.tsx` — POS-19 (ARIA).
- `frontend/src/test/posShortcutGuard.test.ts` (جديد) و`frontend/src/test/posBottomNav.test.tsx` (جديد) و`frontend/src/test/a11y/pos.test.tsx` (تحديث) — POS-19.

## 4) خطة التراجع

- **POS-11:** إرجاع `pos_checkout_service.py` إلى flush المباشر؛ حذف `test_pos_likely_verification.py`. لا schema ولا بيانات.
- **POS-19:** إرجاع الملفات الخمسة إلى سابقتها؛ حذف الاختبارين الجديدين. لا سلوك مالي تغيّر.

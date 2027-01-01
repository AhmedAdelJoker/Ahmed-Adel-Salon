# تدقيق صفحة `/approvals` — مركز الموافقات

> **النوع:** تدقيق هندسي ERP قائم على الأدلة · **الوضع:** READ-ONLY (لم يُعدَّل أي ملف مصدر/إعداد/قاعدة بيانات، ولم تُشغَّل اختبارات أو سيرفرات)
> **التاريخ:** 2026-12-15 · **المشروع:** Salon Management Pro · **الفرع/الشجرة:** الحالة الحالية لـ working tree (يتضمن تغييرات غير مُودَعة خارج هذه الصفحة)
> **الصفحة:** `frontend/src/pages/owner/ApprovalsPage.tsx` (749 سطرًا) · **المسار:** `/approvals`
> **الأدوار المسموحة (UI):** `OWNER/ADMIN/MANAGER/ACCOUNTANT` (`frontend/src/app/route-registry.tsx:448-457` مع `ROLES.MANAGEMENT` في `:40`)
> **حدود المنهجية:** كل ادعاء من الكود الحالي. ما لم يُشغَّل وقت التقرير (سلوك المتصفح، توقيتات، قياس أداء، تباين ألوان) وُسم `Needs Testing` ولم يُختلق له رقم. لم يُفتح أي `.env` ولم يُطبع أي سر.

---

## 1. Page Identity

| الحقل | القيمة | الدليل |
|---|---|---|
| الاسم | مركز الموافقات (Approval Center) | `frontend/src/i18n/locales/ar/owner.json:5136-5138` |
| المسار | `/approvals` (+ تحويل `/owner/adjustment-requests` إليه) | `route-registry.tsx:441-457` |
| الوظيفة | طابور موحّد لخمسة أنواع من الطلبات المالية المعلقة: عرض/بحث/ترتيب/تصفية/ترقيم، قرار اعتماد أو رفض (فردي/جماعي)، لوحة تفاصيل مع timeline، عروض محفوظة، تتبع SLA | `ApprovalsPage.tsx:98-748` |
| المستخدمون | المالك/الأدمن/المدير/المحاسب — لكن **صلاحية القرار تختلف لكل طابور** (انظر §2) | `route-registry.tsx:450`؛ `backend/app/api/deps.py:36-38` |
| الملفات المرتبطة | `frontend/src/features/approvals/**`، `frontend/src/pages/owner/ApprovalsPage.tsx`، `backend/app/api/v1/endpoints/approvals.py`، `backend/app/services/approval_{tasks,events,sla_service}.py`، وواجهات الطوابير الخمسة | §2 |
| الطوابير الخمسة | تعديلات الفواتير، المصروفات، الرواتب، تعديلات المصروفات، اعتمادات الخصم | `useApprovalQueues.ts:29-35` |

---

## 2. Dependency Map

```
[/approvals · frontend guard MANAGEMENT + ACCOUNTANT]        (route-registry.tsx:448-457)
        │
        ▼
 ApprovalsPage.tsx ── useApprovalQueues ──► GET /api/v1/approvals/summary            (approvals.py:219-233)
        │                              └──► GET /api/v1/approvals?kind&q&sort&overdue&page&size   (approvals.py:236-289)
        ├─ ApprovalsToolbar ──► q / staleOnly / sort / saved views
        ├─ SavedViewsMenu ───► GET / POST / DELETE /api/v1/saved-views (kind=approvals)  (saved_views.py:16-159)
        ├─ QueueTable ───────► open / select / approve / reject
        ├─ DetailDrawer ─────► GET /api/v1/approvals/{kind}/{id}  → payload + timeline من approval_events (approvals.py:292-326)
        └─ DecisionDialog ───► POST واجهة القرار الخاصة بكل طابور (الجدول أدناه)
```

### 2.1 الطوابير ومصادرها وواجهات قرارها وصلاحياتها

| الطابور (`kind`) | الجدول المصدر | حالات الظهور | واجهة القرار | حارس الـ backend |
|---|---|---|---|---|
| `adjustments` | `invoice_adjustment_requests` | `pending` (`approval_tasks.py:72`) | `POST /invoice-adjustment-requests/{id}/approve\|reject` (`ApprovalsPage.tsx:77`) | `owner/admin/manager` (`invoice_adjustment_requests.py:30`) |
| `expenses` | `expenses` | `pending_audit` (`approval_tasks.py:89`) | `POST /expenses/{id}/approve\|reject` (`ApprovalsPage.tsx:78`) | `owner/admin` فقط (`expenses/ledger.py:342,476`؛ `deps.py:38`) |
| `payroll` | `payroll_records` | `draft` فقط (`approval_tasks.py:106`) | `POST /payroll/{id}/audit` للاعتماد و`POST /payroll/{id}/cancel` للرفض (`ApprovalsPage.tsx:81-83`) | `admin/owner/manager/accountant` (`payroll.py:1319,1777`؛ `deps.py:37`) |
| `expenseEdits` | `expense_edit_requests` | `pending_manager/pending_owner/pending` (`expense_governance.py:30`) | `POST /expense-edit-requests/{id}/approve\|reject` | `owner/admin/manager` + منطق المرحلتين (`expense_edit_requests.py:41,237-249`) |
| `discounts` | `discount_approval_requests` | `pending/processing` (`approval_tasks.py:36,144`) | `POST /discount-approvals/{id}/approve\|reject` | `admin/owner/manager/accountant` (`discount_approvals.py:129,218`؛ `deps.py:37`) |

### 2.2 الخدمات والجداول والاختبارات

- **Services:** `approval_tasks_subquery()` (UNION ALL فوق 5 جداول — `approval_tasks.py:55-149`)، `record_approval_event()` (`approval_events.py:31-54`)، `escalate_stale_approvals()` عبر cron يومي (`approval_sla_service.py:48-153`؛ `main.py:270-283,458-464`)، وخدمات النطاقات: cash transactions، `recompute_invoice_totals`، `restore_stock_for_invoice`، `reverse_invoice_loyalty`، `expense_governance`، `cash_settlement_service`.
- **Tables:** `invoice_adjustment_requests`, `expenses`, `payroll_records`, `expense_edit_requests`, `discount_approval_requests`, `approval_events`, `saved_views`, `invoices`, `users`, `notifications`.
- **Tests:**
  - Frontend: `frontend/src/test/approvalsPage.test.tsx` (7 اختبارات: `:141-231`).
  - Backend: `backend/tests/test_approvals_summary.py` (7)، `test_approval_sla.py` (4)، `test_discount_approvals.py` (1)، `test_expense_edit_approval.py` (9)، و`test_payroll_management.py::test_audit_endpoint_is_logged_and_locks_paid` (`:314-337`).

---

## 3. Current State (AS-IS)

1. **الهبوط:** يُقرأ `?tab` مرة واحدة فقط عند mount (default `adjustments`) — `ApprovalsPage.tsx:104-110`. تغيير الـ URL بعد ذلك (back/forward) لا يغيّر التاب.
2. **التحميل:** عند mount يُستدعى `probeCounts()` مرة واحدة (`:197-201`) ثم `fetchTab(activeTab, 1, queueQuery)` (`:218-220`)، حيث `queueQuery = {q, sort, overdue}` (`:210-213`) والبحث debounced بـ 300ms (`:205-208`). الخادم هو من يطبّق البحث/الترتيب/التصفية على كل الطابور لا على الصفحة (`useApprovalQueues.ts:77-87`؛ `approvals.py:248-279`).
3. **العدادات:** تأتي كلها من `GET /approvals/summary` واحد (UNION + GROUP BY — `approvals.py:219-233`)، بدل خمسة استعلامات كما كان قديمًا (`useApprovalQueues.ts:117-135`).
4. **الجدول:** 20 صفًا/صفحة (`SIZE = 20` في `useApprovalQueues.ts:19`)، أعمدة: تحديد، مرجع، عملية، مبلغ، حالة، عمر، إجراءات (`QueueTable.tsx:69-102`). الصف قابل للنقر لفتح الـ drawer (`:111-119`) مع محاولة دعم Enter/Space (`:120-126`).
5. **القرار:** فردي من الصف/الـ drawer أو جماعي من شريط التحديد (`ApprovalsPage.tsx:633-664`)؛ يُفتح `DecisionDialog` (`:314-326`) ثم `Promise.allSettled` على كل صف (`:336-343`) مع ملاحظة **إلزامية عند الرفض** (`DecisionDialog.tsx:113-134,145`؛ `ApprovalsPage.tsx:330-333`).
6. **ملاحظة القرار:** تُرسل باسم `manager_note` لكل الطوابير عدا الخصومات (`decision_note`) — `ApprovalsPage.tsx:86-94`.
7. **التفاصيل:** عند فتح الصف يُجلب `GET /approvals/{kind}/{id}` (`ApprovalsPage.tsx:436-458`) ويُعرض payload النطاق + `timeline` من `approval_events` (`DetailDrawer.tsx:310-358`).
8. **SLA:** عتبة 48 ساعة مطابقة للـ backend sweep، وتحذير برتقالي من 12 ساعة (`format.ts:18-21,62`؛ `approval_sla_service.py:32`). فلتر "القديمة فقط" يمرَّر للخادم (`approvals.py:260-261`).
9. **التحديث التلقائي:** كل 60 ثانية عند رؤية الصفحة، ما عدا أثناء drawer أو dialog مفتوح (`ApprovalsPage.tsx:224-231`).
10. **اختصارات:** `/` للبحث، `j/k`/الأسهم للتنقل، `Enter` للتفاصيل، `a/r` داخل الـ drawer (`:379-431`).
11. **العروض المحفوظة:** عبر `/saved-views` kind=`approvals`، مع payload `{tab,q,sort,overdue}` (`SavedViewsMenu.tsx:42-91`؛ `saved_views.py:36-37`).

### 3.1 التحقق من التقارير السابقة (لا ثقة فيها)

| الادعاء في `docs/report-seven-pages-audit.md` / `PAGE_AUDIT_APPROVALS.md` | الحكم على الكود الحالي | الدليل |
|---|---|---|
| زر «موافقة» على الرواتب ينفّذ إلغاءً فعليًا (`report-seven-pages-audit.md:104`) | **منفيّ / أُصلح** — الاعتماد الآن → `/audit`، والرفض → `/cancel` | `ApprovalsPage.tsx:81-84`؛ `payroll.py:1314,1772`؛ `git log -S "payroll/${id}/audit"` → `f7eb142` |
| الرفض مستحيل بلا حقل سبب في 3 تابات (`:105`) | **منفيّ / أُصلح** — الحقل موحّد في `DecisionDialog` وإلزامي للرفض | `DecisionDialog.tsx:113-134,145`؛ `ApprovalsPage.tsx:330-333` |
| تاب الرواتب يُفلتر عميل-جانبيًا من `/payroll/all` والحالة `"generated"` ميتة (`:107`) | **منفيّ** — الآن عبر UNION `/approvals` بحالة `draft` | `useApprovalQueues.ts:77-87`؛ `approval_tasks.py:92-107` |
| العدادات من 5 استعلامات (`PAGE_AUDIT_APPROVALS.md:106`) | **منفيّ** — استدعاء summary واحد | `useApprovalQueues.ts:122-135`؛ `approvals.py:219-233` |
| «Optimistic UI مع Undo» (`PAGE_AUDIT_APPROVALS.md:21`) | **غير صحيح حاليًا** — لا يوجد تحديث تفاؤلي ولا Undo؛ انتظار ثم refetch | `ApprovalsPage.tsx:328-376` |
| «إلغاء عائلة discount approvals من الـ API» (`report-seven-pages-audit.md:252`) | **غير صحيح في هذه الشجرة** — العائلة موجودة ومستخدمة | `discount_approvals.py:20,124,213`؛ `api.py:82`؛ `ApprovalsPage.tsx:80` |

> أرقام أسطر التقرير القديم (مثل `:363`, `:340-341`, `:486`) تشير إلى ملف 1121 سطرًا؛ الملف الحالي 749 سطرًا وبنيته مختلفة. التقريران قديمان جزئيًا، ويُستخدمان هنا كخلفية فقط.

---

## 4. UI/UX Findings

### القوة (بالدليل)

- **بنية متسقة:** `PageHeader` + `StatStrip` + `Tabs` + `TableCard` + `Pagination` مشتركة، والصفحة لا تعيد اختراع الأنماط (`ApprovalsPage.tsx:519-716`).
- **حالات كاملة للجدول:** skeleton أول تحميل، empty مع عنوان/وصف/إجراء، خطأ مع إعادة محاولة (`TableCard` في `ApprovalsPage.tsx:678-716` و`TableCard.tsx:104-118`).
- **إتاحة الجدول:** `caption` مخفي بصريًا، `scope="col"` لكل رأس، `aria-label` لكل checkbox (`QueueTable.tsx:70-101,80,138`).
- **القرار الآمن في الواجهة:** تأكيد قبل التنفيذ، ملاحظة إلزامية عند الرفض، تعطيل زر التأكيد أثناء الإرسال (`DecisionDialog.tsx:137-155`).
- **RTL فعلي:** خصائص منطقية `ms/me/ps/pe/start/end/border-s` في كل المكوّنات (`ApprovalsToolbar.tsx:49,58,62`؛ `DetailDrawer.tsx:203,376`؛ `TableCard.tsx:8-9`)، و`dir="ltr"` لأسماء الحقول التقنية (`DetailDrawer.tsx:156`).
- **الاستجابة:** جدول بعرض أدنى 780px داخل `overflow-x-auto` (`QueueTable.tsx:69`؛ `TableCard.tsx:113-117`)، toolbar يتحول عموديًا، drawer بعرض كامل على الموبايل (`DetailDrawer.tsx:203`).

### الضعف

- **مؤشرات مضللة:** بطاقات الإحصاء (المتأخر SLA، أقدم طلب) تُحسب من صفوف الصفحة الحالية فقط، و«إجمالي المعلق» يخلط عدّادات summary مع إجمالٍ مُفلتر للتاب النشط → انظر APPR-07.
- **أزرار قرار مفعّلة ثم 403:** `canDecide` لا يطابق الـ backend إلا في `expenseEdits` → APPR-05.
- **ضمنا 「رفض」 على الرواتب = إلغاء دائم** دون أي تحذير في الواجهة → APPR-01.
- **مفتاحا `exportCsv` و`print` موجودان في i18n بلا أي زر** (`ar/owner.json:5141-5142`) → ميزة غائبة.
- **حجم الخط:** نصوص 10–11px كثيرة (`ApprovalsPage.tsx:573`؛ `QueueTable.tsx:28,155`) — مقروئية أضعف عند zoom عالٍ.
- **WCAG 2.2 AA:** ما لم يُثبت: تباين الألوان `Needs Testing` (لا قياس). مشاكل مؤكدة: اختصار Enter العام قد يمنع تنشيط الأزرار المركز عليها (APPR-15)، ومعالج لوحة المفاتيح على `<tr>` غير قابل للوصول عمليًا (نفس البند). لا `aria-keyshortcuts` ولا `aria-live` لنتيجة القرار.

---

## 5. Frontend Findings

- **البنية:** حدود feature واضحة عبر `index.ts` (`features/approvals/index.ts:1-18`)، والصفحة تجميع + تنسيق. لكن الصفحة نفسها 749 سطرًا وتضم منطق API (`decisionEndpoint`, `decisionPayload` — `:76-94`) ومنطق صلاحيات (`:136-194`) واختصارات (`:379-431`).
- **الأنواع:** واجهات لكل طابور + `QueueRow` موحّد (`types.ts:10-137`) جيد. لكن التمييز يتم بـ `as ExpenseEditRow`/`as AdjustmentRow` والتحقق من `queue` يدويًا (`ApprovalsPage.tsx:179-185`؛ `format.ts:164-237`؛ `DetailDrawer.tsx:66-133`) — لا discriminated union مفروض من الـ API، وأي drift في payload يظهر كخطأ وقت التشغيل لا وقت الترجمة.
- **`any`:** قليل ومحصور (`ApprovalRowList` union في `useApprovalQueues.ts:94,140-145`؛ `unknown` في `sameUserId`). لا مشكلة كبيرة.
- **Race conditions:**
  - إيجابي: `AbortController` لكل طابور — لا يمكن لرد قديم أن يطمس أحدث (`useApprovalQueues.ts:61,67-72,97,107`).
  - سلبي: `probeCounts` بلا إلغاء/تسلسل — ردود summary متداخلة قد تصل بترتيب مختلف (APPR-13).
- **طلبات زائدة:** summary + list لكل تغيير فلتر (بعد debounce)، وpoll كل 60ث: بحدود 2 طلبات/دقيقة/مستخدم مفتوح. مقبول، لكن `useEffect` الخاص بالpoll يعتمد على كائن `tabs` كاملًا فيُعاد إنشاء الـ interval عند كل تحديث حالة (`ApprovalsPage.tsx:224-231`).
- **حالة/UX:** `selected` يُصفَّر عند تغيير التاب/الفلاتر لكن **لا** عند تغيير الصفحة (`:254-257,695`) → العدّاد يعد صفوفًا خارج الصفحة بينما القرار الجماعي يطبق على صفوف الصفحة فقط (`:249-252,314-326`) → APPR-12.
- **كود ميت:** `rowSearchText` مُصدَّر وغير مستخدم (`format.ts:240-252`)؛ `filteredRows = queueRows` مجرد alias (`ApprovalsPage.tsx:239-240`)؛ فرع بانر الخطأ غير قابل للوصول (`:666-676`)؛ تعليق "Owns the four approval queues" مع أنهم خمسة (`useApprovalQueues.ts:46-51`).
- **TanStack Query موجود في المشروع لكن الصفحة تستخدم حالة يدوية** (`frontend/package.json:118`؛ `useApprovalQueues.ts:1-3`) — ليس عيبًا بحد ذاته، لكنه يضيّع caching/dedup/retry الجاهزة.

---

## 6. Backend Findings

- **العقد:** غلاف موحّد `{kind,id,status,created_at,payload}` + total/page/size، و`QueueKind` Literal يمنع الطوابير المجهولة (422) (`approvals.py:63-79,236-289`). الـ payload يبقى شكل النطاق (قرار مقصود ومعلَّق في `approvals.py:13-28`).
- **Validation:** `q` بطول أقصى 120، `size` بين 1 و100، `page ≥ 1` (`approvals.py:239-243`). لا تهريب لرموز LIKE (`%`/`_`) → APPR-17.
- **Authorization:** كل مسارات `/approvals` تحت `require_owner_or_manager` (يشمل المحاسب) (`approvals.py:222,245,297`؛ `deps.py:37`). واجهات القرار لكل نطاق بحارس مختلف (جدول §2.1) — أفضل ما يمكن قوله إنه غير موحّد.
- **Transactions/Atomicity:**
  - جيد: claim ذري في التعديلات (`invoice_adjustment_requests.py:617-631`)، الخصومات (`discount_approvals.py:156-165,229-237`)، المصروفات (`expenses/ledger.py:388-399,505-515`)، تعديلات المصروفات (`expense_edit_requests.py:268-277`)، مع كتابة `approval_events` في نفس الـ transaction.
  - ضعيف: `payroll.audit` يفتح الصف بـ lock لكنه لا يطالب بحالة محددة — تدقيق مكرر ممكن (APPR-09).
- **Idempotency:** لا مفاتيح idempotency على قرارات هذه الصفحة؛ الحماية الحالية تأتي من claims الحالة (عدا الرواتب) ومن `find_existing_cash_transaction` في المصروفات (`ledger.py:413-421`).
- **الأخطاء:** رسائل عربية في الغالب، لكن مزيج إنجليزي/عربي في نفس المسارات (`expenses/ledger.py:352,356`؛ `discount_approvals.py:91,133,135`) → تجربة غير متسقة.
- **N+1:** لكل صف في الصفحة (حتى 20) يُنفَّذ getter منفصل مع joinedloads بعد استعلام UNION + count (`approvals.py:270-287`) → APPR-08.

---

## 7. Database Findings

- **الفهارس مصممة جيدًا على المصادر:** `(status, created_at)` لكل من التعديلات (`invoice_adjustment_request.py:13-18`)، الخصومات (`discount_approval_request.py:22-24`)، تعديلات المصروفات (`expense_edit_request.py:16`)، الرواتب (`payroll_record.py:47-52`)، والمصروفات (`expense.py:28-49`). وهذا يخدم فلترة الحالة والـ SLA.
- **`approval_events`:** فهارس `(kind, source_id, created_at)` و`(actor_id, created_at)` (`approval_event.py:21-24`؛ migration `apprev20261_approval_events.py:48-58`)، و`actor_id` FK إلى `users` (`:32`) بلا سياسة `ON DELETE` — حذف مستخدم له أحداث قد يفشل (`Needs Testing` حسب مسار الحذف).
- **لا فرض append-only على مستوى DB:** لا trigger ولا قيد يمنع UPDATE/DELETE، والخدمة `record_approval_event` تضيف فقط (`approval_events.py:31-54`؛ `approval_event.py:19-36`) → APPR-10.
- **`saved_views`:** قيد فريد `(user_id, kind, name)` جيد (`saved_view.py:15-18`).
- **الاستعلام الموحّد:** UNION ALL بلا materialization؛ البحث `ILIKE '%…%'` على أعمدة محسوبة (`approvals.py:250-259`) لا يستفيد من الفهارس — مسح كامل عند البحث. العدّادات تعيد تشغيل الـ UNION في كل poll (`approvals.py:219-233`).
- **المنطقة الزمنية:** فلتر التأخير يقارن `created_at` (timestamptz على Postgres) بـ `utc_now_naive()` الساذج (`approvals.py:260-261`). على SQLite لا أثر؛ على Postgres يعتمد على session timezone → APPR-20 (Needs Testing).

---

## 8. Security Findings

> المنهجية: OWASP Top 10 2021 / API Security Top 10، مع تركيز على Object-level authz وتجاوز سلسلة الموافقة. لا ثغرة IDOR مباشرة وُجدت: كل المسارات محمية بأدوار إدارية وكل قرار يتحقق من ملكية/حالة السجل داخل النطاق.

| # | الأصل المتأثر | سيناريو الضرر | الدليل | الشدة | إصلاح دفاعي |
|---|---|---|---|---|---|
| SEC-1 | سلامة دفتر الرواتب | مستخدم يظن «رفض» مجرد رفض فيلغي كشف راتب نهائيًا (وقد يكون كشفًا مدققًا من صفحة أخرى لأن `cancel` يمنع `paid` فقط) | `ApprovalsPage.tsx:81-84`؛ `payroll.py:1785-1794` | High | فعل «إلغاء» منفصل بنص وأثر واضح، تأكيد مزدوج، ومنع إلغاء `audited` إلا بصلاحية صريحة → APPR-01 |
| SEC-2 | اكتمال سجل التدقيق | قرارات رفض على مصروفات/رواتب لا تُخزَّن فيها الملاحظة (تُهمل في الـ body) فتُفقد أسباب الرفض | `DecisionDialog.tsx:113-134`؛ `ApprovalsPage.tsx:91-94`؛ `ledger.py:337-343,471-477`؛ `payroll.py:1314-1320,1772-1778` | High | قبول `note` اختياريًا وحفظه في `approval_events.note` و`audit_log` → APPR-03 |
| SEC-3 | Least privilege / SoD | `ACCOUNTANT` يستطيع اعتماد خصم على فاتورة وتدقيق/إلغاء رواتب؛ `MANAGER` لا يستطيع اعتماد مصروف رغم رؤيته | `deps.py:37`؛ `discount_approvals.py:129,218`؛ `payroll.py:1319,1777`؛ `ledger.py:342,476` | Medium | مصفوفة سياسات صريحة لكل طابور × دور، أو عرض capability من الخادم | APPR-06 |
| SEC-4 | Audit trail | تعديل/حذف `approval_events` ممكن عبر ORM/DB لغياب قيد append-only، فلا يكون الدليل مقاومًا للعبث | `approval_event.py:19-36` | Medium | صلاحيات DB + trigger يمنع UPDATE/DELETE، أو hash chain موقّع | APPR-10 |
| SEC-5 | تجاوز الصلاحية الشخصية | إلغاء صفحة لمستخدم عبر `permissions["/approvals"]=false` يُطبَّق في الواجهة فقط؛ الـ API لا يفحصه | `router.tsx:152-164`؛ `deps.py:77-93`؛ `approvals.py:219-245` | Low | `ensure_page_access(current_user, "/approvals")` في مسارات الصفحة | APPR-18 |
| SEC-6 | دقة قرار المدقق | واجهة الأمام تسمح بقرارات يعرف الـ backend أنها ممنوعة (مراجعة ذاتية/دور خاطئ) فيصل المستخدم إلى 403 بعد خطوات | `ApprovalsPage.tsx:177-181`؛ `invoice_adjustment_requests.py:614-615`؛ `discount_approvals.py:139-140`؛ `payroll.py:1330-1334` | Medium | capability من الخادم لكل صف | APPR-05 |
| SEC-7 | موثوقية التخزين | JWT في `localStorage` (سياق عام للمشروع، ليس خاصًا بالصفحة) | `frontend/src/services/api.ts:81-89,140` | Low (context) | تفضيل cookie httpOnly + CSRF أو تقليل عمر التوكن | خارج نطاق الصفحة |
| SEC-8 | إدخال غير موثوق | Saved view payload يقبل `q` غير نصي، فتطبيقه يرمي `query.trim is not a function` | `saved_view.py:81-106`؛ `SavedViewsMenu.tsx:70`؛ `ApprovalsPage.tsx:242,284-289` | Low | تحقق مخطط خاص بـ approvals + تطبيع `String(q ?? "")` | APPR-17 |
| SEC-9 | حماية معدل | لا rate limiting على قرارات الموافقة (بينما تبادل اعتماد المدير محدود — `manager_approval_service.py:74-97`) | `approvals.py:236-326`؛ `deps.py:11-18` | Low | حد عام للمسارات الإدارية الحساسة | Recommendation |

---

## 9. ERP Logic Findings

### 9.1 مسار القرار لكل نوع

| الطابور | اعتماد (Approve) | رفض (Reject) | الحراسة |
|---|---|---|---|
| تعديلات الفواتير | يطبّق الخصم/طريقة الدفع/إلغاء الفاتورة/إرجاع جزئي مع حركة نقد ومخزون ولاء عكسية | يغلق الطلب `rejected` بلا أثر مالي | claim ذري + منع مراجعة الذات + قفل الشهر + تسوية الوردية (`invoice_adjustment_requests.py:633-648`) |
| المصروفات | يخصم المبلغ من الخزينة (CashTransaction) ويعتمد | يرفض المعلّق فقط بلا حركة نقد | owner/admin + maker-checker ≥ 10,000 (`ledger.py:372-386`) |
| الرواتب | `/audit` يحوّل الكشف إلى `audited` ويمنع إعادة الحساب لاحقًا | `/cancel` يحوّل الكشف إلى `cancelled` نهائيًا | lock + maker-checker على audit فقط (`payroll.py:1330-1334`) |
| تعديلات المصروفات | مدير → `pending_owner`، ثم مالك → تطبيق التعديل | نهائي من أي مرحلة | مرحلتان + مراجع مختلف (`expense_edit_requests.py:282-321`) |
| الخصومات | يكتب الخصم على الفاتورة ويعيد حساب الضريبة والإجمالي | يغلق الطلب `rejected` | claim ذري + منع مراجعة الذات + فحص الوردية فقط (`discount_approvals.py:142-207`) |

### 9.2 المشكلات المنطقية

1. **«رفض» الرواتب = إلغاء دائم** (APPR-01): لا يوجد endpoint لاسترجاع كشف ملغى؛ الحل الوحيد إعادة الحساب/الإنشاء. والواجهة تعرضه ضمن أزرار القبول العادية، والملاحظة لا تُحفظ.
2. **اعتماد الرواتب يدقق `draft` غير محسوب** (APPR-02): الـ UNION يعرض `draft` فقط (`approval_tasks.py:106`)، و`audit` لا يشترط `calculated` (`payroll.py:1336-1342`)، و`calculate` يرفض إعادة حساب أي حالة ليست `draft/cancelled` (`payroll.py:474-478`) → اعتماد خاطئ قد يقفل كشفًا غير محسوب نهائيًا. بينما الكشوف `calculated` لا تظهر في المركز إطلاقًا.
3. **Notes المهدرة** (APPR-03): الرفض في المصروفات/الرواتب يطلب سببًا من المستخدم ثم يتجاهله الخادم.
4. **الخصومات خارج حوكمة الشهر** (APPR-04): لا `MonthClosure`، ويُقصّ المبلغ المطلوب بصمت، ويستبدل أي خصم سابق.
5. **SLA:** العتبة 48 ساعة متسقة بين الواجهة والخادم (`format.ts:19`؛ `approval_sla_service.py:32`)، والـ sweep يومي فقط (`main.py:458-464`) — لا تصعيد متدرج ولا إشعار فوري عند تجاوز SLA، ولا SLA مختلف لكل طابور.
6. **الازدواج:** `approval_events` قد تحصل على حدث تدقيق مزدوج (APPR-09)؛ ولا قيد فريد. كما أن summary والـ list قد يعدّان صفًا لا يُعاد payloadه (APPR-16).
7. **أثر القرار الخاطئ ماليًا:** الخصم يغيّر إجمالي فاتورة قد تكون في شهر مغلق (APPR-04)؛ تدقيق draft يقفل أرقامًا غير محسوبة (APPR-02)؛ إلغاء كشف راتب يوقف مسار الصرف (APPR-01).

---

## 10. Redesign Level

**Level 2 — UX Redesign** (وليس 1 Visual Refresh ولا 3 Full Enterprise Redesign).

**السبب:** النظام البصري الحالي متسق بالفعل (tokens، RTL منطقي، مكوّنات مشتركة، حالات جدول)، فلا حاجة لإعادة بناء بصرية كاملة. لكن الفجوات جوهرية في *تفاعل القرار* و*دقة المعلومات* و*انعكاس الصلاحيات*: رفض الرواتب دلاليًا إلغاء، والـ KPIs مقاسة على الصفحة، وأزرار مفعّلة ستعطي 403، والتحديد لا يطابق ما سيُنفَّذ. هذه تحتاج إعادة تصميم لمسار القرار ولوحة الحالة، مع الإبقاء على الهيكل (Tabs/Table/Drawer) — أي مستوى 2.

---

## 11. Design A | Enterprise Professional و Design B | Modern Premium 2026

> الرسوم التالية wireframes نصية فقط (لا معاينة صور). مكتوبة بترتيب بصري يسار→يمين للوضوح في Markdown؛ في RTL العربي تُعكس الأعمدة ويُعكس موضع الـ drawer إلى `end`.

### Design A | Enterprise Professional

**الهدف:** كثافة معلومات عالية، لوحة مفاتيح أولًا، فصل واضح بين الطابور والتفاصيل، عرض كامل الصلاحيات والأثر قبل القرار.

**التخطيط:** Header مضغوط + KPI rail (كلها queue-wide) + Queue rail جانبي (بدل tabs) + Toolbar + Data grid + Split-pane تفاصيل على `xl` وDrawer على الأصغر + شريط قرار جماعي.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ مركز الموافقات                                    [تحديث] [تصدير] [طباعة]    │
│ اعتمد أو ارفض العمليات المالية المعلقة…                    آخر تحديث 14:32    │
├──────────────────────────────────────────────────────────────────────────────┤
│ إجمالي المعلق 12 │ متأخر SLA 3 │ أقدم طلب 3ي │ متوسط العمر 11س │ قرارات اليوم 5 │
├──────────────┬───────────────────────────────────────────────────────────────┤
│ الطوابير      │ [بحث…            /] [القديمة فقط] [ترتيب ▾] [عروض محفوظة ▾]  │
│ ● تعديلات 4  │ ┌───────────────────────────────────────────────────────────┐ │
│ ● مصروفات 3  │ │ ☐ │ # المرجع │ العملية        │ المبلغ │ العمر │ الحالة │ … │ │
│ ● رواتب 2    │ │ ☐ │ #128     │ فاتورة INV-9   │ 250   │ 3ي ⚠ │ معلق  │ … │ │
│ ● خصومات 2   │ │ ☐ │ #129     │ كشف نوفمبر     │ 8,400 │ 5س   │ مسودة │ … │ │
│ ● تعديلات 1  │ └───────────────────────────────────────────────────────────┘ │
│              │ [< 1 2 3 >]                                                    │
├──────────────┴───────────────────────────────────────────────────────────────┤
│ التفاصيل (split pane على xl): #128 فاتورة INV-9 · خصم · معلق · منذ 3 أيام  [X]│
│ ┌ الحقول ────────────────┐ ┌ قبل ← بعد ─────────────┐ ┌ المسار ───────────┐   │
│ │ الفاتورة: INV-9        │ │ discount: 100 ← 250    │ │ أنشأ: …           │   │
│ │ طلب من: …              │ │                        │ │ قرر: …            │   │
│ └────────────────────────┘ └────────────────────────┘ └───────────────────┘   │
│ ملاحظة القرار [.....................................................]        │
│ [اعتماد] [رفض]  ← رفض يتطلب سببًا · معاينة الأثر تظهر أعلى الأزرار           │
└──────────────────────────────────────────────────────────────────────────────┘
```

**حالات الجدول/النموذج/التحميل/الخطأ/الفراغ:**
- Table: skeleton 8 صفوف أول تحميل؛ rows 44px؛ عمود SLA bar؛ حالة `no-access` لكل طابور بدل أزرار مفعّلة.
- Form: حقل ملاحظة + إلزامي عند الرفض + معاينة أثر نصية + زر تأكيد معطّل أثناء الإرسال.
- Loading: spinner في زر التحديث + `aria-busy`، مع إبقاء البيانات القديمة.
- Error: بانر أعلى الجدول مع الاحتفاظ بالصفوف القديمة + زر إعادة.
- Empty: أيقونة + عنوان حسب الفلتر + إجراء «مسح الفلاتر» أو «تحديث».

**المزايا التشغيلية:** أقصى كثافة بيانات، مناسبة لخمسة طوابير وحركة يومية؛ قابلة للتوسع إلى 8+ طوابير؛ لوحة مفاتيح كاملة؛ أثر القرار ظاهر.

### Design B | Modern Premium 2026

**الهدف:** وضوح وتركيز، بطاقة «التالي المقترح»، تحويل الطابور إلى تجربة قرار موجهة، مع تفاصيل تدريجية.

**التخطيط:** Hero بعدّادات كبيرة + segmented queue pills + بطاقة التالي المقترح + بطاقة مؤشرات + command bar + جدول هوائي + شريط قرار عائم + sheet تفاصيل تدريجي.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  مركز الموافقات            ⌘K  [تحديث]                         آخر تحديث 14:32│
│  12 بانتظارك · 3 متأخرة عن SLA                                                │
│  ( الخصومات 2 ) ( الرواتب 2 ) ( المصروفات 3 ) ( التعديلات 4 ) ( تعديلات م 1)  │
├──────────────────────────────────────────────────────────────────────────────┤
│ ┌ التالي المقترح ─────────────────────────┐ ┌ مؤشرات حية ─────────────────┐  │
│ │ #128 · خصم فاتورة INV-9                │ │ العمر المتوسط      11 ساعة  │  │
│ │ 250 ج.م · منذ 3 أيام ⚠ SLA             │ │ أقدم طلب          3 أيام    │  │
│ │ [اعتماد] [مراجعة]                      │ │ متأخر SLA           3       │  │
│ └────────────────────────────────────────┘ └─────────────────────────────┘  │
│ [بحث ...] [الكل][المتأخر][عروض محفوظة]                          [ترتيب ▾]    │
│ ┌──────────────────────────────────────────────────────────────────────────┐ │
│ │ ☐  INV-9 · خصم      250 ج.م   ◔ 72% من SLA   معلق      [⋯]              │ │
│ │ ☐  كشف نوفمبر …   8,400 ج.م  ◔ 12% من SLA   مسودة     [⋯]              │ │
│ └──────────────────────────────────────────────────────────────────────────┘ │
│              [ docking bar عائم: 3 محددة · اعتماد · رفض · مسح ]              │
└──────────────────────────────────────────────────────────────────────────────┘
```

Sheet التفاصيل:
```
                              ┌────────────────────────────────────────────────┐
                              │ INV-9 · خصم الفاتورة                    [X]    │
                              │ 250 ج.م   [معلق]   منذ 3 أيام ⚠                 │
                              │ ── 1. الملخص ─────────────────────────────────  │
                              │ الفاتورة INV-9 · طلب من: …                     │
                              │ ── 2. الأثر قبل القرار ──────────────────────  │
                              │ ⚠ اعتماد: يُعاد حساب إجمالي الفاتورة والضريبة  │
                              │ ⚠ رفض: لا يغيّر شيئًا                          │
                              │ ── 3. قبل ← بعد ────────────────────────────  │
                              │ discount_amount  100  ←  250                  │
                              │ ── 4. المسار ───────────────────────────────  │
                              │ 14:02 أنشأ … · 14:10 اعتماد مدير …             │
                              │ ملاحظة [...................................] │
                              │ [اعتماد]                        [رفض]         │
                              └────────────────────────────────────────────────┘
```

**حالات:** Table كبطاقات على الموبايل، وskeleton ناعم، وempty مع illustration رمزي + CTA؛ Form تدريجي (ملخص → أثر → مسار → قرار) مع sticky footer؛ Loading عبر shimmer خفيف؛ Error كـ inline banner وليس toast متكرر.

**المزايا التشغيلية:** تقليل زمن الفهم (`impact preview`)، إبراز «ما التالي» يقلل التردد، تفاصيل تدريجية تقلل الحمل المعرفي، وحركة خفيفة تحسّن الإحساس بالجودة.

### مقارنة A/B

| المعيار | A | B | ملاحظة |
|---|---|---|---|
| الوضوح | 8/10 | 9/10 | B أوضح للمستخدم الجديد؛ A أوضح للمستخدم المتمرس |
| خطوات المهمة | 3 (اختيار → مراجعة → تأكيد) | 2–3 (التالي المقترح يختصر الاختيار) | B أفضل للقرار الفردي، A أفضل للجملة/المراجعة |
| كثافة البيانات | 9/10 | 6.5/10 | A تعرض صفوفًا وأعمدة أكثر في الشاشة نفسها |
| الأداء المتوقع (تقدير) | أخف: حركة وDOM أقل | أثقل: motion/بطاقات/rings | لا قياس فعلي؛ الفرق متوقع حده الأدنى |
| قابلية التوسع | 9/10 | 7/10 | A تتحمل 8+ طوابير و100+ صف؛ B تحتاج إعادة تفكيك للبطاقات |
| تكلفة التنفيذ | متوسطة | عالية | B تحتاج مكونات جديدة، motion، وحالات بطاقات لكل طابور |

**التوصية:** **Design A كأساس هيكلي** (كثافة، keyboard، split-pane، قابلية التوسع)، مع استعارة ثلاث لمسات من B: `impact preview` قبل القرار، بطاقات الموبايل، وحالة «التالي المقترح» كاختصار اختياري. هذا يعطي أفضل نسبة قيمة/تكلفة لـ ERP يُستخدم يوميًا.

---

## 12. Features Proposal

| # | الميزة | الفائدة | التبعيات |
|---|---|---|---|
| F-1 | Queue Policy Descriptor واحد (endpoint، payload، note policy، severity، permission) في الـ backend ويستهلكه الـ FE | يلغي drift بين الواجهة والخادم في الصلاحيات والحمولات | APPR-05 |
| F-2 | Impact Preview قبل القرار («سيُدقّق الكشف» / «سيُلغى نهائيًا») | يمنع القرارات المدمرة الخاطئة | APPR-01/02 |
| F-3 | مؤشرات SLA على مستوى الطابور (overdue، oldest، متوسط العمر) من endpoint واحد | أرقام صادقة وغير مرتبطة بالصفحة | APPR-07 |
| F-4 | Capability-aware actions (سبب التعطيل من الخادم) | لا 403 بعد خطوات | APPR-05 |
| F-5 | تحديد عابر للصفحات + «تحديد كل النتائج» بمعرّفات من الخادم | القرار الجماعي يطابق العدّاد | APPR-12 |
| F-6 | مخطط تحقق خاص بـ approvals لـ saved views | لا crash من payload قديم/غريب | APPR-17 |
| F-7 | approval_events append-only (trigger/صلاحيات) + timeline مرقّم | سجل تدقيق موثوق | APPR-10 |
| F-8 | Delegation / Out-of-office + SLA قابل للتكوين + تصعيد متدرج (50%/100%) | استمرارية الحوكمة في الغياب | قرارات المالك |
| F-9 | تصدير CSV/طباعة (المفاتيح موجودة أصلًا) | تقارير ومشاركة | `ar/owner.json:5141-5142` |
| F-10 | idempotency key + expected_version على قرارات الطوابير | منع الازدواج عند إعادة المحاولة | APPR-09 |
| F-11 | Deep link لصف محدد (`?tab=discounts&id=7`) وربطه بالإشعارات | فتح الطلب مباشرة من الإشعار | APPR-14 |
| F-12 | Bulk decision job للاختيارات الكبيرة | لا تجميد الواجهة عند 100+ صف | F-5 |

---

## 13. Before / After

| السيناريو | Before (الحالي) | After (المتوقع) |
|---|---|---|
| رفض كشف راتب | زر «رفض» → `/cancel` دائم، بلا تحذير وبلا سبب محفوظ | فعل «إلغاء الكشف» صريح + impact preview + سبب محفوظ في `approval_events` |
| اعتماد كشف راتب | `/audit` يقبل `draft` غير محسوب ويقفله | لا يُدقّق إلا `calculated` (أو تحذير صريح)، والكشوف المحسوبة تظهر في الطابور |
| ملاحظة القرار | تُكتب ثم تُهمل في المصروفات والرواتب | تظهر في timeline وaudit log لكل الطوابير |
| اعتماد خصم | قد يعدّل فاتورة شهر مغلق ويقص المبلغ بصمت | 409 عند قفل الشهر، ورفض واضح عند تجاوز المبلغ بدل القص الصامت |
| عدّاد «متأخر SLA» | من 20 صفًا في الصفحة الحالية فقط | من كل الطابور عبر summary |
| زر اعتماد لمصروف لمدير | مفعّل → 403 | معطّل مع سبب «متاح للمالك/الأدمن» |
| فشل تحميل مؤقت | الجدول يفرغ والعداد يصفر ومعه toast كل دقيقة | يبقى آخر بيانات ناجحة + بانر خطأ واحد |
| تحديد بعد ترقيم الصفحات | العدّاد 5 والمنفَّذ 1 | إما تحديد عابر للصفحات أو عدّاد «في هذه الصفحة» |
| سجل التدقيق | الأحداث قابلة للتعديل/الحذف من ORM | append-only مفروض على مستوى DB |

> لا قياسات أرقام هنا: التحسينات وصفية ولم تُقَس.

---

## 14. Scores /10

| المحور | الدرجة | أساس التقييم |
|---|---|---|
| UI | **8/10** | نظام تصميم موحد، RTL منطقي، جدول دلالي، drawer/dialog بحالات جيدة. خصم: نصوص 10–11px، تكرار «آخر تحديث»، كثافة على الموبايل |
| UX | **7/10** | tabs/عدادات/bulk/shortcuts/عروض محفوظة قوية. خصم: KPIs مضللة، أزرار قرار غير مطابقة للصلاحية، دلالات رفض الرواتب، التحديد |
| Frontend | **7.5/10** | feature boundary نظيف، أنواع جيدة، إلغاء طلبات صحيح. خصم: صفحة 749، صلاحيات لطابور واحد فقط، كود ميت، لا URL sync، لا TanStack Query |
| Backend | **7/10** | UNION projection نظيف، claims ذرية، maker-checker في 3 نطاقات، event log موحد. خصم: N+1، فقدان الملاحظات، ثغرات الرواتب، تضارب الحراس |
| Database | **8/10** | فهارس المصادر والـ events جيدة، قيد saved_views فريد. خصم: لا append-only enforcement، FK actor بلا ondelete، مقارنة timezone |
| Security | **7/10** | حراس أدوار + maker-checker + claims ذرية، ولا IDOR ظاهر. خصم: SoD غير متسق، لا per-page revocation، لا rate limit، audit قابل للعبث |
| Performance | **6.5/10** | تقدير من الكود وليس قياسًا: الواجهة خفيفة، لكن N+1 لكل صفحة + ILIKE على UNION + poll دوري |
| Maintainability | **7/10** | حدود feature وتعليقات جيدة وi18n. خصم: حجم الصفحة، تكرار أسماء حقول الـ payload (`decision_note`/`manager_note`)، إعداد API داخل الصفحة، كود ميت |
| ERP Logic | **6.5/10** | SLA متسق، مرحلتان لتعديل المصروفات، claims ذرية. خصم: دلالات الرواتب (رفض/اعتماد)، ملاحظات مفقودة، حوكمة خصومات |
| **N/A** | — | قياسات الأداء الفعلية، تباين الألوان الفعلي، اختبارات المتصفح واللمس — لم تُفحص في هذه الجولة |

---

## 15. Prioritized Findings

### 15.1 الجدول المختصر

| الأولوية | IDs |
|---|---|
| **Critical** | — |
| **High** | APPR-01, APPR-02, APPR-03, APPR-04 |
| **Medium** | APPR-05, APPR-06, APPR-07, APPR-08, APPR-09, APPR-10, APPR-11, APPR-12 |
| **Low** | APPR-13 … APPR-21 |

### 15.2 سجل المشكلات المفصل

> **اصطلاح السجل:** كل بند يخص الصفحة `/approvals` (ما لم يُذكر غير ذلك). الترويسة: `ID · [الشدة] · التصنيف · حالة الدليل [Verified|Likely|Needs Testing|Recommendation]`، ثم الدليل (ملف:سطر)، السبب الجذري، أثر الأعمال، الحل، الجهد النسبي، الاعتماديات، وطريقة التحقق.

#### APPR-01 · [High] · ERP Logic / Safety · `Verified`
- **الصفحة:** /approvals → tab الرواتب.
- **الدليل:** `ApprovalsPage.tsx:81-84` (رفض → `/payroll/{id}/cancel`)؛ `payroll.py:1772-1822` (إلغاء دائم، يمنع `paid` فقط)؛ `QueueTable.tsx:228-238` (زر «رفض» عادي)؛ `DecisionDialog.tsx:54-66` (وصف لا يذكر الإلغاء)؛ `ar/owner.json:5190`.
- **السبب الجذري:** إعادة استخدام فعل القرار العام (`approve|reject`) لمصلحة دلالية مختلفة في الرواتب، بلا تسمية أو تحذير.
- **أثر الأعمال:** إلغاء كشف راتب نهائيًا بضغطة «رفض»، بلا سبب محفوظ، وقد يحدث على كشف مدقق من صفحة أخرى (لأن `cancel` يقبل `audited`).
- **الحل:** إجراء «إلغاء الكشف» منفصل بتسمية وأثر، أو إزالة الرفض من المركز وتحويله لصفحة الرواتب؛ تسجيل السبب؛ منع إلغاء `audited` إلا بصلاحية صريحة.
- **الجهد:** M · **الاعتماديات:** APPR-03 · **التحقق:** اختبار وحدة لـ `decisionEndpoint` + اختبار UI يثبت التسمية والحمولة + اختبار backend أن cancel يحفظ event/note.

#### APPR-02 · [High] · ERP Logic / Payroll · `Verified`
- **الدليل:** `approval_tasks.py:92-107` (draft فقط)؛ `payroll.py:1336-1342` (audit يقبل أي حالة غير paid/cancelled)؛ `payroll.py:474-478,499` (calculated فقط بعد الحساب، ولا إعادة حساب لـ audited).
- **السبب الجذري:** تعريف «المعلق» في الـ UNION لا يطابق الحالة التي يتوقعها مسار التدقيق.
- **أثر الأعمال:** تدقيق كشف غير محسوب يقفل أرقامه نهائيًا؛ والكشوف المحسوبة لا تظهر للمركز.
- **الحل:** تعريف موحد لحالة «جاهز للتدقيق» (`calculated`) أو تحذير صريح عند draft؛ وإظهار calculated.
- **الجهد:** S–M · **الاعتماديات:** قرار المالك (سياسة) · **التحقق:** اختبار backend: audit على draft ممنوع/محذّر، وعلى calculated مسموح، وبعد audit لا recalculate.

#### APPR-03 · [High] · ERP Logic / Audit · `Verified`
- **الدليل:** `DecisionDialog.tsx:113-134,145` (يجمع ملاحظة الرفض)؛ `ApprovalsPage.tsx:91-94` (يرسل `manager_note`)؛ `ledger.py:337-343,471-477` و`payroll.py:1314-1320,1772-1778` (لا معامل body، فتُهمل الملاحظة).
- **السبب الجذري:** عقد حوار موحّد فوق واجهات نطاقات غير موحدة.
- **أثر الأعمال:** سبب الرفض لا يظهر في timeline ولا audit log → ضعف الامتثال وإمكانية إعادة النقاش بلا سياق.
- **الحل:** قبول `note` اختياريًا في الواجهات الأربع وحفظه في `approval_events.note` و`audit_log`؛ أو إخفاء الحقل لهذه الطوابير مؤقتًا.
- **الجهد:** S–M · **الاعتماديات:** لا شيء · **التحقق:** اختبار API يرسل note ويتأكد من ظهوره في detail timeline.

#### APPR-04 · [High] · ERP Logic / Accounting · `Verified`
- **الدليل:** `discount_approvals.py:142-181` (لا فحص `MonthClosure`؛ القص عند 172-174؛ استبدال الخصم عند 176) مقابل النموذج الصحيح في `invoice_adjustment_requests.py:634-645`. الواجهة تعرض المبلغ المطلوب (`format.ts:210-221`).
- **السبب الجذري:** مسار خصم قديم/منفصل لم يُلحق بحوكمة تعديلات الفواتير.
- **أثر الأعمال:** تعديل مبلغ فاتورة في شهر معتمد يكسر مطابقة القوائم؛ اعتماد مبلغ أقل من المطلوب بلا إشعار؛ إسقاط خصم سابق.
- **الحل:** فحص قفل الشهر وتسوية الوردية، رفض تجاوز subtotal بدل القص (أو تسجيل الفرق صراحة)، ودمج/تفسير الخصم السابق.
- **الجهد:** S · **الاعتماديات:** قرار المالك · **التحقق:** اختبارات: شهر مغلق → 409، قيمة > subtotal → 400، خصم سابق → سلوك موثق.

#### APPR-05 · [Medium] · Authorization / UX · `Verified`
- **الدليل:** `ApprovalsPage.tsx:177-181` (canDecide true لكل الطوابير عدا expenseEdits)؛ الحراس: `invoice_adjustment_requests.py:30,614-615`؛ `discount_approvals.py:139-140`؛ `payroll.py:1330-1334`؛ `ledger.py:342,476`.
- **السبب الجذري:** قواعد الصلاحية مكررة جزئيًا في الواجهة وأخرى فقط في الخادم.
- **أثر الأعمال:** خطوات مهدورة و403؛ إحساس بعدم الاتساق؛ لا خطر أمني (الخادم يمنع).
- **الحل:** capability واحدة تأتي مع صفوف `/approvals` أو endpoint capabilities؛ تعطيل + سبب.
- **الجهد:** M · **الاعتماديات:** APPR-06 · **التحقق:** مصفوفة اختبارات 5 طوابير × 4 أدوار للواجهة والخادم.

#### APPR-06 · [Medium] · Security / Least privilege · `Verified`
- **الدليل:** `deps.py:37` (`require_owner_or_manager` يشمل accountant)؛ `discount_approvals.py:129,218`؛ `payroll.py:1319,1777`؛ `ledger.py:342,476` (expenses owner/admin فقط).
- **السبب الجذري:** حارس عام واحد بُني لأغراض قراءة/تدقيق ثُم استُخدم لقرارات مالية ذات أثر.
- **أثر الأعمال:** المحاسب يعتمد خصومات ويدقق/يلغي رواتب؛ المدير يرى مصروفات لا يستطيع اعتمادها. سياسة غير متماسكة.
- **الحل:** مصفوفة SoD صريحة لكل طابور × دور، مع قرار مالك.
- **الجهد:** S (سياسة) + M (تنفيذ) · **الاعتماديات:** قرار المالك · **التحقق:** اختبارات صلاحيات لكل مسار قرار.

#### APPR-07 · [Medium] · UX / Data accuracy · `Verified`
- **الدليل:** `ApprovalsPage.tsx:461-470` (المتأخر والأقدم من `queueRows` = صفحة واحدة)؛ `useApprovalQueues.ts:98-104` (fetchTab يكتب total مُفلترًا) مقابل `:126-129` (summary يكتب total كاملًا).
- **السبب الجذري:** خلط KPIs على مستوى الطابور بحساب على مستوى الصفحة، وخلط مصدرين للعداد.
- **أثر الأعمال:** «متأخر SLA 0» قد يكون كذبًا لأن الطلب المتأخر في صفحة أخرى/طابور آخر؛ إجمالي المعلق يتغير بالفلتر.
- **الحل:** إرجاع overdue/oldest/avg age ضمن summary لكل طابور، وفصل عدّاد التاب عن عدّاد النتائج المفلترة.
- **الجهد:** S–M · **الاعتماديات:** APPR-08 (نفس الـ endpoint) · **التحقق:** اختبار عقده + اختبار UI ببيانات متعددة الصفحات.

#### APPR-08 · [Medium] · Backend / Performance · `Verified`
- **الدليل:** `approvals.py:270-287` — count + صفحة UNION ثم getter لكل صف (حتى 20) مع joinedloads.
- **السبب الجذري:** إعادة استخدام serializers النطاق فرديًا بدل تحميل جماعي بالمعرّفات.
- **أثر الأعمال:** ~21+ استعلامًا لكل تحميل صفحة، ويتكرر مع poll كل دقيقة → ضغط على Postgres خصوصًا عند فتح عدة مستخدمين.
- **الحل:** جلب كل صفوف الصفحة دفعة واحدة لكل نوع (joinedloads + `in_(ids)`) وترتيبها في الذاكرة، أو materialized projection.
- **الجهد:** M · **الاعتماديات:** لا شيء · **التحقق:** عدّ استعلامات SQLAlchemy event في اختبار (مثلًا ≤ 5 لصفحة 20).

#### APPR-09 · [Medium] · Backend / Integrity · `Verified`
- **الدليل:** `payroll.py:1321` lock، `:1336-1339` يمنع paid/cancelled فقط، `:1341-1360` يكتب الحالة والحدث بلا شرط حالة ذري. لا قيد فريد في `approval_event.py:19-36`.
- **السبب الجذري:** lock بلا claim حالة، عكس بقية الطوابير.
- **أثر الأعمال:** نقر مزدوج/مراجعان → حدثا تدقيق وسجلان لنفس الكشف.
- **الحل:** `UPDATE ... WHERE status IN ('draft','calculated')` والتحقق من عدد الصفوف قبل كتابة الحدث؛ idempotency key.
- **الجهد:** S · **الاعتماديات:** APPR-02 · **التحقق:** اختبار concurrence: طلبان → واحد 200 والثاني 409، وحدث واحد.

#### APPR-10 · [Medium] · Security / Governance · `Verified`
- **الدليل:** `approval_event.py:19-36`، `approval_events.py:31-54`، migration `apprev20261_approval_events.py:48-58` — لا trigger/قيد append-only.
- **السبب الجذري:** الاعتماد على الانضباط البرمجي فقط.
- **أثر الأعمال:** سجل الموافقات ليس دليلًا مقاومًا للعبث في نزاع أو مراجعة خارجية.
- **الحل:** trigger/صلاحيات DB تمنع UPDATE/DELETE، أو hash chain + توقيع، مع تصدير دوري.
- **الجهد:** M · **الاعتماديات:** قرار المالك · **التحقق:** اختبار Postgres يحاول UPDATE/DELETE ويُرفض.

#### APPR-11 · [Medium] · Testing · `Verified`
- **الدليل:** `approvalsPage.test.tsx:141-231` يغطي العرض/البحث/العرض المحفوظ/التاب/الـ timeline/اعتماد خصم/اعتماد تعديل فقط. Backend يغطي summary/list/detail وSLA وتعديلات المصروفات وتدقيق الرواتب، لكن لا اختبار لرفض الرواتب = إلغاء، ولا لفقدان الملاحظة، ولا لمصفوفة صلاحيات `/approvals`، ولا لقفل شهر الخصومات.
- **أثر الأعمال:** الانحدارات المكتشفة في هذا التدقيق (APPR-01…04) لا يحميها أي اختبار.
- **الحل:** إضافة اختبارات الحالة المقبولة في §17.
- **الجهد:** M · **الاعتماديات:** APPR-01…05 · **التحقق:** تشغيل المجموعة في CI.

#### APPR-12 · [Medium] · Frontend / UX · `Verified`
- **الدليل:** `ApprovalsPage.tsx:249-252` (selectedRows من الصفحة فقط)، `:633-637` (العدّاد `selected.size`) ، `:695` (تغيير الصفحة لا يصفّر التحديد)، `:254-257` (التصفير فقط عند تاب/فلتر/ترتيب).
- **السبب الجذري:** حالة تحديد واحدة بلا مفهوم الصفحة.
- **أثر الأعمال:** «5 محدد» ثم اعتماد صف واحد؛ أو بقاء صف محدد بعد قرار/تحديث.
- **الحل:** تصفير عند تغيير الصفحة، أو تحديد عابر للصفحات بمعرّفات، مع توضيح النطاق.
- **الجهد:** S · **الاعتماديات:** F-5 · **التحقق:** اختبار UI: تحديد صفحة 1 → انتقال لصفحة 2 → العدّاد/المنفَّذ متطابقان.

#### APPR-13 · [Low] · Frontend / Resilience · `Verified`
- **الدليل:** `useApprovalQueues.ts:106-109` (عند الخطأ `items: []` و`total: 0`)؛ `ApprovalsPage.tsx:666-676` (بانر لا يظهر إلا إذا items > 0 → غير قابل للوصول)؛ poll يعيد المحاولة ويطلق toast كل 60ث (`ApprovalsPage.tsx:224-231`)؛ `probeCounts` بلا إلغاء ويحدّث `lastUpdatedAt` حتى عند الفشل (`useApprovalQueues.ts:122-135`).
- **السبب الجذري:** معالجة خطأ موحدة لا تميّز بين فشل أولي وفشل تحديث.
- **أثر الأعمال:** فقدان سياق مرئي عند اهتزاز الشبكة، وإزعاج toast متكرر.
- **الحل:** الاحتفاظ بالبيانات القديمة + flag خطأ، إلغاء/تسلسل requests summary، و`lastUpdatedAt` فقط عند النجاح.
- **الجهد:** S · **التحقق:** اختبار UI بمحاكاة فشل ثانٍ بعد نجاح.

#### APPR-14 · [Low] · Frontend / Routing · `Verified`
- **الدليل:** `ApprovalsPage.tsx:104-110` (memo بتبعيات فارغة ثم state).
- **السبب الجذري:** معاملة `?tab` كقيمة هبوط لا كمصدر حقيقة.
- **أثر الأعمال:** back/forward وروابط الإشعارات لا تغيّر الطابور بعد أول render.
- **الحل:** اشتقاق التاب من `searchParams` أو effect مزامنة.
- **الجهد:** S · **التحقق:** اختبار router بالرجوع للأمام/الخلف.

#### APPR-15 · [Low] · Accessibility / Keyboard · `Likely`
- **الدليل:** `ApprovalsPage.tsx:379-431` (معالج Enter العام مع `preventDefault`، يتحقق من `typing` لكن ليس من `event.defaultPrevented` ولا من كون الهدف زرًا)؛ `QueueTable.tsx:120-126` (onKeyDown على `<tr>` بدون `tabIndex`، والهدف التفاعلي يُستثنى).
- **السبب الجذري:** اختصارات عامة تتقاطع مع تنشيط العناصر الأصلية.
- **أثر الأعمال:** احتمال أن يمنع Enter تنشيط زر «اعتماد» ويكتفي بفتح التفاصيل؛ وعدم إمكانية فتح الصف بلوحة المفاتيح إلا عبر زر العين.
- **الحل:** تجاهل الأحداث الصادرة من عناصر تفاعلية، فحص `defaultPrevented`، وإزالة معالج الصف أو جعله `tabIndex=0` مع `role`.
- **الجهد:** S · **التحقق:** اختبار متصفح يدوي للتركيز على زر ثم Enter (Needs Testing).

#### APPR-16 · [Low] · Backend / Pagination · `Verified`
- **الدليل:** `approvals.py:270-287` (total من UNION؛ items تُفلتر بـ `found`).
- **السبب الجذري:** غياب join بين الصفحة والـ getter.
- **أثر الأعمال:** صفحة تعرض أقل من 20 أو صفحة فارغة رغم total > 0 إذا حُذف المصدر أو تعذّر تحميله.
- **الحل:** فلترة في SQL قبل الترقيم أو إرجاع placeholder؛ أو إعادة حساب total من found.
- **الجهد:** S · **التحقق:** اختبار بحذف صف مصدر بين الاستعلامين.

#### APPR-17 · [Low] · Robustness / Input · `Likely`
- **الدليل:** `saved_view.py:81-106` (يقبل `q` نصًا أو رقمًا عامًا)؛ `SavedViewsMenu.tsx:70`؛ `ApprovalsPage.tsx:242,284-289` (`query.trim()` و`filters.q.trim()`)؛ `approvals.py:250-252` (LIKE بلا escape).
- **السبب الجذري:** payload غير موثوق من الخادم يُعامَل كنوع الواجهة؛ وبحث LIKE خام.
- **أثر الأعمال:** crash للصفحة عند عرض محفوظ قديم/غريب، وبحث `%` يعيد كل الصفوف.
- **الحل:** تحقق مخطط خاص بـ approvals + تطبيع `String(q ?? "")` + escape لرموز LIKE.
- **الجهد:** XS · **التحقق:** اختبار وحدات لـ `applyView` بقيم غير نصية، واختبار API لبحث `%`.

#### APPR-18 · [Low] · Security / Defense in depth · `Verified`
- **الدليل:** `router.tsx:152-164` (permissions في الواجهة)؛ `deps.py:77-93` (ensure_page_access موجود)؛ `approvals.py:219-245` (لا يستدعيه).
- **أثر الأعمال:** مستخدم أُلغيت صفحته يبقى قادرًا على استدعاء `/approvals` بتوكنه.
- **الحل:** `ensure_page_access(current_user, "/approvals")` على مسارات القراءة/القرار.
- **الجهد:** XS · **التحقق:** اختبار مستخدم permissions["/approvals"]=false → 403.

#### APPR-19 · [Low] · Maintainability · `Verified`
- **الدليل:** `format.ts:240-252` (غير مستخدم)؛ `ApprovalsPage.tsx:239-240`؛ `ar/owner.json:5141-5142` (exportCsv/print بلا واجهة)؛ `ApprovalsPage.tsx:526-529` و`:620` (آخر تحديث مرتان)؛ `useApprovalQueues.ts:46-51` ("four" مع 5).
- **الحل:** إزالة الميت، أو تفعيل التصدير/الطباعة، وتوحيد الموضع.
- **الجهد:** XS · **التحقق:** `tsc`/eslint + بحث عن الرموز.

#### APPR-20 · [Low] · Database / Timezone · `Needs Testing`
- **الدليل:** `approvals.py:260-261` يقارن `tasks.c.created_at` (timestamptz على Postgres) بـ `utc_now_naive()` الساذج؛ `app/core/clock.py:81-99` يوثق هذا الخطر تحديدًا.
- **أثر الأعمال:** إن لم يكن Postgres session timezone = UTC، تنزاح نافذة الـ 48 ساعة بمقدار الإزاحة.
- **الحل:** استخدام `utc_now()` الواعي على Postgres أو تثبيت session timezone UTC واختبار.
- **الجهد:** XS · **التحقق:** اختبار Postgres مع session timezone غير UTC.

#### APPR-21 · [Low] · ERP / Recovery · `Needs Testing`
- **الدليل:** `approval_tasks.py:36,144` يشمل `processing`، بينما `format.ts:144-151` (`isPendingStage`) يعتبر pending فقط؛ و`discount_approvals.py:134-135` يرفض القرار على غير pending.
- **أثر الأعمال:** صف `processing` عالق (لو وُجد) يُعرض بلا أي إجراء ممكن. المعاملة الحالية rollback عند الفشل تجعل هذا نظريًا، لكن لا مسار تعافي في الواجهة.
- **الحل:** إخفاء/تفسير الحالة أو إتاحة reset لمالك/أدمن.
- **الجهد:** XS · **التحقق:** اختبار صف processing في summary/list.

---

## 16. Implementation Impact

| المنطقة | الملفات/المكونات المتأثرة | التغيير |
|---|---|---|
| Frontend | `ApprovalsPage.tsx`، `features/approvals/{components,useApprovalQueues,format,types}`، `i18n/{ar,en}/owner.json` | capability-aware actions، impact preview، KPIs من الخادم، تحديد، إزالة كود ميت |
| Backend | `endpoints/approvals.py`، `discount_approvals.py`، `payroll.py`، `expenses/ledger.py`، `services/approval_tasks.py`، `services/approval_events.py` | summary metrics، قفل الشهر للخصم، claim للتدقيق، قبول note، N+1 batch |
| Database | `approval_events` (+trigger/index إن أُضيف append-only)، لا جدول جديد مطلوب | migration غير مدمرة |
| Contracts | قرارات الطوابير (note اختياري)، `/approvals/summary` (حقول جديدة)، `/approvals` (capability اختياري) | إضافات متوافقة للخلف |
| Permissions | مصفوفة SoD `OWNER/ADMIN/MANAGER/ACCOUNTANT` × 5 طوابير | سياسة تحتاج قرار المالك |
| Tests | `approvalsPage.test.tsx`، `test_approvals_summary.py`، `test_discount_approvals.py`، `test_payroll_management.py`، `test_expense_edit_approval.py` | انظر §17 |

---

## 17. Tests & Rollback

### 17.1 Acceptance tests (الجديدة)

| ID | الاختبار | النوع |
|---|---|---|
| T-01 | payroll reject يعرض «إلغاء» ويحفظ السبب في `approval_events.note` | UI + API |
| T-02 | audit على `draft` ممنوع أو محذّر، وعلى `calculated` مسموح، ولا recalculate بعد audit | API |
| T-03 | ملاحظة الرفض تظهر في timeline لكل من expenses/payroll | API |
| T-04 | خصم على شهر مغلق → 409؛ قيمة > subtotal → 400 (لا قص صامت) | API |
| T-05 | مصفوفة 5 طوابير × 4 أدوار: الزر الظاهر = نتيجة الـ API | UI + API |
| T-06 | summary يعيد overdue/oldest على مستوى الطابور | API + UI |
| T-07 | صفحة 20 صفًا ≤ 5 استعلامات | Backend performance |
| T-08 | تدقيق مزدوج → واحد ناجح والثاني 409 وحدث واحد | Concurrency |
| T-09 | UPDATE/DELETE على approval_events مرفوض على Postgres | DB |
| T-10 | تحديد صفحة 1 ثم صفحة 2: العدّاد = المنفَّذ | UI |
| T-11 | saved view بـ `q: 123` لا يكسر الصفحة؛ بحث `%` لا يعيد الكل | UI + API |

### 17.2 Regression suite

- **Backend:** `test_approvals_summary.py`، `test_approval_sla.py`، `test_discount_approvals.py`، `test_expense_edit_approval.py`، `test_payroll_management.py`، `test_expenses_integrity.py`، `test_daily_summary.py`، `test_authorization_audit.py`.
- **Frontend:** `approvalsPage.test.tsx`، `tsc`، `eslint`، واختبارات i18n/التصميم إن وُجدت.

### 17.3 Rollback

1. الواجهة خلف feature flag (`approvals_decision_v2`) بحيث يمكن الرجوع إلى المسار القديم دون نشر backend.
2. حقل `note` اختياري في الـ backend → توافق كامل مع الواجهة القديمة.
3. لا migration هدامة؛ أي trigger لـ append-only يُضاف بـ migration مع `downgrade()` يحذفه.
4. مراقبة: معدل 4xx/5xx لمسارات القرار، عدد toast الأخطاء، وعدد الأحداث المكررة أسبوعيًا.
5. الرجوع مستقل: FE فقط أو BE فقط حسب موقع الانحدار.

---

## 18. Approval Required

لم يبدأ أي تنفيذ. القرارات المطلوبة من المستخدم:

1. **دلالات رفض الرواتب:** (أ) إبقاء `/cancel` مع تسمية «إلغاء» وتحذير وسبب إلزامي، (ب) إزالة الرفض من المركز وتحويله لصفحة الرواتب، (ج) إبقاء الحالي؟
2. **اعتماد الرواتب:** هل يُدقّق `draft` غير المحسوب؟ أم يُعرض `calculated` فقط؟
3. **صلاحيات المحاسب:** هل يعتمد الخصومات؟ هل يدقق/يلغي الرواتب؟
4. **صلاحية اعتماد المصروفات:** هل تبقى للمالك/الأدمن فقط أم تُوسّع للمدير؟
5. **سبب الرفض:** إلزامي لكل الطوابير وحفظه في السجل؟
6. **سياسة الخصم:** منع عند قفل الشهر، ورفض عند تجاوز subtotal بدل القص؟
7. **مستوى إعادة التصميم والاتجاه:** Level 2 كما أوصي؟ وA كأساس أم B؟
8. **ميزات لاحقة الآن أم لاحقًا:** delegation/SLA المتدرج/append-only enforcement؟

---

### ملحق: أهم 3 مخاطر

1. **APPR-01** — «رفض» الرواتب يلغي الكشف نهائيًا بلا تسمية صريحة وبلا سبب محفوظ.
2. **APPR-02** — «اعتماد» الرواتب يدقق كشوفًا غير محسوبة ويقفلها ضد إعادة الحساب.
3. **APPR-04** — اعتماد الخصم يعدّل فواتير في أشهر مغلقة ويقص المبلغ المطلوب بصمت.

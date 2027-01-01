# IMPLEMENTATION BATCH 1 — Approvals truthfulness (APPR-01, APPR-03)

**التاريخ:** 2026-12-16
**الاعتماد:** المستخدم اعتمد بدء التنفيذ وفق توصية خارطة الطريق («ابدا تنفيذا مع توصيتك»).
**النطاق:** دفعة صغيرة محددة — لا تغيير في العقود العامة ولا في قاعدة البيانات.

---

## 1) لماذا هذه الدفعة

- **APPR-01:** في صفحة `/approvals`، زر «رفض» على طابور الرواتب ينفّذ `POST /payroll/{id}/cancel` — إلغاءً نهائيًا لا مسار لاسترجاعه — دون تسمية صريحة أو تحذير.
- **APPR-03:** الواجهة تطلب سبب الرفض إجباريًا وترسله كـ `manager_note`، لكن endpoints الرواتب (audit/cancel) والمصروفات (approve/reject) لم تكن تقبل body أصلًا، فيُهمَل السبب بصمت في الخادم.

**السبب الجذري:** عنصر واجهة عام واحد (`DecisionDialog`) يخدم خمسة طوابير ذات دلالات مختلفة، وتحويل القرار إلى endpoint يتم بجدول ثابت يسمّي إلغاء الرواتب «رفضًا»؛ ومن جهة الخادم غياب معامل Body اختياري في أربعة endpoints.

## 2) التغييرات (10 ملفات)

### Backend
| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/payroll.py` | `PayrollDecisionNote` (manager_note، حد 2000). `audit_payroll` و`cancel_payroll` يقبلان الـ body اختياريًا ويحفظان الملاحظة في `approval_events.note` وفي `audit_log` description. |
| `backend/app/api/v1/endpoints/expenses/ledger.py` | `ExpenseDecisionNote`. `approve_expense` و`reject_expense` يقبلان الملاحظة ويحفظانها في الـ event وفي snapshot التدقيق. |

### Frontend
| الملف | التغيير |
|---|---|
| `frontend/src/features/approvals/components/DecisionDialog.tsx` | لطابور الرواتب مع قرار «رفض»: العنوان/الوصف/زر التأكيد/تسمية السبب تصبح «إلغاء كشف الراتب» مع تحذير أنه نهائي، بدل «رفض الطلب؟». |
| `frontend/src/features/approvals/components/QueueTable.tsx` | زر الصف يُسمّى «إلغاء الكشف» لصفوف الرواتب. |
| `frontend/src/features/approvals/components/DetailDrawer.tsx` | نفس التسمية في زر الدرج. |
| `frontend/src/pages/owner/ApprovalsPage.tsx` | زر الإجراء الجماعي يُسمّى «إلغاء الكشوف المحددة» عندما التاب النشط هو الرواتب. |
| `frontend/src/i18n/locales/{ar,en}/owner.json` | 11 مفتاحًا جديدًا لكل لغة (تسميات الإلغاء والتحذير والسبب). |

**لم يتغير:** الـ endpoint نفسه (`/payroll/{id}/cancel`) — التغيير يجعل الواجهة صادقة بشأنه، ويحفظ السبب. إعادة توجيه «الرفض» إلى مسار مختلف تحتاج endpoint رفض حقيقيًا للرواتب (قرار تصميم APPR-01 التالي).

## 3) الاختبارات المنفذة

| الفحص | الأمر | النتيجة |
|---|---|---|
| Backend — الملفان المتأثران | `pytest tests/test_payroll_flow.py tests/test_expenses_integrity.py` | **25 passed** |
| Backend — انحدار الموافقات | `pytest tests/test_payroll_flow.py tests/test_payroll_management.py tests/test_expenses_integrity.py` | **37 passed** |
| Frontend — الأنواع | `npm run typecheck` | ناجح |
| Frontend — Lint | `eslint` على الملفات الأربعة | ناجح |
| Frontend — الاختبارات | `vitest run src/test/i18n.test.ts src/test/approvalsPage.test.tsx` | **15 passed** |

الاختبارات الجديدة تثبت أن `manager_note` يصل فعليًا إلى `approval_events.note` للإلغاء (رواتب) والرفض (مصروفات) — لو أُسقط السبب مجددًا ستفشل.

## 4) التراجع (Rollback)

```powershell
git checkout -- backend/app/api/v1/endpoints/payroll.py `
  backend/app/api/v1/endpoints/expenses/ledger.py `
  backend/tests/test_payroll_flow.py backend/tests/test_expenses_integrity.py `
  frontend/src/features/approvals/components/DecisionDialog.tsx `
  frontend/src/features/approvals/components/QueueTable.tsx `
  frontend/src/features/approvals/components/DetailDrawer.tsx `
  frontend/src/pages/owner/ApprovalsPage.tsx `
  frontend/src/i18n/locales/ar/owner.json frontend/src/i18n/locales/en/owner.json
```

لا تغييرات schema ولا بيانات → لا حاجة لتراجع قاعدة بيانات.

## 5) المتبقي في APPR-01

منع إلغاء كشف `audited` إلا بصلاحية صريحة/تأكيد مزدوج، وإضافة endpoint «رفض» حقيقي للرواتب إن كان العمل يحتاجه — قرار المستخدم.

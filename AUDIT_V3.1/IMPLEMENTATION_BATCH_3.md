# IMPLEMENTATION BATCH 3 — Financial-review dead end (REC-01, REC-02)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل يلا») وفق توصية تقرير `/reception-board`.
**النطاق:** فكّ انتقال `completed → ready_for_payment` وصدق وعد الـ Undo. لا تغيير في الأدوار ولا في بقية مصفوفة الانتقالات.

---

## 1) السبب الجذري

- جدول الانتقالات المشترك يعامل `completed` كحالة منتهية: من عائلة `done` لا يخرج إلا داخلها. لكن عمود «المراجعة المالية» في لوحة الاستقبال يعرض زر الانتقال إلى «صندوق الدفع»، وسجل الحالات يوثّق الدورة: `in_progress → completed → ready_for_payment → done`. أي أن `completed` هنا = «انتهت الخدمة وبانتظار الدفع»، لا «مدفوع ومغلق».
- الـ Undo بعد أي إجراء يُظهر toast «تم — تراجع»، ثم يرسل الحالة السابقة؛ بعد إكمال موعد يصبح `completed → in_progress` مرفوضًا، فيفشل الوعد.

## 2) التغييرات (6 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/services/appointments/status.py` | من `completed` يُسمح أيضًا بـ `ready_for_payment` (وعائلة ready). `paid/done` تبقى مغلقة. |
| `backend/app/api/v1/endpoints/appointments.py` | نفس القاعدة في الجدول المكرر داخليًا (مع تعليق «Keep in sync»). |
| `frontend/src/features/reception/constants.ts` | `CLOSING_STATUSES`: الحالات التي يُغلق بها الموعد (finished/released) — بوابة إظهار الـ Undo فقط، ليست صلاحية. |
| `frontend/src/features/reception/index.ts` | تصدير الثابت من الـ barrel. |
| `frontend/src/pages/cashier/ReceptionBoard.tsx` | لا يُعرض Undo بعد إجراء إغلاق؛ toast نجاح عادي بدلًا من وعد لا يمكن الوفاء به. |
| `backend/tests/test_appointment_transition_permissions.py` | اختبار جديد: completed → ready_for_payment = 200، والرجوع للمراجعة = 200، وإعادة فتح الخدمة (→ in_progress) = 409. |

**لم يتغير:** صلاحية الإجراء (أي دور ينفذه)، ولا مسار الوردية/الكاشير، ولا دلالات `paid/done`.
**الحد المعروف:** لا يزال الموظف يرى أزرارًا أخرى قد يحظرها الخادم حسب دوره (REC-04) — تلك دفعة منفصلة تحتاج مصفوفة صلاحيات معتمدة.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest tests/test_appointment_transition_permissions.py tests/test_appointment_versioning.py tests/test_appointment_list_contract.py tests/test_frontdesk_wave_fixes.py` | **38 passed** |
| `vitest run src/test/receptionBoard.test.ts src/test/receptionBoardColumn.test.tsx` | **13 passed** |
| `npm run typecheck` | ناجح |

اختبار الانحدار يثبت أن الانتقال المطلوب يعمل وأن «إعادة الفتح الحقيقية» ما زالت ممنوعة (409).

## 4) التراجع

```powershell
git checkout -- backend/app/services/appointments/status.py `
  backend/app/api/v1/endpoints/appointments.py `
  backend/tests/test_appointment_transition_permissions.py `
  frontend/src/features/reception/constants.ts `
  frontend/src/features/reception/index.ts `
  frontend/src/pages/cashier/ReceptionBoard.tsx
```

لا تغييرات schema ولا بيانات.

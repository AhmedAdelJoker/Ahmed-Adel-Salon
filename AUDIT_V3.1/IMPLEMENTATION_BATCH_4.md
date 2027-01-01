# IMPLEMENTATION BATCH 4 — Optimistic locking & payroll audit integrity (REC-03, APPR-02)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل») بعد الدفعة الثالثة.
**النطاق:** دفعتان صغيرتان: تمرير `version` من لوحة الاستقبال، وقصر التدقيق على كشوف `calculated`.

---

## أ) REC-03 — Optimistic locking غير مستخدم

### السبب الجذري
الخادم يدعم قفلًا تفاؤليًا اختياريًا (`_ensure_appointment_version`)، لكن الواجهة لم تكن ترسل `version` أبدًا، فيعود الحارس فورًا ويصبح آخر كتابة يمحو تعديل الآخر بصمت.

### التغييرات (3 ملفات)
| الملف | التغيير |
|---|---|
| `frontend/src/hooks/useAppointments.ts` | `useUpdateAppointmentStatus` و`useAssignBarber` يقبلان `version?` ويرسلانه في الـ body. |
| `frontend/src/features/reception/types.ts` | `ReceptionAppointment.version?: number` (الخادم يرجعه فعلًا عبر `AppointmentRead`). |
| `frontend/src/pages/cashier/ReceptionBoard.tsx` | كل تغيير حالة/إسناد يرسل نسخة الصف المعروضة؛ وعند `APPOINTMENT_VERSION_CONFLICT` يُعرض نص الخادم ويُعاد تحميل اللوحة؛ رسائل الخطأ عبر `getApiErrorMessage` (تتعامل مع detail كائنًا). |

**الأثر:** موظفان يعدّلان نفس الموعد → الثاني يحصل على 409 واضح بدل محو صامت.

---

## ب) APPR-02 — اعتماد كشوف `draft` غير محسوبة

### السبب الجذري
مركز الموافقات كان يعرض كشوف `draft` فقط (لا `calculated`)، و`audit` لا يشترط حالة معينة، بينما `calculate` يرفض إعادة حساب أي كشف خرج من `draft/cancelled` → تدقيق مسودة غير محسوبة يقفلها نهائيًا بأرقام لم تُحسب، والكشوف المحسوبة الحقيقية لا تظهر أصلًا.

### التغييرات (4 ملفات)
| الملف | التغيير |
|---|---|
| `backend/app/services/approval_tasks.py` | طابور الرواتب في الـ UNION يعرض `calculated` (المعلّق فعلًا للتدقيق) بدل `draft`. |
| `backend/app/api/v1/endpoints/payroll.py` | `audit` يرفض أي حالة غير `calculated` بـ 409 ورسالة عربية واضحة (رسالة الدفعة نفسها). |
| `frontend/src/features/payroll/components/PayrollTable.tsx` | زر التدقيق معطّل إلا لحالة `calculated` — الواجهة لا تعرض ما سيرفضه الخادم. |
| `backend/tests/test_approvals_summary.py` | بيانات الاختبار: كشف `calculated` يظهر، وكشف `draft` لا يُعدّ ضمن المعلّق. |
| `backend/tests/test_payroll_management.py` | اختبار: تدقيق `draft` = 409 ولا تتغير حالته. |

---

## الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest tests/test_approvals_summary.py tests/test_payroll_management.py tests/test_payroll_flow.py tests/test_expenses_integrity.py` | **44 passed** |
| `pytest tests/test_appointment_transition_permissions.py tests/test_appointment_versioning.py tests/test_appointment_list_contract.py tests/test_frontdesk_wave_fixes.py` (من الدفعة الثالثة، أُعيد قبل تعديل REC-03) | **38 passed** |
| `vitest run src/test/receptionBoard.test.ts src/test/receptionBoardColumn.test.tsx` | **13 passed** |
| `vitest run src/test/payrollComponents.test.tsx` | **5 passed** |
| `npm run typecheck` | ناجح |

## التراجع

```powershell
git checkout -- frontend/src/hooks/useAppointments.ts `
  frontend/src/features/reception/types.ts `
  frontend/src/pages/cashier/ReceptionBoard.tsx `
  backend/app/services/approval_tasks.py `
  backend/app/api/v1/endpoints/payroll.py `
  backend/tests/test_approvals_summary.py `
  backend/tests/test_payroll_management.py `
  frontend/src/features/payroll/components/PayrollTable.tsx
```

لا تغييرات schema ولا بيانات. ملاحظة: `ReceptionBoard.tsx` يحمل أيضًا تغييرات الدفعة الثالثة (REC-01/02) — التراجع عنه يعيدها كلها.

# IMPLEMENTATION BATCH 5 — UI follows the server's rules (REC-04)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** إخفاء/تعطيل الإجراءات التي سيرفضها الخادم في لوحة الاستقبال. **لا تغيير** في مصفوفة الأدوار نفسها ولا في الـ API.

---

## 1) السبب الجذري

اللوحة تعرض لكل دور نفس الأزرار:
- BARBER مسموح له بالصفحة لكن `assign-barber` و`fast-walkin` يتطلبان `require_cashier_manager_owner` → 403.
- إلغاء موعد «قيد الخدمة/صندوق الدفع» يتطلب مديرًا → 403 للكاشير/الحلاق.
- إلغاء موعد في عائلة `done` مرفوض بجدول الانتقالات → 409.
- قائمة «نقل إلى» تعرض أعمدة لا يسمح بها الجدول (خصوصًا من عمود المراجعة قبل إصلاح الدفعة الثالثة).

## 2) التغييرات (9 ملفات)

| الملف | التغيير |
|---|---|
| `frontend/src/features/reception/utils/actionGuard.ts` **(جديد)** | مرآة موثقة لقواعد الخادم: `canAssignBarber`، `canFastWalkIn`، `canCancelAppointment`، `canMoveTo` + تطبيع الحالات القديمة. تعليق صريح: الخادم يظل المرجع، هذه بوابة عرض فقط. |
| `frontend/src/test/receptionActionGuard.test.ts` **(جديد)** | 5 اختبارات تغطي: تطبيع الحالات، أدوار الاستقبال، منع الإلغاء، فك انتقال المراجعة، ومصفوفة إعادة التفعيل/الإجهاض. |
| `AppointmentCard.tsx` | إخفاء «إعادة الإسناد» و«إلغاء» و«نقل إلى» (وكل هدف فردي) حسب الدور والحالة. |
| `ReceptionDetailsDrawer.tsx` | نفس القواعد على إجراء المرحلة وزرّي الإسناد والإلغاء. |
| `ReceptionHeader.tsx` | «تسجيل عميل سريع» يظهر لأدوار الاستقبال فقط. |
| `ReceptionBoard.tsx` | السحب والإفلات يمر بنفس الحرس ويعرض سبب المنع (`board.move_blocked`) بدل 403/409 بعد الفعل. |
| `frontend/src/i18n/locales/{ar,en}/reception.json` | مفتاح `board.move_blocked`. |
| `frontend/src/test/receptionBoardColumn.test.tsx` | Mock لـ `AuthContext` (المكوّن أصبح يقرأ الدور). |

**ملاحظة معمارية:** هذا تكرار مضبوط لقاعدة الخادم (مع تعليق مرجعي واختبارات). الحل الجذري هو أن يعيد الخادم `allowed_actions` لكل صف — مقترح لاحقًا في REC-04 (ج) وليس هذه الدفعة.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest run receptionActionGuard + receptionBoard + receptionBoardColumn` | **18 passed** |
| `npm run typecheck` | ناجح |
| `eslint` على الملفات التسعة | ناجح |

## 4) التراجع

```powershell
git checkout -- frontend/src/features/reception/components/AppointmentCard.tsx `
  frontend/src/features/reception/components/ReceptionDetailsDrawer.tsx `
  frontend/src/features/reception/components/ReceptionHeader.tsx `
  frontend/src/pages/cashier/ReceptionBoard.tsx `
  frontend/src/i18n/locales/ar/reception.json `
  frontend/src/i18n/locales/en/reception.json `
  frontend/src/test/receptionBoardColumn.test.tsx
Remove-Item frontend/src/features/reception/utils/actionGuard.ts
Remove-Item frontend/src/test/receptionActionGuard.test.ts
```

لا تغييرات schema ولا بيانات.

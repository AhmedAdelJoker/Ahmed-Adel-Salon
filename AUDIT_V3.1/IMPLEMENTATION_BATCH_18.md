# IMPLEMENTATION BATCH 18 — Walk-in realtime events on the board (REC-07)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل يلا»).
**النطاق:** مستمع Socket في لوحة الاستقبال.

---

## 1) السبب الجذري

`useReceptionBoardData` كان يبطل الاستعلام فقط عند أحداث `appointment_*`. تذاكر الطابور تُنشر باسم `walkin_updated` (walk_in_queue.py:45-59)، فكانت تبقى قديمة حتى الـ polling التالي (60 ثانية) رغم وصول الحدث.

## 2) التغييرات (ملفان)

| الملف | التغيير |
|---|---|
| `frontend/src/features/reception/hooks/useReceptionBoardData.ts` | الإبطال يشمل البادئتين `appointment_` و`walkin_` (نفس الاستعلام المتداخل يحمل المواعيد والطابور). |
| `frontend/src/test/receptionBoardRealtime.test.tsx` **(جديد)** | اختباران: حدث `walkin_updated` يُبطل اللوحة؛ `appointment_*` يُبطل، والحدث غير المتعلق لا يُبطل. |

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest receptionBoardRealtime.test.tsx` | **2 passed** |
| `eslint` على الملفين | ناجح |

**ملاحظة على typecheck:** `npm run typecheck` يفشل حاليًا في `frontend/src/features/barber-profile/components/ProfileTab.tsx:172` — تعديل غير محفوظ خارج نطاق هذه الدفعة (ترحيل i18n لصفحة الحلاق) يمرر `null` إلى `Input.value`. لم ألمس الملف؛ يحتاج إصلاحًا من صاحبه أو إذنًا صريحًا.

## 4) التراجع

```powershell
git checkout -- frontend/src/features/reception/hooks/useReceptionBoardData.ts
Remove-Item frontend/src/test/receptionBoardRealtime.test.tsx
```

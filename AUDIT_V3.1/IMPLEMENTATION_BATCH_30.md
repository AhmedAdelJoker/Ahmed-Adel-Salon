# IMPLEMENTATION BATCH 30 — Status surface contrast (WCAG AA)

**التاريخ:** 2026-12-19
**الاعتماد:** استمرار التنفيذ بطلب المستخدم.
**النطاق:** مكوّنات مشتركة: `Badge` و`Dialog` (الزرّ إغلاق).

---

## 1) السبب الجذري

- شارات الحالة كانت تجمع `bg-*-soft` مع لون الأكسنت المتوسط (`text-warning` / `text-info`…) بدل `text-*-content` المصمّم أصلًا فوق هذه الخلفيات. القياس السابق: warning **3.07:1**، info **3.84:1** (أقل من AA 4.5:1 للنص الصغير 9–10px).
- زر إغلاق الحوار كان `text-slate-400` على خلفية فاتحة → **2.56:1**.

## 2) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `frontend/src/components/ui/badge.tsx` | variants: danger/success/warning/info تستخدم `text-*-content` مع `bg-*-soft` (الزوج المقصود في tokens.css وbase.css). |
| `frontend/src/components/ui/dialog.tsx` | زر الإغلاق: `text-content-secondary` + `hover:text-content` + `hover:bg-sunken` + focus ring من `accent` بدل ألوان slate/indigo الثابتة. |
| `frontend/src/test/statusSurfaceContrast.test.tsx` **(جديد)** | حارس عقد: كل variant يقترن بـ content token، وزر إغلاق الحوار لا يستخدم `text-slate-400`. **5 اختبارات ناجحة**. |

**لم يُغيَّر:** أي منطق أو تخطيط؛ ألوان فقط، والوضع الداكن يستفيد تلقائيًا لأن التوكنز لها قيمتان لكل ثيم.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `vitest statusSurfaceContrast.test.tsx` | **5 passed** |

## 4) التراجع

```powershell
git checkout -- frontend/src/components/ui/badge.tsx `
  frontend/src/components/ui/dialog.tsx
Remove-Item frontend/src/test/statusSurfaceContrast.test.tsx
```

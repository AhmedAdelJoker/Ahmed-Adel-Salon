# IMPLEMENTATION BATCH 31 — Runtime axe findings fixed (4 surfaces)

**التاريخ:** 2026-12-19
**الاعتماد:** استمرار التنفيذ بطلب المستخدم بعد جولة التحقق الحي.
**النطاق:** واجهة فقط — الاستقبال، العملاء، الفواتير، الموافقات.

---

## 1) المصدر

تشغيل axe حي (Playwright + @axe-core/playwright على سيرفر التطوير) كشف:

| الصفحة | المخالفة |
|---|---|
| `/reception-board` | button-name (critical) — Select بلا اسم |
| `/customers` | color-contrast ×3، nested-interactive ×4 |
| `/invoices` | button-name ×2، nested-interactive ×3 |
| `/approvals` | aria-valid-attr-value — تبويب `aria-controls` يشير لعنصر غير موجود |

## 2) الإصلاحات (4 وكلاء، كل واحد بملفات ميزته)

| الصفحة | الإصلاح |
|---|---|
| الاستقبال | `aria-label` لفلتر الخبير في شريط الأدوات ومنتقي الخبير في حوار العميل السريع + مفاتيح ar/en. |
| العملاء | سطر الإنفاق → `text-success-content` (5.49:1 بدل 3.77:1)؛ إزالة `role=button` من بطاقة العميل مع زر فتح حقيقي بنمط stretched-link ورفع الأزرار الداخلية. |
| الفواتير | `aria-label` لأزرار Select الأربعة + نافذة التعديل؛ إزالة `role=button` عن صف الدفتر مع زر فتح صريح لرقم الفاتورة (Enter/Space + F2). |
| الموافقات | إزالة `Tabs` غير المكتملة واستبدالها بمجموعة تصفية `role=group` + `aria-pressed` مع تنقّل أسهم/Home/End يدعم RTL. |

## 3) التحقق الحي (سيرفر التطوير يعمل)

```
/approvals: 0 violations
/reception-board: 0 violations
/customers: 0 violations
/invoices: 0 violations
```

اختبار انحدار دائم جديد: `frontend/src/test/a11y/e2e/extra-pages-a11y.spec.ts` يفشل لو رجعت أي مخالفة (شغّال `2 passed` بعد التحويل لنمط التأكيد).

## 4) اختبارات الوحدة

| الوكيل | النتيجة |
|---|---|
| الاستقبال | 27 اختبار Vitest ناجح |
| العملاء | 5/5 لاختبار axe الجديد على `CustomerCards` |
| الفواتير | 23 اختبارًا ناجحًا (3 ملفات) |
| الموافقات | 10/10 لصفحة الموافقات |

## 5) تقارير الوكلاء
`AGENT_REPORTS/{reception-a11y-fixes, customers-a11y-fixes, invoices-a11y-fixes, approvals-tabs-a11y}.md`

## 6) التراجع
كل وكيل دوّن تراجعه في تقريره؛ الإصلاحات واجهة فقط بلا schema أو بيانات.

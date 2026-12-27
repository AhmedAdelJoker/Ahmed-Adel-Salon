# DESIGN SYSTEM PROPOSAL — عرضي

> READ-ONLY. **مقترح** — لا تنفيذ بدون موافقة.

---

## 1) الوضع الحالي

- ✅ نظام تصميم قائم: **Tailwind + shadcn/Radix** + tokens مخصصة (`bg-raised`, `text-content`, `border-line`, `accent-600`, `warning-bg`, ...).
- ✅ مكونات مشتركة: `PageHeader`, `PremiumCard`, `PageShell`, `EmptyState`, `ConfirmDialog`, `Badge`, `Pagination`, `StatCard`, `InlineNotice`, `ErrorBoundary`.
- ✅ **RTL** متسق (logical properties).
- ✅ **فاتح/داكن** (زر تبديل).
- ✅ `features/inventory/design-tokens.ts` (وحدة/فئات/ألوان) — نمط جيد.

---

## 2) الفجوات المقترحة

### 🟠 tباين الألوان (IA-01)
- `warning-bg` + نص فاتح لا يحقق 4.5:1.
- **المقترح:** ضبط `--warning-content` / `--warning-bg` ليلتحق WCAG AA، أو استخدام badge بحدود واضحة.

### 🟠 i18n غير مكتمل
- **المقترح:** توحيد كل النصوص في `owner.json` (ar/en) + اختبار parity في CI يمسك النقص.

### 🟡 نمط الجلب غير موحد
- **المقترح:** توحيد React Query + `queryKey` مركزية (مثل `queryKeys` في `useApi.ts`) + `staleTime` موحدة.

### 🟡 بطاقات إحصائية متكررة (CA-04)
- **المقترح:** نمط «إجمالي ثابت + نتائج بحث نصية» بدل بطاقتين متطابقتين.

---

## 3) اقتراح Design Tokens (تحسينات)

```css
/* تحسين التباين (IA-01) */
--warning-bg: ...;        /* أفتح قليلاً */
--warning-content: ...;   /* أغمق لتحقيق 4.5:1 */

/* اتساق البطاقات */
--stat-card-total: ...;   /* لـ «إجمالي» الثابت */
--stat-card-filtered: ...; /* لـ «نتائج البحث» */
```

---

## 4) اقتراح مكونات مشتركة

| المكون | الوصف |
|--------|-------|
| `StatSummaryCard` | بطاقة إحصاء مع «ثابت/مفلتر» واضح |
| `AsyncDataBoundary` | غلاف React Query موحد (loading/error/empty) |
| `I18nGuard` | dev-only يحذّر من المفاتيح الناقصة |
| `RoleGate` | مكوّن يوحّد إظهار/إخفاء الأزرار حسب الدور (يتوافق مع API) |

---

## 5) اقتراح اختبار parity i18n

```ts
// src/test/i18n-parity.test.ts (موجود جزئياً: src/test/i18n.test.ts)
// يمسك أي مفتاح مستخدم في الكود لكنه ناقص في ar أو en.
```

---

## 6) First / Before-After

| الجانب | Before | After |
|-------|--------|-------|
| تباين warning | serious violation | AA |
| i18n | مفاتيح خام | كامل + parity test |
| الجلب | مختلط | RQ موحد |
| البطاقات | مكررة | واضحة |

---

## 7) الأولوية

1. **IA-01** (تباين) + **X-I18N** (مفاتيح) — الأعلى قيمة.
2. توحيد React Query.
3. مكونات مشتركة (اختياري).

---

## 8) الحكم

> نظام التصميم **قائم ومتسق**؛ التحسينات مركزية في **التباين + i18n + اتساق الجلب** — دون إعادة بناء.

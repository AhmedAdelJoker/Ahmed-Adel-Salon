# تقرير تنفيذ: أقسام 360° في حوار تفاصيل العميل (CUST-31)

> **النطاق:** `frontend/src/features/customers/**` وحوار تفاصيل العميل ومفاتيح ar/en في `customers.json`.
> **المرجع:** `AUDIT_V3.1/PAGE_AUDITS/customers.md` §15 — CUST-31 (Low · توصية).
> **التاريخ:** 2026-12-21 · **المنفّذ:** SubQ Savant 1.4 (OpenCode)
> **القواعد المتبعة:** لا migrations، لا git، لا تثبيت حزم، لا dev servers، لا Playwright. لا تغيير في الباك إند. لم يُلمس `pages/cashier/Customers.tsx`.

---

## 1. الحصيلة

| المعرّف | البند | الشدة | الحالة |
|---|---|---|---|
| CUST-31 | واجهة غير موصولة: أقسام التفاصيل، تصدير CSV، والاختصارات | Low (توصية) | **fixed** — الجزء المتبقي (أقسام 360°) نُفّذ؛ CSV والاختصارات كانا منفذين سابقًا |

الحوار الآن يعرض بيانات حيّة عند فتحه، بدل أن يقبل `customer` و`loading={false}` فقط.

---

## 2. ما نُفّذ

### 2.1 أقسام العرض 360°

مكوّن جديد `CustomerDetails360.tsx` يُركّب داخل منطقة التمرير في `CustomerDetailsDialog`:

| القسم | المصدر | المحتوى |
|---|---|---|
| بيانات الحساب | `customer` (CustomerRead من القائمة) | رقم العميل، البريد الإلكتروني، العنوان، «عضو منذ» |
| رصيد الولاء والفئة | `customer` | شارة الفئة الحالية (بما فيها الفئات المخصصة) + رصيد النقاط |
| آخر المواعيد | `useCustomerAppointments` (React Query) | أحدث 5 مواعيد مرتبة تنازليًا: التاريخ/الوقت، الحالة، الخبير |
| آخر الفواتير والمدفوعات | `useCustomerInvoices` (React Query) | إجمالي المدفوع (يستثني الفواتير الملغاة `is_voided`) + أحدث 5 فواتير: الرقم، التاريخ، المبلغ، الحالة |
| الملاحظات | `customer.notes` | نص الملاحظات أو حالة فراغ واضحة |

### 2.2 الجلب والتحديث

- استخدام الـ hooks الموجودة في `frontend/src/hooks/useCustomer.ts` عبر TanStack Query — بلا أي endpoint أو عمود جديد.
- `CustomerDetails360` لا يُركّب إلا حين يكون الحوار مفتوحًا لعميل **نشط**:
  - عند إغلاق الحوار لا تُشغَّل أي استعلامات (وهذا مثبَّت باختبار لا يستخدم `QueryClientProvider` أصلًا).
  - في وضع الأرشيف لا تُجلب بيانات، لأن السجل المؤرشف للقراءة فقط، ويبقى عرض بيانات الاتصال/الملاحظات الثابت كما كان.
- التخزين المؤقت ومدة الصلاحية (`staleTime`) موروثان من الـ hooks المشتركة.

### 2.3 حالات التحميل/الفراغ/الخطأ

لكل قسم مُجلَب:

- **تحميل:** Skeleton داخل `role="status"` مع نص وصفي لقارئ الشاشة.
- **فراغ:** رسالة صريحة («لا توجد مواعيد لهذا العميل» / «لا توجد فواتير لهذا العميل»).
- **خطأ:** «غير متاح» داخل `role="alert"` + زر «إعادة المحاولة» باسم وصولي يتضمن اسم القسم — **لا تُعرض أصفار أو إجماليات مُختلقة**، والقسم الفاشل لا يُسقط بقية الأقسام.

### 2.4 RTL والوصولية

- خصائص منطقية فقط: `text-start`، `justify-between`، دون `ml-*`/`mr-*` جديدة، والجداول/القوائم تعمل في الاتجاهين.
- `dir="ltr"` فقط للقيم اللاتينية/الرقمية (البريد، رقم العميل، رقم الفاتورة، المبالغ عبر `Money`).
- كل قسم `<section aria-labelledby>` مرتبط بعنوان `<h3 id>`، وأيقونات زخرفية `aria-hidden="true"`.
- ترقيم الصفحات/الأسماء بالعربية والإنجليزية عبر i18n ولا نصوص مكتوبة مباشرة.

### 2.5 الصيانة

- حوار الأرشيف فقط يحتفظ ببطاقة الاتصال الخام (بريد/عنوان/ملاحظات) لتفادي التكرار مع أقسام 360 في الوضع النشط.
- كتلتا «تاريخ تغييرات الولاء» و«الخصومات المطبقة» القديمتان بقيتا على واجهتهما القائمة عبر props (لا يستدعيهما أحد حاليًا). لم تُوصلا بسجل النشاط لأن الـ hook المشترك `useCustomerActivityLogs` يحوّل 403 إلى قائمة فارغة، ما كان سيعرض «لا توجد تغييرات» كاذبة بدل «غير متاح».

---

## 3. الملفات

| الملف | التغيير |
|---|---|
| `frontend/src/features/customers/components/CustomerDetails360.tsx` | **جديد** — أقسام 360° مع حالاتها |
| `frontend/src/features/customers/components/CustomerDetailsDialog.tsx` | تركيب الأقسام للعميل النشط + قصر بطاقة الاتصال على الأرشيف |
| `frontend/src/i18n/locales/ar/customers.json` | 22 مفتاحًا جديدًا تحت `details360` |
| `frontend/src/i18n/locales/en/customers.json` | نفس المفاتيح (توازٍ تام 349↔349) |
| `frontend/src/test/customerDetailsDialog.test.tsx` | **جديد** — 6 اختبارات |

**بدون تغيير:** `pages/cashier/Customers.tsx` (لا يحتاج prop جديدًا: الحوار يجلب بياناته بنفسه)، `pages/owner/CustomerArchive.tsx`، الـ backend، والـ hooks المشتركة.

---

## 4. الاختبارات والتحقق

### 4.1 اختبارات جديدة — `customerDetailsDialog.test.tsx` (6/6 ناجحة)

1. عرض بيانات الحساب والولاء والملاحظات من سجل العميل.
2. جلب وعرض آخر المواعيد والفواتير: الأحدث أولًا، وإجمالي المدفوع يستثني الفاتورة الملغاة (250 لا 350).
3. فشل قسم واحد → «غير متاح» فيه فقط، وقسم الفواتير يعمل.
4. حالات الفراغ للمواعيد والفواتير.
5. وضع الأرشيف لا يجلب أي بيانات (`api.get` لم يُستدعَ).
6. الحوار المغلق لا يجلب ولا يحتاج `QueryClientProvider`.

### 4.2 الانحدار (ناجح)

```
npx vitest run src/test/customersPage.test.tsx src/test/customersLowMedium.test.tsx
  src/test/customerArchive.test.tsx src/test/i18n.test.ts
  src/test/mergeCustomersDialog.test.tsx src/features/customers/__tests__/CustomerCards.a11y.test.tsx
→ 6 ملفات، 39 اختبارًا ناجحًا
```

يشمل `i18n.test.ts` توازي المفاتيح بين ar/en، وعدم وجود قيم فارغة، وتوافق placeholders.

### 4.3 TypeScript

```
cd frontend && npx tsc --noEmit
```

الأمر يعيد الخروج بـ 1 بسبب أخطاء **قائمة مسبقًا** في ملفات POS (`features/pos/**` و`pages/cashier/POS/**`) لم تمسّها هذه الحزمة. تصفية المخرجات على ملفات العملاء/الحوار:

```
npx tsc --noEmit 2>&1 | Select-String "customers|CustomerDetails"
→ (لا نتائج)
```

أي لا أخطاء نوع في الملفات المتغيرة.

### 4.4 ESLint (نظيف)

```
npx eslint src/features/customers/components/CustomerDetails360.tsx
  src/features/customers/components/CustomerDetailsDialog.tsx
  src/test/customerDetailsDialog.test.tsx
→ 0 أخطاء، 0 تحذيرات
```

---

## 5. التراجع (Rollback)

1. حذف `CustomerDetails360.tsx` وإزالة استيراده/سطر تركيبه من `CustomerDetailsDialog.tsx` → يعود الحوار لسلوكه السابق (props فقط) دون أي أثر جانبي.
2. حذف المفتاح `details360` من `ar/en customers.json` (اختياري: المفاتيح غير المستخدمة لا تكسر شيئًا).
3. حذف `customerDetailsDialog.test.tsx`.
4. لا migrations ولا تعديلات بيانات — لا حاجة لأي تراجع على الخادم أو قاعدة البيانات.
5. إعادة بطاقة الاتصال للوضع النشط: إزالة شرط `archived &&` من كتلة البريد/العنوان/الملاحظات إن رغب المالك في العودة للتكرار القديم.

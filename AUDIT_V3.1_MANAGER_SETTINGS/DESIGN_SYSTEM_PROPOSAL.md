# DESIGN_SYSTEM_PROPOSAL

> **الهدف:** نظام تصميم منتج ERP موحّد لـ Salon Management Pro، يُبنى على ما هو موجود فعلًا (`PRODUCTION_DESIGN_SYSTEM.md`, `frontend/src/styles/tokens.css`, `frontend/src/components/ui`, `frontend/src/components/shared`) بدل إنشاء نظام ثانٍ.
> **الحالة:** اقتراح فقط. لا تعديل على الكود.

---

## 1. المبدأ الحاكم

**تطوير لا استبدال.** المشروع يملك بالفعل ثلاث طبقات tokens (primitive → semantic → component) في `frontend/src/styles/`, مع مكوّنات UI (Radix/shadcn) ومكوّنات مشتركة أعلى منها. أي نظام جديد يجب أن:

1. يستهلك نفس الـ CSS variables الدلالية (`--surface-canvas`, `--content-primary`, `--line-default`, `--status-*`, `--radius-*`, `--font-sans`).
2. لا يضيف مكتبة مكوّنات موازية.
3. يضيف طبقة توثيق واختبارات، لا طبقة ألوان ثانية.

---

## 2. هيكل الـ Tokens المقترح (يتوافق مع الموجود)

| الطبقة | أمثلة موجودة | إضافة مقترحة |
|---|---|---|
| Primitive | `--indigo-500`, `--zinc-900`, `--radius-lg` | لا إضافة إلا عند الحاجة المثبتة |
| Semantic Surface | `--surface-canvas/sunken/raised/overlay/glass/inset` | `--surface-attention` للبطاقات التحذيرية |
| Semantic Content | `--content-primary/secondary/tertiary/disabled/inverse/accent` | `--content-danger/success/warning` موحدة |
| Semantic Line | `--line-default/subtle/strong` | `--line-focus` |
| Status | `--status-success/warning/danger/info` + `-bg` + `-content` | ضمان أزواج on-status لكل ثيم |
| Density | متغيرات Tailwind للكثافة | `--density-row-h` (40/48/56) |
| Motion | transitions في المكوّنات | `--duration-fast/base/slow`, `--ease-out` |
| Elevation | `shadow-soft`, `shadow-elev1` | تسمية دلالية `--elevation-raised/overlay` |

**قاعدة:** لا hex جديد داخل المكوّنات. أي قيمة جديدة تُعرَّف أولًا في `tokens.css` ثم تُستهلك.

---

## 3. مكوّنات المنتج المطلوبة (وما يقابلها اليوم)

| مكوّن مقترح | موجود اليوم | الفجوة |
|---|---|---|
| `PageHeader` | `components/shared/PremiumUI.tsx` | توحيد API (title/subtitle/badge/actions) |
| `KpiStrip` | `DashboardKit.tsx:80` | label/aria، hint، trend موثّق |
| `DataTable` | `components/ui/table.tsx` + `TableCard` | لا يوجد مكوّن جدول موحّد: فرز/اختيار صف/كثافة/empty state/فرز خادمي |
| `FilterBar` | متفرق في الصفحات | توحيد chips + بحث + إعادة ضبط |
| `FormField` | `features/settings/components/SettingsField.tsx` | موحّد جيدًا داخل settings فقط → ترقيته لـ shared |
| `ErrorSummary` | `features/settings/components/ErrorSummary.tsx` | ترقية لـ shared مع focus management |
| `SaveBar` | `features/settings/components/SaveBar.tsx` | عام وليس خاصًا بالإعدادات |
| `EmptyState` | `components/shared/EmptyState.tsx` | جيد؛ إضافة variants (table/inline/card) موثّقة |
| `StatusBadge` | `components/ui/badge.tsx` + variants | ربط دلالي (success/warning/danger/info/neutral) |
| `ConfirmDialog` | `components/shared/ConfirmDialog.tsx` | جيد |
| `Drawer/Sheet` | مكوّنات متفرقة | توحيد للتفاصيل على الجوال |
| `Skeleton` | `SkeletonCard` في PremiumUI | إضافة صفوف جدول ونماذج |
| `Toast` | react-hot-toast | توثيق سياسة: أخطاء الحقول inline لا toast |

---

## 4. أنماط RTL وi18n

- استخدم الخصائص المنطقية (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`, `text-start`) بدل `left/right`، مع eslint rule مخصصة تمنع `text-right` في الكود الجديد إن أمكن.
- اعكس أيقونات الاتجاه فقط (chevrons, arrows)، ولا تعكس أيقونات عالمية (بحث، طباعة، عملة).
- كل النصوص — بما فيها أخطاء التحقق وaria-labels وحالات 2FA — في ملفات الترجمة.
- الأرقام والتواريخ عبر `Intl` مع locale صريح، و`tabular-nums` للمال والكميات.
- اختبر RTL وLTR في نفس الاختبارات البصرية (Playwright visual موجود).

---

## 5. نقاط التوقف Responsive

| النطاق | التعريف | قواعد إلزامية |
|---|---|---|
| compact | < 768px | جدول: أعمدة أساسية + drawer للتفاصيل؛ هدف لمس ≥44px؛ تبويبات أفقية قابلة للتمرير |
| medium | 768–1023 | عمودان عند الحاجة؛ شريط حفظ لاصق |
| wide | ≥ 1024 | rail جانبي؛ كثافة عالية؛ جداول كاملة |
| ultra | ≥ 1440 | حد أقصى لعرض المحتوى المقروء بدل تمدد مفرط |

---

## 6. Accessibilité (WCAG 2.2 AA كهدف قبول)

- تباين ≥ 4.5:1 للنص العادي و3:1 للمكونات البصرية/الحدود.
- لا يعتمد المعنى على اللون وحده: أضف أيقونة/نصًا.
- focus visible دائمًا؛ لا `outline: none` بلا بديل.
- ARIA tabs/dialog/menu وفق APG؛ حالة `aria-orientation` تطابق العرض.
- live regions للنجاح/الخطأ (`role="status"` / `alert`).
- حارس النماذج: أخطاء مرتبطة بـ `aria-describedby` و`aria-invalid`.
- target size: 24px حد أدنى إلزامي، 44px مفضل.

---

## 7. استراتيجية التبني التدريجي (تمنع الازدواج والكسر)

1. **Inventory & freeze (أسبوع 0):** جرد كل مكوّن مشترك ومستهلكيه؛ تجميد إضافة مكوّنات جديدة مكررة.
2. **Promote, don't rewrite:** ترقية `SettingsField`, `SaveBar`, `ErrorSummary` من `features/settings` إلى `components/shared` مع إعادة تصدير متوافقة.
3. **One page at a time:** تطبيق على صفحة واحدة في كل PR، مع بقاء القديم يعمل عبر الرابط/الغلاف.
4. **Visual regression baseline:** استخدام Playwright visual الموجود قبل كل نقل.
5. **Deprecation:** تعليقات `@deprecated` + تحذير في DEV + إزالة بعد دورتين.
6. **دون حزم جديدة:** لا مكتبة UI ثانية؛ إن احتجت سلوكًا استخدم Radix الموجود.

---

## 8. ما لا نوصي به الآن

- إعادة بناء كاملة لطبقة المكوّنات (خطر مرتفع مقابل مكسب غير مثبت).
- تغيير الخط أو الألوان الأساسية بلا دليل قابلية قراءة.
- إضافة Storybook الآن بلا ميزانية صيانة (يمكن لاحقًا؛ المكوّنات الحالية بلا stories).

---

## 9. معايير قبول نظام التصميم

- [ ] كل صفحة جديدة تستخدم المكوّنات المشتركة فقط.
- [ ] لا hex داخل مكوّنات الميزات (`grep` في CI).
- [ ] كل مكوّن مشترك له اختبار a11y واحد على الأقل عبر axe.
- [ ] RTL/LTR وlight/dark matrix أخضر للصفحات المتأثرة.
- [ ] لا مكوّن مكرر جديد (مراجعة في PR).

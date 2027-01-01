# DESIGN SYSTEM PROPOSAL — Salon Pro ERP

**التاريخ:** 2026-12-20
**النطاق:** الواجهة الداخلية (ERP) في `frontend/`، مع ملاحظات حدود على الموقع العام وElectron.
**الطبيعة:** READ-ONLY — قراءة وتحليل فقط. لم يُعدَّل أي ملف CSS أو TSX أو إعداد.
**المرجع النظري:** `DESIGN.md` و`PRODUCTION_DESIGN_SYSTEM.md` (سياسة)، والمرجع الفعلي للقيم هو `frontend/src/styles/tokens.css` — وهذا التقرير يقارن الاثنين بالكود لا ينسخ نصوصهما.

---

## 1) الملخص التنفيذي

المشروع يملك **طبقة توكنات ناضجة فعلًا** (464 تصريحًا في `tokens.css` موزعة على ramps ودلالات وعمق وكثافة وحركة وجسر قديم)، وحراسة آلية نادرة (اختبار توكنات + اختبار RTL)، ونظامين للسمة (فاتح/داكن) وخمسة ألوان تمييز وثلاث كثافات ودرجات حركة وتباين. هذه ليست مسودة على ورق: القيم مربوطة بـ Tailwind عبر `@theme` و`@config`، وتُستهلك في كل الصفحات.

لكن **طبقة المكوّنات لا تستهلك الطبقة الدلالية باستمرار**، والنتيجة أن:

1. اللون الدلالي «الفعلي» للفعل الأساسي في الواجهة هو `accent` (1360 سطر استخدام) لا `action-primary` (8 مراجع فقط، أكثرها في رسوم وتصدير). أي تغيير في دلالة الفعل لن يلمس معظم الشاشات.
2. زر `Button` الأساسي مبني على أسماء v1 (`bg-primary`)، و**اختبار الحراسة يثبّت هذا النص حرفيًا** (`design-tokens.test.ts:119-124`) — أي أن ترقية الزر تتطلب تعديل الاختبار نفسه في نفس التغيير.
3. حالات التباين في الوضع الداكن تفشل WCAG AA: زر أساسي أسود على indigo = **3.65:1**، زر خطر أبيض على rose-400 = **2.69:1**، نص ثالثي = **3.83:1**.
4. التوكنات لا تُغطي طبقة المكوّنات إطلاقًا: لا `--button-*` ولا `--field-*` ولا `--dialog-*`؛ الاستثناء الوحيد `--sidebar-*` وهو جسر قديم (`tokens.css:703-706`).
5. البدائيات نفسها تكسر قواعد التوكنات: `z-[9999]` في Select، و`z-50` في Dialog، وألوان `slate/gray/white` حرفية، و`text-right` بدل `text-start`.

**الحكم:** الأساس أقوى من البناء. المطلوب ليس نظام تصميم جديدًا، بل **هيكلة الطبقات الثلاث بشكل صريح وفرضها**: (بدائي ← دلالي ← مكوّن) مع إغلاق فجوات التباين والتسمية والـ RTL، ثم تقليص الجسر القديم بقياس.

---

## 2) المصادر والمنهجية

**قرأت:** `DESIGN.md` كاملًا، `PRODUCTION_DESIGN_SYSTEM.md` كاملًا، `frontend/src/styles/{tokens,index,base}.css` كاملة، `frontend/tailwind.config.js` كاملًا، `frontend/src/components/ui/{button,badge,dialog,input,select,label,textarea,index}.tsx|ts`، `frontend/src/components/shared/{StatusBadge,Money}.tsx`، `frontend/src/context/AppearanceContext.tsx`، `frontend/src/i18n/index.ts`، `frontend/src/App.tsx`، `frontend/src/app/router.tsx` (كاملًا)، `frontend/package.json`، `frontend/vite.config.ts`، `frontend/src/test/{design-tokens,rtl-logical-spacing}.test.ts`، ونتائج بحث على كل شجرة `frontend/src`.

**لم أفعل:** لم أشغّل المتصفح ولا Playwright ولا axe، لم ألتقط صورًا، ولم أجرِ قياس ألوان حيًّا على الشاشة. **نسب التباين أدناه محسوبة رياضيًا من قيم التوكنات المعرّفة** بمعادلة WCAG النسبية للإضاءة (أداة حساب داخلية، لا أداة خارجية)، وهي دقيقة بالنسبة لقيم التوكنات المعلنة لكنها لا تحسب الشفافية (alpha) المركّبة إلا حيث صرّحت بذلك.

**العدد المقاس:** 464 تصريح توكن في `tokens.css`، منها ~99 قيم ramp و~60 اسمًا في جسر v1 (السطور 629-718). 152 سطرًا يحتوي hex في TS/TSX ضمن 17 ملفًا (معظمها في سياق الطباعة/PDF المصرّح به). 284 سطرًا يستخدم أدوات v1 في 141 ملفًا.

---

## 3) الوضع الحالي: كيف يعمل النظام فعلًا

### 3.1 خمس طبقات CSS + جسران

| الطبقة | الموقع | ماذا تفعل |
|---|---|---|
| 1. Ramps بدائية | `tokens.css:30-144` | 9 عائلات لون (indigo, zinc, emerald, amber, rose, sky, gold, violet, teal) بمقياس 50–950 |
| 2. Accent themes | `tokens.css:146-225` | 5 هويات قابلة للتبديل عبر `[data-accent]`، تحوّل `--accent-*` |
| 3. Semantic | `tokens.css:227-402` | سطح/محتوى/خط/حالة/فعل/تركيز/رسوم، لكل من light وdark |
| 4. Depth/Shape/Motion/Z/Density | `tokens.css:404-617` | 5 درجات ارتفاع، 8 أنصاف قطر، 9 طبقات z، 3 كثافات، حركة، تباين عالٍ |
| 5. Legacy bridge | `tokens.css:619-718` | يعيد تعريف ~60 اسمًا قديمًا (`--primary`, `--bg-main`, `--text-content` …) فوق الدلالات |
| Bridge A: Tailwind theme | `index.css:29-137` | يحوّل التوكنات إلى `--color-*` و`--shadow-*` و`--ease-*` |
| Bridge B: Tailwind v3 config | `tailwind.config.js:20-306` | يسمي الفئات (`canvas`, `content-secondary`, `success.bg` …) ويحتوي ثلاث أجيال أسماء |

المستهلك النهائي في الكود يرى **ثلاث أجيال في آن واحد**: `text-content` (v2)، `text-main` (v1 عبر الجسر)، و`var(--color-content-secondary)` (مخرج `@theme`) — وكلها موجودة فعليًا في TSX (قياس: 281 استخدام `var()` في 54 ملفًا، أعلاها `--chart-3` و`--chart-7` و`--accent`).

### 3.2 جدول التوكنات الدلالية الحالية (الطبقة الثالثة)

| المجموعة | التوكنات (light: `tokens.css:231-318` / dark: `324-402`) | ملاحظات |
|---|---|---|
| الأسطح (11) | `--surface-canvas/sunken/raised/overlay/glass/glass-strong/inset/hover/active/selected`، `--scrim` | سلم واضح ومتسق |
| المحتوى (7) | `--content-primary/secondary/tertiary/disabled/inverse/accent/on-accent` | `tertiary` في الداكن يفشل التباين |
| الخطوط (4) | `--line-subtle/default/strong/accent` | سليم |
| الحالات (20) | لكل من success/warning/danger/info/neutral: `base`, `-bg`, `-line`, `-content` | أفضل مجموعة: 4-tuple كاملة |
| الأفعال (11) | `--action-primary[-hover/-active/-content]`، `--action-secondary[-hover/-content]`، `--action-ghost-hover`، `--action-danger[-hover/-content]` | موجودة دلاليًا، لكنها غير موصولة بـ Tailwind |
| التركيز (4) | `--focus-ring`, `--focus-ring-offset`, `--focus-ring-width`, `--focus-ring-offset-width` | تُستهلك في `base.css:103-122` |
| الرسوم (10) | `--chart-1..8`, `--chart-grid`, `--chart-axis` | 8 سلاسل مميزة |
| العمق (5+2) | `--elevation-0..4`، `--highlight-inner[-dark]` | 5-step موثّق |
| الشكل (8) | `--radius-xs..3xl`, `--radius-pill` | **غير رتيب**: `lg`=14px أكبر من `xl`=12px (`tokens.css:451-458`) |
| التخطيط | `--shell-gap/pad`, `--content-max`, `--sidebar-w[-collapsed]`, `--header-h` | سليم |
| الحركة | 3 easings + 3 durations | مع احترام reduced motion |
| الطبقات z | 9 أسماء من base إلى toast | **لا تُستخدم في البدائيات** (Dialog z-50، Select z-[9999]) |
| الكثافة | 6 متغيرات × 3 أوضاع | سليم |
| التباين العالي | تجاوزات السطور والمحتوى | سليم ومفصول عن السمة |

### 3.3 الحالة الفعلية لاستهلاك التوكنات

| المؤشر | القيمة | الدليل/الطريقة |
|---|---|---|
| فئات `accent-*` | 1360 سطرًا | grep على `frontend/src` |
| فئات `primary-*` (v1) | 47 سطرًا | grep |
| فئات الحالات (success/warning/danger/info) | 1589 سطرًا | grep |
| مراجع `--action-primary` | 8 فقط | `grep action-primary` |
| أدوات ألوان خام (slate/gray/red/…) | 132 سطرًا في 32 ملفًا | regex على أدوات Tailwind |
| hex في TS/TSX | 152 سطرًا في 17 ملفًا | regex |
| أدوات v1 (`text-main`, `bg-card`, `text-primary` …) | 284 سطرًا في 141 ملفًا | regex |
| نصوص عربية خارج i18n | 1489 سطرًا في 162 ملفًا | regex نطاق عربي |

**الاستنتاج:** النظام يُستهلك أساسًا عبر `accent` و`status`، لا عبر `action`. وهذا يعني أن طبقة «الفعل» الدلالية موجودة لكنها **زينة معمارية** حتى الآن.

---

## 4) الفجوات المرصودة (DS-01 … DS-20)

| ID | الخطورة | الفجوة | الدليل |
|---|---|---|---|
| DS-01 | High | لا طبقة توكنات مكوّنات | لا `--button-*`/`--field-*`/`--dialog-*` في `styles/`؛ الاستثناء `--sidebar-*` (`tokens.css:703-706`) |
| DS-02 | High | البدائيات تستخدم أسماء v1 لا الدلالات | `button.tsx:13` (`bg-primary text-primary-foreground`) |
| DS-03 | High | اختبار الحراسة يثبّت الاسم القديم | `design-tokens.test.ts:119-124` |
| DS-04 | High | توكنات الفعل/التركيز غير موصولة بـ Tailwind | `tailwind.config.js:82-220` لا تحتوي `action` أو `focus` |
| DS-05 | High | تباين داكن فاشل في زر أساسي/خطر ونص ثالثي | جدول §8 (3.65 / 2.69 / 3.83) |
| DS-06 | High | لون النص على accent ثابت بينما accent خمسة ألوان | `tokens.css:294,380` — الأبيض في الفاتح يفشل مع 3 من 5 accents، والأسود الحالي في الداكن يفشل مع indigo (ولو استُخدم الأبيض لفشل مع 4) |
| DS-07 | Medium | z-index خارج النظام | `select.tsx:55` (`z-[9999]`)، `dialog.tsx:19,44,48` (`z-50`)، `router.tsx:318,331` (`z-100/101`) |
| DS-08 | Medium | ألوان خام داخل المكوّنات المشتركة | `dialog.tsx:48,98,113`؛ `select.tsx:38,88,142,161`؛ `button.tsx:17-18,33` |
| DS-09 | Medium | مقياس الأنصاف غير رتيب | `tokens.css:451-458` (lg=14 > xl=12) مع تأكيد `DESIGN.md:189-202` |
| DS-10 | Medium | أحجام نصوص أصغر من الحد المعتمد | `badge.tsx:7,21-22` (10/9px) يخالف قرار ≥12px (`PRODUCTION_DESIGN_SYSTEM.md:355`) |
| DS-11 | Medium | حقول الإدخال بأشكال وارتفاعات مختلفة | `input.tsx:12` (h-12/rounded-xl) ≠ `select.tsx:25` (h-12/rounded-2xl) ≠ `textarea.tsx:11` (min-h-80/rounded-xl) |
| DS-12 | Medium | انزلاق RTL فعلي رغم الحراسة | `dialog.tsx:71` (`text-right`)، `select.tsx:111` (`right-3`)، `router.tsx:331` (`right-0`) |
| DS-13 | Medium | جسر v1 يضاعف كل مفهوم باسمين | `tokens.css:629-718` + 284 استخدامًا في 141 ملفًا |
| DS-14 | Medium | مقياس النصوص والمسافات والبريكات بوينتس خارج طبقة التوكنات | المقاييس النصية في `tailwind.config.js:51-70`، المسافات في `:225-234`، الشاشات في `:24-32` |
| DS-15 | Medium | لا توكنات حالات موحدة (hover/active/disabled/loading/invalid) للمكوّنات | لا شيء في `styles/` |
| DS-16 | Medium | لا توثيق/كتالوج للمكوّنات | `components/ui/index.ts` يصدّر 73 سطرًا فقط من البدائيات؛ لا Storybook |
| DS-17 | Low | الخطوط معرّفة في مكانين | `index.css:35-37` + `tailwind.config.js:42-46` + `tokens.css:469` (mono فقط) |
| DS-18 | Low | الرسوم دون سياسة تمييز غير لوني موثقة | `tokens.css:308-318` أسماء السلاسل موجودة، لكن لا قاعدة إلزامية للأنماط/التسميات |
| DS-19 | Low | السمة الداكنة لها مفتاحان (`[data-theme]` + `.dark`) | `PreferencesContext.tsx:229-236` — مقصود لـ Tailwind `darkMode: 'class'` (`tailwind.config.js:16`) لكنه يبقى سطح خطأ مزدوجًا |
| DS-20 | Low | استثناءات الطباعة غير مفاهيمية | `design-tokens.test.ts:81-103` 21 مسارًا مستثنى صراحة، و`index.css:144-195` يعالج الطباعة

---

## 5) قواعد الاستخدام المقترحة (Normative Rules)

**R1 — ثلاث طبقات صارمة.** كود الميزات يستهلك الدلالي أو المكوّن فقط؛ الـ ramps محجوزة للطبقة الدلالية. `tailwind.config.js` لا يعرّف لونًا إلا `var(--token)`.

**R2 — تسمية موحدة.** `--{category}-{role}-{state}`:
- `category`: `surface | content | line | action | status | focus | field | menu | dialog | badge | button | table | chart`
- `role`: وظيفة دلالية (`primary`, `danger`, `success`, `muted`, `selected`)
- `state`: `hover | active | disabled | focus | invalid | loading`

**R3 — لا لون خام في المكوّنات.** لا `slate-*`, `gray-*`, `emerald-*` خارج `tokens.css`. الاستثناء الوحيد سياق الطباعة/PDF المعزول عن DOM، ويجب أن يُعرَّف له «Print palette» رسمي بدل استثناءات ملفات متفرقة.

**R4 — خصائص منطقية فقط.** `ms/me/ps/pe/start/end/text-start/text-end/border-s/e`. الجدول الحالي للاستثناءات المقبولة محصور في `left-1/2` (التمركز مع translate) والرسوم.

**R5 — كل حالة لونية رباعية.** `base` + `bg` + `line` + `content` (كما هي الحالات اليوم)، وأي حالة جديدة لا تُضاف إلا بأربعها.

**R6 — كل زوج فاتح/داكن يُعلَن معًا** في نفس الالتزام، مع اختبار تباين لكل accent × theme.

**R7 — اللون ليس الإشارة الوحيدة.** الحالة تحمل نصًا أو أيقونة أو نمطًا، والأزرار الخطر لها تسمية صريحة.

**R8 — المال له مكوّن واحد.** `Money` مع `dir="ltr"` و`tabular-nums` (`Money.tsx:10-35`)، ويُمنع تنسيق العملة المحلي في الصفحات.

**R9 — الإهمال معلن.** كل اسم قديم يُعلَّم `@deprecated` مع دفعة الإزالة، ويقاس عدد مراجعه قبل الحذف.

**R10 — التباين بوابة.** 4.5:1 للنص العادي، 3:1 للنص الكبير وغير النصي (حدود/تركيز)، ولا استثناء لـ`content-tertiary` لأنه نص معلوماتي لا معطّل.

---

## 6) أمثلة عبر المكوّنات

### 6.1 Button — `frontend/src/components/ui/button.tsx`

**الوضع الحالي:** 12 variant (primary, secondary, outline, ghost, danger, dangerSoft, success, successSoft, warning, warningSoft, premium, gold) × 5 sizes (`:11-43`). `primary` على v1 (`:13`)، و`outline/ghost` على `bg-white/5` حرفي (`:17-18`)، و`gold` على `shadow-[0_0_15px_rgba(212,175,55,0.1)]` (`:33`)، والتركيز `ring-accent/30` بدل `--focus-ring` (`:8`)، والارتفاع من الكثافة (`:38-42`).

**المشكلات:** انفجار Variants (12) بلا مصفوفة حالات موثقة؛ ثلاث طرق لتوليد الألوان (دلالي/v1/خام)؛ لا حالة `invalid`. نقطة إيجابية: `aria-busy` ومنع التكرار موجودان عبر `loading` (`:75,87-88`).

**العقد المقترح:**

| الحالة | primary | danger | ghost |
|---|---|---|---|
| default | `--button-primary-bg` | `--button-danger-bg` | transparent |
| hover | `--button-primary-hover` | `--button-danger-hover` | `--button-ghost-hover` |
| active | `--button-primary-active` | `--button-danger-active` | `--surface-active` |
| focus | `outline: var(--focus-ring-width) solid var(--focus-ring)` مع offset | نفسه | نفسه |
| disabled | `opacity: .5` + `pointer-events:none` | نفسه | نفسه |
| loading | spinner + `aria-busy` + منع إعادة الإرسال | نفسه | نفسه |

```tsx
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-[var(--button-radius)] " +
    "font-bold transition-colors focus-visible:outline-none " +
    "focus-visible:ring-[length:var(--focus-ring-width)] focus-visible:ring-[color:var(--focus-ring)] " +
    "disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-[var(--button-primary-bg)] text-[var(--button-primary-fg)] hover:bg-[var(--button-primary-hover)]",
        danger: "bg-[var(--button-danger-bg)] text-[var(--button-danger-fg)] hover:bg-[var(--button-danger-hover)]",
        ghost: "text-content hover:bg-[var(--button-ghost-hover)]",
      },
    },
  },
);
```

**الترحيل:** تُنقل الـ variants العشرة الأخرى تدريجيًا إلى `tone` + `emphasis` (status + soft/solid)، ويُحدَّث `design-tokens.test.ts:119-124` في نفس الدفعة.

### 6.2 Badge — `frontend/src/components/ui/badge.tsx`

**الحالي:** 8 variants × 3 sizes (`:6-31`)، النص 10px افتراضيًا و9px في sm (`:7,21-22`)، و`StatusBadge` يبني عليه (`StatusBadge.tsx:11-44`).

**المقترح:** خمس درجات دلالية فقط (`neutral|success|warning|danger|info`) + `accent` اختيارية، وثلاثة أحجام لا تقل عن 12px، مع فتحة أيقونة إلزامية للتمييز غير اللوني:

```tsx
const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 " +
    "text-xs font-bold leading-none whitespace-nowrap",
  {
    variants: {
      tone: {
        neutral: "bg-[var(--badge-neutral-bg)] text-[var(--badge-neutral-fg)] border-[var(--badge-neutral-line)]",
        success: "bg-[var(--badge-success-bg)] text-[var(--badge-success-fg)] border-[var(--badge-success-line)]",
        danger:  "bg-[var(--badge-danger-bg)]  text-[var(--badge-danger-fg)]  border-[var(--badge-danger-line)]",
      },
    },
  },
);
```

`StatusBadge` يبقى الواجهة العامة للأعمال، ويُعطى خريطة `StatusTone → Badge tone` واحدة.

### 6.3 Dialog — `frontend/src/components/ui/dialog.tsx`

**الحالي:** Overlay `z-50` و`bg-black/45` (`:19`)، المحتوى `z-50` مع `bg-white/96 text-slate-900 … dark:bg-slate-950/96 dark:text-slate-50` (`:44-50`)، زر الإغلاق `left-4` فيزيائي (`:55`)، الرأس `text-right` (`:71`)، العنوان `text-gray-900 dark:text-gray-50` (`:98`)، الوصف `text-gray-500 dark:text-gray-400` (`:113`).

**المقترح:** كل ما سبق عبر توكنات:
```
--dialog-surface, --dialog-overlay, --dialog-border, --dialog-title-fg,
--dialog-description-fg, --dialog-shadow, --dialog-radius, --dialog-z
```
مع `inset-inline-end` لزر الإغلاق، و`text-start` في الرأس، والاحتفاظ بمزايا Radix (focus trap/restore) التي تأتي مجانًا.

### 6.4 Input — `frontend/src/components/ui/input.tsx`

**الحالي:** سطر واحد (`:12`): `h-12 rounded-xl border-line/40 bg-bg-main/50 text-[14px]` و`focus-visible:ring-4 ring-accent/5`. لا label/error/description API ولا `aria-invalid` ولا ربط `aria-describedby`.

**العقد المقترح:** عائلة `Field` موحدة (Input/Select/Textarea/Label) على:
```
--field-height: var(--density-control-h);
--field-radius: var(--radius-md);
--field-bg: var(--surface-raised);
--field-border: var(--line-default);
--field-border-focus: var(--focus-ring);
--field-ring: color-mix(in srgb, var(--focus-ring) 24%, transparent);
--field-fg: var(--content-primary);
--field-placeholder: var(--content-tertiary);
--field-invalid-border / --field-invalid-ring;
```
مع props: `label`, `hint`, `error`, `required`, وربط `id`/`aria-describedby`/`aria-invalid` تلقائيًا. هذا يغلق DS-11 وDS-15 معًا.

### 6.5 Select — `frontend/src/components/ui/select.tsx`

**الحالي:** `premium-control-surface` (فئة legacy في `legacy.css:362-363`) + `rounded-2xl` (`:25`)، أيقونات `text-gray-500 dark:text-gray-300` (`:38,142,161`)، محتوى `z-[9999]` (`:55`)، تسمية 10px (`:88`)، مؤشر العنصر `right-3` (`:111`).

**المقترح:** نفس عقد `Field` في المشغّل، و`--menu-*` للمحتوى (`surface`, `border`, `shadow`, `z: var(--z-popover)`, `item-hover-bg`, `item-hover-fg`, `check-fg`)، ومؤشر `end-3` (inset-inline-end)، وتسمية 12px. إزالة `premium-control-surface` من البدائي ونقلها إلى صفحاتها القديمة.

---

## 7) RTL

### الحالة
- الاتجاه يُضبط على `<html>` عبر i18n (`frontend/src/i18n/index.ts:164-180`)، والـ bootstrap في `index.html` يكتبه قبل أول رسم.
- الحراسة موجودة: `rtl-logical-spacing.test.ts` يحظر `ml/mr/pl/pr/border-l/r` ويقبل `ms/me/ps/pe/border-s/e` (`:32-43`)، مع خط أساس 145 مسموحًا (`:97,132-145`).
- المال معزول باتجاه LTR (`Money.tsx:28-34`؛ `base.css:204-217`).

### الانزلاقات الفعلية
| الموضع | المشكلة |
|---|---|
| `dialog.tsx:55` | زر الإغلاق `left-4/sm:left-5` بدل `end-4` |
| `dialog.tsx:71` | `text-right` بدل `text-start` |
| `select.tsx:111` | `absolute right-3` لمؤشر الاختيار |
| `router.tsx:331` | درج الجوال `right-0` — في LTR يجب أن يكون `end`/`start` حسب تصميم القائمة |
| `router.tsx:318` | `z-100` و`:331` `z-101` قيم زد يدوية في نفس ملف التصميم |

### القواعد المقترحة
1. أي padding/margin/border/inset/نص محاذاة: منطقي فقط.
2. الأيقونات الاتجاهية فقط تُقلب (سهم الرجوع، Chevron في التنقل)؛ أيقونات البحث/الطباعة/العملة لا تُقلب. `base.css:196-202` يوفر `flip-inline` لهذا.
3. الأرقام والمعرّفات والأسماء المختلطة: `dir="ltr"` أو `<bdi>` أو `.numeric`/`.ltr-isolate` (`base.css:204-217`).
4. Radix portals: يجب تمرير `dir` الصحيح إلى المحتوى المنقول إذا كان داخل شجرة معاكسة الاتجاه.
5. بوابة قبول: خط الأساس في `rtl-logical-spacing.test.ts` لا يزيد، وينخفض كل دفعة.

---

## 8) التباين والوصولية

### القياسات (WCAG 2.x، محسوبة من قيم التوكنات)

| الزوج | النسبة | الحكم |
|---|---|---|
| نص الزر الأساسي الفاتح: أبيض على `accent-600` | **6.29:1** | ✓ AA |
| نص الزر الأساسي الداكن: أسود على `accent-500` | **3.65:1** | ✗ AA |
| نص الزر الأساسي الداكن: أبيض على `accent-500` (بديل) | 5.76:1 | ✓ |
| نص Danger الفاتح: أبيض على `rose-600` | **4.70:1** | ✓ (حدي) |
| نص Danger الداكن: أبيض على `rose-400` | **2.69:1** | ✗ AA |
| `content-tertiary` الفاتح على sunken | 7.04:1 | ✓ |
| `content-tertiary` الداكن (`zinc-500`) على raised | **3.83:1** | ✗ AA |
| Badge default: accent-500 على accent-soft 12% | 4.84:1 | ✓ |
| Badge warning: amber-800 على amber-50 | 6.84:1 | ✓ |
| Badge success: emerald-700 على emerald-50 | 5.21:1 | ✓ |
| Badge danger: rose-700 على rose-50 | 5.72:1 | ✓ |
| Badge info: sky-800 على sky-50 | 7.09:1 | ✓ |

### المشكلة الجذرية: الـ accent متغيّر والنص الثابت لا

`--action-primary` مشتق من الـ accent، لكن `--action-primary-content` قيمة ثابتة: أبيض في الفاتح (`tokens.css:294`) وأسود في الداكن (`tokens.css:380`). النتائج لكل accent:

| Accent | accent-600 (فاتح) + أبيض | accent-500 (داكن) + أسود |
|---|---|---|
| indigo | 6.29 ✓ | 3.65 ✗ |
| violet | 5.70 ✓ | 4.96 ✓ |
| cyan | **4.10 ✗** | 7.58 ✓ |
| emerald | **3.77 ✗** | 8.28 ✓ |
| gold | **3.45 ✗** | 8.68 ✓ |

أي أن **لون نص واحد لا يصلح لخمسة accents**. المقترح: توكن `--accent-on` محسوب لكل هوية (أبيض/أسود حسب إضاءة الوسط) بدل `--action-primary-content` الثابت، أو تقييد accents المسموح بها لأزرار الفعل الأساسي.

### بقية البوابات
- التركيز: `base.css:103-122` ممتاز (visible للكيبورد فقط)؛ يحتاج فقط أن تستهلكه المكوّنات بدل `ring-accent/30`.
- حجم الهدف: `.touch-target` 2.75rem موجود (`base.css:610-613`)، لكن Button `icon` قد يكون أصغر من 44px حسب الكثافة (`button.tsx:42`).
- الحركة: `prefers-reduced-motion` وتسلسل `[data-motion]` مطبّق (`tokens.css:547-570`)، و`AppearanceContext.tsx:190-193` يرجّح رغبة النظام.
- الاختبار: axe موجود في الوحدات وworkflow الوصولية (`accessibility.yml:29-36`)، لكن Playwright a11y/visual غير مشغّلين في CI (ci.yml يشغّل smoke فقط `:236-278`).

---

## 9) المقترح النهائي

### 9.1 معمارية التوكنات v3

```text
L0 Reference     ramps + عدد + مسافات أولية        (tokens/ref.css)
L1 Semantic      surface/content/line/status/action/focus + ثيمات (tokens/semantic.css)
L2 Component     button/field/menu/dialog/badge/table (tokens/components.css)
L3 Pattern       layout/shell/print                       (tokens/patterns.css)
Legacy bridge    يبقى مؤقتًا مع تعليم deprecation          (tokens/legacy.css)
```

**لماذا التقسيم؟** الملف الحالي 735 سطرًا يجمع خمس مسؤوليات، واختبار التوكنات يقرأ كل CSS في المجلد (وهو مصمم لذلك: `design-tokens.test.ts:28-36`)، لذا التقسيم لا يكسر الحراسة.

### 9.2 عقد المكوّنات المقترح (L2)

| المجموعة | التوكنات |
|---|---|
| Button | `--button-radius`, `--button-primary-{bg,fg,hover,active,border}`, `--button-danger-*`, `--button-ghost-hover` |
| Badge | `--badge-{neutral,success,warning,danger,info}-{bg,fg,line}` |
| Field | `--field-{height,radius,bg,border,border-focus,ring,fg,placeholder,invalid-border,invalid-ring,disabled-opacity}` |
| Menu | `--menu-{surface,border,shadow,z,item-hover-bg,item-hover-fg,check-fg}` |
| Dialog | `--dialog-{surface,overlay,border,title-fg,description-fg,shadow,radius,z}` |
| Table | `--table-{header-bg,row-hover,row-selected,border,cell-x,cell-y}` |

كل قيمة افتراضية `var(--semantic-token)`، فلا تُخترع ألوان جديدة في L2.

### 9.3 ما يُحذف أو يُدمج
- `--primary-*` كأسماء أولية تُدمج في `--action-*` ثم تُعلَّم للإزالة.
- `--accent` يبقى للهوية والعرض فقط (رسوم، شرائط، تدرجات)، ولا يُستخدم لونًا نصيًا أو خلفيةً لفعل أساسي؛ الأفعال تأخذ `--action-*`.
- `--radius-xl` يُصحح ليصبح أكبر من `lg` (أو يُعاد تسمية السلم كله `100/200/300...`).
- `premium-control-surface` تخرج من `select.tsx` إلى الصفحات التي ما زالت تصميم قديم.

---

## 10) خطة التبني والترحيل

| الدفعة | النطاق | الملفات | معيار الخروج |
|---|---|---|---|
| **D1 — الأساس** | إصلاح التباين الداكن (3 حالات)، `--accent-on` لكل هوية، تصحيح سلم الأنصاف، فضح `action/focus` في Tailwind، رفع Badge إلى ≥12px | `tokens.css`, `tailwind.config.js`, `badge.tsx`, `design-tokens.test.ts` | كل أزواج §8 تمر AA؛ axe لا جديد؛ لا ارتفاع في خط RTL |
| **D2 — عائلة الحقول** | `Field` موحد + `Input/Select/Textarea/Label` | 4 ملفات + اختبار مكوّن | ارتفاع/شكل/حلقة واحدة؛ `aria-invalid` و`aria-describedby` في الاختبارات |
| **D3 — الأزرار والشارات** | تقليص Variants، tokens L2، حالات موحدة | `button.tsx`, `badge.tsx`, `StatusBadge.tsx` + اختبار | لا فقدان بصري مقصود في اللقطات؛ اختبار الحراسة محدث |
| **D4 — الطبقات العائمة** | Dialog/Sheet/Dropdown/Popover/Tooltip على `--z-*` و`--menu/--dialog` | 5 ملفات ui + `router.tsx` | لا `z-[9999]` ولا `left/right` في هذه الملفات |
| **D5 — تقليص الجسر القديم** | كل دفعة: أعلى 10 ملفات استخدامًا لأسماء v1 → دلالي | 10 ملفات لكل دفعة | قياس عدد مراجع v1 ينخفض (يبدأ من 284 سطرًا/141 ملفًا) |
| **D6 — RTL والطباعة** | إزالة الانزلاقات الأربعة، تخفيض خط الأساس 145، ترميز Print palette | مواضع محددة + `rtl-logical-spacing.test.ts` | الخط الأساس ينخفض ولا يزيد |
| **D7 — الحوكمة** | تفعيل Playwright visual/a11y في CI، كتالوج مكوّنات (Storybook أو صفحة داخل التطبيق)، قواعد lint للتوكنات | `ci.yml`, `playwright.*.config.ts`, docs | تغطية بصرية على 3 مقاسات × فاتح/داكن |

**قواعد الترحيل:** كل دفعة ≤ 5 ملفات إنتاج (متسقة مع منهجية `PRODUCTION_DESIGN_SYSTEM.md:312-332`)، خطة rollback (إعادة الملفات)، ولقطات قبل/بعد للصفحات المتأثرة. لا تُحذف أسماء قديمة قبل قياس صفر مراجع.

**المخاطر:** التغيير يمس 81 صفحة و5 accents وثيمتين؛ أكبر خطر هو «إصلاح بصري يبدو صحيحًا في المكوّن ويكسر صفحة». لذلك: القياس قبل الحذف، واللقطة قبل الدمج، وعدم تغيير أكثر من عائلة مكوّن في دفعة.

---

## 11) حدود هذا المقترح

- لم أُجرِ اختبار تباين على ألوان accent المركبة مع شفافية (`/10`, `/20`) في المكوّنات؛ القيم أعلاه للخلفيات الصلبة.
- لم أفحص كل 81 صفحة بصريًا؛ الفجوات مبنية على البدائيات المشتركة وعينات من الاستخدام العام.
- لم أتحقق من سلوك Radix RTL حيًّا؛ الملاحظات من الكود.
- مقترح المكوّنات (الأسماء والـ props) تصميم واجهات برمجية قابل للنقاش وليس قرارًا نهائيًا.

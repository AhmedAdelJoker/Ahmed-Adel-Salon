# IMPLEMENTATION BATCH 32 — فحص `/owner` الحي + إصلاح مخالفة `button-name`

**التاريخ:** 2026-12-20
**الاعتماد:** طلب المستخدم «`/owner` حي: اعمله بنفسك».
**النطاق:** حسابات E2E للتطوير + اختبار انحدار axe لصفحة `/owner` + إصلاح واجهة واحد + مفاتيح ترجمة.

---

## 1) حساب المالك المؤقت `e2e_owner`

- أُضيف إلى `backend/scripts/seed_e2e_users.py` (نفس نمط `e2e_cashier`/`e2e_accountant`):
  `("e2e_owner", "owner", "E2E Owner", "E2E_OWNER_PASSWORD", "E2eOwner!2026")`.
- زُرع في قاعدة بيانات التطوير فقط (`SalonPro_External/data/salon_pro.db`) — حساب تطوير/CI مؤقت، ممنوع في الإنتاج.
- أول تسجيل دخول يبدأ نافذة سماح إلزامية التحقق بخطوتين (7 أيام) لدور `owner`، فيُمنح جلسة كاملة بدون كود مصادقة.
- `frontend/src/test/a11y/e2e/global-setup.ts`: تسجيل دخول best-effort للمالك وحفظ `test-results-auth/owner.json`؛ إن غاب الحساب يُتخطّى اختبار المالك مع تحذير (نفس نمط `e2e_accountant`).

## 2) اختبار الانحدار الحي

`frontend/src/test/a11y/e2e/owner-dashboard-a11y.spec.ts` — يفتح `/owner` بجلسة المالك ويفحص:

- `axe analyze` بصفر مخالفات.
- عدم التمرير الأفقي (`documentElement.scrollWidth <= viewport + 2`).
- عدم الارتداد عن `/owner` (مثل `/login`).

على ثلاثة مقاسات: **1280×720** (سطح المكتب) و**360×640** و**320×568**.

### النتيجة قبل الإصلاح

| المقاس | الصفحة | scrollWidth | المخالفة |
|---|---|---|---|
| 1280×720 | `/owner` | 1270px ✅ | `button-name` ×1 (critical): `button[aria-controls="radix-…"]` |
| 360×640 | `/owner` | 350px ✅ | نفس المخالفة |
| 320×568 | `/owner` | 310px ✅ | نفس المخالفة |

العنصر المخالف: `SelectTrigger` الخاص بمُبدّل نوع الرسم في `RevenueChart` (نصه «مناطق» بلا اسم وصولي). مُبدّل الفترة في `ReportsDashboard.tsx` كان يحمل `aria-label` بالفعل.

## 3) الإصلاح

| الملف | التغيير |
|---|---|
| `frontend/src/features/reports-dashboard/components/RevenueChart.tsx` | `aria-label={t("revenueChart.chartTypeLabel")}` على `SelectTrigger` |
| `frontend/src/i18n/locales/ar/owner.json` | `revenueChart.chartTypeLabel`: «اختيار نوع الرسم» |
| `frontend/src/i18n/locales/en/owner.json` | `revenueChart.chartTypeLabel`: «Choose chart type» |
| `frontend/src/test/ownerReportsDashboard.test.tsx` | اختبار وحدة: للمُبدّل اسم وصولي `combobox` صحيح (+1 اختبار) |

### النتيجة بعد الإصلاح (التحقق الحي)

| المقاس | المسار | scrollWidth | مخالفات axe |
|---|---|---|---|
| 1280×720 | `/owner` | 1270px (≤1280) | **0** |
| 360×640 | `/owner` | 350px (≤360) | **0** |
| 320×568 | `/owner` | 310px (≤320) | **0** |

`npx playwright test --config=playwright.a11y.config.ts --project=chromium src/test/a11y/e2e/owner-dashboard-a11y.spec.ts --workers=1` → **3 passed**.

## 4) الاختبارات المنفذة

| الأمر | النتيجة |
|---|---|
| `npx vitest run src/test/ownerReportsDashboard.test.tsx` | 24/24 ناجحة |
| `npx vitest run src/test/i18n.test.ts` | 8/8 ناجحة (توازي مفاتيح ar/en) |
| `npx tsc --noEmit` | exit 0 |
| اختبار Playwright الحي أعلاه | 3/3 ناجحة |

## 5) التراجع (Rollback)

- إزالة أسطر المفاتيح `chartTypeLabel` من `ar/en owner.json` وإزالة `aria-label` من `RevenueChart.tsx` (والاختبار المضاف).
- حذف `frontend/src/test/a11y/e2e/owner-dashboard-a11y.spec.ts` وإرجاع تعديل `global-setup.ts` (كتلة المالك + `OWNER_AUTH_STATE`).
- إزالة سطر `e2e_owner` من `backend/scripts/seed_e2e_users.py` وحذف المستخدم من قاعدة التطوير إن لزم:
  `DELETE FROM users WHERE username = 'e2e_owner';` (لا بيانات مرتبطة بهذا الحساب).
- ملف الحالة `frontend/test-results-auth/owner.json` مُولَّد ويُحذف بأمان.

## 6) المتبقي

- JWT في `localStorage` — مؤجل بقرار المستخدم (نطاق مستقل).
- لا بنود حيّة متبقية على الصفحات السبع بعد هذه الدفعة.

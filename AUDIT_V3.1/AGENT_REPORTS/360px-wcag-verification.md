# التحقق من عرض 360px والمقاسات الضيقة — Accessibility Verification

- **التاريخ:** 2026-12-19
- **النطاق:** `/reception-board`، `/customers`، `/invoices` (جلسة cashier)، `/approvals` (جلسة accountant)
- **البيئة:** Chromium (مشروع `chromium` في `playwright.a11y.config.ts`)، مع إعادة ضبط الـ viewport صراحةً إلى **360x640** و**320x568**
- **السيرفر:** سيرفر التطوير كان يعمل مسبقًا على `http://localhost:5173` وأُعيد استخدامه (لم يُشغَّل سيرفر جديد؛ إعداد `webServer` في الـ config يعيد استخدام السيرفر القائم)

## الجلسات (Sessions)

| الصفحات | الجلسة | المصدر |
|---|---|---|
| `/reception-board`, `/customers`, `/invoices` | cashier | `test-results-auth/a11y.json` (storageState الافتراضي للمشروع) |
| `/approvals` | accountant | `test-results-auth/financial.json` (context مستقل) |

## الأمر المُنفَّذ

```
npx playwright test --config=playwright.a11y.config.ts --project=chromium src/test/a11y/e2e/narrow-viewport-a11y.spec.ts
```

النتيجة: **`4 passed (1.4m)`** (4 اختبارات = صفحتان/مجموعتان × المقاسان).

## النتائج لكل صفحة ومقاس

المعيار: `document.documentElement.scrollWidth <= viewport + 2`، و`axe analyze` بلا مخالفات.

| الصفحة | 360x640 scrollWidth | axe 360 | 320x568 scrollWidth | axe 320 |
|---|---|---|---|---|
| `/reception-board` | 350px ✅ | 0 مخالفة ✅ | 310px ✅ | 0 مخالفة ✅ |
| `/customers` | 350px ✅ | 0 مخالفة ✅ | 310px ✅ | 0 مخالفة ✅ |
| `/invoices` | 350px ✅ | 0 مخالفة ✅ | 310px ✅ | 0 مخالفة ✅ |
| `/approvals` | 350px ✅ | 0 مخالفة ✅ | 310px ✅ | 0 مخالفة ✅ |

ملاحظات قياس:
- `window.innerWidth` و`documentElement.clientWidth` طابقا المقاس المطلوب تمامًا (360/320).
- `documentElement.scrollWidth` و`body.scrollWidth` متساويان في كل القياسات، وأقل من عرض الـ viewport (350 عند 360 و310 عند 320) — لا يوجد أي امتداد أفقي خارج الشاشة. الفرق 10px ثابت ومتوقَّع من اتجاه RTL/gutter ولا يمثل overflow.
- لم تُسجَّل أي عناصر متجاوزة (offenders) لأن شرط التمرير الأفقي لم يتحقق في أي صفحة.

## المخالفات

**لا توجد.** صفر مخالفات `axe` وصفر تمرير أفقي على الصفحات الأربع في المقاسين. لذلك لا توجد محددات عناصر أو قياسات مخالِفة لتسجيلها، ولم يُعدَّل أي كود إنتاجي (لم تظهر حاجة لذلك).

## الملفات

- **أُضيف:** `frontend/src/test/a11y/e2e/narrow-viewport-a11y.spec.ts` — اختباران لكل مقاس (صفحات cashier الثلاث، وصفحة approvals بجلسة accountant)، يقيسان `scrollWidth` و`axe` ويطبعان التفاصيل عند الفشل.
- **هذا التقرير:** `AUDIT_V3.1/AGENT_REPORTS/360px-wcag-verification.md`
- لم يُعدَّل أي كود إنتاجي.

## التراجع (Rollback)

- حذف الملف المضاف `frontend/src/test/a11y/e2e/narrow-viewport-a11y.spec.ts` يعيد الوضع كما كان؛ لا تغييرات إنتاجية ولا تغييرات حزم.
- مخرجات التشغيل (`frontend/playwright-report-a11y/`، `frontend/test-results/`) اختيارية وقابلة للحذف.
- كأثر جانبي متوقَّع، أعاد `globalSetup` كتابة حالات الجلسة في `frontend/test-results-auth/{a11y,financial}.json`.

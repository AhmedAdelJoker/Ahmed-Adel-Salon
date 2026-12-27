# تقرير: فرض CSP في Electron

**التاريخ:** 2026-12-23
**المهمة:** تنفيذ توصية CSP المتبقية من `AUDIT_V3.1/ELECTRON_REVIEW.md` قسم 4.

## السياسة

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: http: https:; connect-src 'self' <apiOrigins> <devOrigins>; object-src 'none'; base-uri 'self'; frame-src 'none'; form-action 'self'
```

- `apiOrigins` من `BACKEND_PORT` (افتراضي 8000؛ القيم غير الصالحة ترجع للافتراضي): `http://127.0.0.1:<port>`، `ws://127.0.0.1:<port>`، `http://localhost:<port>`، `ws://localhost:<port>`.
- `devOrigins` فقط عندما `app.isPackaged === false`: `http://localhost:5173`، `ws://localhost:5173`، `http://127.0.0.1:5173`، `ws://127.0.0.1:5173`.
- تُفرض على المستند الرئيسي فقط (`details.resourceType === 'mainFrame'`) عبر `session.defaultSession.webRequest.onHeadersReceived`، ولا يُستبدل CSP موجود مسبقًا.
- شروط الفرض: `app.isPackaged` أو `SALONPRO_CSP=1` (للتحقق في التطوير).
- `SALONPRO_DISABLE_CSP=1`: مخرج طوارئ يتجاوز الفرض حتى في الوضع المجمّع، مع `logErr` واضح.
- لا تُسجَّل توكنات أو بيانات جلسة أو أي شيء حساس؛ الـ log يذكر حالة الفرض فقط.

## الملفات

| الملف | التغيير |
|---|---|
| `frontend/electron-csp.cjs` | **جديد**: `buildCsp({ apiOrigins, devOrigins })` نقية، مع `buildApiOrigins(port)`، `buildDevOrigins()`، `normalizePort()` |
| `frontend/electron-main.cjs` | `require('./electron-csp.cjs')` + دالة `setupCsp()` + استدعاؤها أول شيء داخل `app.whenReady()` |
| `AUDIT_V3.1/ELECTRON_REVIEW.md` | قسم 4: من «توصية» إلى «منفّذ (وضع التطوير عبر SALONPRO_CSP=1)» |
| `AUDIT_V3.1/AGENT_REPORTS/electron-csp.md` | هذا التقرير |

لم يُلمس أي ملف آخر (لا `package.json`، لا سكربتات البناء، لا بقية `electron-main.cjs`).

## التحقق

| الفحص | النتيجة |
|---|---|
| `node --check electron-main.cjs` | exit 0 |
| `node --check electron-csp.cjs` | exit 0 |
| `buildCsp` عيّنة | كما أدناه |
| `buildApiOrigins` | `undefined` → منافذ 8000، `'99999'` → 8000، `'8010'` → 8010 |
| `npx tsc --noEmit` | **يفشل** — غير متعلق |

ناتج العيّنة:

```
$ node -e "const {buildCsp}=require('./electron-csp.cjs'); console.log(buildCsp({apiOrigins:['http://127.0.0.1:8000','ws://127.0.0.1:8000'],devOrigins:['http://localhost:5173','ws://localhost:5173']}))"
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: http: https:; connect-src 'self' http://127.0.0.1:8000 ws://127.0.0.1:8000 http://localhost:5173 ws://localhost:5173; object-src 'none'; base-uri 'self'; frame-src 'none'; form-action 'self'
```

بخصوص `tsc`: الأخطاء `TS2451` (تكرار `editRequestsError` و`lockedMonthsError`) في `src/features/expenses/hooks/useExpensesData.ts` — التعريف مكرر في السطرين 380 و519. موجودة مسبقًا في ملف لم ألمسه، ولم يتأثر `tsc` بتعديلاتي لأنها على ملفات `.cjs` فقط.

## ما يحتاج تشغيلًا حيًا (لم يُتحقق منه)

لا يمكن تشغيل Electron في هذه البيئة، ولم أدّعِ تحققًا حيًا. يلزم على نسخة مجمّعة (أو `SALONPRO_CSP=1` في التطوير):

1. وجود الهيدر على استجابة المستند الرئيسي (DevTools → Network → Document headers).
2. عدم ظهور انتهاكات CSP في الـ console عند: تسجيل الدخول، تحميل الخطوط، صور/شعارات الباك إند، توليد QR وطباعة PDF/الفواتير (`data:`/`blob:`)، إشعارات WebSocket.
3. في التطوير مع `SALONPRO_CSP=1`: عمل Vite وHMR (`ws://localhost:5173`).
4. `SALONPRO_DISABLE_CSP=1`: غياب الهيدر وظهور `logErr` واضح (في المجمّع أيضًا).

**قبل التغليف (متابعة مطلوبة):** `electron-csp.cjs` غير مشمول حاليًا في التغليف. يجب إضافته إلى `build.files` في `frontend/package.json` وإلى `build-external.ps1` و`build-portable.ps1` (ينسخان ملفات Electron يدويًا)، وإلا فشل التطبيق المجمّع عند `require('./electron-csp.cjs')`. لم أعدّل هذه الملفات التزامًا بقاعدة «لا تلمس أي ملف آخر».

## التراجع

1. حذف `frontend/electron-csp.cjs`.
2. في `frontend/electron-main.cjs`: حذف سطر `require('./electron-csp.cjs')`، وحذف دالة `setupCsp()`، وحذف استدعاء `setupCsp();` من `app.whenReady()`.
3. إرجاع قسم 4 في `AUDIT_V3.1/ELECTRON_REVIEW.md` إلى نص التوصية السابق (اختياري — توثيقي فقط).

لا توجد هجرات بيانات أو تغييرات على التخزين، فالتراجع لا يمس بيانات المستخدم.

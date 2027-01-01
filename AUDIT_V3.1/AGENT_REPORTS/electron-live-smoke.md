# Electron Live Smoke — تشغيل فعلي عبر CDP

> التاريخ: 2026-12-23 · الجهاز: Windows (سطح مكتب تفاعلي) · Node v25.9.0 · npm 11.12.1
> Electron 44.0.0 (Chrome/152.0.7977.54) · المتصفح الحقيقي: التطبيق نفسه عبر `--remote-debugging-port=9222`

## النتيجة

**PASS** — أقلع Electron فعليًا، واتصلنا به عبر CDP، وسجّلنا دخول `e2e_owner` من الواجهة الحقيقية، وكل فحوص التشغيل نجحت (14 PASS، 0 FAIL، 1 INFO).

الاستثناء الوحيد (INFO): في وضع التطوير يحمّل الـ shell `http://localhost:5173` وليس `file://`، لذلك `isFileOrigin=false` والتطبيق يستخدم كوكيز httpOnly ولا يكتب `auth-session.bin` عند الدخول العادي. تحقّقنا من آلية التخزين الآمن نفسها مباشرة عبر جسر الـ preload (كتابة → تشفير على القرص → قراءة → مسح) ونجحت. دورة الحياة الكاملة لـ `file://` (إنشاء الملف عند الدخول ومسحه عند الخروج) تحتاج بناءً مُحزَّمًا، وهي مغطاة في `AUDIT_V3.1/ELECTRON_MANUAL_CHECKLIST.md`.

## الأوامر المنفَّذة

| # | الغرض | الأمر | مجلد العمل | النتيجة |
|---|---|---|---|---|
| 1 | تشغيل الباك إند | `.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` | `backend` | HTTP 200 على `http://127.0.0.1:8000/` |
| 2 | تشغيل الفرونت | `npm run dev` | `frontend` | Vite 8.3.0 جاهز، HTTP 200 على `http://localhost:5173/` |
| 3 | تثبيت باينري Electron للحزمة الموجودة | `node node_modules/electron/install.js` | `frontend` | exit 0، بلا مخرجات؛ أصبح `node_modules/electron/dist/electron.exe` موجودًا و`path.txt` = `electron.exe` |
| 4 | تشغيل التطبيق مع CDP | `$env:ELECTRON_ENABLE_LOGGING='1'; npx electron . --remote-debugging-port=9222` | `frontend` | `DevTools listening on ws://127.0.0.1:9222/devtools/browser/e1bc228b-...` |
| 5 | فحص السكربت | `node smoke-electron.mjs` ثم `node smoke-receipt.mjs` | `frontend` | الجدول أدناه |

نقطة CDP أكدت الاستجابة خلال أقل من 60 ثانية:

```json
{
  "Browser": "Chrome/152.0.7977.54",
  "User-Agent": "... Electron/44.0.0 ...",
  "webSocketDebuggerUrl": "ws://127.0.0.1:9222/devtools/browser/e1bc228b-6788-43cf-b37a-aa89afb54fc9"
}
```

## جدول الفحوص

| # | الفحص | النتيجة | الدليل |
|---|---|---|---|
| 1 | الاتصال بـ CDP | PASS | `chromium.connectOverCDP("http://127.0.0.1:9222")` نجح؛ الصفحة: `http://localhost:5173/login#/owner` |
| 2 | جسر الـ Electron | PASS | `window.electronAPI.isElectron === true` و`secureTokenStore` متاح |
| 3 | دخول `e2e_owner` / `E2eOwner!2026` من `/login` | PASS | `POST /api/v1/auth/login` → HTTP 200، انتقل إلى `#/owner`، والاستجابة تحتوي `access_token` |
| 4 | `localStorage` بلا `token` ولا `refresh_token` | PASS | `token=absent refresh_token=absent` |
| 5 | `user` موجود في `localStorage` | PASS | `user.id=9 role=owner` |
| 6 | `auth-session.bin` بعد الدخول العادي | INFO | لم يُنشأ: `isFileOrigin=false` في وضع dev (كوكيز)، والتخزين الآمن مخصص لـ `file://` فقط — فُحصت الآلية مباشرة في الفحص 7 |
| 7 | دورة التخزين الآمن عبر الجسر | PASS | `set→{ok:true}`، `get` يعيد نفس التوكنات، `clear→{ok:true}`، وبعدها `get=null` |
| 8 | وجود ملف `auth-session.bin` | PASS | `C:\Users\Ahmed\AppData\Roaming\salon-management-pro\auth-session.bin` بحجم 156 بايت |
| 9 | الملف لا يحتوي توكنًا نصيًا صريحًا | PASS | البحث في البايتات عن قيمة الـ access وقيمة الـ refresh وعن `eyJ` → كلها `false` (محتوى مشفّر DPAPI) |
| 10 | مسح الملف | PASS | بعد `secureTokenStore.clear()`: `filesAfter=none` و`get=null` |
| 11 | WebSocket للإشعارات | PASS | `new WebSocket("ws://localhost:5173/api/v1/notifications/ws/9")` → `open` (كوكي الجلسة عبر بروكسي Vite؛ الباك إند يتحقق من الأصل) |
| 12 | استعادة الجلسة بعد إعادة التحميل | PASS | `page.reload()` → `hash=#/owner` و`user=present` |
| 13 | صفحة `/invoices` | PASS | `#/invoices?from=2026-11-24&to=2026-12-23&sort=created_at`، العنوان «الفواتير»، جدول واحد، محتوى 910 حرفًا |
| 14 | تسجيل الخروج | PASS | `hash=#/login`، `user=absent`، `token=absent` |
| 15 | `auth-session.bin` بعد الخروج | PASS | لا ملفات (كانت قد مُسحت في الفحص 10 عبر الجسر) |
| 16 | معاينة الإيصال الحراري | PASS | `#/owner/settings?tab=shop`: عنصر `#settings-receipt-preview` موجود، النص: «معاينة الإيصال حيّة رقمي 80 مم 58 مم Salon Pro 01094693361 شارع البحر، الإسكندرية، مصر … العملة: EGP الضريبة: 5%»، مع زر طباعة |
| 17 | خروج بعد معاينة الإيصال | PASS | `hash=#/login` |

ملاحظة على الفحص 11: في `file://` يمرر العميل `["access-token", token]` كـ subprotocol لأن الكوكيز لا تعيش على أصل معتم؛ في وضع dev هنا مرّ الـ handshake بالكوكي عبر نفس أصل الصفحة.

## الأخطاء الحرفية

1. **باك إند Electron الداخلي** (متوقع وغير ضار — المنفذ 8000 كان مشغولًا بالباك إند المستقل):
   ```
   [ERROR] [Backend] ERROR:    [WinError 10013] An attempt was made to access a socket in a way forbidden by its access permissions
   [INFO] Backend exited code=1
   [INFO] Backend health OK, status: 200
   ```
2. **تحذير أمان Electron في وضع dev** (يختفي عند التغليف):
   ```
   Electron Security Warning (Insecure Content-Security-Policy) ... This warning will not show up once the app is packaged.
   ```
3. **أخطاء TypeScript من مدقّق Vite** في كود موجود مسبقًا، غير متعلقة بـ Electron ولا بهذا الفحص (`Found 2 errors`):
   ```
   Cannot redeclare block-scoped variable 'editRequestsError'.  frontend/src/features/expenses/hooks/useExpensesData.ts:380
   Cannot redeclare block-scoped variable 'lockedMonthsError'.  frontend/src/features/expenses/hooks/useExpensesData.ts:380
   Cannot find name 'editRequestsError'. Did you mean 'editRequests'?  frontend/src/pages/owner/Expenses.tsx:551
   Cannot find name 'lockedMonthsError'. Did you mean 'lockedMonths'?  frontend/src/pages/owner/Expenses.tsx:552
   ```
4. **المحاولة الأولى للسكربت** فشلت بخطأ في السكربت نفسه لا في التطبيق:
   ```
   page.waitForURL: Target page, context or browser has been closed
   ```
   السبب: الـ shell في Electron يستخدم `createHashRouter`، والمسار في `location.hash` وليس `pathname`. بعد تعديل الانتظار على `location.hash` نجحت كل الفحوص. لم يُعدَّل أي كود إنتاج.

## ملاحظات

- وضع dev: النافذة تحمّل `http://localhost:5173` وتفتح DevTools، والـ routing بالـ hash، والجلسة بالكوكيز. لهذا لا يُستخدم `auth-session.bin` تلقائيًا هنا؛ فُحصت الآلية مباشرة عبر `window.electronAPI.secureTokenStore`.
- `userData` الفعلي: `C:\Users\Ahmed\AppData\Roaming\salon-management-pro` (اسم `package.json`). في نسخة محزَّمة قد يختلف الاسم (`Salon Management Pro`)، لذا التشيك ليست تبحث عن الملف في `%APPDATA%` بدل مسار ثابت.
- مجلد البيانات الخارجي للتطبيق: `C:\Users\Ahmed\Downloads\SalonPro_External` (سجلات، قاعدة بيانات، لقطات تشخيص). لم يُحذف لأنه بيانات التطبيق نفسها وليست ملفات أنشأها الفحص.
- قاعدة البيانات: استُخدمت من التطبيق نفسه للدخول والخروج فقط (جلسة `e2e_owner` القابلة للرمي).

## التنظيف

- حُذف السكربتان المؤقتان `frontend/smoke-electron.mjs` و`frontend/smoke-receipt.mjs`.
- أُغلقت العمليات: `taskkill /PID 16624 /T /F` (Electron)، `/PID 17224` (uvicorn)، `/PID 16388` (vite).
- تحقق بعد التنظيف:
  - لا مستمعين على 8000/5173/9222.
  - لا عمليات `electron.exe`.
  - لا عمليات `python.exe` تشغّل uvicorn.

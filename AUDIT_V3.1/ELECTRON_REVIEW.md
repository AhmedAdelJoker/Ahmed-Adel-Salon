# مراجعة وتحديث ملفات Electron

**التاريخ:** 2026-12-22
**الملفات:** `frontend/electron-main.cjs`، `frontend/electron-preload.cjs`
**الطلب:** «مراجعة وتحديث شامل» لملفات Electron.

---

## 1) ما روجع (موجود بالفعل وجيد)

| الجانب | الحالة |
|---|---|
| `webPreferences` | `nodeIntegration: false`، `contextIsolation: true`، `sandbox: true`، `webSecurity: true`، `allowRunningInsecureContent: false` — الإعداد الآمن المكتمل |
| الروابط والنوافذ | `setWindowOpenHandler` يرفض كل نافذة جديدة ويفتح الخارجي الآمن فقط؛ `will-navigate` و`will-redirect` محجوبان بنطاق مسموح (dev على 5173 أو ملفات داخل جذر التطبيق)؛ `will-attach-webview` مرفوض |
| IPC | `open-external` يتحقق من `isSafeExternalUrl`؛ `open-external-data` يفتح مجلدًا ثابتًا؛ لا قنوات عامة خطرة |
| التحديث | يُتحقق من SHA-256 للـ zip ومن توقيع RSA على `${version}:${hash}` بمفتاح عام — لا تثبيت تحديث غير موقّع |
| Preload | سطح صغير فقط عبر contextBridge؛ لا يتعرض `ipcRenderer` الخام |
| تخزين الجلسة | `safeStorage` + ملف `userData/auth-session.bin` (الدفعة السابقة) |

## 2) ما عُدّل الآن

1. **`app.setAppUserModelId('com.salonmanagement.pro')` على Windows** — بدونها تظهر إشعارات سطح المكتب باسم Electron العام أو لا تظهر.
2. **حارس عام `web-contents-created`** (defence in depth) — أي webContents من نوع `window` مستقبلًا يرث نفس قواعد النوافذ والتنقل والـ webview؛ مع استثناء أنواع DevTools/العروض الداخلية حتى لا يتعطل المطور.
3. **`setPermissionRequestHandler`** على الجلسة الافتراضية — رفض كل الصلاحيات القوية (كاميرا، ميكروفون، موقع، قراءة الحافظة…) والسماح بـ `notifications` فقط، وهي الوحيدة التي تستخدمها الواجهة.
4. **حدث `console-message`** — يدعم التوقيع الحديث (`details` object) والقديم معًا، فيبقى سجل الريندرر يعمل مع Electron 44 وما قبله.

## 3) التحقق

| الفحص | النتيجة |
|---|---|
| `node --check electron-main.cjs` | exit 0 |
| `node --check electron-preload.cjs` | exit 0 |
| `vitest electronTokenStore + apiCookieAuth` | **27 passed** |
| `npx tsc --noEmit` | exit 0 |

لا يمكن تشغيل Electron فعليًا في هذه البيئة؛ التحقق من السلوك يحتاج سطح مكتب Windows. (لاحقًا: نُفذ تحقق حي عبر CDP — انظر §5.)

## 4) منفّذ: CSP (وضع التطوير عبر SALONPRO_CSP=1)

**الملفات:** `frontend/electron-csp.cjs` (جديد — دالة نقية `buildCsp({ apiOrigins, devOrigins })`) و`frontend/electron-main.cjs` (`setupCsp` يُستدعى بعد ready).

**السياسة المفروضة** على المستند الرئيسي فقط عبر `session.defaultSession.webRequest.onHeadersReceived`:

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob: http: https:; connect-src 'self' <apiOrigins> <devOrigins>; object-src 'none'; base-uri 'self'; frame-src 'none'; form-action 'self'
```

- `apiOrigins` تُبنى من `BACKEND_PORT` (افتراضي 8000، وأي قيمة غير صالحة ترجع للافتراضي): `http://127.0.0.1:<port>`، `ws://127.0.0.1:<port>`، `http://localhost:<port>`، `ws://localhost:<port>`.
- `devOrigins` تُضاف فقط في وضع التطوير (`app.isPackaged === false`): `http://localhost:5173`، `ws://localhost:5173`، `http://127.0.0.1:5173`، `ws://127.0.0.1:5173`.

**شروط الفرض:**

| الحالة | السلوك |
|---|---|
| مجمّع (`app.isPackaged`) | CSP مفروضة |
| تطوير + `SALONPRO_CSP=1` | CSP مفروضة (للتحقق) مع devOrigins |
| تطوير بدون المتغير | لا شيء (سلوك التطوير السابق) |
| `SALONPRO_DISABLE_CSP=1` | مخرج طوارئ: يتجاوز الفرض حتى في الوضع المجمّع مع `logErr` واضح |

الهيدر يُضاف فقط عندما `details.resourceType === 'mainFrame'`، ولا يُستبدل CSP موجود مسبقًا. لا تُكتب في الـ log أي توكنات أو بيانات جلسة.

**التحقق:**

| الفحص | النتيجة |
|---|---|
| `node --check electron-main.cjs` | exit 0 |
| `node --check electron-csp.cjs` | exit 0 |
| ناتج `buildCsp` لعيّنة 8000/5173 | مطابق للسياسة أعلاه |
| `npx tsc --noEmit` | exit 0 (أخطاء `useExpensesData.ts`/`Expenses.tsx` كانت تقلبات بيئة عابرة وزالت) |

شُغّل التطبيق حيًا عبر CDP (انظر §5) وتحمّلت الصفحات والخطوط والصور والـ WebSocket والطباعة في وضع dev المعتمد على الكوكيز. أُثبت فرض CSP نفسها في وضع `file://` المجمّع لاحقًا بفحص انتهاك متعمد (انظر §6).

**التغليف:** أُضيف `electron-csp.cjs` إلى `build.files` في `frontend/package.json` وإلى سكربتي البناء `build-external.ps1` و`build-portable.ps1`، فلا يفشل `require` في النسخة المجمّعة.

---

## 5) التحقق الحي عبر CDP (2026-12-23)

شُغّل تطبيق Electron 44 فعليًا على Windows (Vite على 5173 + الباك إند على 8000) ووُصل إليه بـ Playwright عبر `--remote-debugging-port=9222`. النتيجة: **PASS** — 14 فحصًا ناجحًا و0 فشل، منها:

- دخول `e2e_owner` من الواجهة الحقيقية والوصول إلى `#/owner`.
- `localStorage` بلا `token`/`refresh_token` و`user` فقط.
- التخزين الآمن عبر الجسر: كتابة → `auth-session.bin` مشفّر (156 بايت بلا نص صريح أو `eyJ`) → قراءة مطابقة → مسح.
- استعادة الجلسة بعد reload، WebSocket الإشعارات `open`، صفحة `/invoices`، الخروج، ومعاينة الإيصال الحراري (58/80 مم).
- ملاحظة INFO: في وضع dev يُحمّل الـ shell من `localhost:5173` (جلسة كوكيز)، فدورة `file://` الكاملة تبقى في التشيك ليست اليدوية. (أُغلقت هذه الفجوة في §6.)

التفاصيل: `AGENT_REPORTS/electron-live-smoke.md` و`ELECTRON_MANUAL_CHECKLIST.md`.

## 6) التحقق المجمّع على `file://` (2026-12-25)

شُغّلت حزمة electron-builder الفعلية `Salon Management Pro.exe` (نسخة خارجية الباك إند) على `file://` مع باك إند خارجي على 8000، ووُصل إليها بـ Playwright عبر CDP على 9222. النتيجة: **PASS**.

| الفحص | النتيجة |
|---|---|
| إقلاع المجمّع وفتح `file:///.../resources/app/dist/index.html` (`isElectron` + جسر التخزين الآمن حاضر) | **PASS** |
| دخول `e2e_owner` من النموذج الحقيقي ثم `#/owner` (200) | **PASS** |
| `localStorage` بلا `token`/`refresh_token` مع بقاء `user` | **PASS** |
| `auth-session.bin` في `%APPDATA%\salon-management-pro` (700 بايت) بلا `eyJ`/مفاتيح صريحة وبلا التوكنين الصريحين (مقارنة بايتية) | **PASS** |
| استعادة الجلسة بعد reload، وWebSocket الإشعارات `open`، و`/invoices`، ومعاينة الإيصال 58/80 مم | **PASS** |
| الخروج عبر الواجهة يمسح `user` ويحذف `auth-session.bin` (`[]`)، ثم إعادة دخول تنجح وتعيد إنشاءه | **PASS** |
| **CSP على `file://`** | **مفروضة فعليًا** (انظر أدناه) |
| الباك إند الداخلي داخل الحزمة | غائب في هذا البناء الخارجي: `backend.exe NOT FOUND` + `spawn python ENOENT` ومجلد `backend` المجمّع فارغ؛ التطبيق اعتمد على الخارجي على 8000 (فحص الصحة: 200) |

**حكم CSP:** رغم غياب وسم `<meta>` ورغم أن `Network.getResponseHeaders` عبر CDP لا يُظهر هيدرز لمستندات `file://`، فإن CSP **مفروضة** في هذه الحزمة. الدليل الحاسم فحص انتهاك متعمد من داخل الصفحة: تحميل `<script src="https://example.com/...">` و`fetch` إلى منفذ 9222 حُظرا برسائل حرفية تقتبس أجزاء السياسة الدقيقة (`script-src 'self' 'unsafe-inline'` و`connect-src 'self' http://127.0.0.1:8000 ws://127.0.0.1:8000 http://localhost:8000 ws://localhost:8000`)، وسجل الإقلاع يقول `[CSP] Enforced on main-frame documents (isPackaged: true)`. لا حاجة لبديل `<meta>` لهذا الإصدار؛ يُقترح حفظ فحص الانتهاك المتعمد كاختبار انحدار دوري لأن الفرض على `file://` لا يظهر من الهيدرز.

**ملاحظة تشغيلية (لا تُنسب للإطلاق الطبيعي):** تشغيل الـ exe بأنبوب stdout مكسور (`EPIPE`) أدخل `writeLog` في حلقة لا نهائية نمّت السجل إلى ~906MB وجمّدت استعادة الجلسة على شاشة «جاري تأمين الجلسة...»؛ الإقلاع المنفصل بتحويل المخرجات لملفات لم يظهر فيه ذلك. يُقترح حماية `writeLog` من أخطاء الكونسول وتدوير السجل (دون تنفيذ هنا).

التفاصيل والناتج الخام: `AGENT_REPORTS/electron-packaged-verification.md`. حُذفت بعد التحقق: حزمة `dist-electron` وسكربتا الفحص المؤقتان، وأُوقفت العمليات والباك إند الخارجي (المنافذ 8000/5173/9222 حرة).

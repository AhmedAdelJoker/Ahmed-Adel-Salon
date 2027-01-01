# تحقق حي من النسخة المجمّعة لـ Electron على `file://`

**التاريخ:** 2026-12-25
**النطاق:** `frontend/dist-electron/win-unpacked/Salon Management Pro.exe` (حزمة electron-builder، `isPackaged: true`، إصدار 1.1.0) مع باك إند خارجي على 8000.
**الحكم العام:** **PASS** — دورة الجلسة الكاملة على `file://` تعمل، وCSP **مفروضة فعليًا** على المستند المجمّع (انظر §5). توجد ملاحظتان لا تغيّران الحكم لهذا البناء الخارجي: غياب الباك إند الداخلي (متوقع لهذا المتغيّر)، وحلقة `EPIPE` عند كسر stdout (تشغيل غير طبيعي).

---

## 1) الحالة الأولية (تحُقق منها على القرص)

| العنصر | الدليل |
|---|---|
| `frontend/dist/index.html` | موجود، 9752 بايت، LastWriteTime 24/12/2026 09:19:55 — لم يُعاد بناؤه |
| `frontend/dist-electron/win-unpacked/` | موجود: `Salon Management Pro.exe` + `resources/app` (فيه `dist/`، `electron-main.cjs`، `electron-preload.cjs`، `electron-csp.cjs`، `package.json`)؛ `resources/app/backend/` **فارغ** (0 ملف) |
| `frontend/smoke-packaged.mjs` | موجود (241 سطرًا) — قُرئ كاملًا قبل التشغيل |
| المنافذ 8000/5173/9222 | حرة في البداية؛ لا يوجد تقرير سابق `electron-packaged-verification.md` |

### مراجعة السكربت قبل التشغيل

السكريبت كما وُجد يحتوي فعلًا على: اتصال CDP على 9222، دخول بالحساب `e2e_owner` من النموذج الحقيقي، التقاط توكنات الاستجابة لمقارنتها لاحقًا بنص الملف، فحوص `localStorage`، بحث عن `auth-session.bin` تحت `%APPDATA%` (عمق درجتين) مع فحص `eyJ`/مفاتيح صريحة وغياب التوكنين الصريحين، فحص WebSocket الإشعارات، reload لاستعادة الجلسة، فحصي `/invoices` ومعاينة الإيصال، خروج ثم إعادة دخول، والتقاط انتهاكات CSP من الكونسول.

عيبان عولجا/وُثّقا دون إعادة كتابة:

1. **يفترض بدءًا بحالة خروج.** جلسة التشغيل السابق غير المكتمل تركت بروفايل `userData` محفوظًا (`user` موجود، مسار `#/settings?tab=security`). أُضيفت كتلة `preLogout` صغيرة (خروج عبر الواجهة فقط إن لم يكن الهاش `#/login`) قبل الدخول الأول — دون هذا كان السكربت ينتظر نموذج دخول غير ظاهر.
2. **`Network.getResponseHeaders` على `file://` غير حاسمة** في كلتا الحالتين، لذلك أُضيف لاحقًا فحص يدوي بانتهاك متعمد (§5) وهو الدليل الحاسم.

### التشغيلات الفاشلة الأولى (موثقة، لا تُحسب على المنتج وحده)

- **التشغيل 1 و2 للسكريبت:** فشل عند انتظار حقل اسم المستخدم (`locator.waitFor: Timeout 45000ms`) لأن الصفحة كانت عالقة على شاشة «جاري تأمين الجلسة...» بلا أي زر، رغم تحميل كل الأصول بـ 200 وغياب أخطاء الكونسول. السبب الجذري في §6 (حلقة EPIPE).
- بعد الإقلاع المنفصل السليم (§2) والحلقة التمهيدية للخروج، نجح السكربت كاملًا (الناتج الخام في §3).

## 2) طريقة التشغيل الفعلية

1. **الباك إند الخارجي** (من `backend`، في الخلفية):
   `.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000`
   → `GET /health` = 200 `{"status":"ok","database":"ok"}` (مستمع PID 16992، أبوه 16972).
2. **محاولة إقلاع أولى فاشلة بيئيًا:** تشغيل الـ exe عبر shell في الخلفية بأنبوب stdout؛ عندما انتهى الـ shell الأب بقي أنبوب Electron مكسورًا فدخل `writeLog` في حلقة `EPIPE` (§6) وتجمّدت الاستعادة. أُوقف الـ exe (4748 وأبناؤه) بالكامل.
3. **إقلاع ناجح:** `Start-Process` منفصل مع `-RedirectStandardOutput/-RedirectStandardError` إلى ملفات مؤقتة و`ELECTRON_ENABLE_LOGGING=1` و`--remote-debugging-port=9222`.
   → `http://127.0.0.1:9222/json` ردّ فورًا: صفحة واحدة
   `file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/settings?tab=security`
   وسجل Electron أظهر تحميل الواجهة كاملة (`Diag:auto ... rootChildren:2`) خلال ~6 ثوانٍ.
   سطور مهمة من سجل الإقلاع الحرفية:

   ```
   [INFO] [CSP] Enforced on main-frame documents (isPackaged: true)
   [INFO] isPackaged: true version: 1.1.0
   [ERROR] [Backend] backend.exe NOT FOUND. Searched: ["C:\\Users\\Ahmed\\Downloads\\Salon-Management-Pro\\frontend\\dist-electron\\win-unpacked\\resources\\app\\backend\\backend.exe","C:\\Users\\Ahmed\\Downloads\\Salon-Management-Pro\\frontend\\dist-electron\\win-unpacked\\resources\\app\\backend\\backend.exe"]
   [ERROR] Failed to start backend: spawn python ENOENT
   [INFO] Backend health OK, status: 200
   [INFO] [Electron] Loading: C:\Users\Ahmed\Downloads\Salon-Management-Pro\frontend\dist-electron\win-unpacked\resources\app\dist\index.html
   ```

   أي أن الباك إند الداخلي غائب في هذه الحزمة (مجلد `backend` المجمّع فارغ) والتطبيق اعتمد على الخارجي على 8000 — متوقع وموثق لهذا المتغيّر «الخارجي» (`[External] root: ...\SalonProData`)، وليس نجاحًا ذاتي الاكتفاء.
4. **السكريبت:** `node smoke-packaged.mjs` من `frontend` (حد زمني 300 ثانية) — اكتمل في أقل من دقيقة بعد الإصلاح.
5. **فحص CSP اليدوي:** سكربت مؤقت عبر CDP (حُذف في التنظيف) يزرع `<script src>` خارجيًا و`fetch` لمنفذ غير مسموح ويلتقط الكونسول (§5).

## 3) ناتج السكربت الخام (التشغيل الحاسم)

```
CHECK cdpConnect="ok"
CHECK initialUrl="file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/settings?tab=security"
CHECK initial={"href":"file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/settings?tab=security","protocol":"file:","isElectron":true,"hasSecureStore":true,"metaCsp":null,"hash":"#/settings?tab=security","lsKeys":["barberHomeStyle","i18nextLng","theme","public_site_base_url","custom_public_booking_url","user","2fa_enrollment_required","financial.rules.settings","language","public-site-preview-draft","custom_public_site_url"],"user":"present"}
CHECK cspNetworkMainFrame={"url":null,"headers":null}
CHECK afterCspReloadUrl="file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/settings?tab=security"
CHECK preLoginHash="#/settings?tab=security"
CHECK preLogoutOk=true
CHECK login1Hash="#/owner"
CHECK login1LoginStatus=200
CHECK login1CapturedTokens={"access":true,"refresh":true}
CHECK localStorageAfterLogin={"token":null,"refresh_token":null,"userPresent":true,"userId":9,"userRole":"owner","keys":["barberHomeStyle","i18nextLng","theme","public_site_base_url","custom_public_booking_url","user","financial.rules.settings","language","public-site-preview-draft","custom_public_site_url"]}
CHECK sessionFilesAfterLogin=[{"path":"C:\\Users\\Ahmed\\AppData\\Roaming\\salon-management-pro\\auth-session.bin","size":700,"hasEyJ":false,"hasAccessTokenKey":false,"hasLoginAccessPlain":false,"hasLoginRefreshPlain":false}]
CHECK wsNotifications={"state":"open","usedSubprotocol":true}
CHECK invoices={"hash":"#/invoices?from=2026-11-26&to=2026-12-25&sort=created_at","textLen":910,"snippet":"الفواتير البحث الذكي K 07:17 ص الخزنة 18,936 ج.م نقدي 18,936 ج.م 3 English EO E2E Owner المالك العمليات المالية الفواتير دفتر المبيعات والمدفوعات — كل فاتورة في مكانها عروض محفوظة طلبات التعديل الأرشيف فاتورة جديدة صافي مبيعات الفترة 26 نوفمبر — 25 ديسمبر 2026 454 ج.م 3 فواتير بعد الخصومات • 0 م","tables":1}
CHECK receiptPreview={"hash":"#/owner/settings?tab=shop","found":true,"text":"معاينة الإيصال حيّة رقمي 80 مم 58 مم Salon Pro 01094693361 شارع البحر، الإسكندرية، مصر تذييل الإيصال يظهر هنا — مثال: شكراً لزيارتكم العملة: EGP الضريبة: 5%","has58":true,"has80":true}
CHECK afterReloadSession={"hash":"#/owner/settings?tab=shop","href":"file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/owner/settings?tab=shop","user":"present","token":null,"refresh":null}
CHECK urlBeforeLogout="file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/owner/settings?tab=shop"
CHECK afterLogout={"uiClicked":true,"hash":"#/login","user":null,"token":null,"refresh":null,"keys":["barberHomeStyle","i18nextLng","theme","public_site_base_url","custom_public_booking_url","financial.rules.settings","language","public-site-preview-draft","custom_public_site_url","salonpro.invoices.columns"]}
CHECK sessionFilesAfterLogout=[]
CHECK login2Hash="#/owner"
CHECK login2LoginStatus=200
CHECK login2CapturedTokens={"access":true,"refresh":true}
CHECK sessionFilesAfterRelogin=[{"path":"C:\\Users\\Ahmed\\AppData\\Roaming\\salon-management-pro\\auth-session.bin","size":700,"hasEyJ":false,"hasAccessTokenKey":false,"hasLoginAccessPlain":false,"hasLoginRefreshPlain":false}]
CHECK afterRelogin={"hash":"#/owner","user":"present","token":null,"refresh":null}
CHECK cspConsoleViolations=[]
CHECK allConsole=[{"type":"error","text":"Failed to load resource: the server responded with a status of 401 (Unauthorized)"},{"type":"error","text":"Failed to load resource: the server responded with a status of 401 (Unauthorized)"},{"type":"error","text":"Failed to load resource: the server responded with a status of 401 (Unauthorized)"},{"type":"error","text":"Failed to load resource: the server responded with a status of 404 (Not Found)"},{"type":"error","text":"Failed to load resource: the server responded with a status of 404 (Not Found)"}]
CHECK pageErrors=[]
CHECK finalUrl="file:///C:/Users/Ahmed/Downloads/Salon-Management-Pro/frontend/dist-electron/win-unpacked/resources/app/dist/index.html#/owner"
```

## 4) جدول الفحوص

| # | الفحص | النتيجة | الدليل |
|---|---|---|---|
| 1 | إقلاع الـ exe المجمّع وفتح `file://` | **PASS** | CDP `/json` أعاد صفحة `file:///.../resources/app/dist/index.html`؛ `protocol:"file:"`، `isElectron:true` |
| 2 | اتصال CDP على 9222 | **PASS** | `cdpConnect="ok"` بعد الإقلاع المنفصل |
| 3 | الدخول الأول (`e2e_owner`) | **PASS** | `login1LoginStatus=200`، وصول `#/owner`، توكنان ملتقطان من الاستجابة |
| 4 | لا توكن في `localStorage` بعد الدخول | **PASS** | `token:null, refresh_token:null`؛ `user` موجود (`id:9, role:"owner"`) |
| 5 | ملف الجلسة المشفّر | **PASS** | `C:\Users\Ahmed\AppData\Roaming\salon-management-pro\auth-session.bin`، 700 بايت، `hasEyJ:false`، `hasAccessTokenKey:false`، `hasLoginAccessPlain:false`، `hasLoginRefreshPlain:false` (مقارنة بايتية بتوكني الدخول الفعليين). فحص مستقل بعد إعادة الدخول: `has_eyJ=False, size=700` |
| 6 | WebSocket الإشعارات | **PASS** | `wsNotifications={"state":"open","usedSubprotocol":true}`؛ وسجل الباك إند: `WebSocket /api/v1/notifications/ws/9 [accepted]` |
| 7 | صفحة `/invoices` | **PASS** | هاش الفواتير مع الفترة، جدول واحد، نص («3 فواتير»، «454 ج.م») |
| 8 | معاينة الإيصال 58/80 مم | **PASS** | `#/owner/settings?tab=shop`، العنصر `#settings-receipt-preview` موجود ويحوي «58 مم» و«80 مم» |
| 9 | استعادة الجلسة بعد reload | **PASS** | بعد reload بقي `#/owner/settings?tab=shop`، `user:"present"`، `token:null` |
| 10 | الخروج عبر الواجهة يمسح الحالة | **PASS** | `hash:#/login`، `user:null`، و`sessionFilesAfterLogout=[]` (حُذف `auth-session.bin`) |
| 11 | إعادة الدخول تعيد إنشاء الملف | **PASS** | `login2LoginStatus=200` → `#/owner`؛ الملف عاد 700 بايت بنفس فحوص الغياب الصريح؛ `afterRelogin.user:"present"` |
| 12 | لا أخطاء CSP في التدفق الطبيعي | **PASS** | `cspConsoleViolations=[]`، `pageErrors=[]` |
| 13 | CSP على `file://` | **PASS (مفروضة)** | انظر §5 — انتهاكات متعمدة محظورة برسائل حرفية تقتبس السياسة |
| 14 | الباك إند الداخلي داخل الحزمة | **FAIL (متوقع لهذا البناء)** | `backend.exe NOT FOUND` + `spawn python ENOENT`؛ `resources/app/backend/` فارغ. التطبيق عمل بالباك إند الخارجي (فحص صحة داخلي: `Backend health OK, status: 200`). إن كان المطلوب بناءً ذاتي الاكتفاء فهذه الحزمة لا تحققه |
| 15 | أخطاء كونسول غير CSP | **INFO** | 3×`401` + 2×`404` أثناء التدفق. سجل الباك إند يربطها بمساءلات الجلسة المقيدة قبل الدخول/أثناء الخروج التمهيدي (`/owner/alerts`, `/auth/me`, `POST /auth/logout → 401`) وبملف شعار مفقود (`GET /uploads/business/39ef…png → 404` مرتين). لا أخطاء صفحة (JS exceptions) |

## 5) حكم CSP على `file://` — مفروضة (مثبتة تجريبيًا)

**النتيجة: CSP مفروضة على المستند المجمّع `file://` في هذه الحزمة/إصدار Electron، بالسياسة نفسها المبنية في `electron-csp.cjs`.**

الأدلة:

1. سجل العملية الرئيسة عند الإقلاع: `[INFO] [CSP] Enforced on main-frame documents (isPackaged: true)` (الدالة `setupCsp` في `electron-main.cjs` تسجل الهيدر عبر `onHeadersReceived` للمستند الرئيسي فقط عند `isPackaged`).
2. **فحص الانتهاك المتعمد (الحاسم):** من داخل الصفحة المجمّعة:
   - `<script src="https://example.com/csp-probe-unique-12345.js">` →
     `Loading the script 'https://example.com/csp-probe-unique-12345.js' violates the following Content Security Policy directive: "script-src 'self' 'unsafe-inline'". Note that 'script-src-elem' was not explicitly set, so 'script-src' is used as a fallback. The action has been blocked.`
   - `fetch('http://127.0.0.1:9222/json')` →
     `Connecting to 'http://127.0.0.1:9222/json' violates the following Content Security Policy directive: "connect-src 'self' http://127.0.0.1:8000 ws://127.0.0.1:8000 http://localhost:8000 ws://localhost:8000". The action has been blocked.`
   هذه المقاطع مطابقة حرفيًا لسياسة `buildCsp` (أصول API على المنفذ 8000 بلا أصول تطوير الـ 5173 لأن الوضع مجمّع) — أي أن محرك CSP في المتصفح طبّق السياسة على مستند `file://`، ولا يمكن توليد هذه الرسائل بلا فرض فعلي.
3. حدود الأدوات (لا تنفي الفرض): لا يوجد `<meta http-equiv="Content-Security-Policy">` في `dist/index.html` (`metaCsp:null` في الصفحة)، و`Network.getResponseHeaders` عبر CDP أعاد `{url:null, headers:null}` لمستند `file://` — أي أن واجهة CDP لا تعرض هيدرز استجابة لملفات محلية، بينما يصل الهيدر الاصطناعي من `onHeadersReceived` إلى محرك CSP. **غياب الدليل هنا ليس دليل غياب**، والبند 2 هو المرجع.
4. في التدفق الطبيعي لم تظهر أي انتهاكات لأن الموارد المحمّلة كلها داخل السياسة (أصول ذاتية، خطوط Google المسموحة في `style-src`/`font-src`، وAPI/WebSocket على 8000 في `connect-src`).

**اقتراح (دون تنفيذ في هذه المهمة):** لا حاجة لوسم `<meta>` بديل — الآلية الحالية مثبتة العمل على هذا الإصدار. التحسين المناسب هو تحويل فحص الانتهاك المتعمد إلى اختبار انحدار آلي دوري (لأن إثبات الفرض على `file://` لا يظهر من الهيدرز)، والحذر من تعميم النتيجة على إصدارات Electron أخرى دون إعادة الفحص نفسه.

## 6) النتائج الجانبية (Findings)

### F1 — حلقة `EPIPE` لا نهائية عند كسر stdout (متانة، متوسطة)

عند تشغيل الـ exe بأنبوب stdout ثم موت الطرف القارئ، دخلت العملية الرئيسة في حلقة:

```
[ERROR] uncaughtException: Error: EPIPE: broken pipe, write
    at writeLog (...electron-main.cjs:31:36)
    at logErr (...electron-main.cjs:42:26)
    at process.<anonymous> (...electron-main.cjs:45:3)
```

تكررت بلا سقف حتى نما `SalonProData/logs/electron.log` إلى **905,961,263 بايت (≈1.69 مليون سطر)** واستهلكت الحلقة العملية الرئيسة فبقي الريندرر على «جاري تأمين الجلسة...» (`useAuth` في حالة تحميل) أكثر من 75 ثانية رغم أن كل الأصول حُمّلت بـ 200. عند الإقلاع المنفصل بتحويل المخرجات إلى ملفات لم يحدث أي من ذلك. هذا لا يظهر مع النقر المزدوج الطبيعي، لكنه يظهر في أي تشغيل بأنبوب (CI/أدوات تحكم). الاقتراح دون تنفيذ: حماية `writeLog` بكتابة الملف أولًا و`try/catch` حول كتابة الكونسول، ومنع معالج `uncaughtException` من إعادة التسجيل إلى كونسول ميت، مع تدوير/سقف لحجم السجل.

### F2 — لا باك إند داخلي في هذه الحزمة (موثق/متوقع للمتغير الخارجي)

`resources/app/backend/` فارغ والبحث عن `backend.exe` فشل ثم `spawn python ENOENT`؛ التطبيق تابع بفحص صحة ناجح ضد الخارجي على 8000. يُصنّف FAIL فقط إن فُهمت الحزمة على أنها بناء مكتمل ذاتيًا؛ كونها بناء «خارجي» (`[External] root`) يجعله سلوكًا مقصودًا موثقًا. ملحوظة INFO مرتبطة: سجل الباك إند يُظهر مساءلات صحة دورية كل ~30 ثانية `GET /v1/models → 404` بجانب `GET /health → 200` (سلوك فحص العملية الرئيسة، لا يؤثر في الواجهة).

### F3 — 404 لشعار النشاط (INFO)

`GET /uploads/business/39ef9b3ddcb744aea02ea4d6f7be13de.png → 404` مرتين أثناء فتح الإعدادات/الفواتير (قاعدة البيانات الخارجية تشير لملف غير موجود في مجلد رفع الباك إند الخارجي). لا علاقة له بـ CSP أو بالحزمة.

## 7) التنظيف (إلزامي — تم)

- أُغلق الـ exe المجمّع بكل عملياته (الرئيسية 11240 وأبناؤها 13588/12176/12976 في الإقلاع الناجح؛ وقبله شجرة 4748 في الإقلاع الفاشل).
- أُوقف الباك إند الخارجي (PID 16972/16992؛ اكتملت عملية الـ shell الخلفية الخاصة به بعد الإيقاف).
- أُوقفت عملية `pwsh` الخاصة بفحصي المؤقت (PID 19208) التي كانت تمسك سجل Electron أثناء الحذف الأول.
- حُذف `frontend/smoke-packaged.mjs` (بما فيه تعديل الخروج التمهيدي) وسكربت فحص CSP اليدوي المؤقت `frontend/smoke-manual-probe.mjs`.
- حُذف `frontend/dist-electron/` كاملًا (بما فيه `SalonProData` وسجل EPIPE بحجم ~906MB) — أُنشئ لهذا التحقق.
- التحقق النهائي: المنافذ 8000/5173/9222 حرة، لا عمليات `Salon Management Pro.exe`، لا عمليات uvicorn، و`Test-Path` للمحذوفات الثلاثة = False.

ما بقي خارج المستودع (لم يُمس لأنه سابق لهذه المهمة وغير مشمول بقائمة التنظيف): بروفايل Electron في `%APPDATA%\salon-management-pro` (فيه `auth-session.bin` ‏700 بايت من إعادة الدخول الأخيرة و`localStorage`)، ومخرجات مؤقتة في `%TEMP%\opencode` (نصوص التشغيل وسجلا stdout/stderr للإقلاع).


# تخزين توكنات Electron مشفّرًا عبر safeStorage — تقرير التنفيذ

> النطاق: `frontend/electron-main.cjs`، `frontend/electron-preload.cjs`، `src/services/api.ts`، `src/lib/auth/electronTokenStore.ts` (جديد)، `src/context/AuthContext.tsx`، `src/features/security/components/TwoFactorPanel.tsx`، `src/test/electronTokenStore.test.ts` (جديد).
> لم يُعدَّل أي ملف خارج النطاق المسموح، ولا حزم، ولا git، ولم يُشغَّل Electron أو Playwright.

---

## المشكلة

في وضع Electron على `file://` لا تعيش كوكيز الجلسة (أصل معتم)، فيُستخدم النقل القديم: JWT في `localStorage["token"]` و`refresh_token` — أي توكنات نصية صريحة على القرص يستطيع أي شيء يعمل بحساب المستخدم قراءتها.

## التصميم

### العملية الرئيسية (`electron-main.cjs`)

أُضيف `safeStorage` إلى استيراد `electron`، ثم ثلاثة معالجات IPC بجوار بقية المعالجات:

| القناة | السلوك |
|---|---|
| `secure-token-get` | يقرأ `auth-session.bin` من `app.getPath('userData')`، يفك التشفير، يعيد `{ accessToken, refreshToken } \| null`. |
| `secure-token-set` | يتحقق أن القيمتين نص أو null وبحد أقصى 8192 حرفًا، ثم `safeStorage.encryptString(JSON.stringify(payload))` ويكتب الملف الثنائي. يعيد `{ ok: true }` أو `{ ok: false, reason }`. |
| `secure-token-clear` | يحذف الملف إن وُجد. |

- عند `safeStorage.isEncryptionAvailable() === false`: `get` يعيد `null` و`set` يعيد `{ ok: false, reason: 'unavailable' }` مع تسجيل تحذير.
- لا تُطبع أي قيمة توكن في أي log: الرسائل تصف النتيجة فقط (`[SecureToken] ...`).
- يستخدم `fs` و`path` الموجودين أصلًا في الملف.

### preload (`electron-preload.cjs`)

```js
secureTokenStore: {
  get: () => ipcRenderer.invoke('secure-token-get'),
  set: (tokens) => ipcRenderer.invoke('secure-token-set', tokens),
  clear: () => ipcRenderer.invoke('secure-token-clear')
}
```

### الواجهة

#### `src/lib/auth/electronTokenStore.ts` (جديد)

- ذاكرة متزامنة `{ accessToken, refreshToken }` + علم `loaded` + `loadPromise` لمنع تحميلين متوازيين (StrictMode).
- `loadElectronTokens()` لا يرفض أبدًا:
  - بلا جسر → `localStorage` هو المسار (كما قبل التغيير).
  - الجسر متاح وفيه جلسة → الذاكرة منه، وتُمسح أي نسخة نصية قديمة من `localStorage`.
  - الجسر متاح وفارغ و`localStorage` فيه توكن قديم → **ترحيل لمرة واحدة**: الكتابة المشفرة ثم حذف `token` و`refresh_token`. إن فشلت الكتابة (استثناء أو `{ ok: false }`) تبقى القيم القديمة ولا تُفقد الجلسة.
- `getAccessToken()` / `getRefreshToken()` متزامنتان من الذاكرة؛ قبل اكتمال التحميل تقرآن `localStorage` (المصدر المتزامن الوحيد).
- `saveTokens(tokens)` تحدّث الذاكرة فورًا ثم تكتب للجسر fire-and-forget بأخطاء مكتومة. `localStorage` يُكتب فقط عند غياب الجسر — فشل الجسر لا يُنزّل التوكن إلى نص صريح.
- `clearTokens()` تصفّر الذاكرة والجسر وأي بقايا قديمة في `localStorage`.
- نوع `window.electronAPI` معلن في هذا الملف (`ElectronAPI` مع `SecureTokenStoreBridge`) بدون `any`، وأُزيل الإعلان المكرر (`unknown`) من `api.ts`.

#### `api.ts`

- request interceptor في `file://`: `getAccessToken()` بدل `localStorage`.
- `setAuthToken`: file → `saveTokens` / `clearTokens` مع تحديث Authorization الافتراضي؛ web بلا تغيير.
- refresh عند 401 في file: يقرأ `getRefreshToken()`، وبعد النجاح `saveTokens({ accessToken, refreshToken: newRefreshToken ?? refreshToken })`، وعند 401/403 من التجديد `clearTokens()` + `localStorage.removeItem("user")` فقط. مسار web (الكوكيز + CSRF) لم يتغير.

#### `AuthContext.tsx` (فرع file فقط)

- `loading` يبدأ `true` دائمًا، وعند mount في file: `await loadElectronTokens()` ثم فحص `getAccessToken()` ثم `fetchUserProfile` (أو اختصار جلسة الـ 2FA كما كان).
- `login`: `saveTokens` بدل كتابة `token`/`refresh_token`.
- `logout`: الطلب يستخدم `getAccessToken()/getRefreshToken()` ثم `clearTokens()`.
- `fetchUserProfile` و`isAuthenticated`: من store بدل `localStorage`.
- مستمع `storage`: مفتاح `user` فقط في الوضعين (سلوك مفتاح `token` حُذف من file). سلوك web لم يتغير.

#### `TwoFactorPanel.tsx`

فرع file بعد تفعيل 2FA: `saveTokens({ accessToken, refreshToken: data.refresh_token ?? getRefreshToken() })` بدل `setAuthToken` + `localStorage.setItem("refresh_token", ...)`.

#### `SocketContext.tsx` (تكملة لاحقة)

- في `file://` أصبح التوكن يُقرأ من `getAccessToken()` (نفس store الذي يستخدمه axios interceptor) بدل `localStorage.getItem("token")`، ويُمرَّر كما هو: `new WebSocket(wsUrl, ["access-token", token])`.
- الترتيب آمن: الـ effect لا يعمل إلا عندما يصبح `isAuthenticated === true`، و`AuthContext` في file لا يضبط `user` إلا بعد `loadElectronTokens()`.
- إعادة الاتصال تقرأ التوكن من جديد، فتلتقط أي تجديد للتوكن.
- وضع web بلا تغيير: لا subprotocol، والكوكي في الـ handshake.

## الملفات

| الملف | التغيير |
|---|---|
| `frontend/electron-main.cjs` | `safeStorage` + معالجات `secure-token-*` وقراءة/كتابة `auth-session.bin`. |
| `frontend/electron-preload.cjs` | `secureTokenStore` داخل `electronAPI`. |
| `frontend/src/lib/auth/electronTokenStore.ts` | جديد: ذاكرة متزامنة، ترحيل، fallback، أنواع آمنة. |
| `frontend/src/services/api.ts` | استخدام store في file؛ web كما هو. |
| `frontend/src/context/AuthContext.tsx` | تحميل غير متزامن عند mount، login/logout/isAuthenticated عبر store. |
| `frontend/src/features/security/components/TwoFactorPanel.tsx` | حفظ التوكنات عبر store. |
| `frontend/src/context/SocketContext.tsx` | قراءة توكن الـ WebSocket من store في file بدل localStorage. |
| `frontend/src/test/electronTokenStore.test.ts` | جديد: 8 اختبارات. |

## الاختبارات

```
npx vitest run src/test/electronTokenStore.test.ts src/test/apiCookieAuth.test.ts
```

النتيجة النهائية (بعد تكملة SocketContext): **ملفان، 27 اختبارًا ناجحًا**. والجولة السابقة على ثلاثة ملفات (مع `apiErrors.test.ts`) كانت **42 اختبارًا ناجحًا**، منها 8 للـ store الجديد:

- ترحيل `localStorage` → الجسر ثم مسحه.
- جلسة مشفرة موجودة تُفضّل على نسخة نصية قديمة.
- بلا جسر → fallback يعمل.
- جسر يرمي خطأ → لا كسر، الجلسة القديمة تبقى، ويمكن للجسر أن يشفى لاحقًا.
- `{ ok: false, reason: 'unavailable' }` → القيم القديمة تبقى.
- حفظ/قراءة/مسح عبر الجسر دون لمس `localStorage`.
- fallback `localStorage` عند غياب الجسر.
- لا تُكتب توكنات في `localStorage` بعد ترحيل ناجح.

```
npx tsc --noEmit
```

لا أخطاء في أي ملف من ملفات هذه المهمة (بما فيها `SocketContext.tsx`). الخطأ الوحيد المتبقي في المشروع سابق لهذا العمل وخارج نطاقه: `src/features/barber-dashboard/components/PremiumHome.tsx` — `lucide-react` لا يصدّر `UserRound`.

## حدود التحقق

- **لم يُشغَّل Electron** (غير ممكن في هذه البيئة)، لذا `safeStorage` وDPAPI والملف الثنائي لم تُختبر فعليًا؛ تحقق الاختبارات من طبقة الواجهة بمحاكاة الجسر فقط.
- ~~`SocketContext.tsx` لا يزال يقرأ `localStorage["token"]`~~ — عولج في التكملة: أصبح يقرأ من store، فلا يُفقد اتصال WebSocket بعد الترحيل.
- الترحيل يعتمد على أول تشغيل بعد التحديث: إن كان `localStorage` فارغًا والجلسة القديمة قد ضاعت مسبقًا فلا شيء لترحيله (تسجيل دخول جديد).
- `saveTokens` لا ينتظر الكتابة (fire-and-forget كما طُلب)؛ إغلاق التطبيق فورًا بعد تسجيل الدخول قد يضيّع آخر كتابة.
- في وضع web (http/https، بما فيه dev server) لا يتغير شيء: الكوكيز كما هي ولا يُستدعى store إلا في `file://`.

## التراجع

1. استعادة الملفات المتغيرة من نسخة ما قبل التغيير: `electron-main.cjs`، `electron-preload.cjs`، `api.ts`، `AuthContext.tsx`، `TwoFactorPanel.tsx`؛ وحذف `electronTokenStore.ts` واختباره.
2. حذف `auth-session.bin` من مجلد `userData` الخاص بالتطبيق (اختياري — النسخة القديمة تتجاهله).
3. أثر الترحيل لا يُعكس تلقائيًا: التوكنات نُقلت من `localStorage` إلى الملف المشفر. بعد التراجع سيجد المستخدم `localStorage` فارغًا ويلزمه تسجيل دخول جديد (أو ترحيل يدوي من الملف بعد فك التشفير).

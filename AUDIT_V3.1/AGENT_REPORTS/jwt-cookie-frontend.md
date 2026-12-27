# مصادقة الموظفين في واجهة الويب عبر كوكيز httpOnly — تقرير الواجهة

> النطاق: `frontend` فقط، وفق العقد النهائي مع الباك إند: كوكيز `salonpro_access` / `salonpro_refresh` (HttpOnly) و`salonpro_csrf` (قابلة للقراءة) + هيدر `X-CSRF-Token` على الطلبات غير الآمنة.
> لم يُعدَّل أي ملف خارج النطاق المسموح، ولا backend، ولا migrations، ولا حزم، ولا git، ولم تُشغَّل Playwright أو dev servers.

---

## التصميم

### وضعان لنقل الجلسة

| الوضع | الأصل | المصادقة | التخزين |
|---|---|---|---|
| `web` | `http:` / `https:` | كوكيز httpOnly يديرها الباك إند | لا توكنات إطلاقًا — `user` فقط (للعرض والاستعادة) |
| `file` | `file:` (Electron) | `Authorization: Bearer` | المسار القديم كما هو: `token` + `refresh_token` + `user` |

التمييز عبر `isFileOrigin` (المصدَّر من `api.ts`) ومشتقاته النقية `authModeFor(protocol)` و`currentAuthMode`.

### `api.ts` (القلب)

- `withCredentials: true` على axios instance، و`headers` الافتراضية كما هي.
- request interceptor:
  - **web:** لا يضع `Authorization` أبدًا. يضيف `X-CSRF-Token` بقيمة كوكي `salonpro_csrf` (من `document.cookie`) للطرق `POST/PUT/PATCH/DELETE` فقط.
  - **file:** نفس السلوك القديم (Bearer من `localStorage["token"]`).
- refresh عند 401:
  - **web:** single-flight `POST ${baseURL}/auth/refresh` بجسم `{}` و`withCredentials` + هيدر CSRF، ثم إعادة الطلب الأصلي. طابور الانتظار يبقى لكن يُعاد الطلب بلا حقن توكن. عند 401/403 من التجديد: يُمسح مفتاح `user` فقط ويُوجَّه إلى `/login`؛ أخطاء الشبكة/5xx لا تُنهي الجلسة. تُستثنى مسارات `login/logout/refresh` من إعادة المحاولة كي لا يضيع خطأ 401 الأصلي (خصوصًا `X-2FA-Required` في نموذج الدخول).
  - **file:** نفس منطق التوكن القديم حرفيًا.
- `setAuthToken`: في web لا تكتب شيئًا في `localStorage` (تُزيل فقط Authorization افتراضيًا قديمًا)؛ في file كما هي.

### `AuthContext.tsx`

- `loading` الأولي: web = `true` دائمًا حتى ينتهي `/auth/me` (الكوكي قد توجد بلا `user` مخزّن)؛ file = `Boolean(token)` القديم.
- عند mount: web يستدعي `fetchUserProfile` دائمًا؛ file يحتفظ باختصار جلسة الـ 2FA.
- `fetchUserProfile`: web بلا شرط توكن. عند خطأ 401/403 تمسح الجلسة محليًا، وعند خطأ شبكة/5xx يبقى المستخدم المخزّن (لا طرد بسبب تعطّل خلفي عابر). حالة الـ 2FA المحظورة تبقى تعتمد المستخدم المخزّن كما كان.
- `login`: تفكيك الاستجابة كما هو، لكن التوكنات تُخزَّن فقط في file. `user` و`2fa_enrollment_required/due` تُخزَّن في الوضعين.
- `logout`: web يرسل `POST /auth/logout` دائمًا (best-effort بالكوكي)، ثم يمسح `user`؛ والتحويل إلى `/login` ينتظر انتهاء الطلب (بمهلة 4s) لأن إغلاق الصفحة كان سيُلغي الطلب ويُبقي الكوكي فعّالة فيعيد `/auth/me` الدخول تلقائيًا. file سلوكه القديم.
- مستمع `storage`: web يستمع لمفتاح `user` (حذفه = خروج)، file لمفتاح `token`.
- `isAuthenticated`: web = `Boolean(user)`، file = `Boolean(user && token)`.

### `SocketContext.tsx`

- web: `new WebSocket(wsUrl)` بلا subprotocol وبلا قراءة توكن (الكوكي تُرسل في الـ handshake).
- file: `new WebSocket(wsUrl, ["access-token", token])` كما هو.

### `PreferencesContext.tsx`

- استُبدل شرط `localStorage.getItem("token")` في `loadPreferences` و`updatePreferences` بـ `isAuthenticated` من `useAuth` (يشمل الكوكي قبل تحميل المستخدم).

### `TwoFactorPanel.tsx`

- web: لا كتابة `refresh_token`؛ `setAuthToken` صارت no-op — يُستدعى `refreshUser()` فقط (الباك إند يضبط الكوكيز على استجابة `/2fa/enable`).
- file: كما هو.

### e2e specs

في `working-hours`, `personal-settings`, `inventory`, `appointments-drag`, `pos`: كل قراءة لـ `localStorage["token"]` استُبدلت بسحب `salonpro_access` من `page.context().cookies()` وتمريره إلى `page.evaluate` عند الحاجة. لم تُشغَّل هذه الاختبارات.

---

## الملفات المتغيرة

- `frontend/src/services/api.ts`
- `frontend/src/context/AuthContext.tsx`
- `frontend/src/context/SocketContext.tsx`
- `frontend/src/context/PreferencesContext.tsx`
- `frontend/src/features/security/components/TwoFactorPanel.tsx`
- `frontend/src/test/e2e/working-hours.spec.ts`
- `frontend/src/test/e2e/personal-settings.spec.ts`
- `frontend/src/test/e2e/inventory.spec.ts`
- `frontend/src/test/e2e/appointments-drag.spec.ts`
- `frontend/src/test/e2e/pos.spec.ts`
- `frontend/src/test/apiCookieAuth.test.ts` (جديد)

---

## الاختبارات

| الأمر | النتيجة |
|---|---|
| `cd frontend && npx vitest run src/test/apiCookieAuth.test.ts src/test/apiErrors.test.ts src/test/i18n.test.ts` | **42 passed** (3 ملفات) |
| `cd frontend && npx tsc --noEmit` | **نظيف** (0 أخطاء) |
| `cd frontend && npx vitest run src/test/personalSettings.test.tsx src/test/settingsGuards.test.tsx src/test/appearanceTab.test.tsx src/test/a11y/pos.test.tsx` | **44 passed** (فحص انحدار للملفات المتأثرة) |

الاختبار الجديد `apiCookieAuth.test.ts` يغطي الوظائف النقية: `authModeFor` (file فقط لـ `file:`)، `isUnsafeHttpMethod`، `readCookieValue` (متعدد الكوكيز، فك الترميز، غياب الكوكي، بادئة اسم مضللة، قيمة غير مشفرة صالحة، قراءة `document.cookie`)، `csrfHeadersFor` (web فقط + طرق غير آمنة + وجود الكوكي)، `isAuthTransportPath`، وأن `setAuthToken` في web لا تكتب `token` في `localStorage`، وأن `api.defaults.withCredentials === true`.

---

## ما تبقى / نقاط للتنسيق مع الباك إند

1. **WebSocket subprotocol:** `notifications.py` حاليًا يقبل الـ handshake دائمًا بـ `subprotocol="access-token"` حتى لو لم يطلبه العميل. المتصفح يرفض اتصالًا يعيد subprotocol لم يُطلب، ووضع الويب الجديد لا يرسل أي subprotocol. يجب أن يمرر الباك إند `subprotocol=None` عندما تكون المصادقة بالكوكي.
2. **CORS لأصل `file://`:** `withCredentials` على كل النسخ؛ في Electron أصل الصفحة `null` وهو غير مدرج في `allow_origins`. لم أضف origin لأن ذلك في نطاق الباك إند. إن كان مقصودًا تشغيل Electron عبر CORS العادي، يلزم السماح بـ `null` أو التعامل مع الطلبات من `file://`.
3. **Logout مع access منتهٍ:** إن كان كوكي access منتهيًا فالطلب قد يرد 401 قبل أن يمسح الخادم الكوكيز؛ الأفضل أن يمسحها الباك إند حتى عند access غير صالح.
4. **Electron** يبقى على Bearer + localStorage، بما فيه تغطية `2fa_enable`؛ لم يُختبر تشغيله هنا.
5. لم تُشغَّل اختبارات Playwright (تعليمات المهمة) ولا التشغيل الحقيقي للكوكيز في المتصفح؛ التغطية الآلية الحالية للوظائف النقية فقط.

---

## التراجع (Rollback)

كل التغييرات واجهة فقط. للعودة:

```powershell
cd C:\Users\Ahmed\Downloads\Salon-Management-Pro
git checkout -- frontend/src/services/api.ts frontend/src/context/AuthContext.tsx frontend/src/context/SocketContext.tsx frontend/src/context/PreferencesContext.tsx frontend/src/features/security/components/TwoFactorPanel.tsx frontend/src/test/e2e/working-hours.spec.ts frontend/src/test/e2e/personal-settings.spec.ts frontend/src/test/e2e/inventory.spec.ts frontend/src/test/e2e/appointments-drag.spec.ts frontend/src/test/e2e/pos.spec.ts
Remove-Item frontend/src/test/apiCookieAuth.test.ts
```

ملاحظة: ملفات `api.ts` وغيرها كانت نظيفة في `git status` قبل العمل، فـ `git checkout` يعيد حالتها الأصلية بدقة. الباك إند لم يُلمس.

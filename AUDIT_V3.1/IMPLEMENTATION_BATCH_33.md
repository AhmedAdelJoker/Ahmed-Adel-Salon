# IMPLEMENTATION BATCH 33 — نقل JWT من localStorage إلى كوكيز httpOnly

**التاريخ:** 2026-12-20
**الاعتماد:** طلب المستخدم «نقل JWT من localStorage».
**المرجع:** OWNER-32 (Low، موروث) في `AUDIT_V3.1/PAGE_AUDITS/owner-dashboard.md`.
**النطاق:** الباك إند (نقل الجلسة + CSRF + WebSocket) والواجهة (إزالة التوكن من localStorage في وضع الويب).

---

## 1) التصميم

وضعان لنقل الجلسة، بنفس سلطة التحقق:

| الوضع | الأصل | النقل | التخزين |
|---|---|---|---|
| `web` | http/https | كوكيز httpOnly يديرها الباك إند | لا توكنات إطلاقًا — `user` فقط |
| `file` | `file://` (Electron) | `Authorization: Bearer` | المسار القديم (الكوكيز لا تُرسل عبر أصل file غير الشفاف) |

### الباك إند
- **`app/core/auth_cookies.py`** (جديد): إصدار/مسح `salonpro_access` (HttpOnly، Path=/)، `salonpro_refresh` (HttpOnly، Path=/api/v1/auth)، `salonpro_csrf` (مقروءة للـ SPA). SameSite=Lax، و`Secure` حسب المخطط الفعلي (بما فيه X-Forwarded-Proto) أو بيئة الإنتاج.
- **`app/api/deps_auth.py`**: التوكن يُقرأ من هيدر Bearer أولًا ثم الكوكي. كل الفحوصات (التوقيع، النوع، jti denylist، إصدار التوكن، نطاق تسجيل 2FA) تمر على المسارين.
- **`auth.py`**: الدخول (بما فيه جلسة التسجيل المقيّدة)، التجديد (يقبل الكوكي أو الجسم)، وإتمام 2FA كلها تضبط الكوكيز. الخروج يلغي التوكنات المقدَّمة من الكوكي أو الهيدر ويمسح الكوكيز. `/sessions` و`/sessions/revoke-all` تقرأ التوكن من المصدرين.
- **`app/core/csrf.py`** (جديد) + التسجيل في `main.py`: double-submit — أي طلب غير آمن على `/api/v1` يحمل كوكي جلسة وبدون هيدر `X-CSRF-Token` مطابق لكوكي `salonpro_csrf` → 403. المعفى: مسار Bearer (ليس اعتمادًا محيطًا)، والطلبات بلا كوكي جلسة، و`/auth/login` (كوكي قديمة لا تقفل الدخول). CORS يسمح بالهيدر.
- **WebSocket**: يقبل كوكي `salonpro_access` بجانب subprotocol، ولا يعيد subprotocol لم يطلبه العميل (وإلا رفض المتصفح الـ handshake).

### الواجهة
- `api.ts`: `withCredentials` في وضع الويب فقط، هيدر CSRF للطلبات غير الآمنة، single-flight refresh بالكوكي، واستثناء مسارات login/logout/refresh من إعادة المحاولة.
- `AuthContext`: في الويب لا قراءة/كتابة توكنات؛ `loading` حتى جواب `/auth/me`، والاستعادة عند mount دائمًا، `isAuthenticated = Boolean(user)`، ومزامنة الخروج بين التابات عبر مفتاح `user`.
- `SocketContext`: `new WebSocket(url)` بلا subprotocol في الويب.
- `PreferencesContext`: يعتمد `isAuthenticated` بدل وجود التوكن.
- `TwoFactorPanel`: لا تخزين refresh_token في الويب.
- 5 ملفات e2e تقرأ `salonpro_access` من `context.cookies()` بدل localStorage.

## 2) النتائج قبل/بعد

| الأمر | النتيجة |
|---|---|
| `pytest` لحزمة المصادقة/الأمان/CSRF (10 ملفات، منها 11 اختبارًا جديدًا) | **126 passed** |
| `vitest` لـ apiCookieAuth + apiErrors + i18n + ownerReportsDashboard | **66 passed** |
| `tsc --noEmit` | نظيف |
| Playwright a11y: extra-pages + owner (3 مقاسات) | **5 passed**، 0 مخالفات axe |
| Playwright a11y: narrow viewport 360/320 | **4 passed** (بعد انتظار نافذة rate-limit لتسجيل دخول E2E كما كان سابقًا) |

### فحص حي في المتصفح (Playwright فعلي على 5173/8000)
- بعد الدخول: `localStorage: {token: null, refresh_token: null, userPresent: true}`.
- الكوكيز: `salonpro_access` HttpOnly Path=/، `salonpro_refresh` HttpOnly Path=/api/v1/auth، `salonpro_csrf` غير HttpOnly.
- CSRF: `POST /auth/refresh` بدون الهيدر → **403**، معه → **200**.
- WebSocket: **open** بالمصادقة عبر الكوكي فقط.
- الخروج: 200 ومسح الكوكيز الثلاثة (بما فيها ذا المسار المقيّد).

## 3) التراجع

- واجهة: `git checkout --` للملفات المذكورة في `AGENT_REPORTS/jwt-cookie-frontend.md` وحذف `apiCookieAuth.test.ts`.
- باك إند: إزالة `auth_cookies.py` و`csrf.py` وتسجيل الوسيط، وإرجاع `deps_auth.py`/`auth.py`/`notifications.py`/`main.py`، وحذف `test_auth_cookies.py`، وإرجاع مسح الكوكيز في الاختبارات الثلاثة المعدّلة.
- لا migrations ولا تغييرات مخطط أو بيانات.

## 4) حدود معروفة

- **Electron على `file://`** يبقى على Bearer + localStorage: الكوكيز SameSite لا تُرسل عبر أصل `file://` غير الشفاف؛ الحل الكامل يحتاج تخزينًا آمنًا في العملية الرئيسية (safeStorage عبر IPC) كنطاق مستقل.
- `test-results-auth/*.json` ملفات حالة مولّدة تتضمن الكوكيز الآن.

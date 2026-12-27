# Electron Manual Checklist — التحقق اليدوي على جهاز Windows حقيقي

> الغرض: تغطية ما لا يمكن محاكاته كاملًا في وضع التطوير (الـ shell هنا يحمّل `http://localhost:5173`، بينما النسخة المحزَّمة تحمّل `file://` وتستخدم `auth-session.bin` وsubprotocol الـ WebSocket).
> المرجع الآلي: `AUDIT_V3.1/AGENT_REPORTS/electron-live-smoke.md` (PASS على وضع dev).
> لا تطبع أبدًا محتوى `auth-session.bin` أو قيم التوكنات؛ افحص الوجود والنتيجة فقط.

## المتطلبات المسبقة

- جهاز Windows 10/11 حقيقي، نسخة portable مبنية (`npm run electron:build`) أو مثبتة.
- حساب اختبار قابل للرمي (مثل `e2e_owner` / `E2eOwner!2026` من `backend/scripts/seed_e2e_users.py`) — لا تختبر على حساب مالك حقيقي.
- الباك إند يعمل على `127.0.0.1:8000` أو التطبيق يشغّل باك إنده الخاص.
- DevTools: `Ctrl+Shift+I` (يفتح تلقائيًا في وضع dev فقط).
- مسار بيانات الجلسة في ويندوز:
  ```powershell
  # ابحث عن الملف بدل افتراض اسم واحد: اسم التطبيق يختلف بين dev والنسخة المحزَّمة
  Get-ChildItem "$env:APPDATA" -Recurse -Depth 1 -Filter auth-session.bin -ErrorAction SilentlyContinue |
    Select-Object FullName, Length, LastWriteTime
  ```
  (`app.getPath('userData')` = `%APPDATA%\<app name>`؛ في dev الاسم `salon-management-pro`، وفي النسخة المحزَّمة غالبًا `Salon Management Pro`.)

---

## 1) تسجيل الدخول

- [ ] شغّل التطبيق المحزَّم. المتوقع: نافذة تظهر خلال ثوانٍ، صفحة `/login`، بلا شاشة سوداء.
- [ ] بلا بيانات دخول، سجّل `e2e_owner` / `E2eOwner!2026`.
- المتوقع:
  - [ ] الانتقال إلى لوحة المالك (`#/owner` أو الصفحة الرئيسية حسب الدور).
  - [ ] لا رسالة خطأ، ولا حلقة إعادة توجيه إلى `/login`.
  - [ ] في `%APPDATA%\<app>\logs\electron.log` (أو `SalonPro_External\logs\electron.log`) لا شيء عن فشل التخزين الآمن.
- سجّل: النتيجة واسم المسار الظاهر في السجل.

## 2) `localStorage` خالٍ من التوكنات

- [ ] في DevTools → Console:
  ```js
  ({ token: localStorage.getItem('token'),
     refresh: localStorage.getItem('refresh_token'),
     user: localStorage.getItem('user') ? 'present' : 'absent',
     keys: Object.keys(localStorage) })
  ```
- المتوقع:
  - [ ] `token = null`
  - [ ] `refresh = null`
  - [ ] `user = 'present'` (كائن فيه `id` و`role` و`username`)
  - [ ] `keys` لا تحتوي `token` ولا `refresh_token` (مفاتيح أخرى مثل `2fa_*` أو تفضيلات مسموحة).

## 3) `auth-session.bin` موجود ومشفّر

- [ ] ابحث عن الملف بالأمر أعلاه. المتوقع: موجود، حجمه بضع مئات من البايتات (ليس فارغًا).
- [ ] افحص أنه لا يحتوي نصًا صريحًا (لا تطبع المحتوى):
  ```powershell
  $f = (Get-ChildItem "$env:APPDATA" -Recurse -Depth 1 -Filter auth-session.bin -ErrorAction SilentlyContinue |
        Select-Object -First 1).FullName
  $bytes = [System.IO.File]::ReadAllBytes($f)
  $text  = [System.Text.Encoding]::UTF8.GetString($bytes)
  "path=$f size=$($bytes.Length)"
  "has-eyJ=$($text.Contains('eyJ'))"
  "has-accessTokenKey=$($text.Contains('accessToken'))"
  ```
- المتوقع:
  - [ ] `has-eyJ=False`
  - [ ] `has-accessTokenKey=False` (JSON مشفّر بالكامل عبر DPAPI)
  - [ ] لا يظهر أي جزء من التوكن إن التقطته من DevTools → Network استجابة `/auth/login` (قارن أول 20 حرفًا فقط، دون طباعتها في تقرير).
- ملاحظة: على Windows يستخدم Electron `safeStorage` عبر DPAPI. إذا ظهر في السجل `[SecureToken] OS encryption unavailable` فهذه إشارة BLOCKED تحتاج فحصًا (سياسة مؤسسية، جلسة بلا ملف تعريف، أو بيئة خدمة).

## 4) استعادة الجلسة

- [ ] أعد تحميل الصفحة (`Ctrl+R`). المتوقع: تبقى داخل التطبيق (ليس `/login`)، و`user` موجود.
- [ ] أغلق التطبيق تمامًا ثم أعد تشغيله. المتوقع:
  - [ ] الدخول مباشرة إلى مساحة المستخدم دون إعادة كتابة كلمة المرور.
  - [ ] `localStorage.token` و`refresh_token` ما زالا `null`.
  - [ ] `auth-session.bin` موجود ولم يتغير محتواه إلى نص صريح.
- [ ] (اختبار سلبي) امسح الملف ثم أعد التشغيل. المتوقع: يطلب تسجيل الدخول مجددًا بدل أن ينهار.

## 5) تسجيل الخروج

- [ ] اضغط زر الخروج (الشريط الجانبي أو قائمة الحساب).
- المتوقع:
  - [ ] الانتقال إلى `/login`.
  - [ ] `auth-session.bin` محذوف (أعد أمر البحث: لا نتائج).
  - [ ] `localStorage.getItem('user') === null` و`token`/`refresh_token` `null`.
  - [ ] إعادة فتح التطبيق لا تعيد الدخول تلقائيًا.

## 6) WebSocket للإشعارات

- [ ] سجّل الدخول. في DevTools → Network → WS تحقق من الاتصال إلى:
  `ws://127.0.0.1:8000/api/v1/notifications/ws/{user_id}` (أو عبر الأصل الحالي ثم بروكسي Vite).
- المتوقع:
  - [ ] حالة الاتصال `101 Switching Protocols` ثم `OPEN`.
  - [ ] في نسخة `file://`: `Sec-WebSocket-Protocol: access-token` (يظهر الطلب ببروتوكولين: `access-token, <token>`)، لأن الكوكيز لا تعمل على أصل معتم.
  - [ ] عند إحداث إشعار (مثل عملية في النظام تنتج اشعارًا للمستخدم) تصل رسالة JSON وتزيد شارة الإشعارات.
  - [ ] عند إعادة تشغيل الباك إند يعيد العميل المحاولة تلقائيًا (backoff حتى 10 ثوانٍ) بدل أن يبقى ميتًا.
- بديل سريع من Console (دون طباعة التوكن):
  ```js
  const u = JSON.parse(localStorage.getItem('user'));
  const id = u.id || u.user_id || u.employee_id;
  const ws = new WebSocket(`ws://127.0.0.1:8000/api/v1/notifications/ws/${id}`);
  ws.onopen = () => console.log('WS OPEN');
  ws.onclose = (e) => console.log('WS CLOSED', e.code, e.reason);
  ```
  المتوقع `WS OPEN`، وليس `4401` (بلا توكن) ولا `4403` (أصل/مستخدم غير مسموح).

## 7) المصادقة الثنائية (2FA)

- [ ] بحساب اختبار: فعّل TOTP من الإعدادات → الأمان، وامسح الـ QR بتطبيق مصادقة.
- المتوقع أثناء التفعيل:
  - [ ] تأكيد الكود يعيد جلسة كاملة، وتُخزَّن توكناتها مشفّرة.
  - [ ] `localStorage` بلا `token`/`refresh_token`.
- [ ] سجّل الخروج ثم سجّل الدخول بكلمة المرور فقط. المتوقع: يظهر حقل الكود أحادي الاستخدام بدل رسالة عامة.
- [ ] أدخل كودًا خاطئًا. المتوقع: رفض واضح، بلا دخول.
- [ ] أدخل كودًا صحيحًا. المتوقع: دخول كامل، و`auth-session.bin` محدّث ومشفّر.
- [ ] (إن كان حسابك جديدًا ومطلوبًا تفعيل إلزامي) تحقق أن الجلسة المقيّدة لا تفتح باقي الصفحات ولا تشغّل الـ WS، وأن صفحة التفعيل وحدها متاحة.

## 8) الطباعة (الإيصال الحراري)

- [ ] الإعدادات → المتجر (`/owner/settings?tab=shop`): بدّل المعاينة بين «رقمي» و«80 مم» و«58 مم».
- المتوقع:
  - [ ] العرض يتغير فعليًا (عرض الإيصال 58/80 مم) ويطابق بيانات المتجر المحفوظة (الاسم، الهاتف، العنوان، العملة، الضريبة).
  - [ ] زر الطباعة يفتح حوار الطباعة في النظام، وإلغاؤه لا يكسر الصفحة.
- [ ] من الـ POS: أنشئ عملية بيع تجريبية ثم اطبع الإيصال الحراري. المتوقع:
  - [ ] إيصال يحتوي رقم الفاتورة والتاريخ والبنود والإجمالي والضريبة.
  - [ ] لا حوار عالق، ولا خطأ `printReceipt is not a function`.
  - [ ] إعادة الطباعة من «آخر الفواتير» تعمل.
- [ ] (ماكينة حرارية حقيقية، إن وُجدت) تأكد من الاتصال الصحيح بالمنفذ/الجسر ومن محاذاة الأسطر. إن لم توجد ماكينة، سجّل «معاينة فقط» ويكفي.

## 9) التحديث

- [ ] تحقق أن مجلد `updates` بجانب بيانات التطبيق موجود (مثل `SalonPro_External\updates`).
- [ ] بلا `version.json`: أعد تشغيل التطبيق. المتوقع: لا حوار تحديث، ولا خطأ.
- [ ] ضع `version.json` بإصدار أعلى + `update-x.y.z.zip` بلا توقيع صالح. المتوقع: رفض، ويظهر في السجل:
  `[Updater] check failed ...` أو رسالة توقيع/هاش غير صالح، ولا يُثبَّت شيء.
- [ ] كرر بهاش خاطئ. المتوقع: `Update artifact hash mismatch` ولا تثبيت.
- [ ] كرر بملف موقّع صحيحًا بمفتاح `update-public-key.pem`. المتوقع:
  - [ ] حوار «تحديث متوفر: x.y.z» مع خيار «لاحقاً».
  - [ ] «لاحقاً» يترك التطبيق على حاله.
  - [ ] «تحديث الآن» يفك ويستبدل ويعيد التشغيل على الإصدار الجديد.
- [ ] تحقق أن التطبيق لا يقبل تحديثًا من مصدر غير المجلد الخارجي المحدد، وأنه لا يعمل إن غاب المفتاح العام.

---

## قالب تسجيل النتيجة

| الخطوة | PASS/FAIL | ملاحظات/دليل |
|---|---|---|
| 1. الدخول | | |
| 2. localStorage | | |
| 3. auth-session.bin مشفّر | | |
| 4. استعادة الجلسة | | |
| 5. الخروج | | |
| 6. WebSocket | | |
| 7. 2FA | | |
| 8. الطباعة | | |
| 9. التحديث | | |

إن فشل أي بند، أرفق: الخطوة، السلوك المرصود، مقتطف السجل الحرفي (دون أسرار)، واسم المسار/الملف.

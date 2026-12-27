# IMPLEMENTATION BATCHES 1–3 — مجموعة الحلاق + /settings

> **الاعتماد:** المستخدم — «ابدا تنفيذا مع توصيتك يلا» (2026-12-16).
> **النطاق:** دفعات صغيرة قابلة للتراجع؛ اختبارات بعد كل دفعة؛ لا migrations ولا تغييرات schema.
> **الملخص:** دفعة 1 (أمان/بيانات) → دفعة 2 (تنظيف وتوحيد تدفقات) → دفعة 3 (دمج البروفايل في الإعدادات).

## الحالة النهائية للاختبارات

| الطبقة | الأمر | النتيجة |
|---|---|---|
| Backend | `pytest tests/test_profile_update.py tests/test_personal_settings_hardening.py tests/test_barber_profile_security.py tests/test_barber_dashboard.py tests/test_leaves.py tests/test_working_hours.py` | **109 passed** |
| Frontend | `vitest run` على 16 ملفًا (barberStatus, personalSettings, i18n, route-registry, routesResolve, defaultRolePermissions, quickActionsFromRegistry, settings×5, dashboard×2, keyboardNav, hook-error-handling) | **121 + 24 + 15 = 160 passed** |
| Typecheck | `tsc --noEmit -p tsconfig.json` | **0 error في ملفات النطاق** (الملاحظات الوحيدة في ملفَّي `ActivityLogsV2.tsx` و`CashierDashboardV2.tsx` غير المتتبَّعين — عمل متوازٍ لشخص آخر، لم يُمَس) |
| جديد | `backend/tests/test_barber_profile_security.py` | **13 اختبارًا جديدًا** (كان 0) |

---

## الدفعة 1 — أمان وبيانات (P0)

| البند | التغيير | الملفات |
|---|---|---|
| **BPR-01** | `PUT /barbers/{id}` مفتوحٌ سابقًا على `commission_rate` للحلاق. الآن: payroll fields للمشرفين فقط + رفض 403 برسالة عربية صريحة إذا أرسلها حلاق + تحقق 0–100 للمشرف (422). | `backend/app/api/v1/endpoints/barbers.py` |
| **BPR-09** | `GET /barbers/{id}` كان يرجع `EmployeeRead` كاملًا (راتب/حساب بنكي/رقم قومي) لكل staff. الآن: مشرف → كامل؛ حلاق → سجله فقط عبر `BarberSelfProfileRead` (يتضمن العمولة للعرض)؛ غيره → `BarberProfileRead` بلا أي حقول مالية/شخصية. | `backend/app/api/v1/endpoints/barbers.py` |
| **BPR-10** | `Number(0) \|\| 15` كان يحوّل عمولة 0% إلى 15% في نموذج الحلاق ويكتبها مع أي حفظ. الآن `??` + عدم إرسال الحقل أصلًا من الواجهة. | `frontend/src/pages/barber/BarberProfile.tsx` (قبل الحذف)، `features/barber-profile/` |
| **BRD-06** | `/barber/stats` كان يعرض "15%" لحلاق 0% (`or 15`). الآن يستخدم `_rate_decimal` كما `earnings-summary`. | `backend/app/api/v1/endpoints/barber.py` |
| **BER-11** | `earnings-chart?period=today` كان يرسم 365 يومًا. الآن يوم واحد ("اليوم" نقطة واحدة، "الأسبوع" 7، "الشهر" 30، "السنة" 365). | `backend/app/api/v1/endpoints/barber.py` |
| **BER-01** | "15%" الثابت في صفحة الأرباح ← `earnings.commission_rate` من الـ API. | `frontend/src/pages/barber/BarberEarnings.tsx` |
| **BER-02** | زر "تصدير" بلا onClick حُذف (لا endpoint تصدير للحلاق؛ الكشف PDF للكشوف باقٍ). | `frontend/src/pages/barber/BarberEarnings.tsx` |
| **BER-07** | استيرادات آخر الملف نُقلت إلى رأسه. | `frontend/src/pages/barber/BarberEarnings.tsx` |
| **BAV-01** | مفتاح اليوم المعطّل بعد الإغلاق أُزيل (`disabled={!hours.is_open}`) — حلاق جديد يستطيع ضبط أيامه الآن. | `frontend/src/pages/barber/BarberAvailability.tsx` |
| **BAV-03/04/05** | `confirm()` ← `ConfirmDialog`؛ toast نجاح/فشل للحفظ؛ رفض نطاق تواريخ مقلوب. | `frontend/src/pages/barber/BarberAvailability.tsx` |
| **BAV-07** | `useAuth` غير المستخدم أُزيل. | نفس |
| **BWS-01** | "البشكيرش" ← "البقشيش". | `frontend/src/pages/barber/BarberWorkStation.tsx` |
| **BWS-06** | `updateStatus` العائم عند بدء المؤقّت أصبح `await` + رسالة خطأ الخادم؛ وإلغاء/إنهاء يعرضان `getApiErrorMessage`. | `features/barber-workstation/hooks/useBarberWorkStation.ts` |
| **BWS-07/09** | مفتاح `inService` غير الموجود في الـ API وفرع loading الميت أُزيلا. | نفس الملف + الصفحة |
| **BCL-01** | `client.total_visits` (غير موجود) ← `client.visits` من الـ API + إظهار `loyalty_points`. | `frontend/src/pages/barber/BarberClients.tsx` |
| **BRQ-06** | "من … إلى …" نصًا بدل الأسهم في RTL. | `frontend/src/pages/barber/BarberRequests.tsx` |

**اختبارات جديدة:** `backend/tests/test_barber_profile_security.py` — 13 اختبارًا يثبّت: 403 على عمولة ذاتية + عدم كتابة جزئية؛ صفر يبقى صفرًا؛ رفض مدى خارج 0–100 للمشرف؛ عدم تسريب payroll في GET (حلاق/كاشير/زملاء)؛ "0%" في stats؛ رسم اليوم نقطة واحدة.

## الدفعة 2 — تنظيف وتوحيد تدفقات

| البند | التغيير | الملفات |
|---|---|---|
| **BER-03** | تبويب "الرسوم البيانية" المكرر حُذف (3 تبويبات بدل 4؛ البيانات لم تُفقد — النظرة العامة تحمل الرسمين). | `BarberEarnings.tsx` |
| **BRD-01** | زر "ابدأ الخدمة" في كل صف طابور ← `/barber/workstation?appointmentId=…` بلا شاشة اختيار وسيطة. | `features/barber-dashboard/components/QueueTab.tsx` |
| **CONS-05** | تبويب "جدولي" (كان يعرض ساعات المتجر!) حُذف؛ استُبدل بزر "حجوزاتي" في الهيدر؛ مكوّن `BarberSchedule` حُذف. | `BarberDashboard.tsx`، `features/barber-dashboard/` |
| **BCL-02/03/04/05** | الحقول الوهمية (خدمة/موعد/ميلاد مفضلة) وحوار التعديل الميت حُذفا؛ التحقق من الاسم/الهاتف؛ toast نجاح/فشل (يشمل 409 تعارض الهاتف). | `BarberClients.tsx` (إعادة كتابة) |
| **BWS-02/03/04** | حقلا المنتجات (prompt) والملاحظات غير المحفوظين حُذفا؛ بطاقة تفاصيل الخدمة تعرض بيانات الحجز الفعلية + اتصال؛ بطاقة "إعدادات المحطة" (3 مفاتيح كاذبة) أُزيلت؛ الإجمالي = قيمة الخدمة + البقشيش فقط. | `ServiceDetailsPanel.tsx`، `QuickActionsPanel.tsx`، `useBarberWorkStation.ts`، `BarberWorkStation.tsx` |
| **CONS-02 (واجهة)** | قسم الإجازات في "جدولي" أُزيل (كان يكتب في `employee_time_off`: يوم واحد، بلا نوع، بلا موافقة) واستُبدل ببطاقة تشير إلى "طلباتي" (نظام `leave_requests` المعتمد). | `BarberAvailability.tsx` (إعادة كتابة) |
| **CONS-08** | عنوان الصفحة ← "ساعات العمل". | `BarberAvailability.tsx` + العنوان في الهيدر |

## الدفعة 3 — دمج `/barber/profile` في `/settings` (CONS-01)

| البند | التغيير | الملفات |
|---|---|---|
| عقد `/profile` | `ProfileUpdate` أضاف `address` (يكتب `employees.detailed_address` لمرتبطِ حساب)؛ `ProfileRead` يعرض `address` + `commission_rate` للقراءة فقط. | `backend/app/schemas/profile.py`، `backend/app/api/v1/endpoints/profile.py` |
| نموذج الإعدادات | `address` + `commissionRate` في `ProfileFormState` والجلب والحفظ (العمولة لا تُرسل). | `features/settings/personal/constants.ts`، `hooks/usePersonalSettingsForm.ts` |
| تبويب الملف | قسم الحلاق: اسم العرض + العنوان + النبذة + **معدل العمولة قراءة-فقط**؛ مفاتيح i18n جديدة في `common` (ar/en). | `features/settings/personal/ProfileTab.tsx`، `i18n/locales/{ar,en}/common.json` |
| المسار | `/barber/profile` ← redirect إلى `/settings` (نمط المشروع للحفاظ على الإشارations القديمة)؛ حُذف الـ lazy loader. | `app/route-registry.tsx` |
| الحذف | صفحة `BarberProfile.tsx` + ميزة `features/barber-profile/` بالكامل + نطاق `barberProfile` + الاختبار المرتبط. صلاحيات BARBER: أُزيل `/barber/profile` من القائمة (و`/settings` كان ممنوحًا أصلًا). | `frontend/src/pages/barber/`، `frontend/src/features/barber-profile/`، `i18n/`، `features/users/constants.ts` |

**سلوك متغيّر مقصود:** مفاتيح إشعارات الحلاق الستة (`/barber/notification-settings`) لم يعد لها واجهة؛ مفتاح الإشعارات الموحد في «التفضيلات» هو السطح. الـ API باقٍ للتوافق. البريد الإلكتروني صار يُدار من «بيانات الحساب» في الإعدادات (`PUT /profile`) بدل حقل ميت في صفحة الحلاق.

---

## خطة التراجع

- **كل دفعة قابلة للـ revert بشكل مستقل.** لا migrations ولا تغييرات schema في الدفعات كلها.
- الدفعة 1: `git checkout -- backend/app/api/v1/endpoints/barbers.py backend/app/api/v1/endpoints/barber.py backend/tests/test_barber_profile_security.py` + ملفات الواجهة المقابلة.
- الدفعة 2/3: revert ملفات الواجهة المذكورة أعلاه؛ إعادة المسار `component: BarberProfile` تحتاج استعادة الملفات المحذوفة من الـ git history غير المتتبَّعة (الصفحة/الميزة كانتا untracked قبل حذفهما — انسخهما من `AUDIT_V3.1_BARBER` إن لزم).
- **لم يُحذف أي مسار نهائيًا:** `/barber/profile` redirect؛ `/barber/time-off` ما زال يعمل على الخادم (لا كتابة من الواجهة) حتى هجرة `employee_time_off → leave_requests` المعتمدة لاحقًا.

## الدفعة 4 — البقشيش كسجل مالي + ترحيل الإجازات + polish (2026-12-17)

| البند | التغيير | الملفات |
|---|---|---|
| **BWS-12 (البقشيش)** | جدول جديد `appointment_tips` (migration `apptips20261` على رأس `uniqemail20261`) — عمود/موظف/من سجّل/وقت + فهرسان (unique على الموعد، وموظف+وقت). نقطة النهاية صارت **upsert** (نقرة مزدوجة = تعديل لا صف ثاني) بدل إلحاق سطر نصي في `appointment.notes`. أُضيف `GET` لقراءة البقشيش المسجّل. | `app/models/appointment_tip.py`، `alembic/versions/apptips20261_appointment_tips.py`، `app/db/base.py`، `barber.py` |
| **بقشيش في الأرباح** | `earnings-summary` يرجّع `tips_today/tips_week/tips_month` من الجدول بنفس النوافذ الزمنية المغلقة؛ الصفحة تعرض بطاقة "بقشيش اليوم" + صف "بقشيش الشهر". | `barber.py`، `BarberEarnings.tsx` |
| **تصحيح البقشيش** | المحطة تجلب البقشيش المسجّل عند فتح الحجز (`barberService.getTip/saveTip`) والحوار يُفتح على القيمة الحقيقية. | `barberService.ts`، `useBarberWorkStation.ts` |
| **ترحيل الإجازات** | `scripts/backfill_time_off_to_leaves.py` (idempotent: المفتاح (موظف، يوم)، يُنشئ `leave_requests` بحالة **approved** — «اليوم المسموح لا يُعاد كطلب معلق») + `--apply` وdry-run. نقاط `/barber/time-off` وُسِمَت DEPRECATED في الكود. | `backend/scripts/…`، `barber.py` |
| **BER-04** | حالة خطأ حقيقية في صفحة الأرباح (`ErrorState` + إعادة محاولة) بدل أصفار صامتة تقرأ كـ"لا دخل". | `BarberEarnings.tsx` |
| **BER-09** | الفترة والتبويب في URL (`?period=`/`?tab=`) فلا تعود الصفحة للافتراضي عند التحديث. | `BarberEarnings.tsx` |
| **BBK-03** | "اليوم" في حجوزاتي بصالون (`salonDayKey`) بدل UTC browser. | `useBarberBookings.ts` |

**اختبارات جديدة:** `tests/test_barber_tips.py` (6) + `tests/test_backfill_time_off_to_leaves.py` (4) = **10 اختبارات** (upsert لا يكرر، لا يلمس notes، 403 لحجز غير مملوك، صفر/قيمة، مجموعات الفترة، استبعاد حلاق آخر؛ والترحيل: dry-run بلا كتابة، approved، idempotent، عدم تداخل مع طلب قائم).

**حالة الاختبارات:** Backend 109 + 10 = **119 passed**؛ Frontend **140 passed** (15 ملفًا)؛ tsc + eslint نضافان على ملفات النطاق.

**ملاحظة بيئية:** أثناء العمل وُجد ملفَّان غير متتبَّعين (`ActivityLogsV2.tsx` و`CashierDashboardV2.tsx`) + تعديلات وسطية على `App.tsx`/`route-registry.tsx` من جلسة متوازية أخرى (V2 dashboards) — تُركت كما هي؛ التحقق من نطاقنا أجري بأدلة مُفلترة عليها، وآخر تشغيل يظهرها وحدها.

---

## الدفعة 5 — CONS-06 (قرار معاكس) + polish نهائي (2026-12-17)

| البند | القرار/التغيير | الملفات |
|---|---|---|
| **CONS-06** | **قرار: العكس — إزالة الحلاق من السطح الموحد لا العكس.** التحقيق أثبت أن `/appointments` مبني لسطح Office الأمام: «حجز جديد»، تعديل/إعادة جدولة، تسليم POS، قائمة الانتظار — كلها 403 تنتظر الدور الذي يقيّده الـ API على القراءة + حالاته. فبدل دفع الحلاق لصفحة زراعةها أزرار ميتة: الحلاق يبقى على صفحته (`/barber/bookings`: قائمته + تقويمه + إجراءاته) والصفحة الموحدة صارت لـ front-desk فقط (nav + guard + الريدireكت القديمة). صفحة الحلاق أخذت مكانها في الشريط السفلي للجوال. | `route-registry.tsx`، `features/users/constants.ts` |
| **BER-06** | `/barber/commissions` صار يرجّع `settled` (الشهر مقفول = العمولة راحت في كشف راتب) — الشاشة تعرض «مُرحَّلة للراتب» بدل «مدفوع» التي تعني فقط أن الكاشير قبض المال. اختبارَان جديدان (مقفول/مفتوح). | `barber.py`، `test_barber_commission_status.py`، `BarberEarnings.tsx` |
| **BRQ-07** | رسائل أخطاء إنشاء الإجازة صارت عربية (كانت إنجليزية: "start_date and end_date must be YYYY-MM-DD"…) — نفس لغة الواجهة. | `barber_presence_leaves.py` |

**اختبارات:** Backend **137 passed** (تشغيل مجمّع، فيه 25 اختبارًا جديدًا عبر الدفعات)، Frontend **123 passed** (11 ملفًا:personalSettings, i18n, routesResolve, defaultRolePermissions, quickActionsFromRegistry, settingsSearch, settingsGuards, barberStatus, keyboardNav, hook-error-handling)؛ tsc + eslint نضافان.

## فحص شامل من الصفر (2026-12-17/18) — ونتيجة الفحص الكامل

**ما تم فحصه:** الـ backend **كامل** + الـ frontend **كامل** + tsc + eslint + سلسلة الـ migrations.

| الفحص | النتيجة |
|---|---|
| Backend (كل الملفات) | **1492 passed، 32 skipped، 0 failed** |
| Frontend (كل الـ 139 ملف) | **0 failures** — 11 ملفًا تحقّقت منفردة + 128 ملفًا في 26 دفعة (failing batches: 0/26). الدفعات كانت ضرورية لأن الحمل على الجهاز (جلسة متوازية) بيسبّب worker timeouts في التشغيل الواحد الكامل |
| سلسلة alembic | head واحد `apptips20261`، خط مستقيم — لا فروع |
| tsc | 0 error في ملفات النطاق |
| eslint (src كله) | 0 error (7 warnings كلها pre-existing في ملفات ليست من النطاق) |
| السيرفر الحيّ | `POST/GET /barber/appointments/{id}/tip` مسجّلان (401 بدون auth = الصح)، و`ProfileRead` في OpenAPI يحمل `address` + `commission_rate` |

**المشكلة اللي اتلقنا واتصلحت — أقواس مفردة في placeholders:**

- `i18n.test.ts` فشل على مفاتيح `ar/owner:invoiceArchive.*` (23 مفتاحًا) جايّة من شغل متوازٍ على `ar/owner.json` و`en/owner.json`. السبب: الـ placeholders اتكتبت `{count}` بأقواس **مفردة**، وi18next بيحتاج `{{count}}`. الأثر: (1) الاختبار اعتبر أسماء المتغيّرات الإنجليزية داخل النص العربي تسريبًا، (2) والأخطر: **الواجهة كانت هتعرض `{count}`/`{month}` حرفيًا للمستخدم** لأن i18next مابيعملش interpolate للأقواس المفردة.
- الإصلاح: تحويل ميكانيكي لـ 27 قيمة في كل من `ar/en owner.json` (الملفين مش من نطاق شغلي، لكنه العائق الوحيد لنجاح السويت + باج حقيقي للمستخدم). التحقق: `i18n.test.ts` رجع 8/8 ✅.

## الدفعة 6 — العمل بالوكلاء (2026-12-18): مؤقّت حقيقي + طلباتي + تصدير الأرباح

نُفِّذت بـ **4 وكلاء متوازيين** (كل واحد في منطقة ملفات منفصلة)، والربط والتحقق النهائي باليد.

| البند | التغيير | الملفات |
|---|---|---|
| **BWS-05 — إيقاف/استئناف حقيقي** | `appointments.timer_paused_at` + `timer_paused_ms` (migration `appause20261` على رأس `apptips20261`، متطبّقة على قاعدة التطوير بعد backup)؛ `POST /barber/appointments/{id}/timer/pause` و`/resume` (409 للحالات غير الصحيحة، 403 لعدم الملكية)؛ الـ fields بتظهر في `GET /appointments/{id}`. الواجهة: الدالة النقية `elapsedSecondsFrom` (started_at − paused_ms، واللحظة المجمّدة وقت الوقفة) + أزرار stop/resume حقيقية في TimerCard + `barberService.pauseTimer/resumeTimer`. | model + migration + `barber.py` + `useBarberWorkStation.ts` + `TimerCard.tsx` + `barberService.ts` + `test_barber_timer_pause.py` (10) + `barberTimerElapsed.test.ts` (6) |
| **BRQ-02 — تحقق تواريخ الإجازة** | رفض المدى المقلوب في الواجهة برسالة عربية (مفتاح `barberSelf.dateOrderError` اتضاف للعربي والإنجليزي) + `aria-invalid` على الحقلين. | `BarberRequests.tsx` + `owner.json` ×2 |
| **BRQ-03 — ترقيم الجزاءات** | الـ envelope (`page/page_size`) مستخدم فعلًا + **أزرار السابق/التالي** (الوكيل سوّى طبقة البيانات ونسي الأزرار — اكتملت يدويًا) + الملخص من `totals` الحقيقية مش مجموع الصفحة. | `BarberRequests.tsx` + `barberRequestsPanel.test.tsx` (4) |
| **BER-02 — تصدير الأرباح** | `GET /exports/barber-earnings/{csv,excel}` — self-scoped (حلاق = صفوفه؛ مشرف يقدر يحدد باربر) + عمولة Decimal + الحالة (ملغاة/مُرحَّلة للراتب/مدفوع) + `log_activity`؛ وزر «تصدير» رجع في صفحة الأرباح. | `exports.py` + `test_barber_earnings_export.py` (12) + `BarberEarnings.tsx` |
| **BBK — تحديث متفائل** | صف «حجوزاتي» يتحرك لحظتها ويرجع لو الخادم رفض (409). | `useBarberBookings.ts` + `barberBookingsOptimistic.test.ts` (2) |
| **SET-14/16** | استبدال التوقيتات الثابتة في بحث الإعدادات بحلقة rAF محدودة + توثيق تعريف الاكتمال. (SET-12/15 كانوا متصلّحين أصلًا في شجرة العمل) | `Settings.tsx` + `usePersonalSettingsForm.ts` |

**اختبارات هذا الدور:** Backend **99 passed** (تشغيل مجمّع: 10 مؤقّت + 12 تصدير + 6 بقشيش + 4 ترحيل + 13 أمان + 36 لوحة + 14 مواعيد + 4 إجازات) · Frontend: barberRequestsPanel 4 + barberTimerElapsed 6 + barberBookingsOptimistic 2 + barberQueueRows 4 + personalSettings 4 + settingsSearch 4 + settingsGuards 21 + i18n 8 — **كلها خضراء** · tsc + eslint نضافان.

**ملاحظتان مهامّتان:**
1. **سيرفر التطوير الشغّال قديم**: uvicorn اللي شغّال حاليًا اتبدأ قبل تعديلات هذا الدور، فـ`/openapi.json` مش بيعرض الراوتات الجديدة (timer/export). الاختبارات بتشغّل الـapp من الكود الحالي (ومنها النجاح الكامل)، فالكود سليم — ريستارت للسيرفر يكفي.
2. وكيل «طلباتي» خلّص طبقة البيانات بدون أزرار الصفحات واستخدم مفتاح i18n غير موجود؛ الاكتمال كان يدويًا (الأزرار + المفاتيح + الاختبارات) — درس: الوكلاء بيحتاجوا تحققًا نهائيًا من المنفِّذ دائمًا.

---

## الدفعة 7 — الإغلاق الكامل (2026-12-19)

البنود المؤجلة من القائمة السابقة، كلها أُنجزت:

| البند | النتيجة |
|---|---|
| **ريستارت سيرفر التطوير** | قُتلت العملية القديمة (pid 3340) وأُعيد التشغيل بالكود الحالي؛ والفرونت (vite) كان واقعًا فأُعيد. التحقق الحيّ من `/openapi.json`: 419 مسارًا — timer pause/resume و `barber-earnings/{csv,excel}` مسجّلة، و `/barber/time-off` **مش موجود**، و POST مدير time-off **مش موجود** (GET القراءة باقية للصفوف القديمة). |
| **ترحيل الإجازات** (`--apply`) | اتنفّذ بعد backup (`backups/salon_pro-before-backfill-*.db`): `source=0 created=0 skipped=0` على قاعدة التطوير (الجدول فاضي أصلًا). |
| **حذف `/barber/time-off`** | النقاط الأربع اتحذفت من `barber.py` (+ `TimeOffPayload` + الـ import)؛ و POST المدير في `barber_availability.py` اتحذف (الـ GET باقي). الجدول والموديل **يبقوا** لأن محركات الحضور/الجدولة/اللوحة لسه بيقروهم. ولإغلاق فجوة الترحيل: `_build_employee_day_schedule` بقى يرفض اليوم للإجازة **المعتمدة** أيضًا — اختبارات `test_approved_leave_blocks_slots.py` (4). |
| **سقف تأخير الأنيميشن** (BRD-04) | `Math.min(i, 10)` في `QueueTab`. |
| **ترقيم العملاء** (BCL-06) | `GET /barber/clients` بقى bounded (`limit` افتراضي 100، أقصى 500، `offset`) + بحث خادمي `q` (كلمة-بكلمة على الاسم/الهاتف) + هيدر `X-Total-Count`؛ والواجهة: بحث مؤجّل 300ms + زر «عرض المزيد» مع عدّاد. (4 اختبارات backend.) |
| **تقسيم `barber.py`** | 1834 سطرًا → facade (نمط `barber_presence`) + `barber_common` (373) + `barber_money` (605) + `barber_queue` (661) + `barber_clients_api` (341) + `barber_notifications` (121). الـ facade بيعيد تصدير `_commission`/`_rate_decimal`، ومسار الـ patch في اختبار المؤقّت اتحدّث لـ `barber_queue`. |
| **Design A (Hero)** | بطاقة «الخدمة الجارية الآن» فوق تبويبات اللوحة: العميل/الخدمة + مؤقّت حيّ من حقول الخادم (`elapsedSecondsFrom`) + زر «فتح محطة العمل». مفاتيح `barber.currentJob.*` في ar/en. |

**التحقق النهائي:** Backend **163 passed** (تشغيل مجمّع بعد الحذف والتقسيم) · Frontend: barberRequestsPanel 4 + barberTimerElapsed 6 + barberBookingsOptimistic 2 + barberQueueRows 4 + i18n parity 8 + personalSettings 4 — كلها خضراء · tsc + eslint نضافان · السيرفر الحيّ بيعرض الراوتات الجديدة.

---

## مؤجل (يحتاج نافذة نشر على الإنتاج فقط)

1. **تشغيل `backfill --apply` على قاعدة الإنتاج** (في التطوير: 0 صفوف، اتنفّذ).
2. **تصريف الجدول القديم** `employee_time_off` بمايجريشن بعد تأكيد ترحيل الإنتاج (الكُتّاب اتحذفوا؛ القُرّاء متحدّين مع الإجازات المعتمدة).


## سجل النشر (2026-12-20) — "نشر الإنتاج"

> **توضيح صادق:** المشروع ده مفيش قاعدة "إنتاج" منفصلة — القاعدة الوحيدة المُعدّة
> هي SQLite المحلية اللي السيرفر شغّال عليها
> (`C:/Users/Ahmed/Downloads/SalonPro_External/data/salon_pro.db`).
> "نشر الإنتاج" هنا = تطبيق الخطوات على **النسخة الحيّة الوحيدة**.

| الخطوة | النتيجة |
|---|---|
| **backup قبل أي كتابة** | ✅ `backend/backups/salon_pro-before-prod-droptimeoff-20261220-070727.db` — 2,670,592 بايت، موجود وغير فاضي. |
| **حالة القاعدة قبل** | `alembic current` = `hidesal20261 (head)` (وليس `droptimeoff20261` كما كان متوقع في الخطة). الجلسة المتوازية كانت أضافت migration أحدث فوق `droptimeoff20261`، يعني **الـ drop كان متطبّق أصلًا**. |
| **`alembic upgrade head`** | ✅ نُفذ → no-op (القاعدة كانت بالفعل عند head). **ما حصلش downgrade ولا stamp ولا أي تعديل يدوي** عشان نطابق سطر في التقرير. |
| **حالة القاعدة بعد** | `employee_time_off` **غير موجود** في `sqlite_master`؛ `leave_requests` = 0 صف (مفيش صفوف يتيمة)؛ `appointments` = 43 و`customers` = 11 (زّي ما كانوا قبل النشر — مفيش فقدان بيانات). |
| **ريستارت السيرفرات** | ✅ قُتل القديم (backend 1760 / frontend 7124) وأُعيد التشغيل: backend **18808**، frontend **18520** — الاتنين بيرجّعوا HTTP 200. |
| **تحقق الكود** (وكيل منفصل) | ✅ صفر مرجع حيّ للجدول المحذوف في `app/` (4 تعليقات بس)، صفر في `tests/` (دوكسترنج بس)، صفر في `frontend/`؛ `from app.main import app` نجح. |
| **تحقق الواجهة الحيّة** | `/openapi.json`: 419 مسارًا — timer pause/resume + `barber-earnings/{csv,excel}` مسجّلة، و`/barber/time-off` **مش موجودة**. |

**الخلاصة:** الهدف المطلوب (ترحيل + إسقاط الجدول + حذف الـ API) **متحقق فعليًا**؛ الفرق الوحيد عن الخطة هو إن الـ head أحدث بمرحلة من الجلسة المتوازية — وده مش مشكلة، بل دليل إن المايجريشن اتطبّقت قبل النشر.

**ما تبقاش على الإنتاج:** لا حاجة لـ backfill يدوي (مدمج في المايجريشن) ولا لأي downgrade. باقي خطوة واحدة اختيارية مستقبلية: تنظيف التعليقات التاريخية في `barber_common`/`employees.py` لو اتقرر تنظيف الديون التقنية — لا أثر وظيفي.


## الدفعة 8 — Design B + اختصار البدء + اختبارات Postgres (2026-12-21)

### 8.1 Design B — «Modern Premium» (تبديل محلي)

| الملف | التغيير |
|---|---|
| `frontend/src/context/PreferencesContext.tsx` | نوع `BarberHomeStyle = "enterprise" \| "premium"` + `barberHomeStyle` و`setBarberHomeStyle`. **محلي فقط** (localStorage `barberHomeStyle`)، ويُجرَّد من جسم PUT إلى `/preferences` حتى لا ترفضه الـ schema الصارمة. الافتراضي `enterprise`. |
| `frontend/src/features/barber-dashboard/components/PremiumHome.tsx` (جديد) | سطح Design B: بطاقة Hero بتدرّج شعاعي + مؤقّت حيّ + شريط تقدّم + زر «فتح محطة العمل»، أربع بطاقات إحصائية (اليوم/الأسبوع/المستحق/الطابور) من نفس قيم الـ hook، «التالي في الطابور» بصفوف الطابور الحقيقية، و«نظرة الشهر» BarChart من `performanceData`. |
| `frontend/src/pages/barber/BarberDashboard.tsx` | يقرأ `barberHomeStyle` من `usePreferences()`؛ عند `premium` يعرض `PremiumHome` بدل جسم Design A (الإحصائيات + Hero + التبويبات). الهيدر المشترك ونفس الـ hook حفاظًا على عدم تكرار أي طلب. |
| `frontend/src/features/settings/personal/AppearanceTab.tsx` | قسم «شكل واجهة الحلاق» (`Segmented`: المؤسسية / المميزة) مربوط بالتفضيل المحلي؛ التسميات من namespace `dashboards`. |
| `ar/en dashboards.json` | مفاتيح `barber.premium.*` و`barber.homeStyle.*` في اللغتين (بلا placeholders مفردة). |
| `frontend/src/test/barberDesignB.test.tsx` (جديد) | يثبت أن premium يعرض «نظرة الشهر» و«التالي في الطابور» ولا يعرض `tablist`، وأن الهيدر المشترك يظل ظاهرًا. |

**التحقق:** `barberDesignB.test.tsx` 2/2، `appearanceTab.test.tsx` 2/2، `design-tokens.test.ts` 14/14، eslint على ملفات النطاق exit 0، tsc لا أخطاء في ملفاتنا (أخطاء `AppointmentCard/ReceptionBoard/PayrollArchive` من جلسة متوازية).

### 8.2 BRD-05 — اختصار «ابدأ الخدمة» من الطابور

| الملف | التغيير |
|---|---|
| `frontend/src/features/barber-dashboard/components/QueueTab.tsx` | دالة `startService(id)` واحدة يشترك فيها زر «ابدأ الخدمة» ومعالج لوحة المفاتيح. كل صف `tabIndex={0}` مع حلقة تركيز واضحة؛ `Enter` أو `Space` يفتح محطة العمل لنفس الموعد. يُتجاهل الحدث إذا صدر من زر/حقل/عنصر قابل للتحرير بداخله. |
| `frontend/src/components/layout/ShortcutsHelp.tsx` | قسم «لوحة الحلاق» يوثّق `Enter / Space` لبدء الخدمة للعميل المركّز. |
| `frontend/src/test/barberQueueShortcut.test.tsx` (جديد) | Enter يوجّه إلى `/barber/workstation?appointmentId=42`، Space كذلك، والحدث من زر بداخل الصف لا يفعّل التنقل. 3/3. |


### 8.3 اختبارات PostgreSQL المتخطّاة (26) — نُفِّذت فعليًا ونجحت

تم إنشاء cluster مؤقت لـ PostgreSQL 18.3 من الـ binaries الموجودة على الجهاز
(`C:\Program Files\PostgreSQL\18\bin`، بلا أي تثبيت)، على `127.0.0.1:55433`
مع `auth=trust`، ومجلد بيانات مؤقت خارج المستودع. ثلاث قواعد جديدة:

| الملف | القاعدة | النتيجة |
|---|---|---|
| `tests/test_postgres_concurrency.py` | `salon_conc` (بعد `alembic upgrade head`) | **10 passed** (9.7s) |
| `tests/test_postgres_migration_chain.py` | `salon_chain` (فارغة — الـ fixture يطبّق التاريخ كاملًا) | **11 passed** (58.4s) |
| `tests/test_index_usage_at_scale.py` | `salon_scale` (migrated + seeded 1,002,590 صف) | **5 passed** (16.0s) |

**الإجمالي: 26 passed / 0 failed / 0 skipped.** تم إيقاف الـ cluster بـ `pg_ctl stop -m fast`
وحذف مجلد البيانات المؤقت؛ البورتات 55432/55433 بلا listeners.

**إصلاحان في `backend/scripts/seed_million_rows.py`** (انحراف عن الـ schema الحالية كان يمنع تشغيل اختبارات الـ scale):
1. `appointments.status` كان يستخدم `'scheduled'` المحذوف من `ck_appointments_status` → صار `'confirmed'` من الـ vocabulary القانوني.
2. `appointments.appointment_time` كان `now() - (g % 480) minutes` فيتكرر كل `lcm(50,730,480) = 175,200` صف ويصطدم بـ `uq_appointments_barber_slot` → صار `time '09:00' + (((g / 50) % 480) * interval '1 minute')` (فريد لكل `(barber_id, appointment_date)`).

**المتبقّي المتخطّى: 6 اختبارات فقط** — `test_migration_legacy_barber_fk.py` (5) و`test_migration_first_login.py::test_it_applies_cleanly_to_a_production_shaped_copy` (1)؛ مش اختبارات PostgreSQL أصلًا، بل تحتاج نسخة SQLite بشكل الإنتاج `SalonPro_External/data/salon_pro.db` وهي غير موجودة في هذا الـ workspace.

التوثيق الكامل في `backend/docs/POSTGRES_TEST_ENVIRONMENT.md` (§4 مُحدَّث بالنتائج الفعلية).


# PAGE AUDIT — `/barber/profile` (ملفي الشخصي)

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | الملف الشخصي للحلاق |
| المسار | `/barber/profile` (`route-registry.tsx:529-540`) — `ROLES.BARBER_ONLY` |
| الوظيفة | تعديل بيانات الحلاق (اسم/هاتف/إيميل/عنوان/بايو/صورة) + معدل العمولة + إشعارات + كلمة مرور + مظهر |
| المستخدمون | BARBER |
| الملفات | `pages/barber/BarberProfile.tsx` (292 سطرًا) · `features/barber-profile/` (ProfileTab, NotificationsTab, SecurityTab, types) |

## 2. Dependency Map

```
BarberProfile
├─ GET  /barbers/{id}               → barbers.py:62   (require_any_staff)
├─ PUT  /barbers/{id}               → barbers.py:73   (require_barber_or_manager) ←commission_rate!
├─ POST /barbers/upload-image       → barbers.py:127
├─ GET  /barber/notification-settings → barber.py:1589
├─ PUT  /barber/notification-settings → barber.py:1608
├─ POST /auth/change-password       → auth.py
├─ Tabs: ProfileTab · NotificationsTab · SecurityTab · (appearance → رابط /settings)
└─ Tests: barberProfileI18n.test.tsx (غلاف + i18n فقط)
```

## 3. Current State (AS-IS)

- أربع تبويبات: الملف (صورة + بيانات + **معدل عمولة قابل للتعديل**)، الإشعارات، الأمان (كلمة مرور)، المظهر (مجرد رابط إلى `/settings?tab=appearance`).
- رفع الصورة حقيقي الآن (كان سابقًا stub) مع `validateImageSize` وcache-busting — تعليق موثق `BarberProfile.tsx:152-159`.
- **تداخل كامل مع `/settings`:** بروفايل + كلمة مرور + مظهر + إشعارات موجودة في الصفحتين معًا.

## 4. UI/UX Findings

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BPR-01 | **Critical (أمان)** | `ProfileTab.tsx:163-182` + `barbers.py:87-99` | **الحلاق يعدّل معدل عمولته بنفسه:** حقل رقمي (0–100) في `ProfileTab` يُرسل عبر `PUT /barbers/{id}`، والـ mapping في الخادم يتضمن `"commission_rate": "commission_rate"` **بلا تقييد بدور** — أي حلاق يرفع عمولته إلى 100% (أو يخفضها) عبر API مباشر حتى لو خُفي الحقل. هذا تضليل مالي مباشر: العمولة تُغذّي `earnings-summary` و`/stats` و`commissions`. التحقق 0–100 في المتصفح فقط (`min/max`) — الخادم لا يتحقق. **يجب:** حقل للقراءة فقط في الواجهة + استبعاد `commission_rate` من PUT الذي يملكه الحلاق (يُدار من HR/الإدارة فقط). |
| BPR-02 | High | `BarberProfile.tsx:271-286` + `/settings` | **تبويب "المظهر" صفحة ميتة:** زر واحد ينقل إلى `/settings?tab=appearance`. تكرار تنقّل بلا قيمة — إما حذف التبويب أو تضمين AppearanceTab الحقيقي. |
| BPR-03 | High | `BarberProfile.tsx` كاملًا مقابل `/settings` | **ازدواج سطحي شخصي:** البروفايل (اسم/هاتف/إيميل/صورة) موجود في `/settings` أيضًا (مع 2FA وبحث وحارس تعديلات)، وكلمة المرور في تبويبَي أمان، والإشعارات هنا مقابل "التفضيلات" هناك. المستخدم لا إدراك لأيٍّ يحرّر فعلًا (نقطتا كتابة مختلفتان: `PUT /barbers/{id}` vs `PUT /profile`). |
| BPR-04 | Medium | `BarberProfile.tsx:132-150` | تغيير كلمة المرور هنا يستدعي `/auth/change-password` مباشرة بلا لوحة 2FA وبلا إرشاد أن التوكن سيُبطل (نفس مشكلة SET-02 في تدقيق settings) — الجلسة ستنتهي فجأة بعد الحفظ. |
| BPR-05 | Medium | `BarberProfile.tsx:109-121` | حفظ البروفايل `PUT /barbers/{id}` يرسل **كل** الحقول بما فيها `commission_rate` و`avatar_url` — حتى لو عدّل الحلاق اسمه فقط، يُعاد إرسال معدل العمولة (ثم BPR-01 ينفّذ). لا فصل بين "بياناتي" و"إداري". |
| BPR-10 | **Critical (فساد بيانات)** | `BarberProfile.tsx:48, 101` | `commission_rate: Number(user?.commission_rate) \|\| 15` — **الصفر قيمة خطية في JS**: حلاق معدلُه 0% (راتب ثابت) يفتح الصفحة فيجد "15" في الحقل، وأي حفظ لأي حقل آخر (هاتف مثلًا) **يكتب 15% محل 0% دائمًا** — تحويل صامت لراتب ثابت إلى عمولة. نفس النمط في سطر 101 (`\|\| Number(user?.commission_rate) \|\| 15`). الإصلاح: `??` بدل `\|\|` + عدم إرسال الحقل إطلاقًا من واجهة الحلاق (مع BPR-01). |
| BPR-06 | Medium | `ProfileTab.tsx:149-162` | حقل الإيميل قابل للتعديل لكن `barbers.py` mapping **لا يشمل email** — تعديل الإيميل هنا لا يُحفظ (يسقط بصمت). إيميل المستخدم يُدار من `/settings` (`PUT /profile`). حقل يخدع المستخدم. |
| BPR-07 | Low | `BarberProfile.tsx:37` | `activeTab` محلي بلا URL — لا مشاركة رابط لتبويب بعينه (عكس `/settings` الذي يربط التبويب بـ `?tab=`). |
| BPR-08 | Low | `BarberProfile.tsx:67-71` | `useEffect` على `[user]` يستدعي `loadProfile` بلا `user.barber_id` محكوم بالكامل — لو `user` تغيّر لمراجع أخرى يُعاد التحميل. |

**نقاط قوة:** رفع الصورة صحيح وموثق؛ تبويب الإشعارات يحترم مفاتيح معروفة فقط (الخادم `barber.py:198-205`)؛ `refreshUser` بعد الحفظ؛ أزرار `aria-label` للصورة.

## 5. Frontend Findings

- `BarberProfileForm` types موجودة (`features/barber-profile/types.ts`) — أفضل من بقية صفحات الحلاق.
- `handleSaveSecurity` يتحقق من تطابق التأكيد فقط (لا طول/قوة — نفس SET-03).
- لا i18n في بعض النصوص؟ — بل الصفحة تستخدم `useTranslation("barberProfile")` (جيدة)، بخلاف Clients/Availability/Earnings.
- `barberProfileI18n.test.tsx` يغطي الغلاف/tr namespace — لا يغطي الحفظ أو العمولة.

## 6. Backend Findings

- **BPR-01 (Critical):** `PUT /barbers/{id}` — الحلاق يعدّل سجله لكن mapping مفتوح على `commission_rate`. الإصلاح الجذري: فصل مسار "ملفي" (بيانات ذاتية فقط) عن مسار HR (includes الأجور/العمولات)، أو استبعاد `commission_rate` عندما `current_user.role == "barber"`.
- **BPR-09 (Critical — تسريب بيانات):** `GET /barbers/{id}` (barbers.py:62-71) بوابته `require_any_staff` (كاشير/محاسب/أي حلاق آخر) ويرجع `EmployeeRead = EmployeeBase` كاملًا — أي يشمل `base_salary` و`commission_rate` و`fixed_bonus` و`bank_account` و`wallet_number` و`national_id` و`birth_date` و`detailed_address` (`schemas/employee.py:43-57`). المشروع **واعٍ بهذه الخطورة** في قائمة `/barbers` نفسها: `EmployeeStaffPicker` يستثني `base_salary` و`phone_primary` صراحةً بتعليق "a colleague's base salary and personal phone must not ride along" (`schemas/employee.py:420-432`) — لكن مسار **التفاصيل** لم يُحمِ. أي موظف يقرأ راتب أي زميل وحسابه البنكي ورقمه القومي بالـ id المتسلسل.
- `upload-image`: يحفظ ويحدّث `profile_image_url` + تنظيف الاستبدال — جيد.

## 7. Database Findings

- `employees.commission_rate` عمود مالي — يجب أن يبقى تحت `require_manage_employees` فقط.
- لا migrations مطلوبة من الإصلاح المقترح (تقييد mapping).

## 8. Security Findings

- **BPR-01 (Critical):** تعديل ذاتي لمعدل العمولة عبر حقل مالي — إخلال بفصل المهام.
- **BPR-09 (Critical):** `GET /barbers/{id}` يكشف رواتب وبيانات بنكية وقومية **كل** الموظفين لأي دور وظيفي (تجاوز على مستوى الكائن + إفراط في البيانات — OWASP API1/API3). الإصلاح: مسار "ملفي" يعيد حقولًا محدودة، أو `response_model` مستثنى الحقول المالية/البنكية لغير المشرفين.
- تغيير كلمة المرور بلا rate limit هنا (نفس SET-04).

## 9. ERP Logic Findings

- معدل العمولة مدخل رواتب/عمولات — تعديله ذاتيًا يعني أن "أرباحي" و"العمولات" ورواتب الشهر كلها تُحسب على رقم يعدله الموظف. إخلال مباشر بمبدأ الفصل بين المهام (SoD).

## 10. Redesign Level

**Level 3 (Full Enterprise Redesign) لهذه الصفحة تحديدًا** — لأنها يجب أن تُدمج في `/settings` (انظر `PAGE_CONSOLIDATION_ANALYSIS.md`)، مع إصلاح BPR-01 كإصلاح أمان مستقل وفوري.

## 11. Design A / Design B

لا مبرر لتصميم منفصل — التوصية **دمج** في `/settings` (الموجود ومتقن أصلًا). إن أبقيت صفحة مستقلة: Design A من `../mockups/barber-designs.html` (نموذج "ملفي الموحد").

## 12. Features Proposal

1. **فوري:** استبعاد `commission_rate` من PUT الذي يملكه الحلاق + عرضه للقراءة فقط (مع مصدره من `/owner/hr`).
2. **دمج:** نقل الحقول الحلاقية الفريدة (بايو/عنوان/معدل عمولة قراءة-فقط) إلى `/settings` وتحويل `/barber/profile` إلى redirect أو حذفه.
3. حذف تبويب "المظهر" الميت (أو تضمين AppearanceTab).
4. توحيد تغيير كلمة المرور على مكوّن `/settings` (مع 2FA وإرشاد إبطال التوكن).
5. إزالة حقل الإيميل من هنا (يُدار من `/settings`).

## 13. Before / After (توقع)

- العمولة: من قابلة للتعديل ذاتيًا إلى administration-only.
- عدد أسطح الشخصي للحلاق: من صفحتين متداخلتين إلى `/settings` واحد.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 6 | تبويبات نظيفة، مظهر ميت |
| UX | 4 | ازدواج مع /settings |
| Frontend | 6 | types أفضل من نظيراتها |
| Backend | 3 | BPR-01 حرج |
| Database | 7 | سليم، يحتاج تقييد وصول |
| Security | 2 | BPR-01/BPR-09 |
| Performance | 8 | خفيف |
| Maintainability | 5 | ازدواج كود |
| ERP Logic | 2 | SoD مكسور |

## 15. Prioritized Findings

- **Critical:** BPR-01 (تعديل ذاتي لمعدل العمولة)، BPR-09 (تسريب رواتب/بيانات بنكية عبر `GET /barbers/{id}`)، BPR-10 (حفظ أي حقل يكتب 15% محل 0%).
- **High:** BPR-02، BPR-03.
- **Medium:** BPR-04، BPR-05، BPR-06.
- **Low:** BPR-07، BPR-08.

## 16. Implementation Impact

- Backend: `barbers.py` (تقييد mapping) — أولوية قصوى.
- Frontend: `ProfileTab.tsx` (قراءة-فقط) ثم دمج/redirect.
- لا عقود تنكسر إن بُقي `PUT /barbers/{id}` للمشرفين.

## 17. Tests & Rollback

- اختبارات: PUT بحقل commission_rate بحساب حلاق → 403/تجاهل؛ عرض القراءة-فقط.
- التراجع: revert تقييد الـ mapping.

## 18. Approval Required

1. **اعتماد إصلاح BPR-01 فورًا** (أمان/مالي).
2. دمج `/barber/profile` في `/settings` (redirect) أم إبقاؤه مستقلًا بعد الإصلاح؟
3. حذف تبويب المظهر الميت؟

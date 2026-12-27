# PAGE AUDIT — `/settings` (الإعدادات الشخصية) — منظور الحلاق

> **الوضع:** READ-ONLY، تقرير فقط.
> **التاريخ:** 2026-12-16
> **مكملٌ لتدقيق سابق:** `AUDIT_V3.1_MANAGER_SETTINGS/PAGE_AUDITS/settings.md` (الرموز SET-01…SET-16 وSET-SEC-01…05 هناك لا تكرر هنا). هذا التقرير يركز على **منظور دور الحلاق** وعلاقته بـ `/barber/profile`.

---

## 1. Page Identity

| البند | القيمة |
|---|---|
| الاسم | الإعدادات الشخصية |
| المسار | `/settings?tab=profile|security|appearance|preferences` (`route-registry.tsx:813-842`) — `ROLES.EVERYONE` بما فيه BARBER عمدًا (تعليق صريح في السجل: المظهر كان الصفحة التفضيلية الوحيدة المتاحة للحلاق) |
| الوظيفة | سطح شخصي موحد لكل الأدوار: ملف/صورة، أمان (كلمة مرور + 2FA)، مظهر، تفضيلات (لغة + إشعارات) |
| المستخدمون | كل الأدوار |
| الملفات | `pages/common/Settings.tsx` · `features/settings/` · `context/PreferencesContext.tsx` |

## 2. Dependency Map (مسار الحلاق)

```
/settings (BARBER)
├─ AccountHero + ProfileTab  → GET/PUT /profile (+ PUT /employees/{id} لحقل display_name/bio_ar؟ — see §6)
│     · isBarber: حقول displayName + bioAr إضافية (usePersonalSettingsForm.ts:104,112,210-211)
├─ SecurityTab               → POST /auth/change-password + لوحة 2FA
├─ AppearanceTab             → PreferencesContext (theme/accent/density/motion/contrast)
├─ PreferencesTab            → GET/PUT /preferences (language + notifications_enabled)
└─ Tests: personalSettings, settingsSearch, settingsRedesign (11 اختبارًا حسب التدقيق السابق)
```

## 3. Current State (AS-IS)

- الصفحة الأنضج في النطاق كله: URL-tab state، بحث `Ctrl+K`، تنقل أسهم ARIA RTL-aware، حارس تعديلات غير محفوظة، skeleton/error states، dirty badge لكل تبويب.
- تدعم الحلاق فعليًا: `isBarber` يضيف حقلي **اسم العرض** و**البايو** ويأخذهما في الحفظ (`usePersonalSettingsForm.ts:210-211`)، وتقييم الاكتمال للحلاق يشترط أحدهما (`:112`).
- **لكن** حقل **معدل العمولة** و**العنوان** و**صورة الحلاق المهنية** (نفسها عبر `/barbers/upload-image`) و**إشعارات الحلاق المفصلة** (ستة مفاتيح) لا تمتد إلى هذه الصفحة — بقيت في `/barber/profile`.

## 4. UI/UX Findings (من منظور الحلاق)

| ID | الشدة | الدليل | الوصف |
|---|---|---|---|
| BSET-01 | **High** | `Settings.tsx` كاملًا مقابل `BarberProfile.tsx` | **ازدواج السطح الشخصي:** الحلاق يجد نفس الوظائف (اسم/هاتف/صورة/كلمة مرور/مظهر/إشعارات) في مكانين. `/settings` أفضل تجربة (بحث، حارس، 2FA) لكن `/barber/profile` يحتوي عناصر لا وجود لها هنا (معدل العمولة قراءة، عنوان، إشعارات مفصلة). النتيجة: المستخدم لا يعرف أين يحرر، والمطوران يصيانة شخصيتين. |
| BSET-02 | Medium | `usePersonalSettingsForm.ts:210-211` + `BarberProfile.tsx` | **مفاتيح الحلاق موزعة على مسارَي حفظ مختلفين:** display_name/bio عبر `/profile` (أو ما يستدعيه)، بينما avatar/address/commission عبر `/barbers/{id}` + `/barbers/upload-image`. صورة واحدة قد تُرفع من صفحتين بمسارين (`/profile/avatar` مقابل `/barbers/upload-image`) — أي تحديث صورة من `/barber/profile` قد لا ينعكس على `User.profile_image_url` الذي تقرأه `AccountHero` (أو العكس). **Needs Testing** للتأكد من اتجاه المزامنة الفعلية بين `users.profile_image_url` و`employees.profile_image_url`. |
| BSET-03 | Medium | `BarberProfile.tsx:52-59, 123-130` مقابل `PreferencesTab` | **نظاما إشعارات:** ستة مفاتيح حلاقية (`/barber/notification-settings` → `preferences.notification_preferences` JSON) مقابل مفتاح شامل واحد `notifications_enabled` في تفضيلات `/settings`. الحلاق يضبط "الإشعارات" من مكانين بمنطقين مختلفين (مفاتيح مشتقة مقابل مفتاح أساسي). |
| BSET-04 | Low | `Settings.tsx:120-129` | بحث الإعدادات يفهرس `profile-displayname` للحلاق — دليل على أن دمجًا جزئيًا تم بالفعل؛ إكمال الدمج (باقي حقول الحلاق) يجعل هذا الفهرس صحيحًا بالكامل. |
| BSET-05 | Low | SET-01..SET-16 (التدقيق السابق) | تنسحب على الحلاق أيضًا: 2FA status معطل العرض، إبطال التوكن بعد تغيير كلمة المرور بلا تمهيد، تفاوت قوة كلمة المرور، فشل صامت لحفظ التفضيلات. |

**نقاط قوة:** كل ما في التدقيق السابق — لا حاجة لإعادة تصميم بصري؛ القرار إداري/هيكلي (أين تعيش حقول الحلاق).

## 5. Frontend Findings

- `features/settings` هو المعيار الذي يجب أن تقيس عليه صفحات الحلاق (أنواع، hooks، i18n، اختبارات).
- لا اختبارات لمسار `isBarber` تحديدًا (الاختبارات موجودة للهيكل العام) — **Needs Testing**.

## 6. Backend Findings

- `PUT /profile` يميز المفتاح الغائب عن الفارغ ويعالج IntegrityError (موثق في التدقيق السابق).
- **BSET-06 (Medium/Needs Testing):** أي مسار يكتب `employees.bio_ar` للحلاق من `/profile`؟ `usePersonalSettingsForm` يرسل `display_name` (و`bioAr`؟) — يلزم تتبع الحقل حتى `employees` أو `users` لضمان عدم تناقضه مع `PUT /barbers/{id}` ( الذي يكتب `bio_ar` أيضًا!). مساران الكتابة على نفس العمود = آخر من يحفظ يفوز.
- `/barber/notification-settings` و`/preferences` كلاهما يلمس جدول `preferences` نفسه (`notification_preferences` مقابل `notifications_enabled`) — يجب أن يبقيا متسقين (التعليقات في `barber.py:1594-1599` تؤكد أن PUT/GET للإشعارات مشتقة ومتسقة — جيد).

## 7. Database Findings

- `users.profile_image_url` مقابل `employees.profile_image_url`: صورتان متوازيتان (BSET-02) — تحتاج قرارًا: أيهما المصدر للصورة الشخصية؟
- `preferences.notification_preferences` (JSON للحلاق) مقابل `preferences.notifications_enabled` (مشتق) — البنية سليمة، الواجهة هي المزدوجة.

## 8. Security Findings

- لا ثغرات جديدة هنا؛ SET-SEC-01..05 تنسحب.
- ملاحظة إيجابية: دمج `/barber/profile` في `/settings` سيقلص سطح الهجمات (مسارَا كلمة مرور وصورة بدل اثنين).

## 9. ERP Logic Findings

- معدل العمولة (المالي) يجب ألا يكون في أي صفحة شخصية قابلة للتعديل من الحلاق — يُدار من HR فقط (`/manager/hr/:id`). صفحة `/settings` الحالية لا تعرضه — أي أن الدمج الصحيح **يحسم** ثغرة BPR-01 تلقائيًا بإخراج الحقل من يد الحلاق.

## 10. Redesign Level

**Level 1 (لا تغيير بصري)** — إعادة هيكلة فقط: استيعاب حقول الحلاق الفريدة وجعل `/barber/profile` redirect.

## 11. Design A / Design B

لا يلزم تصميم جديد — `/settings` هو التصميم المعتمد. انظر `../mockups/barber-designs.html` لكيفية ظهور تبويب "ملفي الموحد" بعد الدمج.

## 12. Features Proposal

1. إضافة قسم "هويتي كموظف" (للدور BARBER) في تبويب profile: اسم العرض، البايو، العنوان، **معدل العمولة للقراءة فقط** مع مصدره.
2. توحيد رفع الصورة على مسار واحد (`/profile/avatar`) أو مزامنة صريحة.
3. نقل/ربط إشعارات الحلاق المفصلة إلى PreferencesTab (أو إبقاؤها كمفتاح "إشعارات العمل" داخل التفضيلات).
4. تحويل `/barber/profile` → `/settings` (redirect) بعد اكتمال 1-3، مع الحفاظ على الصلاحيات.

## 13. Before / After (توقع)

- أسطح شخصية للحلاق: 2 → 1. مسارا صورة: 2 → 1. حقل عمولة قابل للتعديل ذاتيًا: يوجد → لا يوجد.

## 14. Scores /10

| المحور | الدرجة | الأساس |
|---|---|---|
| UI | 9 | أنضج صفحة في النطاق |
| UX | 8 | يخفضه ازدواج /barber/profile |
| Frontend | 8 | اختبارات جيدة، مسار isBarber بلا اختبارات |
| Backend | 7 | SET-01/04/05 + BSET-06 |
| Database | 7 | صورتان متوازيتان |
| Security | 7 | SET-SEC-* |
| Performance | 8 | مقاس سابق سليم |
| Maintainability | 8 | feature folder + hooks |
| ERP Logic | 8 | سليمة ما دام العمولة خارجها |

## 15. Prioritized Findings

- **High:** BSET-01 (الازدواج — يُحل بالدمج).
- **Medium:** BSET-02، BSET-03، BSET-06.
- **Low:** BSET-04، BSET-05.

## 16. Implementation Impact

- Frontend: `features/settings/` (قسم الحلاق)، `route-registry.tsx` (redirect).
- Backend: توحيد مسار الصورة/الإشعارات (اختياري حسب القرار).
- لا عقود تنكسر إن بقي `/barbers/{id}` للمشرفين.

## 17. Tests & Rollback

- اختبارات: مسار isBarber (حقول إضافية + حفظ)، redirect القديم.
- التراجع: إعادة مسار `/barber/profile` مستقلًا.

## 18. Approval Required

1. اعتماد الدمج: `/barber/profile` → `/settings` (مع قسم حلاق للقراءة/الكتابة المحددة)؟
2. توحيد مسار صورة الملف الشخصي؟
3. مصير إشعارات الحلاق الستة (دمج في التفضيلات أم إبقاءها)؟

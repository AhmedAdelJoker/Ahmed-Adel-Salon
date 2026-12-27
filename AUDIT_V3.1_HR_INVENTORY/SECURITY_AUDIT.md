# SECURITY AUDIT — عرضي عبر الصفحات الست

> READ-ONLY. وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.
> التفاصيل لكل صفحة في `PAGE_AUDITS/*.md` (قسم Security).

---

## 1) خريطة بوابات الصلاحيات (Backend)

المصدر: `backend/app/api/deps.py`.

| البوابة | الأدوار | تستخدم في |
|---------|---------|-----------|
| `require_owner` | admin, owner | حذف عملاء نهائي، approve خزنة |
| `require_owner_or_admin` | admin, owner | إعادة فتح شهر الفواتير |
| `require_owner_or_manager` | admin, owner, manager, **accountant** | إجازات (approve)، جزاءات (waive/create)، تصحيح/حذف بصمة، payroll |
| `require_manage_employees` | admin, owner, manager | CRUD موظف، أرشفة/استعادة/حذف، تصدير، مستندات |
| `require_view_employees` | admin, owner, manager, **accountant** | قراءة roster/archive/stats/contracts |
| `require_archive_manager` | admin, owner, manager | أرشفة/استعادة عملاء، قفل شهر فواتير |
| `require_cashier_manager_owner` (= `_read`) | cashier, manager, admin, owner, **accountant** | قراءة/كتابة منتجات، حضور (history/register) |
| `require_cashier_manager_owner_write` | cashier, manager, admin, owner | finalize/delete draft، توريد منتجات |
| `require_any_staff` | cashier, barber, manager, admin, owner, accountant | current presence، working-hours، leaves (scoped)، penalties (scoped) |

**ملاحظة:** `require_owner_or_manager` و `require_view_employees` يتضمنان **accountant** — مقصود وموثق (deps.py comments: المحاسب يقرأ الرواتب/الحضور للتقارير لكن لا يكتب). ✅ Verified.

---

## 2) النتائج الأمنية (مرتبة)

### 🔴 CA-01 — PII في سجلات التدقيق (أرشيف العملاء)
- **الموقع:** `customers_archive.py` — restore ~L123-129، permanent delete L163-175, L191-197.
- **المشكلة:** الاسم + رقم الهاتف يُكتبان في `ActivityLog`/`audit_log`.
- **الأثر:** ضد GDPR/الامتثال؛ السجلات قد تُصدَّر.
- **التوصية:** `customer_id` فقط أو تجزئة. ✅ Verified.

### 🔴 CA-02 — حذف نهائي بدون فحص `is_deleted`
- **الموقع:** `customers_archive.py` L147-198 (single permanent delete).
- **المشكلة:** لا يشترط `is_deleted == True` (عكس bulk L285-288 و restore L80-81).
- **الأثر:** owner/admin يمكنه حذف عميل نشط نهائياً.
- **التوصية:** `if not customer.is_deleted: raise 409`. ✅ Verified.

### 🟠 CA-03 — تعارض UI/API (أرشيف العملاء)
- **المشكلة:** UI يحجب `manager` عن الاستعادة الفردي (API يسمح) ويظهر `cashier` الاستعادة الجماعية (API يرفض 403).
- **التوصية:** توحيد البوابة. ✅ Verified.

### 🟡 EMP-01 — `/payroll/expected-net` إعادة توجيه صامت
- **الموقع:** `payroll.py` L424-447.
- **المشكلة:** لغير owner/manager/admin يُستبدل `employee_id` بملف المستخدم نفسه → بيانات خاطئة صامتة (ليس IDOR).
- **التوصية:** 403 صريح بدل إعادة توجيه صامت. 🔷 Likely.

### 🟢 INV-03 — إنشاء منتج بلا `_require_management`
- **الموقع:** `products_catalog.py` L160-181.
- **المشكلة:** `POST /products` متاح لـ cashier/accountant (كمية 0) بينما كل التعديلات الحساسة `_require_management`.
- **التوصية:** تأكيد السياسة. ✅ Verified / 🧪.

---

## 3) نقاط القوة الأمنية

- ✅ **Authentication** على كل الـ endpoints (`get_current_active_user`).
- ✅ **Optimistic locking** (entity version) في المخزون + الحجوزات.
- ✅ **PIN** إلغاء الغرامة: hash + lockout (5 failures → 15min) + rate limit.
- ✅ **Idempotency** للبصمة + finalize الفاتورة.
- ✅ **Rate limiting** على العمليات الحساسة (correct/remove/fingerprint/waive/compute/upload/add-stock).
- ✅ **Audit atomic** في archive/restore/purge employees، reopen month، leave status، attendance writes.
- ✅ **Image upload**: validate MIME/size + self-hosted URL فقط (`/uploads/products/`).
- ✅ **SKU uniqueness** + 409.
- ✅ **Scoping** للـ barber (يرى جزاءاته/إجازاته فقط).
- ✅ **Login lifecycle**: إغلاق login عند أرشفة موظف (يرفع `token_version`) + إعادة فتح عند الاستعادة.
- ✅ **Hierarchy** (`ensure_employee_mutable` + `can_access`) يمنع تعديل مستخدم أعلى رتبة.
- ✅ **Month lock** يجمّد الجزاءات/الفواتير.

---

## 4) IDOR / Access Control

- ✅ كل الـ endpoints تفحص الصلاحية قبل القراءة/الكتابة.
- ✅ `customers_archive` تستخدم `customer_id` من المسار مع فحص `is_deleted` (ما عدا CA-02).
- ✅ `barber-presence` تفحص `_require_employee_scope` للـ barber.
- 🟢 لا IDOR مكتشف (ما عدا EMP-01 وهو سلوك صامت لا تسريب).

---

## 5) PII / Compliance

| الموقع | PII | الحالة |
|--------|-----|--------|
| `customers_archive` logs | اسم + هاتف | 🔴 CA-01 |
| `employees` contracts-expiring | أسماء فقط (لا رواتب) | ✅ |
| `employees` roster (view_employees) | رواتب | ✅ مقصد (accountant للتقارير) |
| `employee_documents` | مستندات HR | ✅ `require_manage_employees` + `can_access` |
| `barber-presence/penalties` | أسماء + مبالغ | ✅ scoped للـ barber |

---

## 6) توصيات (💡)

1. **CA-01 + CA-02** فوراً (أمان/نزاهة).
2. **CA-03** توحيد صلاحيات.
3. **EMP-01** 403 صريح.
4. مراجعة سياسة **INV-03** (إنشاء منتج).
5. 🧪 إضافة rate limiting على أرشيف العملاء (حذف/استعادة) إن لزم.
6. 🧪 اختبار دور accountant حيّاً على `/payroll/expected-net` و`/employees` للتأكد من السياسة.

---

## 7) ملخص

| الخطورة | عدد |
|---------|------|
| 🔴 Critical | 2 |
| 🟠 High | 1 |
| 🟡 Medium | 1 |
| 🟢 Low | 1 |

> **الحكم:** البنية الأمنية **قوية وموثقة**؛ المشاكل مركزة في أرشيف العملاء (CA-01/02/03) + سلوك صامت في payroll. الإصلاحات مقترحة في `APPROVAL.md`.

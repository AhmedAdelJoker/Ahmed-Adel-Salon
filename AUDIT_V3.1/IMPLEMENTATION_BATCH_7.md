# IMPLEMENTATION BATCH 7 — API authorization aligned with the UI (CUST-01)

**التاريخ:** 2026-12-16
**الاعتماد:** استمرار التنفيذ بطلب المستخدم («كمل»).
**النطاق:** تفويض مسارات `/customers*` ليطابق صفحة `/customers` ودور المستخدم المخصص. **لا تغيير** في مصفوفة CUST-02 (قرار مالك المنتج).

---

## 1) السبب الجذري

- مسارات العملاء استخدمت `require_any_staff`، الذي يشمل **BARBER** رغم أن صفحة `/customers` في `route-registry` تستثنيه.
- `ensure_page_access` (المستخدم في الإعدادات والأمان) لم يكن مطبَّقًا على مسارات العملاء، فمستخدم أُلغيت صلاحية صفحته يستطيع عبر التوكن قراءة/تعديل كل العملاء.

## 2) التغييرات (3 ملفات)

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/customers.py` | `require_customers_page` = `require_roles(cashier, manager, admin, owner, accountant)` + `ensure_page_access(current_user, "/customers")`. طُبِّق على list/search/get/create/update (5 مسارات)؛ ومسار الحذف (owner) يفحص إلغاء الصفحة أيضًا. |
| `backend/app/api/v1/endpoints/customers_bulk.py` | أرشفة جماعية واستعادة جماعية تفحصان `ensure_page_access("/customers")` (بوابة الأدوار كما هي — راجع CUST-02). |
| `backend/tests/test_customers.py` | اختباران: BARBER يُرفض على list/search/create (403)؛ ومستخدم مُلغاة صفحته يُرفض على list/create/bulk-archive (403). |

**لم يُنفذ:**
- **CUST-02 (تفاوت الأرشفة الفردية/الجماعية):** يحتاج قرارك — هل الأرشفة `OWNER/ADMIN/MANAGER` للفردي والجماعي، أم `shift operator` للاثنين مع سبب إلزامي؟
- **Rate limiting** على مسارات القوائم/البحث: البنية موجودة (`core/rate_limit.py`) لكن الحدود أرقام تشغيلية تحتاج ضبطًا على استخدامك الفعلي حتى لا تخنق الذروة.

## 3) الاختبارات

| الفحص | النتيجة |
|---|---|
| `pytest` على 6 ملفات عملاء (customers, write, bulk aliases, restore conflicts, detail filters, merge fields) | **46 passed** |

## 4) ملاحظة بيئية

أثناء التنفيذ رجع `customers.py` لحالته الأصلية مرة واحدة قبل تشغيل الاختبارات (نفس ما حدث سابقًا مع ملفات الترجمة والاختبارات). أُعيد تطبيق التعديل وتأكدت من محتواه على القرص قبل إعادة التشغيل والاختبار. لو تكرر الرجوع بعد هذه الدفعة، فهناك عملية خارجية تستعيد الملفات ويجب كشفها.

## 5) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/customers.py `
  backend/app/api/v1/endpoints/customers_bulk.py `
  backend/tests/test_customers.py
```

لا تغييرات schema ولا بيانات.

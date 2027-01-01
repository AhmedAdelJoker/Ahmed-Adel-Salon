# IMPLEMENTATION BATCH 19 — Unified customer archive policy (CUST-02)

**التاريخ:** 2026-12-16
**الاعتماد:** قرار المستخدم عبر بوابة الأسئلة: **Owner/Admin/Manager للفردي والجماعي**.
**النطاق:** توحيد صلاحية أرشفة/استعادة العملاء في الخادم والواجهة + سبب إلزامي للأرشفة الجماعية.

---

## 1) السبب الجذري

مسارات متجاورة بسياسات مختلفة: الأرشفة الفردية `require_owner`، الجماعية `require_shift_operator` (كاشير)، الاستعادة الفردية owner والجماعية كاشير/مدير. الواجهة كانت تعرض الشريط الجماعي للكاشير. القرار الموحّد: الإدارة فقط (owner/admin/manager).

## 2) التغييرات (10 ملفات)

### Backend
| الملف | التغيير |
|---|---|
| `customers.py` | الأرشفة الفردية: `require_archive_manager` (owner/admin/manager) بدل owner فقط. |
| `customers_bulk.py` | الأرشفة والاستعادة الجماعية: `require_archive_manager` بدل shift operator. `BulkArchivePayload.reason` إجباري (3–500 حرف) ويُخزَّن في `archive_reason` وسطر النشاط وسجل التدقيق بدل النص الثابت "bulk archive". الحذف النهائي يبقى owner. |
| `customers_archive.py` | الاستعادة الفردية: `require_archive_manager` بدل owner. قائمة الأرشيف (قراءة) تبقى كما هي. |

### Frontend
| الملف | التغيير |
|---|---|
| `pages/cashier/Customers.tsx` | `canArchive` = owner/admin/manager للشريط الجماعي؛ حقل «سبب الأرشفة» في حوار التأكيد مع منع التأكيد قبل 3 أحرف؛ تمرير الصلاحية للجداول/البطاقات. |
| `useCustomerDialogs.tsx` | `bulkArchiveCustomers(ids, reason)` يرسل السبب. |
| `CustomerTable.tsx` / `CustomerCards.tsx` | `isOwner` → `canArchive` (دلالة الصلاحية الحقيقية). |
| `i18n/locales/{ar,en}/customers.json` | `bulk.reasonLabel` / `reasonPlaceholder` / `reasonHint`. |

### الاختبارات
- `test_customers.py`: كاشير مرفوض (403) في الأرشفة الجماعية؛ غياب السبب 422؛ المدير يؤرشف بسبب ويستعيد؛ المدير يؤرشف فرديًا (204).
- `test_customer_bulk_aliases.py`: السبب أُضيف للطلبات القائمة.
- `test_customers.py` (تصدير PII): طلب الأرشفة الجماعية للاختبار صار يحمل سببًا ليصل إلى فحص 403.

## 3) النتائج

| الفحص | النتيجة |
|---|---|
| `pytest test_customers.py test_customer_bulk_aliases.py test_customer_write.py test_customer_restore_conflicts.py` | **34 passed** |
| `tsc --noEmit` | ناجح |
| `eslint` على ملفات الواجهة الأربعة | ناجح |

## 4) التراجع

```powershell
git checkout -- backend/app/api/v1/endpoints/customers.py `
  backend/app/api/v1/endpoints/customers_bulk.py `
  backend/app/api/v1/endpoints/customers_archive.py `
  backend/tests/test_customers.py backend/tests/test_customer_bulk_aliases.py `
  frontend/src/pages/cashier/Customers.tsx `
  frontend/src/features/customers/hooks/useCustomerDialogs.tsx `
  frontend/src/features/customers/components/CustomerTable.tsx `
  frontend/src/features/customers/components/CustomerCards.tsx `
  frontend/src/i18n/locales/ar/customers.json `
  frontend/src/i18n/locales/en/customers.json
```

## 5) المتبقي
- INV-03 (اختيار `refunded_amount` المشتق) — الدفعة التالية.
- REC-05 (ربط التذكرة بالموعد) — بعدها.

# Page Audit — المخزون (`/inventory`) · ID: `INV-*`

> **READ-ONLY.** لم يُعدَّل أي كود. جميع التوصيات تنتظر موافقتك (`APPROVAL.md`).
> وسوم: ✅ Verified · 🔷 Likely · 🧪 Needs Testing · 💡 Recommendation.

---

## 1) Page Identity

| الحقل | القيمة |
|-------|--------|
| المسار | `/inventory` (+ `/inventory/archive`, `/inventory/bundles` شقيقة) |
| الأدوار | `ROLES.FRONT_DESK_ACC = ["OWNER","ADMIN","MANAGER","CASHIER","ACCOUNTANT"]` |
| المكوّن | `frontend/src/pages/cashier/Inventory.tsx` (1045 سطر) + `features/inventory/*` |
| العنوان | `المخزون` (h1، ✅ Verified live) |
| الوظيفة | كتالوج المنتجات (كروت/جدول)، توريد، تعديل أسعار، سجل حركات، أرشفة/استعادة، insights، طلب شراء، مسح باركود، تصدير/طباعة. |
| الحالة الحية | 7 منتجات نشطة، قيمة 6,725 ج.م / تكلفة 3,690 ج.م، 14,290 وحدة، 0 نواقص، **1 console 404** (INV-01)، axe = 0. |

---

## 2) Dependency Map

```
Inventory.tsx
├── useAuth() → role → isManagement (OWNER/ADMIN/MANAGER)
├── useInventoryData(search, tab, lowStock, sort, category) → React Query (list/facets/supply/summary)
├── useInventoryInsights(60, 4) → /products/insights (useEffect + api مباشر)
├── useInventoryForm({ fetchProducts, isManagement }) → CRUD/stock/prices/image
├── features/inventory/components/
│   ├── InventorySubNav (المخزون/الباقات/سجل الحركة)
│   ├── InventoryHero (القيمة/التكلفة/التوزيع)
│   ├── InsightsPanel (أعلى قيمة/استهلاك/راكدة)
│   ├── CategoryChips, InventoryCard, InventoryTable, BulkActionBar
│   ├── ProductFormModal, StockSupplyModal, HistoryModal, ProductDetailsModal
│   └── ProductThumb (onError fallback), Skeletons
└── services/api + exportService + printA4Document
```

**Backend:** `endpoints/products_catalog.py` (CRUD/images)، `products_stock.py` (add/prices/remove/toggle/bulk/adjust)، `products_analytics.py` (summary/insights/facets/consumption)، `products_logs.py` (logs)، `_inventory_common.py` (MANAGEMENT_ROLES, `_require_management`, `ensure_entity_version`).

---

## 3) Current State

- ✅ **يعمل وظيفياً:** كتالوج مع بحث/تصفية/فرز/كروت-جدول، توريد، أسعار، سجل، أرشفة، insights، طلب شراء، باركود، تصدير/طباعة.
- ✅ **Optimistic locking** (entity version) في كل تعديلات المخزون.
- ✅ **فصل نطاقات:** summary/insights = كامل الكتالوج؛ list = نتائج البحث (موثق بـ pill «النتائج المعروضة»).
- ✅ **SKU conflict** → 409.
- 🟡 **INV-01:** مرجع صورة 404 (منتج id=6) — `ProductThumb` يعالجها بأناقة لكن console 404.
- 🟡 **INV-02:** `/products/insights` يُndعى مرتان (useEffect + StrictMode).
- 🟢 **INV-03:** إنشاء منتج متاح لـ cashier/accountant (سياسة).
- 🟢 **INV-04:** `inventory.inventoryTable` مفتاح ناقص لكن له `defaultValue`.

---

## 4) UI/UX

**نقاط القوة:**
- ✅ RTL، Hero + insights + chips + كروت/جدول + bulk bar.
- ✅ `InventorySubNav` يوحّد التنقل بين الأسطح الثلاثة.
- ✅ `ProductThumb` fallback أنيق للصور المكسورة.
- ✅ aria-labels + `aria-pressed` + `aria-busy`/`aria-live` للمناطق المتغيرة.
- ✅ pagination مع أسهم RTL صحيحة.

**نقاط الضعف:**
- 🟡 console 404 (INV-01) — ضوضاء، ليس كسر مرئي.
- 🟢 «الكل» chip يعرض 5 بينما النتائج 7 (صنّفان بلا تصنيف) — قد يربك. 🧪
- 🟢 كثافة أزرار في الجدول (عرض/توريد/سجل).

---

## 5) Frontend

| البند | الحالة | مرجع |
|-------|--------|------|
| data | React Query (list/facets/supply/summary) | `useInventoryData.ts` L98-190 |
| insights | `useEffect` + api مباشر (ليس RQ) | `useInventoryInsights.ts` |
| debounce | 300ms بحث | `useInventoryData.ts` L86-89 |
| URL sync | `tab`/`q`/`low`/`sort`/`category` | `Inventory.tsx` L95-104 |
| permissions UI | `isManagement` = OWNER/ADMIN/MANAGER | L80-81 |
| optimistic lock | `version` يُرسل مع كل تعديل | `useInventoryForm.ts` L216-217, L291 |
| i18n | ✅ 176/177 (ناقص `inventoryTable` مع fallback) | فحص آلي |
| error handling | ✅ `detail` معروض | `useInventoryForm.ts` L231-232, L306-307 |

**🟡 INV-02:** `useInventoryInsights` يستخدم `useEffect` + `api.get` (ليس React Query) → StrictMode يضاعفه في dev. 💡 النقل إلى RQ. ✅ Verified (live: 2×) / 🔷 Likely (StrictMode).

---

## 6) Backend

| Endpoint | Gate | الملاحظات |
|----------|------|-----------|
| `GET /products` | `require_cashier_manager_owner` | catalog L55-69 |
| `GET /products/{id}` | `require_cashier_manager_owner` | L148-152 |
| `POST /products` | `require_cashier_manager_owner` (**لا** `_require_management`) | L160-164 → INV-03 |
| `PUT /products/{id}` | `require_cashier_manager_owner` + `_require_management` إذا مخزّن/أرشفة | L185-220 |
| `POST /products/upload-image` | `require_cashier_manager_owner` | L254-260 |
| `PATCH /products/{id}/update-image` | `_require_management` + قفل self-hosted | L270-285 |
| `POST /products/{id}/add-stock` | `require_cashier_manager_owner` + `_require_management` (إذا مخزّن) | stock L55-85 |
| `PATCH /products/{id}/update-prices` | `_require_management` | L162-181 |
| `POST /products/{id}/remove-stock` | `_require_management` | L206-218 |
| `POST /products/{id}/toggle-archive` | `_require_management` | L236-248 |
| `POST /products/bulk-toggle-archive` | `_require_management` + versions | L266-306 |
| `POST /products/{id}/adjust-stock` | `_require_management` | L312-324 |
| `GET /products/summary` | `require_cashier_manager_owner` | analytics L55-58 |
| `GET /products/insights` | `require_cashier_manager_owner` | L138-143 |
| `GET /products/facets` | `require_cashier_manager_owner` | L396-402 |
| `GET /products/consumption` | `require_cashier_manager_owner` | L445-449 |
| `GET /products/logs/*` | `require_cashier_manager_owner` | logs |

**منطق قوي:**
- ✅ `ensure_entity_version` (optimistic lock) — version مطلوب، 409 عند التقادم.
- ✅ `_sync_shelf_state` يوازن `is_archived`/`is_active` مع المخزون الفعلي.
- ✅ `_commit_or_sku_conflict` يترجم انتهاك SKU إلى 409.
- ✅ `_unit_cost_of` يحسب بالعبر Python (يتجنب قسمة SQLite الصحيحة).
- ✅ rate limits على upload/add-stock/prices/bulk.
- ✅ `MANAGEMENT_ROLES` موثق: front-desk تستلم توريد لكن لا تعدّل مخزّناً.

---

## 7) Database

- `products` (version, sku unique, is_archived, is_active, cost/sell price, weight, min_quantity_alert, image_url)، `inventory_logs` (business_date, type)، `product_bundles`.
- ✅ uniques + فهارس.
- 🟡 **INV-01:** `image_url` يشير لملف مفقود (بيانات يتيمة).

---

## 8) Security

| البند | الحالة |
|-------|--------|
| Authentication | ✅ |
| Authorization | ✅ `_require_management` على الحساس؛ قراءة أوسع (موثق) |
| Optimistic lock | ✅ version |
| Image upload | ✅ validate MIME/size + self-hosted URL فقط |
| SKU | ✅ unique + 409 |
| Rate limiting | ✅ على敏感 العمليات |
| 🟢 INV-03 | إنشاء منتج بلا `_require_management` (سياسة) |

---

## 9) ERP Logic

- ✅ **دورة المخزون:** توريد (add-stock) → استهلاك (sessions/remove) → تسوية (adjust) → أرشفة.
- ✅ **القيمة/التكلفة** محسوبة بالوحدات الأساسية (pack weight).
- ✅ **Insights** (أعلى قيمة/استهلاك/راكدة) + **طلبات شراء**.
- ✅ **فصل النطاقات** (catalog vs filtered) موثق.
- 💡 **ERP:** «الكل» chip يجب أن يعكس إجمالي النتائج (لا المصنف فقط).

---

## 10) Redesign Level

**Level 2 — تنظيف/بيانات.** ناضجة وظيفياً وأمانياً؛ المطلوب تنظيف بيانات (404) + توحيد insights.

---

## 11) Design A/B + Recommendation

| | **Design A (الحالي)** | **Design B (مقترح)** |
|---|----------------------|----------------------|
| الصورة 404 | console noise | تنظيف المراجع اليتيمة |
| insights | useEffect (2× dev) | React Query |
| «الكل» chip | 5 (مصنف) | = إجمالي النتائج (7) |

**💡 التوصية: Design B** (تنظيف بيانات + توحيد).

---

## 12) Features Proposal

1. 💡 **تنظيف المراجع اليتيمة** (endpoint/migration لإرجاع `image_url=null` عند الفقدان).
2. 💡 **React Query** للـ insights.
3. 💡 **«الكل» chip** = إجمالي النتائج.
4. 💡 **تصدير Excel** مع أعمدة مختارة.

---

## 13) Before/After

| الجانب | Before | After (مقترح) |
|-------|--------|---------------|
| صورة 404 | console noise | نظيفة |
| insights | 2× (dev) | 1× |
| «الكل» chip | 5 | 7 |

---

## 14) Scores /10

| البعد | الدرجة | ملاحظة |
|-------|--------|--------|
| الوظيفة | 9/10 | شاملة |
| UX | 8/10 | جيد |
| الأداء | 7/10 | insights مكرر |
| الأمان | 9/10 | متين |
| i18n | 10/10 | كامل (fallback) |
| Accessibility | 9/10 | axe 0 |
| **الإجمالي** | **8.5/10** | |

---

## 15) Prioritized Findings

| ID | أولوية | ملخص |
|----|--------|------|
| INV-01 | 🟡 | مرجع صورة 404 (بيانات يتيمة) |
| INV-02 | 🟡 | insights نداء مكرر (StrictMode dev) |
| INV-03 | 🟢 | إنشاء منتج بلا `_require_management` (سياسة) |
| INV-04 | 🟢 | `inventoryTable` مفتاح ناقص (fallback) |
| INV-05 | 🟢 | «الكل» chip لا يساوي إجمالي النتائج |

---

## 16) Implementation Impact

| التغيير | الملفات | الخطورة | التراجع |
|---------|---------|---------|----------|
| INV-01 تنظيف | `products_catalog.py` / migration | متوسطة | git revert / migration down |
| INV-02 RQ | `useInventoryInsights.ts` | منخفضة | git revert |
| INV-05 chip | `Inventory.tsx`/`CategoryChips.tsx` | منخفضة | git revert |

---

## 17) Tests & Rollback

- 🧪 `test_products*.py` / `test_inventory*.py` (موجودة).
- 🧪 اختبار: منتج بصور مفقودة → لا console 404.
- 🧪 اختبار: version قديم → 409.
- **Rollback:** git revert؛ migration inverse للـ INV-01.

---

## 18) Approval Required

> ⛔ **لم يُنفَّذ شيء.** لإصلاح هذه الصفحة وافق على البنود (مثلاً «INV-01 + INV-02»).
> نوصي بالأولوية: **INV-01** (بيانات) ثم **INV-02** ثم **INV-05**.

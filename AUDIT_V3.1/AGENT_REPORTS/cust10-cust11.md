# CUST-10 / CUST-11 — تقرير تنفيذ

**التاريخ:** 2026-12-21
**النطاق:** `backend/app/api/v1/endpoints/customers_duplicates.py`، `backend/app/api/v1/endpoints/customers.py`، `frontend/src/features/customers/components/MergeCustomersDialog.tsx`، اختبارات العملاء، i18n للحوار.
**القيد الملتزم به:** لم تُنشأ أي migration، ولم يُعدَّل أي ملف خارج النطاق.

## الحصيلة

| المعرّف | الشدة | الحالة | الخلاصة |
|---|---|---|---|
| CUST-10 | Medium | **fixed** | cache مشترك لمسح التكرارات (TTL 20 ثانية) يُبطل عند أي كتابة على جدول `customers`، وحوار الدمج يعرض «معروض X من Y». |
| CUST-11 | Medium | **deferred-migration** | `pg_trgm` يغطي 5 من 6 أعمدة بحث فقط (`second_phone_norm` بلا فهرس)؛ حُسّن escape الـ LIKE الآن، وفهرس GIN الناقص يحتاج migration لاحقة. |

---

## CUST-10 — مسح التكرارات الكامل في كل تحميل وكل فتح حوار

### الواقع قبل التعديل (مؤكد)

- `_customer_identity_rows` يحمّل هوية كل عميل نشط حتى 50,000 صف + صف للكشف عن القطع: `backend/app/api/v1/endpoints/customers_duplicates.py:92-109` (قبل التعديل `:37-54`).
- `group_duplicate_customers` يجمّعها في Python ثم يجرّب مطابقة الأسماء الضبابية المحدودة الكتل: `customers_duplicates.py:112-243`.
- `/customers/stats` كان يعيد تنفيذ المسح كاملًا في كل تحميل للصفحة: `frontend/src/features/customers/hooks/useCustomersList.ts:217` و`:270-273`.
- `/customers/duplicates` كان يعيد تنفيذ المسح كاملًا عند كل فتح للحوار (وعند كل تحديث/إعادة تحميل بعد الدمج): `frontend/src/features/customers/components/MergeCustomersDialog.tsx:122-157`.
- كان الحوار يعرض `truncated` فقط، بلا عدد المجموعات الكلي، فلا يعرف المستخدم كم مجموعة أخفاها `max_groups`.

### التعديل

**الخادم (`customers_duplicates.py`):**

- cache قصير المدة بحد أقصى 20 ثانية: `DUPLICATE_SCAN_CACHE_TTL_SECONDS = 20.0` — `:40`.
- إبطال تلقائي على مستوى عبارة SQL: مستمع `after_cursor_execute` على `Engine` يرفع رقم جيل عند أي `INSERT/UPDATE/DELETE` يلمس جدول `customers` — `:54-72`. هذا يغطي الإنشاء، التعديل، الأرشفة، الاستعادة، الحذف، الدمج الجماعي/الفردي، الاستيراد، وأي SQL صيانة، دون تعديل أي وحدة خارج النطاق.
- دالة إبطال صريحة للاختبارات: `invalidate_duplicate_scan_cache()` — `:75-80`.
- `_cached_duplicate_groups(db)` يشارك النتيجة بين `/stats` و`/duplicates`: مفتاح الكاش = رابط قاعدة البيانات + رقم الجيل، والـ TTL يقيّد التقادم في حالة الكتابة من عملية عامل (worker) أخرى. لا يُخزَّن نتيجة حُسبت بينما وقعت كتابة أثناء المسح — `:246-281`.
- `/stats` و`/duplicates` صارا يستخدمان الكاش: `:327` و`:353`.
- إضافة حقل `total_groups` إلى استجابة `/duplicates` (حقل إضافي، لم يُحذف أو يُغيَّر أي حقل قديم): `:406`. `truncated` بقي كما هو.

**الواجهة (`MergeCustomersDialog.tsx`):**

- حالة `totalGroups` — `:118`، وتُملأ من `total_groups` مع رجوع آمن إلى `groups.length` للتوافق مع خادم قديم — `:129-134`.
- شريط التحذير يظهر عند القطع أو عند وجود مجموعات مخفية، ويعرض «معروض {{shown}} من {{total}}» — `:262-291`.
- مفاتيح i18n جديدة `mergeDialog.showingCount` في `ar` و`en`.

### لماذا هذا التصميم

- المسح نفسه بلا فلاتر، فالمفتاح لا يحتاج فلاتر؛ هوية قاعدة البيانات تفصل أي بيئتين في نفس العملية.
- الإبطال على مستوى العبارة، لا على مستوى ORM: الدمج والاستيراد والعمليات الجماعية تُحدّث الصفوف بطرق مختلفة، وكلها تمر عبر نفس برنامج التشغيل.
- TTL يمنع بقاء بيانات قديمة في نشر متعدد العمليات حيث لا يرى المستمع كتابات العملية الأخرى.
- عقد المستهلكين محفوظ: الحقول القديمة كما هي، والإضافة الوحيدة `total_groups` (اختيارية في الواجهة).

---

## CUST-11 — البحث `%q%` على 6 أعمدة بلا Trigram/FTS

### التحقق من التغطية

| العمود في بحث `customers.py` | فهرس trigram من `custtrgm20261`؟ |
|---|---|
| `first_name` — `customers.py:89` | نعم — migration `:20` |
| `last_name` — `:90` | نعم — `:21` |
| `phone` — `:91` | نعم — `:22` |
| `second_phone` — `:92` | نعم — `:23` |
| **`second_phone_norm`** — `:93` | **لا** |
| `email` — `:94` | نعم — `:24` |

- الـ migration تُنشئ `pg_trgm` والفهارس الخمسة فقط: `backend/alembic/versions/custtrgm20261_customer_trigram_search.py:19-38`.
- قائمة `env.py` للفهارس المعروفة على PostgreSQL تحوي نفس الخمسة: `backend/alembic/env.py:101-107`.
- اختبار السلسلة على Postgres يثبّت نفس الأعمدة الخمسة: `backend/tests/test_postgres_migration_chain.py:235-241`.

**النتيجة:** التغطية على PostgreSQL جزئية (5/6)، لذلك لا يصحّ اعتبار البند `refuted-on-postgres`، وحالته `deferred-migration`.

### SQL المقترح للفهرس (مستقبلًا، لم يُنفذ)

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX CONCURRENTLY IF NOT EXISTS ix_customers_second_phone_norm_trgm
  ON customers USING gin (second_phone_norm gin_trgm_ops);
```

- `CONCURRENTLY` لا يعمل داخل معاملة Alembic عادية؛ يلزم `op.get_context().autocommit_block()` أو جدولته خارج ساعات العمل.
- يجب إضافة الاسم إلى قائمة `env.py:101-107` وإلى `CUSTOMER_TRIGRAM_COLUMNS` في اختبار السلسلة، وإلا اعتُبر الفهرس انحرافًا أو بقي غير مُختبر.
- ملاحظة مخطِّط: استعلام `OR` على ستة أعمدة يستطيع استخدام `BitmapOr` على فهارس GIN، لكن فرعًا واحدًا بلا فهرس قد يجعل المخطِّط يفضّل `Seq Scan` للاستعلام كله. إضافة العمود السادس هي المكسب الحقيقي.

### بديل SQLite (حدود)

- SQLite لا يدعم `pg_trgm`؛ البديل هو FTS5 عبر جدول ظلي (مثل `customer_search`) مبني على `first_name, last_name, phone, second_phone, second_phone_norm, email` مع triggers مزامنة، أو الاعتماد على المسح الكامل الحالي.
- حدود FTS5: يطابق الكلمات/الرموز وليس `%substring%` داخل كلمة، ويحتاج هجرة للبيانات الموجودة ومزامنة، ولا يفيد نمط «جزء من رقم هاتف» إلا بتوكنة مخصصة. لذلك المسح الحالي مقبول على SQLite (بيئة اختبار/تطوير) إلى أن يُقرَّر غير ذلك.

### تحسين كودي آمن (منفذ الآن)

- إضافة `_escape_like` — `backend/app/api/v1/endpoints/customers.py:58-60` — واستخدام `ilike(..., escape="\\")` للأعمدة الستة — `:86-95`.
- بدون ذلك كان `q="100%"` يطابق كل صف يبدأ بـ 100، و`q="_"` يطابق كل شيء تقريبًا. الآن `%` و`_` و`\` تُطابَق حرفيًا على SQLite وPostgreSQL معًا.
- لم يُضف حد أدنى لطول الاستعلام: تغيير سلوك بحث متعمد للمستخدم، وليس إصلاحًا.

---

## الملفات المعدّلة

| الملف | التغيير |
|---|---|
| `backend/app/api/v1/endpoints/customers_duplicates.py` | cache + إبطال + `total_groups` |
| `backend/app/api/v1/endpoints/customers.py` | escape الـ LIKE في بحث القائمة |
| `backend/tests/test_customers.py` | اختباران جديدان: wildcard حرفي، ومشاركة الكاش/إبطاله عند الكتابة |
| `frontend/src/features/customers/components/MergeCustomersDialog.tsx` | «معروض X من Y» |
| `frontend/src/i18n/locales/ar/customers.json` | `mergeDialog.showingCount` |
| `frontend/src/i18n/locales/en/customers.json` | `mergeDialog.showingCount` |
| `frontend/src/test/mergeCustomersDialog.test.tsx` | اختبار عرض العدّاد |
| `AUDIT_V3.1/AGENT_REPORTS/cust10-cust11.md` | هذا التقرير |

## الاختبارات المنفذة

| الأمر | النتيجة |
|---|---|
| `pytest tests/test_customers.py tests/test_customer_low_medium.py tests/test_customer_write.py tests/test_customer_merge_fields.py tests/test_customer_restore_conflicts.py tests/test_customer_bulk_aliases.py tests/test_customer_detail_filters.py tests/test_customer_rate_limits.py tests/test_customer_archive_security.py tests/test_frontdesk_wave_fixes.py` | **86 passed** (الأساس قبل التعديل: 72 passed على 8 ملفات) |
| `npx vitest run src/test/mergeCustomersDialog.test.tsx src/test/duplicatesAlert.test.tsx src/test/customerArchive.test.tsx src/test/customerInvoiceDetails.test.tsx src/test/customersPage.test.tsx src/test/customersLowMedium.test.tsx src/test/customerDetailsDialog.test.tsx` | **38 passed** (الأساس: 37) |
| `npx tsc --noEmit` | **exit 0** |

## التراجع

- `CUST-10` (خادم): حذف الكتلة `customers_duplicates.py:32-80` و`:246-281`، وإعادة `/stats` و`/duplicates` إلى `_customer_identity_rows` + `group_duplicate_customers` مباشرة، وحذف `total_groups` من الاستجابة.
- `CUST-10` (واجهة): حذف حالة `totalGroups` وكتلتها في `loadGroups` وإرجاع شريط التحذير إلى `truncated && !loading` بالنص القديم.
- `CUST-11`: إعادة `like = f"%{q.strip()}%"` وحذف `escape="\\"` من الاستدعاءات الستة (وحذف `_escape_like`).
- لا تغييرات قاعدة بيانات أو migrations، فلا حاجة إلى `alembic downgrade`.

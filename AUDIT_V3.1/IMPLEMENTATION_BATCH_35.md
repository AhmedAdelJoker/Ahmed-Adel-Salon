# IMPLEMENTATION BATCH 35 — إغلاق بنود needs-data والتوصيات المتبقية

**التاريخ:** 2026-12-21/22
**الاعتماد:** «كمل مع استخدم وكلاء» + قرارات المستخدم الصريحة في هذه الجولة.
**النطاق:** بنود needs-data الستة، REC-20، INV-13، INV-14، وآخر عمود في CUST-11.

---

## 1) قرارات المستخدم المعتمدة

| البند | القرار |
|---|---|
| CUST-12 | **فصل التسمية**: شارة فئة الولاء باسمها + شارة زيارات صريحة («عميل دائم/متكرر/جديد») |
| INV-13 | **تنفيذ** واجهة الإرجاع الجزئي الآن |
| INV-14 | **تحويل** مبالغ الفواتير في API إلى نصوص عشرية |

## 2) الدفعات

| الدفعة | النطاق | الحصيلة |
|---|---|---|
| REC-20 | مصدر واحد للانتقالات/الأعمدة | `BOARD_COLUMNS` في `status.py`، مولد `generate_appointment_status_ts.py` (بوضع `--check`)، وملف `reception/generated/boardColumns.ts`. 58 pytest + 48 vitest |
| APPT-11 | `/summary` envelope + capacity | الصفحة تبني KPI والسعة من `/summary` لليوم الملموس، وبقيت التقديرات الخشنة للنطاقات المتعددة التي يعيد لها العقد `null`. 58 pytest + 48 vitest |
| CUST-10 | أداء مسح التكرارات | كاش TTL 20ث مشترك بين `/stats` و`/duplicates` يُبطل عند الكتابة، `total_groups`، و«معروض X من Y». 86 pytest + 38 vitest |
| CUST-11 | بحث `%q%` | `custtrgm20261` يغطي 5 من 6 أعمدة؛ تم تحسين escape الـ LIKE الآن، وأُضيف `custtrgmn20261` للعمود السادس (`second_phone_norm`). SQLite FTS5 موثق كحد معروف |
| CUST-12 | معنى VIP | فصل الشارتين، و`segment=vip` بقي متوافقًا بمعنى واحد موثّق (الزيارات 11+). 87 pytest + 60 vitest |
| INV-13 | الإرجاع الجزئي | حوار إرجاع جزئي (بنود/كميات، معاينة بنفس معادلة الخادم، المتبقي)، endpoint `GET /invoices/{id}/return-summary`، إخفاء الإجراء عن المحاسب والباربر. وسقف الاسترداد مفروض على **الخادم** عند الإنشاء **والاعتماد** تحت قفل الفاتورة. 20 pytest + 37 vitest |
| INV-14 | المبالغ نصوصًا | `money_str`/`DecimalString` على مبالغ JSON للفواتير فقط، `Money = string` في الواجهة، مساعدات سنتات (`moneyToCents`/`centsToMoney`/`addMoney`) وتقريب half-to-even، وتحديث مستهلكي الفواتير/الأرشيف/POS/العملاء/الكاشير. 151 pytest + 111 vitest + tsc 0 |

## 3) الأعمال التي نفّذتها بنفسي

- **POS-17:** إعداد `SQLITE_SYNCHRONOUS` (افتراضي `NORMAL` كالسلوك القديم، ويقبل `FULL` للبيئات ذات انقطاع الكهرباء) مع تحقق من القيم قبل حقنها في PRAGMA، و4 اختبارات ناجحة.
- **`custtrgmn20261_second_phone_norm_trigram`:** فهرس GIN trigram على `customers.second_phone_norm` (Postgres فقط، no-op على SQLite)، يحل آخر عمود من CUST-11. الـ head الآن `custtrgmn20261`.

## 4) التحقق النهائي

| الفحص | النتيجة |
|---|---|
| pytest: ملفات الفواتير/التعديلات/الاسترداد المتأثرة (شغّلتها بنفسي) | **24 passed** |
| vitest: ملفات الفواتير الستة (شغّلتها بنفسي) | **54 passed** |
| `npx tsc --noEmit` | نظيف (exit 0) |
| سلسلة ترحيلات Postgres على عنقود مؤقت للـ `custtrgmn20261` | **11 passed** (PostgreSQL 18.3 مؤقت) + دورة downgrade/upgrade ناجحة للفهرس + EXPLAIN يستخدم `ix_customers_second_phone_norm_trgm` على 100 ألف صف — `AGENT_REPORTS/custtrgmn-postgres-verification.md` |

## 5) المتبقي

- **التحقق اليدوي من Electron** على سطح مكتب Windows (لا يمكن تشغيل Electron في هذه البيئة).
- **CUST-11 على SQLite:** لا trigram/FTS؛ البحث يجري بمسح كامل وهو صحيح وظيفيًا لأحجام صالون. FTS5 موثق كتحسين لاحق.
- لا بنود أخرى من جرد Low/Medium: كل الباقي fixed أو refuted أو موثق بقرار.

## 6) التراجع

كل وكيل دوّن تراجعه في تقريره (`AGENT_REPORTS/{cust10-cust11,customer-vip-labels,rec20-appt11,inv13-partial-refund-ui,inv14-money-as-strings}.md`). المراجعة الأخيرة تُراجع بـ `alembic downgrade apponly20261`. لا تغييرات حزم.

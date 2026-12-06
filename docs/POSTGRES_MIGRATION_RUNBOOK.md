# دليل الترحيل إلى PostgreSQL — Runbook

> الحالة: **مُتحقق منه فعليًا على PostgreSQL 18** (ديسمبر 2026): إعادة بناء كاملة
> من الصفر للهجرات، نسخ بيانات القاعدة الحقيقية (1373 صفًا، كل الجداول متطابقة)،
> وتشغيل التطبيق على PG ببيانات منسوخة (دخول + حجوزات/فواتير/عملاء/وردية كلها 200).
> القاعدة الحقيقية ما زالت SQLite — الترحيل قرار تشغيلي (تعدد أجهزة/فروع)،
> وهذا الدليل يجعله إجراءً واحدًا آمنًا عند الحاجة.

## المتطلبات

- PostgreSQL 14+ على نفس الجهاز (أو شبكة داخلية).
- حساب بصلاحيات **superuser** لدور النسخ (سكربت النسخ يستخدم
  `session_replication_role=replica` داخل معاملتها حتى لا تعتمد على ترتيب
  الجداول في الدورات المرجعية users↔employees؛ بدون superuser يتراجع
  السكربت لترتيب الجداول وحده ويطبع تحذيرًا).
- حزمة `psycopg2-binary` موجودة أصلًا في `backend/requirements.txt`.

## أ) تركيب جديد كليًا (صالون جديد، بلا بيانات سابقة)

```powershell
# 1) أنشئ القاعدة
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres salon_pro

# 2) هجّر السكيمة كاملة (نفس سلسلة SQLite بالضبط)
cd backend
$env:DATABASE_URL = "postgresql+psycopg2://postgres@localhost:5432/salon_pro"
.\.venv\Scripts\python.exe -m alembic upgrade head

# 3) ثبّت DATABASE_URL في backend/.env ثم شغّل:
#    DATABASE_URL="postgresql+psycopg2://postgres@localhost:5432/salon_pro"
.\run.ps1   # من جذر المشروع — يزرع أول سوبر يوزر من .env عند أول تشغيل
```

## ب) ترحيل صالون عامل (SQLite ← PostgreSQL) — خطوات القطع

> نفّذها خارج ساعات العمل. العملية كلها قابلة للتراجع حتى الخطوة الأخيرة.

1. **أوقف الباك إند** (`stop.ps1`) حتى لا يتغير المصدر أثناء النسخ.
2. **انسخ ملف SQLite احتياطيًا** (الملف الحي في `SalonPro_External\data\salon_pro.db`
   — لا تنقله، انسخه لمكان آمن). هذا هو خط الرجوع.
3. **أنشئ قاعدة PG فارغة** وطبّق السكيمة:
   `createdb salon_pro` ثم `alembic upgrade head` بـ`DATABASE_URL` الخاص بـPG.
4. **انسخ البيانات** (يتحقق من عدد الصفوف لكل جدول ويخرج بخطأ عند أي اختلاف):
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe scripts\migrate_sqlite_to_postgres.py `
     --sqlite "C:\path\to\salon_pro_backup.db" `
     --target-url "postgresql+psycopg2://postgres@localhost:5432/salon_pro"
   ```
   السكربت: يرتب الجداول أبويًا-أولًا مع كسر دورة users↔employees،
   يمسح أي صفوف مبذورة بالهجرات في الجدول الهدف قبل النسخ،
   ويعيد ضبط تسلسلات الهوية (`setval`) لآخر id منسوخ حتى لا تصطدم الإدخالات التالية.
5. **بدّل الإعداد**: في `backend/.env` ضع
   `DATABASE_URL="postgresql+psycopg2://postgres@localhost:5432/salon_pro"`.
6. **شغّل وتحقق**: `run.ps1`، ثم سجّل دخول الأدمن المعتاد (نفس كلمة السر — الهاش منسوخ كما هو،
   وأسرار TOTP منقولة مشفرة كما هي)، وجرّب: فتح وردية، إنشاء فاتورة تجريبية، قائمة عملاء.
7. **التحقق الإضافي الاختياري**:
   `scripts\verify_postgres_schema.py` (تجميع DDL ثابت) و
   `pytest tests/test_postgres_migration_chain.py` مع `TEST_POSTGRES_URL` (إعادة بناء كاملة).

**الرجوع (Rollback)**: أوقف الباك إند، أعد `DATABASE_URL` لقيمة SQLite، شغّل من جديد.
قاعدة PG تُترك كما هي للفحص؛ لا شيء في SQLite تغيّر أثناء أي خطوة.

## مفاتيح الإعداد (اختيارية)

| المفتاح | الافتراضي | المعنى |
|---|---|---|
| `DATABASE_URL` | SQLite خارجي | `postgresql+psycopg2://user:pass@host:5432/dbname` للتبديل |
| `DB_POOL_SIZE` / `DB_MAX_OVERFLOW` | 10 / 20 | حجم تجميعة الاتصالات |
| `DB_POOL_TIMEOUT` | 30 ث | انتظار اتصال من التجميعة |
| `DB_POOL_RECYCLE` | 1800 ث | إعادة تدوير الاتصالات |
| `DB_STATEMENT_TIMEOUT_MS` | 0 (معطّل) | سقف زمن الاستعلام بالمللي ثانية لكل جلسة |
| `DB_LOCK_TIMEOUT_MS` | 0 (معطّل) | سقف انتظار الأقفال |

مثبتة لكل جلسة PG: `TimeZone=UTC` (الكود يخزّن UTC ساذجًا ويحوّل لوقت الصالون
في بايثون — تثبيت الجلسة على UTC شرط لصحة تجميعات `func.date()` والحدود)،
وعزل `READ COMMITTED` افتراضيًا على المحرك، و`REPEATABLE READ` لاستعلامات
التقارير المتسقة (`get_consistent_read_db`).

## ما تم التحقق منه عند كتابة هذا الدليل

- إعادة بناء كاملة من قاعدة فارغة على PostgreSQL 18: **9/9** في
  `tests/test_postgres_migration_chain.py` (الهجرات + مطابقة الموديلز + الرأس).
- إعادة بناء SQLite نظيفة من الصفر: ناجحة لنفس الرأس.
- نسخ القاعدة الحقيقية: **1373 صفًا، صفر اختلاف عدّي** في أي جدول.
- تشغيل التطبيق على PG بالبيانات المنسوخة: دخول الأدمن + حجوزات/فواتير/عملاء/وردية = 200.
- تطابق أعمدة كامل (صفر انحراف) بين مخطط PG الناتج عن الهجرات و`Base.metadata`.
- إصلاحات لازمة اكتُشفت أثناء التحقق (كانت تكسر PG فقط): شرطا `IS NOT TRUE`
  بدل `= 0`، حارسا وجود لقيود CHECK المكررة، توسيع `users.totp_secret` لـ255،
  و`isolation_level` على المحرك بدل `sessionmaker` (كان يمنع إقلاع PG أصلًا).

## ملاحظات

- قفل الدخول (lockout) وحدّ المحاولات بالذاكرة: إعادة تشغيل الباك تصفّرهما —
  سلوك مقصود، لا عطل فيه.
- النسخ داخل معاملة واحدة على PG: الفشل في أي جدول يلغي الكل (لا نسخ جزئي صامت).
- SQLite يبقى مدعومًا بالكامل: نفس السلسلة ونفس الكود، والتبديل باتجاه واحد
  (SQLite ← PG) هو المدعوم بالسكربت؛ العكس غير مكتوب لأنه غير مطلوب تشغيليًا.

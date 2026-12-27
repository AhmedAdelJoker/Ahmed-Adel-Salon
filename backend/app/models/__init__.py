# generated
# Registered here so `Base.metadata` (and therefore `create_all` /
# autogenerate) sees `walk_in_counters` whenever any model module is
# imported. The conventional home is `app/db/base.py` next to the
# `InvoiceCounter` import; move it there when that file is next edited.
from app.models.walk_in_counter import WalkInCounter  # noqa: F401
from app.models.runtime_setting import RuntimeSetting  # noqa: F401
from app.models.activity_log_archive import ActivityLogArchive  # noqa: F401

from sqlalchemy import Column, Date, Integer

from app.db.base_class import Base


class WalkInCounter(Base):
    """Per-day walk-in ticket counter, mirroring `InvoiceCounter`.

    The walk-in endpoint used to mint ticket numbers from
    `COUNT(*) + 1` over the whole queue table, which reissues a number as
    soon as a row is deleted and races under concurrent creates. This table
    is the durable replacement: one row per day, `next_ticket` advanced
    inside the creating transaction. The endpoint switch to this counter is
    separate work; the table and model must simply exist and agree.
    """

    __tablename__ = "walk_in_counters"

    counter_date = Column(Date, primary_key=True)
    next_ticket = Column(Integer, nullable=False, default=0)

from sqlalchemy import Column, Integer, Numeric, String, DateTime
from sqlalchemy.sql import func

from app.db.base_class import Base


class CashboxAccount(Base):
    """One row per payment-method vault, holding the vault's cached balance.

    Phase 0 money-safety: `balance_after` used to be computed as a fresh
    SUM over the whole ledger with no lock, so two concurrent withdrawals
    could both pass the overdraft check and write the same balance_after.
    The account row is the serialisation point — every movement locks its
    vault row (SELECT ... FOR UPDATE where the engine supports it), reads
    the balance from here, and applies its delta inside the same
    transaction. The cached balance is seeded from the ledger sum on
    first use and must always equal it; the ledger remains the audit
    trail, this row is the lock + the running balance.
    """

    __tablename__ = "cashbox_accounts"

    id = Column(Integer, primary_key=True, index=True)
    payment_method = Column(String(50), nullable=False, unique=True, index=True)
    balance = Column(Numeric(14, 2), nullable=False, default=0)
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

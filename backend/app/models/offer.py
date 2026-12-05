from sqlalchemy import Boolean, Column, Date, DateTime, Index, Integer, Numeric, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.db.base_class import Base


class Offer(Base):
    __tablename__ = "offers"
    __table_args__ = (
        Index("ix_offers_active_public", "is_active", "is_public"),
    )

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    name_ar = Column(String(255), nullable=True)
    name_en = Column(String(255), nullable=True)
    description = Column(Text, nullable=True)
    description_ar = Column(Text, nullable=True)
    description_en = Column(Text, nullable=True)
    image_url = Column(String(500), nullable=True)
    original_price = Column(Numeric(10, 2), nullable=True)
    offer_price = Column(Numeric(10, 2), nullable=False, default=0)
    discount_percentage = Column(Numeric(10, 2), nullable=True)
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    is_public = Column(Boolean, nullable=False, default=True)
    is_active = Column(Boolean, nullable=False, default=True)
    # Archive instead of hard delete: invoice_items.offer_id references this
    # row, so deleting a sold bundle used to 500 on the FK. The row (and its
    # price snapshot on past invoices) survives the archive.
    is_archived = Column(Boolean, nullable=False, default=False, server_default="false")
    archived_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    offer_services = relationship(
        "OfferService",
        back_populates="offer",
        cascade="all, delete-orphan",
    )
    offer_products = relationship(
        "OfferProduct",
        back_populates="offer",
        cascade="all, delete-orphan",
    )

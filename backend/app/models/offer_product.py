from sqlalchemy import Column, ForeignKey, Integer, Numeric, CheckConstraint, Index
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class OfferProduct(Base):
    __tablename__ = "offer_products"
    __table_args__ = (
        # One line per product per bundle: duplicates previously inserted
        # twice and the deduction idempotency key then skipped the second,
        # silently under-deducting the bundle. Writers dedupe on the way in.
        Index("uq_offer_products_offer_product", "offer_id", "product_id", unique=True),
        CheckConstraint("quantity > 0", name="ck_offer_products_quantity_positive"),
        Index("ix_offer_products_product", "product_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    offer_id = Column(Integer, ForeignKey("offers.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    quantity = Column(Numeric(10, 2), nullable=False, default=1)

    offer = relationship("Offer", back_populates="offer_products")
    product = relationship("Product")

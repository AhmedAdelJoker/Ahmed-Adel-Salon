from sqlalchemy import Column, Integer, Numeric, ForeignKey, CheckConstraint, Index
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class ServiceProduct(Base):
    __tablename__ = "service_products"
    __table_args__ = (
        Index("uq_service_products_service_product", "service_id", "product_id", unique=True),
        CheckConstraint("amount_used > 0", name="ck_service_products_amount_positive"),
        # Declared here (created by c4d7e9f1a3b5 on migrated databases) so a
        # create_all database carries the same indexes as a migrated one.
        Index("ix_service_products_service", "service_id"),
        Index("ix_service_products_product", "product_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    service_id = Column(Integer, ForeignKey("services.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False)
    amount_used = Column(Numeric(10, 2), nullable=False, default=1)

    product = relationship("Product", back_populates="service_products")
    service = relationship("Service", back_populates="ingredients")

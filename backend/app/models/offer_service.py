from sqlalchemy import Column, ForeignKey, Integer, Index
from sqlalchemy.orm import relationship

from app.db.base_class import Base


class OfferService(Base):
    __tablename__ = "offer_services"
    __table_args__ = (
        Index("uq_offer_services_offer_service", "offer_id", "service_id", unique=True),
        Index("ix_offer_services_service", "service_id"),
    )

    id = Column(Integer, primary_key=True, index=True)
    offer_id = Column(Integer, ForeignKey("offers.id"), nullable=False)
    service_id = Column(Integer, ForeignKey("services.id"), nullable=False)

    offer = relationship("Offer", back_populates="offer_services")
    service = relationship("Service")

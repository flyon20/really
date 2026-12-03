from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Standalone metadata; database connection and session setup are omitted."""


class Warehouse(Base):
    __tablename__ = "warehouses"
    __table_args__ = (CheckConstraint("width >= 4 AND height >= 4"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    cell_size: Mapped[float] = mapped_column(Float, default=1.0)
    revision: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(UTC))
    locations: Mapped[list["Location"]] = relationship(cascade="all, delete-orphan")
    picks: Mapped[list["PickRun"]] = relationship(cascade="all, delete-orphan")


class Location(Base):
    __tablename__ = "locations"
    __table_args__ = (
        UniqueConstraint("warehouse_id", "x", "y", name="uq_location_coordinate"),
        CheckConstraint("x >= 0 AND y >= 0"),
        CheckConstraint("picking_priority >= 0"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), index=True)
    x: Mapped[int] = mapped_column(Integer)
    y: Mapped[int] = mapped_column(Integer)
    storage_type: Mapped[str] = mapped_column(String(16))
    aisle_id: Mapped[str | None] = mapped_column(String(32))
    direction: Mapped[str] = mapped_column(String(24))
    picking_priority: Mapped[int] = mapped_column(Integer)
    inventory: Mapped[dict[str, int]] = mapped_column(JSON, default=dict)


class PickRun(Base):
    __tablename__ = "pick_runs"
    __table_args__ = (UniqueConstraint("warehouse_id", "idempotency_key", name="uq_pick_request"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    warehouse_id: Mapped[int] = mapped_column(ForeignKey("warehouses.id"), index=True)
    idempotency_key: Mapped[str] = mapped_column(String(64))
    order_hash: Mapped[str] = mapped_column(String(64))
    result: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=lambda: datetime.now(UTC))

from enum import StrEnum
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Quantity = Annotated[int, Field(ge=0, le=1_000_000, strict=True)]
SKU = Annotated[str, StringConstraints(pattern=r"^[A-Z0-9][A-Z0-9_.-]{0,39}$")]


class Direction(StrEnum):
    BOTH = "BIDIRECTIONAL"
    SOUTH = "NORTH_TO_SOUTH"
    NORTH = "SOUTH_TO_NORTH"


class StorageType(StrEnum):
    FLOOR = "FLOOR"
    RACK = "RACK"
    BLOCKED = "BLOCKED"


class InputModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class WarehouseWrite(InputModel):
    name: str = Field(min_length=1, max_length=80)
    width: int = Field(ge=4, le=40, strict=True)
    height: int = Field(ge=4, le=40, strict=True)
    cell_size: float = Field(gt=0, le=10, default=1.0)


class WarehouseUpdate(WarehouseWrite):
    expected_revision: int = Field(ge=1)


class LocationWrite(InputModel):
    x: int = Field(ge=0, le=39, strict=True)
    y: int = Field(ge=0, le=39, strict=True)
    storage_type: StorageType = StorageType.FLOOR
    aisle_id: str | None = Field(default=None, max_length=32)
    direction: Direction = Direction.BOTH
    picking_priority: int = Field(default=10, ge=0, le=1000, strict=True)
    inventory: dict[SKU, Quantity] = Field(default_factory=dict, max_length=100)

    @model_validator(mode="after")
    def check_kind(self):
        if self.storage_type == StorageType.RACK:
            if not self.aisle_id or self.direction == Direction.BOTH:
                raise ValueError("高架库位必须填写巷道编号并选择单向通行")
        elif self.aisle_id:
            raise ValueError("只有高架库位可以设置巷道编号")
        if self.storage_type == StorageType.BLOCKED:
            if self.inventory or self.direction != Direction.BOTH:
                raise ValueError("障碍不能存放库存或配置通行方向")
        return self


class LocationChange(LocationWrite):
    expected_revision: int = Field(ge=1)


class LayoutChange(InputModel):
    expected_revision: int = Field(ge=1)
    locations: list[LocationWrite] = Field(default_factory=list, max_length=1600)
    delete_ids: list[int] = Field(default_factory=list, max_length=1600)


class OrderLine(InputModel):
    sku: SKU
    quantity: int = Field(gt=0, le=1_000_000, strict=True)


class OrderRequest(InputModel):
    items: list[OrderLine] = Field(min_length=1, max_length=50)


class CommitRequest(OrderRequest):
    expected_revision: int = Field(ge=1)
    idempotency_key: str = Field(min_length=8, max_length=64, pattern=r"^[a-zA-Z0-9_-]+$")

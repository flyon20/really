import pytest
from pydantic import ValidationError
from sqlalchemy import UniqueConstraint

from app.models import Base, Location, PickRun
from app.schemas import CommitRequest, LocationWrite, OrderRequest


@pytest.mark.parametrize(
    "fields",
    [
        {"storage_type": "RACK"},
        {"storage_type": "RACK", "aisle_id": "A"},
        {"storage_type": "BLOCKED", "inventory": {"A": 1}},
        {"storage_type": "FLOOR", "aisle_id": "A"},
    ],
)
def test_invalid_location_rules_are_rejected(fields):
    with pytest.raises(ValidationError):
        LocationWrite(x=1, y=1, **fields)


def test_rack_with_aisle_and_one_way_direction_is_accepted():
    location = LocationWrite(
        x=1, y=1, storage_type="RACK", aisle_id="A", direction="NORTH_TO_SOUTH"
    )
    assert location.aisle_id == "A"


@pytest.mark.parametrize("quantity", [0, -1, True, 1.5])
def test_order_requires_positive_integer_quantity(quantity):
    with pytest.raises(ValidationError):
        OrderRequest(items=[{"sku": "A", "quantity": quantity}])


def test_commit_requires_revision_and_idempotency_key():
    with pytest.raises(ValidationError):
        CommitRequest(items=[{"sku": "A", "quantity": 1}])


def test_models_retain_coordinate_and_request_uniqueness():
    def unique_columns(model):
        return {
            tuple(column.name for column in constraint.columns)
            for constraint in model.__table__.constraints
            if isinstance(constraint, UniqueConstraint)
        }

    assert set(Base.metadata.tables) == {"warehouses", "locations", "pick_runs"}
    assert ("warehouse_id", "x", "y") in unique_columns(Location)
    assert ("warehouse_id", "idempotency_key") in unique_columns(PickRun)

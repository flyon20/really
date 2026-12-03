import json
from collections import defaultdict
from dataclasses import asdict
from hashlib import sha256

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain import Cell, DomainError, validate_layout
from app.models import Location, Warehouse


def warehouse_or_404(session: Session, warehouse_id: int, lock: bool = False) -> Warehouse:
    statement = select(Warehouse).where(Warehouse.id == warehouse_id)
    if lock:
        statement = statement.with_for_update()
    warehouse = session.scalar(statement)
    if not warehouse:
        raise DomainError("NOT_FOUND", "仓库不存在", 404)
    return warehouse


def check_revision(warehouse: Warehouse, expected: int) -> None:
    if warehouse.revision != expected:
        raise DomainError(
            "STALE_REVISION",
            "仓库或库存已更新，请刷新后重新预览",
            409,
            {"current_revision": warehouse.revision},
        )


def locations_for(session: Session, warehouse_id: int) -> list[Location]:
    return list(
        session.scalars(
            select(Location)
            .where(Location.warehouse_id == warehouse_id)
            .order_by(Location.y, Location.x)
        )
    )


def to_cell(location: Location) -> Cell:
    return Cell(**{name: getattr(location, name) for name in Cell.__dataclass_fields__})


def snapshot(session: Session, warehouse: Warehouse) -> dict:
    cells = [to_cell(location) for location in locations_for(session, warehouse.id)]
    sku_totals: dict[str, int] = defaultdict(int)
    for c in cells:
        for sku, qty in c.inventory.items():
            sku_totals[sku] += qty
    return {
        "id": warehouse.id,
        "name": warehouse.name,
        "width": warehouse.width,
        "height": warehouse.height,
        "cell_size": warehouse.cell_size,
        "revision": warehouse.revision,
        "locations": [{**asdict(c), "code": c.code} for c in cells],
        "stats": {
            "locations": sum(c.storage_type != "BLOCKED" for c in cells),
            "floor": sum(c.storage_type == "FLOOR" for c in cells),
            "rack": sum(c.storage_type == "RACK" for c in cells),
            "skus": len(sku_totals),
            "units": sum(sku_totals.values()),
        },
        "sku_totals": dict(sorted(sku_totals.items())),
    }


def change_layout(
    session: Session, warehouse: Warehouse, writes: list[dict], delete_ids: list[int]
):
    locations = locations_for(session, warehouse.id)
    by_id = {loc.id: loc for loc in locations}
    if any(location_id not in by_id for location_id in delete_ids):
        raise DomainError("NOT_FOUND", "待删除库位不存在或不属于当前仓库", 404)
    points = [(write["x"], write["y"]) for write in writes]
    if len(set(points)) != len(points):
        raise DomainError("DUPLICATE_CELL", "一次修改不能包含重复坐标")
    removed = set(delete_ids)
    by_point = {(loc.x, loc.y): loc for loc in locations if loc.id not in removed}
    if any((by_id[i].x, by_id[i].y) in points for i in removed):
        raise DomainError("CONFLICTING_EDIT", "不能同时删除和编辑同一坐标")
    for location_id in removed:
        session.delete(by_id[location_id])
    for write in writes:
        point = write["x"], write["y"]
        if point in by_point:
            for name, value in write.items():
                setattr(by_point[point], name, value)
        else:
            location = Location(warehouse_id=warehouse.id, **write)
            session.add(location)
            by_point[point] = location
    validate_layout(warehouse.width, warehouse.height, [to_cell(loc) for loc in by_point.values()])
    warehouse.revision += 1
    session.flush()


def order_fingerprint(items: list[dict]) -> str:
    merged: dict[str, int] = defaultdict(int)
    for item in items:
        merged[item["sku"]] += item["quantity"]
    return sha256(
        json.dumps(dict(sorted(merged.items())), separators=(",", ":")).encode()
    ).hexdigest()


def demo_locations() -> list[dict]:
    cells = []
    for x in (2, 3, 4, 5):
        for y in (3, 4, 6, 7):
            sku = ["SKU-A100", "SKU-B200", "SKU-C300"][(x + y) % 3]
            cells.append(
                {
                    "x": x,
                    "y": y,
                    "storage_type": "FLOOR",
                    "direction": "BIDIRECTIONAL",
                    "aisle_id": None,
                    "picking_priority": 10,
                    "inventory": {sku: 3 + (x * y) % 7},
                }
            )
    for index, x in enumerate((8, 10, 12, 14)):
        for y in range(3, 9):
            sku = ["SKU-A100", "SKU-B200", "SKU-C300"][(index + y) % 3]
            cells.append(
                {
                    "x": x,
                    "y": y,
                    "storage_type": "RACK",
                    "aisle_id": f"A{index + 1:02d}",
                    "direction": "NORTH_TO_SOUTH" if index % 2 == 0 else "SOUTH_TO_NORTH",
                    "picking_priority": 5,
                    "inventory": {sku: 10 + y},
                }
            )
    for x, y in ((16, 3), (16, 4), (16, 7), (16, 8)):
        cells.append(
            {
                "x": x,
                "y": y,
                "storage_type": "BLOCKED",
                "aisle_id": None,
                "direction": "BIDIRECTIONAL",
                "picking_priority": 0,
                "inventory": {},
            }
        )
    return cells

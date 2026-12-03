"""Selected pure functions; layout construction and route optimization are omitted."""

from collections import defaultdict, deque
from dataclasses import dataclass, field

from app.schemas import StorageType

Point = tuple[int, int]


class DomainError(Exception):
    def __init__(self, code: str, message: str, status: int = 422, details=None):
        self.code, self.message, self.status, self.details = code, message, status, details
        super().__init__(message)


@dataclass
class Cell:
    id: int
    x: int
    y: int
    storage_type: str = "FLOOR"
    direction: str = "BIDIRECTIONAL"
    picking_priority: int = 10
    aisle_id: str | None = None
    inventory: dict[str, int] = field(default_factory=dict)

    @property
    def point(self) -> Point:
        return self.x, self.y

    @property
    def code(self) -> str:
        prefix = {"FLOOR": "F", "RACK": "R", "BLOCKED": "X"}[self.storage_type]
        return f"{prefix}-{self.x:02d}-{self.y:02d}"


def shortest_paths(graph: dict[Point, list[Point]], start: Point) -> dict[Point, Point | None]:
    parents: dict[Point, Point | None] = {start: None}
    queue = deque([start])
    while queue:
        p = queue.popleft()
        for q in graph.get(p, []):
            if q not in parents:
                parents[q] = p
                queue.append(q)
    return parents


def recover_path(parents: dict[Point, Point | None], target: Point) -> list[Point]:
    if target not in parents:
        raise DomainError("UNREACHABLE", f"无法合法到达坐标 {target}，请检查巷道入口、出口与障碍")
    result = [target]
    while (parent := parents[result[-1]]) is not None:
        result.append(parent)
    return result[::-1]


def allocate(cells: list[Cell], items: list[dict]) -> list[dict]:
    demand: dict[str, int] = defaultdict(int)
    for item in items:
        demand[item["sku"]] += item["quantity"]
    ordered = sorted(cells, key=lambda c: (-c.picking_priority, c.y, c.x, c.id))
    allocations, shortages = [], []
    for sku, requested in sorted(demand.items()):
        remaining = requested
        for c in ordered:
            if c.storage_type == StorageType.BLOCKED:
                continue
            take = min(remaining, c.inventory.get(sku, 0))
            if take:
                allocations.append(
                    {
                        "location_id": c.id,
                        "code": c.code,
                        "x": c.x,
                        "y": c.y,
                        "storage_type": c.storage_type,
                        "priority": c.picking_priority,
                        "sku": sku,
                        "quantity": take,
                    }
                )
                remaining -= take
            if remaining == 0:
                break
        if remaining:
            shortages.append(
                {
                    "sku": sku,
                    "requested": requested,
                    "available": requested - remaining,
                    "shortage": remaining,
                }
            )
    if shortages:
        raise DomainError("INSUFFICIENT_STOCK", "库存不足，本次订单未扣减任何库存", 409, shortages)
    return allocations

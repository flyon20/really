from collections import defaultdict, deque
from dataclasses import dataclass, field
from itertools import combinations

from app.schemas import Direction, StorageType

Point = tuple[int, int]
START: Point = (0, 0)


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


def validate_layout(width: int, height: int, cells: list[Cell]) -> None:
    by_point = {c.point: c for c in cells}
    if len(by_point) != len(cells):
        raise DomainError("DUPLICATE_CELL", "同一坐标不能重复配置")
    aisles: dict[str, list[Cell]] = defaultdict(list)
    for c in cells:
        if c.point == START:
            raise DomainError("RESERVED_START", "(0,0) 是固定出入口，请保留为通道")
        if not (0 <= c.x < width and 0 <= c.y < height):
            raise DomainError("OUT_OF_BOUNDS", f"库位 {c.code} 超出仓库边界")
        if c.storage_type == StorageType.RACK:
            if not c.aisle_id or c.direction == Direction.BOTH:
                raise DomainError("INVALID_AISLE", "高架必须配置巷道编号与单行方向")
            aisles[c.aisle_id].append(c)
    for aisle_id, aisle in aisles.items():
        aisle.sort(key=lambda c: c.y)
        if (
            len({c.x for c in aisle}) != 1
            or len({c.direction for c in aisle}) != 1
            or aisle[-1].y - aisle[0].y + 1 != len(aisle)
        ):
            raise DomainError("INVALID_AISLE", f"巷道 {aisle_id} 必须同列连续且方向一致")
        for y in (aisle[0].y - 1, aisle[-1].y + 1):
            end = by_point.get((aisle[0].x, y))
            if (
                y < 0
                or y >= height
                or (
                    end
                    and (end.storage_type != StorageType.FLOOR or end.direction != Direction.BOTH)
                )
            ):
                raise DomainError("INVALID_AISLE_END", f"巷道 {aisle_id} 两端必须保留双向通道")


def make_graph(width: int, height: int, cells: list[Cell]) -> dict[Point, list[Point]]:
    by_point = {c.point: c for c in cells}
    graph: dict[Point, list[Point]] = {}
    for y in range(height):
        for x in range(width):
            source = (x, y)
            if source in by_point and by_point[source].storage_type == StorageType.BLOCKED:
                continue
            graph[source] = []
            for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
                target = x + dx, y + dy
                if not (0 <= target[0] < width and 0 <= target[1] < height):
                    continue
                allowed = True
                for p in (source, target):
                    cell = by_point.get(p)
                    if not cell:
                        continue
                    if cell.storage_type == StorageType.BLOCKED:
                        allowed = False
                    if cell.direction == Direction.SOUTH and (dx, dy) != (0, 1):
                        allowed = False
                    if cell.direction == Direction.NORTH and (dx, dy) != (0, -1):
                        allowed = False
                if allowed:
                    graph[source].append(target)
    return graph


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


def exact_tour(distance: list[list[int]]) -> list[int]:
    n = len(distance) - 1
    dp: dict[tuple[int, int], tuple[int, int]] = {}
    for j in range(n):
        dp[(1 << j, j)] = distance[0][j + 1], -1
    for size in range(2, n + 1):
        for subset in combinations(range(n), size):
            mask = sum(1 << j for j in subset)
            for j in subset:
                prev_mask = mask ^ (1 << j)
                dp[(mask, j)] = min(
                    (dp[(prev_mask, k)][0] + distance[k + 1][j + 1], k) for k in subset if k != j
                )
    mask = (1 << n) - 1
    last = min(range(n), key=lambda j: (dp[(mask, j)][0] + distance[j + 1][0], j))
    order = []
    while last != -1:
        order.append(last + 1)
        previous = dp[(mask, last)][1]
        mask ^= 1 << last
        last = previous
    return [0, *reversed(order), 0]


def tour_cost(tour: list[int], distance: list[list[int]]) -> int:
    return sum(distance[a][b] for a, b in zip(tour, tour[1:], strict=False))


def heuristic_tour(distance: list[list[int]]) -> list[int]:
    remaining = set(range(1, len(distance)))
    nearest = [0]
    while remaining:
        next_stop = min(remaining, key=lambda j: (distance[nearest[-1]][j], j))
        nearest.append(next_stop)
        remaining.remove(next_stop)
    nearest.append(0)
    baseline = [0, *range(1, len(distance)), 0]
    tour = min([nearest, baseline], key=lambda t: tour_cost(t, distance))
    for _ in range(4):
        best_cost, best = tour_cost(tour, distance), tour
        for i in range(1, len(tour) - 2):
            for j in range(i + 1, len(tour) - 1):
                candidate = tour[:i] + tour[i : j + 1][::-1] + tour[j + 1 :]
                # Directed edges make the symmetric four-edge 2-opt shortcut incorrect.
                cost = tour_cost(candidate, distance)
                if cost < best_cost:
                    best_cost, best = cost, candidate
        if best is tour:
            break
        tour = best
    return tour


def plan_pick(
    width: int, height: int, cell_size: float, cells: list[Cell], items: list[dict]
) -> dict:
    validate_layout(width, height, cells)
    allocations = allocate(cells, items)
    stops = sorted({(a["x"], a["y"]) for a in allocations}, key=lambda p: (p[1], p[0]))
    if len(stops) > 40:
        raise DomainError("TOO_MANY_STOPS", "单次拣料最多 40 个库位，请拆分订单")
    graph = make_graph(width, height, cells)
    points = [START, *stops]
    trees = [shortest_paths(graph, p) for p in points]
    paths = [[recover_path(tree, q) for q in points] for tree in trees]
    distance = [[len(path) - 1 for path in row] for row in paths]
    exact = len(stops) <= 12
    tour = exact_tour(distance) if exact else heuristic_tour(distance)
    route: list[Point] = [START]
    for a, b in zip(tour, tour[1:], strict=False):
        route.extend(paths[a][b][1:])
    stop_set = set(stops)
    visited: list[Point] = []
    for p in route:
        if p in stop_set and p not in visited:
            visited.append(p)
    for allocation in allocations:
        allocation["stop"] = visited.index((allocation["x"], allocation["y"])) + 1
    baseline_steps = tour_cost([0, *range(1, len(points)), 0], distance)
    steps = len(route) - 1
    return {
        "allocations": sorted(allocations, key=lambda a: (a["stop"], a["sku"])),
        "route": [{"x": x, "y": y} for x, y in route],
        "stops": [{"x": x, "y": y} for x, y in visited],
        "steps": steps,
        "distance": round(steps * cell_size, 2),
        "baseline_distance": round(baseline_steps * cell_size, 2),
        "savings_percent": round(100 * (baseline_steps - steps) / baseline_steps, 1)
        if baseline_steps
        else 0,
        "algorithm": "held-karp" if exact else "nearest-neighbor-2opt",
        "optimal": exact,
        "total_quantity": sum(a["quantity"] for a in allocations),
    }

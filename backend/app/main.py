from datetime import UTC, datetime
from uuid import uuid4

from fastapi import Depends, FastAPI, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from redis.exceptions import RedisError
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from app import cache
from app.config import settings
from app.database import get_session
from app.domain import DomainError, plan_pick, validate_layout
from app.models import Location, PickRun, Warehouse
from app.schemas import (
    CommitRequest,
    LayoutChange,
    LocationChange,
    OrderRequest,
    WarehouseUpdate,
    WarehouseWrite,
)
from app.services import (
    change_layout,
    check_revision,
    demo_locations,
    locations_for,
    order_fingerprint,
    snapshot,
    to_cell,
    warehouse_or_404,
)

app = FastAPI(
    title="仓流 Warehouse Flow", version="0.1.0", description="仓库建模与受单行约束的拣料优化"
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Content-Type"],
    allow_credentials=False,
)


@app.exception_handler(DomainError)
async def domain_error(_request: Request, exc: DomainError):
    return JSONResponse(
        status_code=exc.status,
        content={"code": exc.code, "message": exc.message, "details": exc.details},
    )


@app.exception_handler(OperationalError)
async def database_error(_request: Request, _exc: OperationalError):
    return JSONResponse(
        status_code=503,
        content={"code": "DATABASE_UNAVAILABLE", "message": "数据库暂不可用，请检查服务后重试"},
    )


@app.exception_handler(IntegrityError)
async def integrity_error(_request: Request, _exc: IntegrityError):
    return JSONResponse(
        status_code=409, content={"code": "CONFLICT", "message": "数据冲突，请刷新仓库后重试"}
    )


@app.get("/api/health")
def health(response: Response, session: Session = Depends(get_session, scope="function")):
    database_ok = True
    try:
        session.execute(text("SELECT 1"))
    except OperationalError:
        session.rollback()
        database_ok = False
        response.status_code = 503
    try:
        redis_ok = bool(cache.client.ping())
    except RedisError:
        redis_ok = False
    return {
        "status": "ok" if database_ok and redis_ok else "degraded",
        "database": database_ok,
        "redis": redis_ok,
        "version": "0.1.0",
    }


@app.get("/api/warehouses")
def list_warehouses(session: Session = Depends(get_session, scope="function")):
    return [
        {"id": w.id, "name": w.name, "width": w.width, "height": w.height, "revision": w.revision}
        for w in session.scalars(select(Warehouse).order_by(Warehouse.id))
    ]


@app.post("/api/warehouses", status_code=201)
def create_warehouse(
    payload: WarehouseWrite, session: Session = Depends(get_session, scope="function")
):
    warehouse = Warehouse(**payload.model_dump())
    session.add(warehouse)
    session.flush()
    return snapshot(session, warehouse)


@app.post("/api/warehouses/demo", status_code=201)
def create_demo(session: Session = Depends(get_session, scope="function")):
    warehouse = Warehouse(name="杭州 · 一号智慧仓", width=18, height=12, cell_size=1.5)
    session.add(warehouse)
    session.flush()
    change_layout(session, warehouse, demo_locations(), [])
    return snapshot(session, warehouse)


@app.get("/api/warehouses/{warehouse_id}")
def get_warehouse(warehouse_id: int, session: Session = Depends(get_session, scope="function")):
    warehouse = warehouse_or_404(session, warehouse_id)
    key = f"snapshot:{warehouse_id}:{warehouse.revision}"
    value = cache.get_cached(key)
    if value is None:
        value = snapshot(session, warehouse)
        cache.put_cached(key, value)
    return value


@app.put("/api/warehouses/{warehouse_id}")
def update_warehouse(
    warehouse_id: int,
    payload: WarehouseUpdate,
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    check_revision(warehouse, payload.expected_revision)
    validate_layout(
        payload.width,
        payload.height,
        [to_cell(loc) for loc in locations_for(session, warehouse_id)],
    )
    for name, value in payload.model_dump(exclude={"expected_revision"}).items():
        setattr(warehouse, name, value)
    warehouse.revision += 1
    session.flush()
    return snapshot(session, warehouse)


@app.delete("/api/warehouses/{warehouse_id}", status_code=204)
def delete_warehouse(
    warehouse_id: int,
    expected_revision: int = Query(ge=1),
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    check_revision(warehouse, expected_revision)
    session.delete(warehouse)
    session.flush()


@app.get("/api/warehouses/{warehouse_id}/locations")
def list_locations(warehouse_id: int, session: Session = Depends(get_session, scope="function")):
    return snapshot(session, warehouse_or_404(session, warehouse_id))["locations"]


@app.put("/api/warehouses/{warehouse_id}/layout")
def update_layout(
    warehouse_id: int,
    payload: LayoutChange,
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    check_revision(warehouse, payload.expected_revision)
    if not payload.locations and not payload.delete_ids:
        raise DomainError("EMPTY_EDIT", "请至少选择一个要修改的库位")
    change_layout(
        session, warehouse, [loc.model_dump() for loc in payload.locations], payload.delete_ids
    )
    return snapshot(session, warehouse)


@app.post("/api/warehouses/{warehouse_id}/locations", status_code=201)
def create_location(
    warehouse_id: int,
    payload: LocationChange,
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    check_revision(warehouse, payload.expected_revision)
    if session.scalar(
        select(Location.id).where(
            Location.warehouse_id == warehouse_id, Location.x == payload.x, Location.y == payload.y
        )
    ):
        raise DomainError("DUPLICATE_CELL", "该坐标已有库位，请使用更新接口", 409)
    change_layout(session, warehouse, [payload.model_dump(exclude={"expected_revision"})], [])
    return snapshot(session, warehouse)


@app.get("/api/warehouses/{warehouse_id}/locations/{location_id}")
def get_location(
    warehouse_id: int, location_id: int, session: Session = Depends(get_session, scope="function")
):
    warehouse_or_404(session, warehouse_id)
    result = next(
        (
            loc
            for loc in snapshot(session, warehouse_or_404(session, warehouse_id))["locations"]
            if loc["id"] == location_id
        ),
        None,
    )
    if not result:
        raise DomainError("NOT_FOUND", "库位不存在", 404)
    return result


@app.put("/api/warehouses/{warehouse_id}/locations/{location_id}")
def update_location(
    warehouse_id: int,
    location_id: int,
    payload: LocationChange,
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    check_revision(warehouse, payload.expected_revision)
    location = session.scalar(
        select(Location).where(Location.id == location_id, Location.warehouse_id == warehouse_id)
    )
    if not location:
        raise DomainError("NOT_FOUND", "库位不存在", 404)
    if (location.x, location.y) != (payload.x, payload.y):
        raise DomainError(
            "IMMUTABLE_COORDINATE", "移动库位请通过批量布局接口删除旧坐标并创建新坐标"
        )
    change_layout(session, warehouse, [payload.model_dump(exclude={"expected_revision"})], [])
    return snapshot(session, warehouse)


@app.delete("/api/warehouses/{warehouse_id}/locations/{location_id}", status_code=204)
def delete_location(
    warehouse_id: int,
    location_id: int,
    expected_revision: int = Query(ge=1),
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    check_revision(warehouse, expected_revision)
    change_layout(session, warehouse, [], [location_id])


def compute_plan(session: Session, warehouse: Warehouse, items: list[dict]) -> dict:
    cells = [to_cell(loc) for loc in locations_for(session, warehouse.id)]
    return {
        **plan_pick(warehouse.width, warehouse.height, warehouse.cell_size, cells, items),
        "warehouse_id": warehouse.id,
        "warehouse_name": warehouse.name,
        "revision": warehouse.revision,
        "items": items,
        "committed": False,
        "id": None,
        "created_at": None,
    }


@app.post("/api/warehouses/{warehouse_id}/picks/preview")
def preview_pick(
    warehouse_id: int,
    payload: OrderRequest,
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    items = [line.model_dump() for line in payload.items]
    key = f"preview:{warehouse_id}:{warehouse.revision}:{order_fingerprint(items)}"
    plan = cache.get_cached(key)
    if plan is None:
        plan = compute_plan(session, warehouse, items)
        cache.put_cached(key, plan)
    return plan


@app.post("/api/warehouses/{warehouse_id}/picks", status_code=201)
def commit_pick(
    warehouse_id: int,
    payload: CommitRequest,
    session: Session = Depends(get_session, scope="function"),
):
    warehouse = warehouse_or_404(session, warehouse_id, lock=True)
    items = [line.model_dump() for line in payload.items]
    fingerprint = order_fingerprint(items)
    existing = session.scalar(
        select(PickRun).where(
            PickRun.warehouse_id == warehouse_id, PickRun.idempotency_key == payload.idempotency_key
        )
    )
    if existing:
        if existing.order_hash != fingerprint:
            raise DomainError("IDEMPOTENCY_CONFLICT", "该请求编号已用于其他订单", 409)
        return existing.result
    check_revision(warehouse, payload.expected_revision)
    plan = compute_plan(session, warehouse, items)
    locations = {loc.id: loc for loc in locations_for(session, warehouse_id)}
    for allocation in plan["allocations"]:
        location = locations[allocation["location_id"]]
        inventory = dict(location.inventory)
        inventory[allocation["sku"]] -= allocation["quantity"]
        location.inventory = inventory
    warehouse.revision += 1
    plan.update(
        {
            "id": str(uuid4()),
            "committed": True,
            "committed_revision": warehouse.revision,
            "created_at": datetime.now(UTC).isoformat(),
        }
    )
    session.add(
        PickRun(
            id=plan["id"],
            warehouse_id=warehouse_id,
            idempotency_key=payload.idempotency_key,
            order_hash=fingerprint,
            result=plan,
        )
    )
    session.flush()
    return plan


@app.get("/api/warehouses/{warehouse_id}/picks")
def list_picks(
    warehouse_id: int,
    limit: int = Query(default=30, ge=1, le=100),
    session: Session = Depends(get_session, scope="function"),
):
    warehouse_or_404(session, warehouse_id)
    runs = session.scalars(
        select(PickRun)
        .where(PickRun.warehouse_id == warehouse_id)
        .order_by(PickRun.created_at.desc(), PickRun.id.desc())
        .limit(limit)
    )
    return [
        {
            "id": run.id,
            "created_at": run.result["created_at"],
            "distance": run.result["distance"],
            "total_quantity": run.result["total_quantity"],
            "stop_count": len(run.result["stops"]),
            "algorithm": run.result["algorithm"],
        }
        for run in runs
    ]


@app.get("/api/warehouses/{warehouse_id}/picks/{pick_id}")
def get_pick(
    warehouse_id: int, pick_id: str, session: Session = Depends(get_session, scope="function")
):
    run = session.scalar(
        select(PickRun).where(PickRun.id == pick_id, PickRun.warehouse_id == warehouse_id)
    )
    if not run:
        raise DomainError("NOT_FOUND", "拣料记录不存在", 404)
    return run.result

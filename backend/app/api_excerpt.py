"""Illustrative API boundary; the application and service implementation are omitted."""

from typing import Annotated, Protocol

from fastapi import APIRouter, Path
from pydantic import JsonValue

from app.schemas import CommitRequest, OrderRequest, WarehouseWrite

WarehouseId = Annotated[int, Path(gt=0)]


class WarehouseService(Protocol):
    """Business contracts only. Persistence and transaction implementations are private."""

    def create_warehouse(self, payload: WarehouseWrite) -> dict[str, JsonValue]: ...

    def preview_pick(self, warehouse_id: int, payload: OrderRequest) -> dict[str, JsonValue]: ...

    def commit_pick(self, warehouse_id: int, payload: CommitRequest) -> dict[str, JsonValue]: ...


def build_router(service: WarehouseService) -> APIRouter:
    """Build the example routes with a caller-supplied business service."""
    router = APIRouter(prefix="/api", tags=["Warehouse excerpts"])

    @router.post("/warehouses", status_code=201)
    def create_warehouse(payload: WarehouseWrite) -> dict[str, JsonValue]:
        return service.create_warehouse(payload)

    @router.post("/warehouses/{warehouse_id}/picks/preview")
    def preview_pick(warehouse_id: WarehouseId, payload: OrderRequest) -> dict[str, JsonValue]:
        return service.preview_pick(warehouse_id, payload)

    @router.post("/warehouses/{warehouse_id}/picks", status_code=201)
    def commit_pick(warehouse_id: WarehouseId, payload: CommitRequest) -> dict[str, JsonValue]:
        return service.commit_pick(warehouse_id, payload)

    return router

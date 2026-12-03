import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import JsonValue

from app.api_excerpt import build_router
from app.schemas import CommitRequest, OrderRequest, WarehouseWrite


class RecordingService:
    """Record route calls only; this is not a business service implementation."""

    def __init__(self):
        self.calls: list[tuple[str, int | None, object]] = []

    def create_warehouse(self, payload: WarehouseWrite) -> dict[str, JsonValue]:
        self.calls.append(("create", None, payload))
        return {"id": 1, "name": payload.name}

    def preview_pick(self, warehouse_id: int, payload: OrderRequest) -> dict[str, JsonValue]:
        self.calls.append(("preview", warehouse_id, payload))
        return {"warehouse_id": warehouse_id, "committed": False}

    def commit_pick(self, warehouse_id: int, payload: CommitRequest) -> dict[str, JsonValue]:
        self.calls.append(("commit", warehouse_id, payload))
        return {"warehouse_id": warehouse_id, "committed": True}


@pytest.fixture
def endpoint():
    service = RecordingService()
    app = FastAPI()
    app.include_router(build_router(service))
    with TestClient(app) as client:
        yield client, service


def test_create_passes_validated_payload(endpoint):
    client, service = endpoint
    response = client.post("/api/warehouses", json={"name": "Sample", "width": 4, "height": 4})
    assert response.status_code == 201
    assert service.calls[0][0] == "create"
    assert isinstance(service.calls[0][2], WarehouseWrite)


def test_preview_calls_only_the_preview_service(endpoint):
    client, service = endpoint
    response = client.post(
        "/api/warehouses/1/picks/preview", json={"items": [{"sku": "A", "quantity": 2}]}
    )
    assert response.status_code == 200
    assert response.json()["committed"] is False
    assert len(service.calls) == 1
    assert service.calls[0][:2] == ("preview", 1)


def test_commit_passes_version_and_request_key(endpoint):
    client, service = endpoint
    response = client.post(
        "/api/warehouses/1/picks",
        json={
            "items": [{"sku": "A", "quantity": 2}],
            "expected_revision": 3,
            "idempotency_key": "sample-order-01",
        },
    )
    assert response.status_code == 201
    payload = service.calls[0][2]
    assert isinstance(payload, CommitRequest)
    assert payload.expected_revision == 3
    assert payload.idempotency_key == "sample-order-01"


@pytest.mark.parametrize("path", ["/api/warehouses/1/picks", "/api/warehouses/0/picks/preview"])
def test_invalid_request_does_not_reach_service(endpoint, path):
    client, service = endpoint
    response = client.post(path, json={"items": [{"sku": "A", "quantity": 2}]})
    assert response.status_code == 422
    assert service.calls == []

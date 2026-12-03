import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import cache
from app.database import Base, get_session
from app.main import app


@pytest.fixture
def client(monkeypatch):
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)

    def session_override():
        with factory() as session, session.begin():
            yield session

    app.dependency_overrides[get_session] = session_override
    monkeypatch.setattr(cache, "get_cached", lambda key: None)
    monkeypatch.setattr(cache, "put_cached", lambda key, value: None)
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    engine.dispose()


def create(client):
    response = client.post("/api/warehouses", json={"name": "测试仓", "width": 8, "height": 8})
    assert response.status_code == 201
    return response.json()


def with_stock(client):
    warehouse = create(client)
    base = f"/api/warehouses/{warehouse['id']}"
    response = client.put(
        base + "/layout",
        json={
            "expected_revision": warehouse["revision"],
            "locations": [
                {"x": 1, "y": 1, "inventory": {"A": 3}, "picking_priority": 10},
                {"x": 3, "y": 3, "inventory": {"A": 7}, "picking_priority": 5},
            ],
        },
    )
    assert response.status_code == 200
    return base, response.json()


def test_full_crud_and_grid_bounds(client):
    warehouse = create(client)
    base = f"/api/warehouses/{warehouse['id']}"
    response = client.post(
        base + "/locations", json={"expected_revision": 1, "x": 7, "y": 7, "inventory": {"A": 2}}
    )
    assert response.status_code == 201
    location = response.json()["locations"][0]
    assert client.get(base + f"/locations/{location['id']}").status_code == 200
    assert (
        client.put(
            base, json={"name": "缩小", "width": 4, "height": 4, "expected_revision": 2}
        ).status_code
        == 422
    )
    assert client.get(base).json()["width"] == 8
    assert (
        client.delete(base + f"/locations/{location['id']}?expected_revision=2").status_code == 204
    )
    assert (
        client.put(
            base, json={"name": "新名称", "width": 4, "height": 4, "expected_revision": 3}
        ).status_code
        == 200
    )
    assert client.delete(base + "?expected_revision=4").status_code == 204
    assert client.get(base).status_code == 404


def test_preview_does_not_mutate_and_commit_is_idempotent(client):
    base, warehouse = with_stock(client)
    order = {"items": [{"sku": "A", "quantity": 6}]}
    preview = client.post(base + "/picks/preview", json=order).json()
    assert client.get(base).json()["sku_totals"]["A"] == 10
    payload = {
        **order,
        "expected_revision": preview["revision"],
        "idempotency_key": "unique-request-01",
    }
    result = client.post(base + "/picks", json=payload)
    assert result.status_code == 201
    assert result.json()["committed"]
    assert client.get(base).json()["sku_totals"]["A"] == 4
    retry = client.post(base + "/picks", json=payload)
    assert retry.json()["id"] == result.json()["id"]
    assert client.get(base).json()["sku_totals"]["A"] == 4
    assert len(client.get(base + "/picks").json()) == 1
    assert (
        client.get(base + "/picks/" + result.json()["id"]).json()["distance"] == preview["distance"]
    )
    payload["items"][0]["quantity"] = 1
    assert client.post(base + "/picks", json=payload).json()["code"] == "IDEMPOTENCY_CONFLICT"


def test_out_of_stock_rolls_back_entire_order(client):
    base, warehouse = with_stock(client)
    payload = {
        "items": [{"sku": "A", "quantity": 5}, {"sku": "B", "quantity": 1}],
        "expected_revision": warehouse["revision"],
        "idempotency_key": "out-of-stock",
    }
    response = client.post(base + "/picks", json=payload)
    assert response.status_code == 409
    after = client.get(base).json()
    assert after["revision"] == warehouse["revision"]
    assert after["sku_totals"] == {"A": 10}
    assert client.get(base + "/picks").json() == []


def test_stale_preview_cannot_commit(client):
    base, warehouse = with_stock(client)
    client.put(
        base + "/layout",
        json={
            "expected_revision": warehouse["revision"],
            "locations": [{"x": 1, "y": 1, "inventory": {"A": 8}}],
        },
    )
    response = client.post(
        base + "/picks",
        json={
            "items": [{"sku": "A", "quantity": 1}],
            "expected_revision": warehouse["revision"],
            "idempotency_key": "stale-request",
        },
    )
    assert response.status_code == 409
    assert response.json()["code"] == "STALE_REVISION"
    assert client.get(base).json()["sku_totals"]["A"] == 15


def test_batch_invalid_aisle_is_atomic(client):
    warehouse = create(client)
    base = f"/api/warehouses/{warehouse['id']}"
    payload = {
        "expected_revision": 1,
        "locations": [
            {"x": 1, "y": 1, "inventory": {"A": 1}},
            {
                "x": 3,
                "y": 0,
                "storage_type": "RACK",
                "aisle_id": "A",
                "direction": "NORTH_TO_SOUTH",
            },
        ],
    }
    assert client.put(base + "/layout", json=payload).status_code == 422
    assert client.get(base).json()["locations"] == []
    assert client.get(base).json()["revision"] == 1


@pytest.mark.parametrize(
    "location",
    [
        {"x": 0, "y": 0},
        {"x": 9, "y": 1},
        {"x": 1, "y": 1, "inventory": {"A": -1}},
        {"x": 1, "y": 1, "inventory": {"A": True}},
        {"x": 1, "y": 1, "storage_type": "RACK"},
        {"x": 1, "y": 1, "storage_type": "BLOCKED", "inventory": {"A": 2}},
    ],
)
def test_location_validation(client, location):
    warehouse = create(client)
    assert (
        client.post(
            f"/api/warehouses/{warehouse['id']}/locations",
            json={**location, "expected_revision": 1},
        ).status_code
        == 422
    )


def test_cross_warehouse_delete_rejected(client):
    base, warehouse = with_stock(client)
    other = create(client)
    response = client.put(
        f"/api/warehouses/{other['id']}/layout",
        json={"expected_revision": 1, "delete_ids": [warehouse["locations"][0]["id"]]},
    )
    assert response.status_code == 404
    assert len(client.get(base + "/locations").json()) == 2


def test_demo_has_valid_routes(client):
    warehouse = client.post("/api/warehouses/demo").json()
    assert warehouse["stats"]["rack"] == 24
    result = client.post(
        f"/api/warehouses/{warehouse['id']}/picks/preview",
        json={"items": [{"sku": "SKU-A100", "quantity": 55}]},
    )
    assert result.status_code == 200
    assert any(a["storage_type"] == "RACK" for a in result.json()["allocations"])

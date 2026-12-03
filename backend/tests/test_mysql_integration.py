"""Opt-in integration checks against the running MySQL-backed API; only own test data is removed."""

import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import httpx
import pytest

BASE = os.getenv("WAREHOUSE_TEST_URL")
pytestmark = pytest.mark.skipif(
    not BASE, reason="Set WAREHOUSE_TEST_URL for real MySQL/Redis integration"
)


@pytest.fixture
def live_warehouse():
    with httpx.Client(base_url=BASE or "http://127.0.0.1:8008", timeout=30) as client:
        result = client.post(
            "/api/warehouses",
            json={"name": f"integration-{uuid4().hex[:8]}", "width": 8, "height": 8},
        )
        result.raise_for_status()
        warehouse = result.json()
        path = f"/api/warehouses/{warehouse['id']}"
        try:
            response = client.put(
                path + "/layout",
                json={
                    "expected_revision": warehouse["revision"],
                    "locations": [
                        {"x": 1, "y": 1, "inventory": {"TEST-SKU": 10}},
                    ],
                },
            )
            response.raise_for_status()
            yield client, path, response.json()
        finally:
            current = client.get(path)
            if current.status_code == 200:
                cleanup = client.delete(
                    path, params={"expected_revision": current.json()["revision"]}
                )
                cleanup.raise_for_status()


def concurrent_submit(path, revision, keys):
    barrier = Barrier(2)

    def submit(key):
        with httpx.Client(base_url=BASE, timeout=30) as client:
            barrier.wait(timeout=10)
            return client.post(
                path + "/picks",
                json={
                    "items": [{"sku": "TEST-SKU", "quantity": 6}],
                    "expected_revision": revision,
                    "idempotency_key": key,
                },
            )

    with ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(submit, keys))


def test_mysql_serializes_competing_orders(live_warehouse):
    client, path, warehouse = live_warehouse
    responses = concurrent_submit(path, warehouse["revision"], [uuid4().hex, uuid4().hex])
    assert sorted(r.status_code for r in responses) == [201, 409]
    assert client.get(path).json()["sku_totals"]["TEST-SKU"] == 4
    assert len(client.get(path + "/picks").json()) == 1


def test_mysql_concurrent_idempotent_retry(live_warehouse):
    client, path, warehouse = live_warehouse
    key = uuid4().hex
    responses = concurrent_submit(path, warehouse["revision"], [key, key])
    assert [r.status_code for r in responses] == [201, 201]
    assert responses[0].json()["id"] == responses[1].json()["id"]
    assert client.get(path).json()["sku_totals"]["TEST-SKU"] == 4


def test_real_redis_and_revision_cache_invalidation(live_warehouse):
    client, path, warehouse = live_warehouse
    health = client.get("/api/health").json()
    assert health["database"] and health["redis"]
    assert client.get(path).json()["sku_totals"]["TEST-SKU"] == 10
    client.put(
        path + "/layout",
        json={
            "expected_revision": warehouse["revision"],
            "locations": [
                {"x": 1, "y": 1, "inventory": {"TEST-SKU": 23}},
            ],
        },
    ).raise_for_status()
    current = client.get(path).json()
    assert current["revision"] == warehouse["revision"] + 1
    assert current["sku_totals"]["TEST-SKU"] == 23

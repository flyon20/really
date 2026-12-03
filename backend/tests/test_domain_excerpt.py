import pytest

from app.domain_excerpt import Cell, DomainError, allocate, recover_path, shortest_paths


def test_priority_split_and_duplicate_sku():
    cells = [
        Cell(1, 1, 1, picking_priority=5, inventory={"A": 20}),
        Cell(2, 2, 1, picking_priority=10, inventory={"A": 3}),
    ]
    result = allocate(cells, [{"sku": "A", "quantity": 2}, {"sku": "A", "quantity": 5}])
    assert [(a["location_id"], a["quantity"]) for a in result] == [(2, 3), (1, 4)]
    assert cells[1].inventory["A"] == 3


def test_priority_ties_are_stable():
    cells = [
        Cell(3, 3, 2, inventory={"A": 8}),
        Cell(1, 2, 1, inventory={"A": 8}),
        Cell(2, 1, 1, inventory={"A": 8}),
    ]
    assert allocate(cells, [{"sku": "A", "quantity": 2}])[0]["location_id"] == 2


def test_shortages_report_all_skus():
    with pytest.raises(DomainError) as error:
        allocate(
            [Cell(1, 1, 1, inventory={"A": 2})],
            [{"sku": "A", "quantity": 4}, {"sku": "B", "quantity": 3}],
        )
    assert error.value.details == [
        {"sku": "A", "requested": 4, "available": 2, "shortage": 2},
        {"sku": "B", "requested": 3, "available": 0, "shortage": 3},
    ]


def test_shortest_path_follows_directed_edges():
    graph = {(0, 0): [(1, 0)], (1, 0): [(1, 1)], (1, 1): [(0, 1)], (0, 1): []}
    assert recover_path(shortest_paths(graph, (0, 0)), (0, 1)) == [(0, 0), (1, 0), (1, 1), (0, 1)]


def test_reverse_route_is_not_assumed_available():
    graph = {(0, 0): [(1, 0)], (1, 0): []}
    with pytest.raises(DomainError) as error:
        recover_path(shortest_paths(graph, (1, 0)), (0, 0))
    assert error.value.code == "UNREACHABLE"

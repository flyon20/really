import random
from itertools import permutations

import pytest

from app.domain import (
    Cell,
    DomainError,
    allocate,
    exact_tour,
    heuristic_tour,
    make_graph,
    plan_pick,
    tour_cost,
    validate_layout,
)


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


@pytest.mark.parametrize(
    "direction,entry,exit_",
    [
        ("NORTH_TO_SOUTH", (2, 0), (2, 4)),
        ("SOUTH_TO_NORTH", (2, 4), (2, 0)),
    ],
)
def test_rack_legal_entry_and_exit_only(direction, entry, exit_):
    cells = [Cell(y, 2, y, "RACK", direction, aisle_id="A") for y in range(1, 4)]
    validate_layout(6, 6, cells)
    graph = make_graph(6, 6, cells)
    first = (2, 1) if entry[1] == 0 else (2, 3)
    last = (2, 3) if exit_[1] == 4 else (2, 1)
    assert first in graph[entry]
    assert entry not in graph[first]
    assert exit_ in graph[last]
    assert last not in graph[exit_]
    for y in range(1, 4):
        assert (2, y) not in graph[(1, y)]
        assert (1, y) not in graph[(2, y)]
        assert (3, y) not in graph[(2, y)]


def test_floor_can_be_one_way():
    graph = make_graph(4, 4, [Cell(1, 1, 1, direction="SOUTH_TO_NORTH")])
    assert graph[(1, 1)] == [(1, 0)]
    assert (1, 1) in graph[(1, 2)]
    assert (1, 1) not in graph[(1, 0)]


@pytest.mark.parametrize(
    "cells",
    [
        [Cell(1, 0, 0)],
        [Cell(1, 10, 1)],
        [Cell(1, 2, 1), Cell(2, 2, 1)],
        [Cell(1, 2, 0, "RACK", "NORTH_TO_SOUTH", aisle_id="A")],
        [
            Cell(1, 2, 1, "RACK", "NORTH_TO_SOUTH", aisle_id="A"),
            Cell(2, 2, 3, "RACK", "NORTH_TO_SOUTH", aisle_id="A"),
        ],
        [
            Cell(1, 2, 1, "RACK", "NORTH_TO_SOUTH", aisle_id="A"),
            Cell(2, 3, 2, "RACK", "NORTH_TO_SOUTH", aisle_id="A"),
        ],
        [Cell(1, 2, 1, "RACK", "BIDIRECTIONAL", aisle_id="A")],
    ],
)
def test_invalid_layout_rejected(cells):
    with pytest.raises(DomainError):
        validate_layout(6, 6, cells)


def test_return_route_respects_every_directed_edge():
    cells = [
        Cell(y, 2, y, "RACK", "NORTH_TO_SOUTH", aisle_id="A", inventory={"A": 1})
        for y in range(1, 4)
    ]
    result = plan_pick(6, 6, 1.5, cells, [{"sku": "A", "quantity": 2}])
    route = [(p["x"], p["y"]) for p in result["route"]]
    graph = make_graph(6, 6, cells)
    assert route[0] == route[-1] == (0, 0)
    assert all(b in graph[a] for a, b in zip(route, route[1:], strict=False))
    assert (2, 4) in route
    assert result["distance"] == (len(route) - 1) * 1.5
    assert result["optimal"]


def test_unreachable_has_no_inventory_side_effect():
    cells = [Cell(1, 2, 2, inventory={"A": 5})]
    cells += [
        Cell(i + 2, x, y, "BLOCKED") for i, (x, y) in enumerate([(1, 2), (3, 2), (2, 1), (2, 3)])
    ]
    with pytest.raises(DomainError, match="无法合法到达"):
        plan_pick(5, 5, 1, cells, [{"sku": "A", "quantity": 1}])
    assert cells[0].inventory["A"] == 5


@pytest.mark.parametrize("seed", range(5))
def test_exact_tour_matches_brute_force_for_asymmetric_costs(seed):
    rng = random.Random(seed)
    distances = [[0 if a == b else rng.randint(1, 25) for b in range(6)] for a in range(6)]
    expected = min(tour_cost([0, *p, 0], distances) for p in permutations(range(1, 6)))
    assert tour_cost(exact_tour(distances), distances) == expected


def test_large_order_is_labeled_heuristic_and_not_worse_than_baseline():
    cells = [Cell(i, i % 6 + 1, i // 6 + 1, inventory={"A": 1}) for i in range(13)]
    result = plan_pick(10, 10, 1, cells, [{"sku": "A", "quantity": 13}])
    assert result["algorithm"] == "nearest-neighbor-2opt"
    assert not result["optimal"]
    assert result["distance"] <= result["baseline_distance"]
    assert len(result["stops"]) == 13


def test_heuristic_visits_all_stops_once_in_directed_matrix():
    rng = random.Random(42)
    matrix = [[0 if i == j else rng.randint(1, 50) for j in range(15)] for i in range(15)]
    tour = heuristic_tour(matrix)
    assert tour[0] == tour[-1] == 0
    assert sorted(tour[1:-1]) == list(range(1, 15))
    assert tour_cost(tour, matrix) <= tour_cost([0, *range(1, 15), 0], matrix)

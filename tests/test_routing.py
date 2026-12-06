"""Real routing logic on a small deterministic road graph; no network calls."""

import networkx as nx
import pytest
from fastapi import HTTPException
from shapely.geometry import LineString

from api.services.routing_service import compute_route_options
from ml.routing import compare_routes


def road_graph():
    graph = nx.MultiDiGraph(crs="EPSG:4326")
    for node, x, y in [(1, 87.29, 23.53), (2, 87.291, 23.53), (3, 87.292, 23.53)]:
        graph.add_node(node, x=x, y=y)
    graph.add_edge(1, 2, length=100., base_risk=.9, lighting_penalty=.5,
                   geometry=LineString([(87.29, 23.53), (87.2905, 23.5304), (87.291, 23.53)]))
    # Safer but longer parallel edge: summaries must use the chosen edge!
    graph.add_edge(1, 2, length=130., base_risk=.1, lighting_penalty=.1,
                   geometry=LineString([(87.291, 23.53), (87.2905, 23.5295), (87.29, 23.53)]))
    graph.add_edge(2, 3, length=100., base_risk=.2, lighting_penalty=.1)
    return graph


def test_route_uses_curved_road_geometry_and_correct_parallel_edge():
    graph = road_graph()
    result = compare_routes(graph, 23.53, 87.29, 23.53, 87.292, 12)
    short, safe = result['routes']
    assert [23.5304, 87.2905] in short['coordinates']
    assert [23.5295, 87.2905] in safe['coordinates']
    assert safe['coordinates'][0] == [23.53, 87.29]
    assert safe['coordinates'][-1] == [23.53, 87.292]
    assert short['total_distance_m'] == 200
    assert safe['total_distance_m'] == 230
    assert safe['mean_predicted_risk'] < short['mean_predicted_risk']
    assert all('safe_cost' not in data for _, _, data in graph.edges(data=True))


def test_missing_graph_never_returns_fictional_route():
    with pytest.raises(HTTPException) as error:
        compute_route_options(None, 23.53, 87.29, 23.53, 87.292)
    assert error.value.status_code == 503


def test_outside_coverage_is_not_silently_snapped_to_another_city():
    with pytest.raises(HTTPException) as error:
        compute_route_options(road_graph(), 22.57, 88.36, 23.53, 87.292)
    assert error.value.status_code == 422

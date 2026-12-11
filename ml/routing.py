"""Time-aware, risk-weighted route comparison using NetworkX + OSMnx."""

from typing import Any
import networkx as nx
import osmnx as ox

from api.services.geo import haversine_meters


def _is_night(hour: int) -> bool:
    return hour >= 20 or hour < 5


def _segment_risk(edge_data: dict[str, Any], hour: int) -> float:
    base = float(edge_data.get("base_risk", 0.5))
    lighting = float(edge_data.get("lighting_penalty", 0.6))
    if _is_night(hour):
        return min(1.0, base + 0.25 * lighting)
    return base


def _path_summary(graph: nx.MultiDiGraph, path: list[int], hour: int, cost: str = "length") -> dict[str, Any]:
    coords = []
    segments = []
    total_length = 0.0
    weighted_risk_sum = 0.0

    for u, v in zip(path[:-1], path[1:]):
        edge_dict = graph.get_edge_data(u, v)
        # Pick the shortest parallel edge if multiple exist
        best_edge = min(edge_dict.values(), key=lambda d: float(d.get(cost, 1.0)))
        geometry = best_edge.get("geometry")
        points = [[y, x] for x, y in geometry.coords] if geometry is not None else [
            [graph.nodes[u]["y"], graph.nodes[u]["x"]],
            [graph.nodes[v]["y"], graph.nodes[v]["x"]],
        ]
        # Edge geometry may be stored in the opposite orientation.
        origin = graph.nodes[u]
        if haversine_meters(*points[-1], origin["y"], origin["x"]) < haversine_meters(*points[0], origin["y"], origin["x"]):
            points.reverse()
        coords.extend(points if not coords else points[1:])
        length = float(best_edge.get("length", 1.0))
        risk = _segment_risk(best_edge, hour)
        total_length += length
        weighted_risk_sum += risk * length
        segments.append(
            {
                "from_node": u,
                "to_node": v,
                "name": best_edge.get("name", "Unnamed road"),
                "length_m": round(length, 1),
                "predicted_risk": round(risk, 4),
                "h3_cell": best_edge.get("h3_cell"),
            }
        )

    last = path[-1]
    coords.append([graph.nodes[last]["y"], graph.nodes[last]["x"]])
    mean_risk = weighted_risk_sum / max(total_length, 1.0)

    return {
        "total_distance_m": round(total_length, 1),
        "mean_predicted_risk": round(mean_risk, 4),
        "coordinates": coords,
        "segments": segments,
    }


def compare_routes(
    graph: nx.MultiDiGraph,
    start_lat: float,
    start_lon: float,
    end_lat: float,
    end_lon: float,
    hour: int = 21,
) -> dict[str, Any]:
    """Return shortest-distance and lower-risk balanced route options."""
    orig_node = ox.nearest_nodes(graph, start_lon, start_lat)
    dest_node = ox.nearest_nodes(graph, end_lon, end_lat)

    for node, lat, lon in [(orig_node, start_lat, start_lon), (dest_node, end_lat, end_lon)]:
        if haversine_meters(lat, lon, graph.nodes[node]["y"], graph.nodes[node]["x"]) > 200:
            raise ValueError("Location is outside supported road coverage (more than 200m from the road graph).")
    if orig_node == dest_node:
        raise ValueError("Origin and destination are too close to plan a road route.")
    # Do not mutate the shared cached graph: requests can use different travel hours.
    graph = graph.copy()
    # Set dynamic edge costs for this hour with strong sensitivity to high-risk segments
    for _, _, _, data in graph.edges(keys=True, data=True):
        length = float(data.get("length", 1.0))
        risk = _segment_risk(data, hour)
        data["safe_cost"] = length * (1.0 + 25.0 * (max(0.0, risk - 0.35) ** 2))

    shortest_path = nx.shortest_path(graph, orig_node, dest_node, weight="length")
    safest_path = nx.shortest_path(graph, orig_node, dest_node, weight="safe_cost")

    shortest_summary = _path_summary(graph, shortest_path, hour)
    safest_summary = _path_summary(graph, safest_path, hour, "safe_cost")

    # If the shortest path and safe_cost path converged on nearly identical roads,
    # test whether an alternative real OSM path exists with strictly lower risk
    # within a reasonable walking detour (<= 1.45x shortest distance).
    if safest_summary["mean_predicted_risk"] >= shortest_summary["mean_predicted_risk"] - 0.005 and len(shortest_path) > 2:
        alt_graph = graph.copy()
        shortest_edges = set(zip(shortest_path[:-1], shortest_path[1:]))
        for u, v, _, data in alt_graph.edges(keys=True, data=True):
            if (u, v) in shortest_edges or (v, u) in shortest_edges:
                risk = _segment_risk(data, hour)
                data["alt_cost"] = float(data.get("safe_cost", 1.0)) * (1.0 + 12.0 * risk)
            else:
                data["alt_cost"] = float(data.get("safe_cost", 1.0))
        try:
            alt_path = nx.shortest_path(alt_graph, orig_node, dest_node, weight="alt_cost")
            alt_summary = _path_summary(alt_graph, alt_path, hour, "alt_cost")
            if (
                alt_summary["mean_predicted_risk"] < shortest_summary["mean_predicted_risk"]
                and alt_summary["total_distance_m"] <= shortest_summary["total_distance_m"] * 1.45
            ):
                safest_summary = alt_summary
        except (nx.NetworkXNoPath, nx.NodeNotFound):
            pass

    return {
        "hour": hour,
        "night_mode_active": _is_night(hour),
        "routes": [
            {"label": "shortest", **shortest_summary},
            {"label": "lower_predicted_risk", **safest_summary},
        ],
    }

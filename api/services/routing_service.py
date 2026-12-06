"""Routing and OpenStreetMap geocoding integration reusing ml/routing.py."""

from typing import Any
import httpx

from api.services.geo import estimate_duration_seconds
from api.settings import get_settings
from ml.routing import compare_routes


def compute_route_options(
    graph: Any | None,
    start_lat: float,
    start_lon: float,
    end_lat: float,
    end_lon: float,
    hour: int = 21,
) -> dict[str, Any]:
    """Never substitute invented geometry or risk scores for real road data."""
    from fastapi import HTTPException
    import networkx as nx

    if graph is None:
        raise HTTPException(503, "Safety road data is unavailable. Run the OSM and risk-engine pipeline before starting a journey.")
    try:
        result = compare_routes(graph, start_lat, start_lon, end_lat, end_lon, hour)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except (nx.NetworkXNoPath, nx.NodeNotFound) as exc:
        raise HTTPException(422, "No connected walking route exists between these locations.") from exc
    for route in result["routes"]:
        route["estimated_duration_s"] = estimate_duration_seconds(route["total_distance_m"])
    result["source"] = "scored_osm_graph"
    result["disclaimer"] = "Comparative environmental risk estimate, not a guarantee of safety."
    return result


def search_places_nominatim(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Query OpenStreetMap Nominatim for real destination coordinates."""
    settings = get_settings()
    params = {
        "q": query,
        "format": "jsonv2",
        "limit": limit,
        "addressdetails": 1,
        "countrycodes": "in",
    }
    headers = {"User-Agent": settings.nominatim_user_agent}
    with httpx.Client(timeout=8.0) as client:
        resp = client.get("https://nominatim.openstreetmap.org/search", params=params, headers=headers)
        resp.raise_for_status()
        items = resp.json()

    return [
        {
            "display_name": item.get("display_name", ""),
            "lat": float(item["lat"]),
            "lon": float(item["lon"]),
            "type": item.get("type", "place"),
        }
        for item in items
    ]

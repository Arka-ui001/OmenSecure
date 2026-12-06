"""Compute road-segment and H3 hexagon comparative risk scores from real OSM + NCRB data."""

import json
import numpy as np
import geopandas as gpd
import osmnx as ox
import h3
from scipy.spatial import cKDTree

from config import ACTIVE_CITY, CITIES, DATA_PROCESSED_DIR, RISK_WEIGHTS

HIGHWAY_ISOLATION = {
    "motorway": 0.30,
    "trunk": 0.25,
    "primary": 0.20,
    "secondary": 0.25,
    "tertiary": 0.40,
    "residential": 0.50,
    "living_street": 0.45,
    "unclassified": 0.65,
    "service": 0.80,
    "footway": 0.75,
    "pedestrian": 0.40,
    "path": 0.90,
    "track": 0.95,
}


def _to_h3(lat: float, lon: float, res: int) -> str:
    """Support both h3 v3 (geo_to_h3) and h3 v4 (latlng_to_cell)."""
    if hasattr(h3, "latlng_to_cell"):
        return h3.latlng_to_cell(lat, lon, res)
    return h3.geo_to_h3(lat, lon, res)


def _h3_boundary(cell: str) -> list[tuple[float, float]]:
    """Return [(lon, lat), ...] polygon coordinates for an H3 cell."""
    if hasattr(h3, "cell_to_boundary"):
        pts = h3.cell_to_boundary(cell)
    else:
        pts = h3.h3_to_geo_boundary(cell, geo_json=False)
    coords = [(lon, lat) for lat, lon in pts]
    coords.append(coords[0])
    return coords


def _highway_score(hw) -> float:
    if isinstance(hw, list):
        hw = hw[0]
    return HIGHWAY_ISOLATION.get(str(hw), 0.60)


def _lighting_score(lit) -> float:
    if lit is None or (isinstance(lit, float) and np.isnan(lit)):
        return 0.60
    val = str(lit).strip().lower()
    if val in {"yes", "24/7", "automatic"}:
        return 0.10
    if val in {"no", "none"}:
        return 1.00
    return 0.60


def _load_regional_prior(city_key: str) -> dict:
    cfg = CITIES[city_key]
    priors_path = DATA_PROCESSED_DIR / "ncrb_priors.json"
    if not priors_path.exists():
        return {
            "geo_level": cfg["ncrb_geo_level"],
            "geo_name": cfg["ncrb_geo_name"],
            "normalized_prior": 0.5,
            "note": "Default prior (run ml.preprocess_ncrb to load NCRB CSVs)",
        }
    priors = json.loads(priors_path.read_text(encoding="utf-8"))
    level_dict = priors.get(cfg["ncrb_geo_level"], {})
    entry = level_dict.get(cfg["ncrb_geo_name"], {})
    return {
        "geo_level": cfg["ncrb_geo_level"],
        "geo_name": cfg["ncrb_geo_name"],
        "normalized_prior": entry.get("normalized_prior", 0.5),
        "total_crime_rate_per_100k": entry.get("total_crime_rate_per_100k"),
    }


def compute_risk(city_key: str = ACTIVE_CITY) -> None:
    from shapely.geometry import Polygon

    cfg = CITIES[city_key]
    graph_path = DATA_PROCESSED_DIR / f"{city_key}_graph.graphml"
    pois_path = DATA_PROCESSED_DIR / f"{city_key}_pois.geojson"

    graph = ox.load_graphml(graph_path)
    nodes_gdf, edges_gdf = ox.graph_to_gdfs(graph)
    pois_gdf = gpd.read_file(pois_path) if pois_path.exists() else gpd.GeoDataFrame(columns=["safety_category", "geometry"], crs="EPSG:4326")

    # Project to metric CRS for accurate meter-level distance queries
    edges_proj = ox.projection.project_gdf(edges_gdf)
    midpoints_proj = edges_proj.geometry.centroid
    midpoints_wgs = midpoints_proj.to_crs("EPSG:4326")

    pois_proj = pois_gdf.to_crs(edges_proj.crs) if not pois_gdf.empty else pois_gdf
    help_pois = pois_proj[pois_proj["safety_category"].isin(["help_police", "help_medical", "transit"])] if not pois_proj.empty else pois_proj
    act_pois = pois_proj[pois_proj["safety_category"] == "activity_poi"] if not pois_proj.empty else pois_proj

    edge_xy = np.column_stack([midpoints_proj.x, midpoints_proj.y])

    if not help_pois.empty:
        help_tree = cKDTree(np.column_stack([help_pois.geometry.x, help_pois.geometry.y]))
        help_dists, _ = help_tree.query(edge_xy, k=1)
        help_score = np.clip(help_dists / 2000.0, 0.0, 1.0)
    else:
        help_score = np.full(len(edges_gdf), 0.7)

    if not act_pois.empty:
        act_tree = cKDTree(np.column_stack([act_pois.geometry.x, act_pois.geometry.y]))
        counts = np.array([len(idx) for idx in act_tree.query_ball_point(edge_xy, r=250.0)])
        poi_sparsity = 1.0 - np.clip(counts / 10.0, 0.0, 1.0)
    else:
        poi_sparsity = np.full(len(edges_gdf), 0.7)

    road_isolation = edges_gdf["highway"].apply(_highway_score).to_numpy()
    lighting = edges_gdf["lit"].apply(_lighting_score).to_numpy() if "lit" in edges_gdf.columns else np.full(len(edges_gdf), 0.6)

    physical_risk = (
        RISK_WEIGHTS["road_isolation"] * road_isolation
        + RISK_WEIGHTS["help_distance"] * help_score
        + RISK_WEIGHTS["poi_sparsity"] * poi_sparsity
        + RISK_WEIGHTS["lighting_penalty"] * lighting
    )

    prior_info = _load_regional_prior(city_key)
    ncrb_prior = prior_info["normalized_prior"]

    base_risk = np.clip(0.85 * physical_risk + 0.15 * ncrb_prior, 0.0, 1.0)

    edges_gdf["base_risk"] = np.round(base_risk, 4)
    edges_gdf["lighting_penalty"] = np.round(lighting, 4)
    edges_gdf["h3_cell"] = [
        _to_h3(pt.y, pt.x, cfg["h3_resolution"]) for pt in midpoints_wgs
    ]

    # Attach risk attributes back to the NetworkX graph for fast routing
    for (u, v, k), row in edges_gdf.iterrows():
        if graph.has_edge(u, v, k):
            graph[u][v][k]["base_risk"] = float(row["base_risk"])
            graph[u][v][k]["lighting_penalty"] = float(row["lighting_penalty"])
            graph[u][v][k]["h3_cell"] = str(row["h3_cell"])

    scored_graph_path = DATA_PROCESSED_DIR / f"{city_key}_scored_graph.graphml"
    ox.save_graphml(graph, filepath=scored_graph_path)

    # Aggregate into H3 hexagons for the Safety Map & Admin Heatmap
    h3_agg = (
        edges_gdf.groupby("h3_cell")
        .agg(
            mean_risk=("base_risk", "mean"),
            max_risk=("base_risk", "max"),
            segment_count=("base_risk", "count"),
        )
        .reset_index()
    )
    h3_agg["mean_risk"] = h3_agg["mean_risk"].round(4)
    h3_agg["max_risk"] = h3_agg["max_risk"].round(4)
    h3_agg["regional_prior_level"] = prior_info["geo_level"]
    h3_agg["regional_prior_name"] = prior_info["geo_name"]
    h3_agg["geometry"] = [Polygon(_h3_boundary(c)) for c in h3_agg["h3_cell"]]

    h3_gdf = gpd.GeoDataFrame(h3_agg, crs="EPSG:4326")
    h3_path = DATA_PROCESSED_DIR / f"{city_key}_h3_risk.geojson"
    h3_gdf.to_file(h3_path, driver="GeoJSON")
    print(f"Saved scored graph -> {scored_graph_path}")
    print(f"Saved {len(h3_gdf)} H3 safety hexagons -> {h3_path}")


if __name__ == "__main__":
    compute_risk()

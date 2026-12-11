"""Download and cache OpenStreetMap road network and safety POIs for the active city."""

import geopandas as gpd
import osmnx as ox
import pandas as pd

from config import ACTIVE_CITY, CITIES, DATA_PROCESSED_DIR


POI_GROUPS = {
    "help_police": {"amenity": ["police"]},
    "help_medical": {"amenity": ["hospital", "clinic"]},
    "transit": {
        "highway": ["bus_stop"],
        "amenity": ["bus_station"],
        "railway": ["station", "halt"],
    },
    "activity_poi": {
        "amenity": ["pharmacy", "fuel", "atm", "bank", "restaurant", "cafe"],
        "shop": True,
    },
}


def fetch_city_data(city_key: str = ACTIVE_CITY) -> None:
    cfg = CITIES[city_key]
    place_query = cfg["osm_query"]
    DATA_PROCESSED_DIR.mkdir(parents=True, exist_ok=True)

    print(f"Downloading road network for '{place_query}'...")
    if "lit" not in ox.settings.useful_tags_way:
        ox.settings.useful_tags_way = [*ox.settings.useful_tags_way, "lit"]
    center_point = cfg.get("center", (23.5204, 87.3119))
    radius_m = cfg.get("radius_m", 7000)
    use_point_fallback = False
    try:
        graph = ox.graph_from_place(place_query, network_type="walk", simplify=True)
    except TypeError:
        use_point_fallback = True
        print(f"  Place polygon unavailable; downloading {radius_m}m walking network around {center_point}...")
        graph = ox.graph_from_point(center_point, dist=radius_m, network_type="walk", simplify=True)
    graph_path = DATA_PROCESSED_DIR / f"{city_key}_graph.graphml"
    ox.save_graphml(graph, filepath=graph_path)
    print(f"Saved road graph ({len(graph.nodes)} nodes, {len(graph.edges)} edges) -> {graph_path}")

    poi_frames = []
    for category, tags in POI_GROUPS.items():
        try:
            gdf = (
                ox.features_from_point(center_point, tags=tags, dist=radius_m)
                if use_point_fallback
                else ox.features_from_place(place_query, tags=tags)
            )
            if gdf.empty:
                continue
            gdf = gdf[["geometry"]].copy()
            gdf["geometry"] = gdf.geometry.centroid
            gdf["safety_category"] = category
            poi_frames.append(gdf)
            print(f"  Fetched {len(gdf)} POIs for {category}")
        except Exception as exc:
            print(f"  [WARN] Could not fetch {category}: {exc}")

    if poi_frames:
        all_pois = gpd.GeoDataFrame(pd.concat(poi_frames, ignore_index=True), crs="EPSG:4326")
    else:
        all_pois = gpd.GeoDataFrame({"safety_category": [], "geometry": []}, crs="EPSG:4326")

    pois_path = DATA_PROCESSED_DIR / f"{city_key}_pois.geojson"
    all_pois.to_file(pois_path, driver="GeoJSON")
    print(f"Saved {len(all_pois)} safety POIs -> {pois_path}")


if __name__ == "__main__":
    fetch_city_data()

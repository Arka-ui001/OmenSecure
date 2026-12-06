"""ML modules for Hotspot Detection (HDBSCAN) and Anomaly Detection (MAD / Isolation Forest)."""

from typing import Any
import numpy as np
from sklearn.cluster import HDBSCAN
from sklearn.ensemble import IsolationForest


def detect_hotspots(reports: list[dict[str, Any]], min_cluster_size: int = 3) -> list[dict]:
    """Identify spatial crime hotspots from validated geo-located user reports.

    Expects each report dict to have 'lat' and 'lon'.
    """
    if len(reports) < min_cluster_size:
        return []

    coords_rad = np.radians([[r["lat"], r["lon"]] for r in reports])
    clusterer = HDBSCAN(
        min_cluster_size=min_cluster_size,
        metric="haversine",
        cluster_selection_epsilon=0.00015,  # ~1 km in radians
    )
    labels = clusterer.fit_predict(coords_rad)

    hotspots = []
    for label in sorted(set(labels)):
        if label == -1:
            continue
        members = [r for r, lbl in zip(reports, labels) if lbl == label]
        lats = [m["lat"] for m in members]
        lons = [m["lon"] for m in members]
        hotspots.append(
            {
                "cluster_id": int(label),
                "center_lat": round(float(np.mean(lats)), 6),
                "center_lon": round(float(np.mean(lons)), 6),
                "incident_count": len(members),
                "categories": sorted({m.get("category", "unknown") for m in members}),
            }
        )
    return hotspots


def detect_count_anomalies(counts: list[float], threshold: float = 3.0) -> list[dict]:
    """Flag unusual spikes in a time series using Modified Z-Score (MAD)."""
    arr = np.asarray(counts, dtype=float)
    if len(arr) < 4:
        return []
    median = np.median(arr)
    mad = np.median(np.abs(arr - median))
    if mad == 0:
        return []
    mod_z = 0.6745 * (arr - median) / mad
    return [
        {"index": int(i), "value": float(arr[i]), "modified_z": round(float(mod_z[i]), 3)}
        for i in range(len(arr))
        if mod_z[i] > threshold
    ]


def detect_profile_anomalies(feature_matrix: np.ndarray, contamination: float = 0.1) -> list[int]:
    """Flag areas with unusual multi-category crime profiles using Isolation Forest."""
    if len(feature_matrix) < 5:
        return []
    model = IsolationForest(contamination=contamination, random_state=42)
    preds = model.fit_predict(feature_matrix)
    return [int(i) for i, p in enumerate(preds) if p == -1]

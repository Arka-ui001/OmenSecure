"""Geodesic distance, point-to-route deviation, and duration estimation helpers."""

import math

EARTH_RADIUS_M = 6371000.0


def haversine_meters(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Return great-circle distance in meters between two WGS84 coordinates."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    return 2.0 * EARTH_RADIUS_M * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def _to_local_xy(lat: float, lon: float, ref_lat: float, ref_lon: float) -> tuple[float, float]:
    """Local equirectangular projection in meters centered on ref_lat, ref_lon."""
    lat_rad = math.radians(ref_lat)
    x = math.radians(lon - ref_lon) * EARTH_RADIUS_M * math.cos(lat_rad)
    y = math.radians(lat - ref_lat) * EARTH_RADIUS_M
    return x, y


def _point_to_segment_distance_m(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> float:
    dx = bx - ax
    dy = by - ay
    seg_len_sq = dx * dx + dy * dy
    if seg_len_sq <= 1e-9:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg_len_sq))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return math.hypot(px - proj_x, py - proj_y)


def distance_to_route_meters(lat: float, lon: float, route_coords: list[list[float]]) -> float:
    """Compute minimum distance in meters from (lat, lon) to a polyline [[lat, lon], ...]."""
    if not route_coords:
        return 0.0
    if len(route_coords) == 1:
        return haversine_meters(lat, lon, route_coords[0][0], route_coords[0][1])

    px, py = _to_local_xy(lat, lon, lat, lon)
    min_dist = float("inf")
    prev_x, prev_y = _to_local_xy(route_coords[0][0], route_coords[0][1], lat, lon)

    for pt in route_coords[1:]:
        curr_x, curr_y = _to_local_xy(pt[0], pt[1], lat, lon)
        d = _point_to_segment_distance_m(px, py, prev_x, prev_y, curr_x, curr_y)
        if d < min_dist:
            min_dist = d
        prev_x, prev_y = curr_x, curr_y

    return round(min_dist, 2)


def estimate_duration_seconds(distance_m: float, speed_mps: float = 1.4) -> int:
    """Estimate urban walking/commute duration in seconds (default 1.4 m/s ~ 5 km/h)."""
    if distance_m <= 0:
        return 0
    return max(60, int(round(distance_m / max(speed_mps, 0.5))))

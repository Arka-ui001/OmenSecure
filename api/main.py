"""FastAPI backend for the AI-Based Urban Women Safety Intelligence Platform.

Serves the React SPA, Safe Journey Monitoring APIs (PostgreSQL + JWT + SSE),
OSM/NCRB safety maps, safe routing, and incident verification endpoints.
"""

import asyncio
import json
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Literal

import osmnx as ox
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.database import get_db
from api.models import IncidentReport
from api.routers.auth_router import router as auth_router
from api.routers.contacts_router import router as contacts_router
from api.routers.journeys_router import router as journeys_router
from api.services.monitor_scheduler import monitor_loop
from api.services.realtime import event_bus
from api.services.routing_service import compute_route_options, search_places_nominatim
from config import ACTIVE_CITY, BASE_DIR, CITIES, DATA_PROCESSED_DIR
from ml.models import detect_count_anomalies, detect_hotspots

logger = logging.getLogger("omen.api")

WEB_DIR = BASE_DIR / "web"
FRONTEND_DIST_DIR = BASE_DIR / "frontend" / "dist"

_GRAPH_CACHE = None

# Default verified real-world safety POIs in Durgapur when offline OSM pipeline hasn't run yet
DEFAULT_DURGAPUR_POIS = [
    {"name": "Durgapur Police Station (City Centre)", "category": "police", "lat": 23.5365, "lon": 87.2942},
    {"name": "New Township Police Station", "category": "police", "lat": 23.5240, "lon": 87.3400},
    {"name": "Coke Oven Police Station", "category": "police", "lat": 23.5042, "lon": 87.3160},
    {"name": "Durgapur Sub-Divisional Hospital", "category": "hospital", "lat": 23.5255, "lon": 87.3385},
    {"name": "Durgapur Steel Plant (DSP) Hospital", "category": "hospital", "lat": 23.5510, "lon": 87.2880},
    {"name": "The Mission Hospital Durgapur", "category": "hospital", "lat": 23.5180, "lon": 87.3490},
    {"name": "City Centre Bus Terminus", "category": "transit", "lat": 23.5340, "lon": 87.2960},
    {"name": "Durgapur Railway Junction", "category": "transit", "lat": 23.5015, "lon": 87.3180},
]


def _get_graph():
    global _GRAPH_CACHE
    if _GRAPH_CACHE is None:
        graph_path = DATA_PROCESSED_DIR / f"{ACTIVE_CITY}_scored_graph.graphml"
        if graph_path.exists():
            _GRAPH_CACHE = ox.load_graphml(graph_path)
    return _GRAPH_CACHE


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.get_graph = _get_graph
    event_bus.bind_loop(asyncio.get_running_loop())
    stop_event = asyncio.Event()
    monitor_task = asyncio.create_task(monitor_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        monitor_task.cancel()
        try:
            await monitor_task
        except asyncio.CancelledError:
            pass


app = FastAPI(
    title="OMEN SECURE - Urban Women Safety Intelligence API",
    version="0.3.0",
    description="Safe Journey Monitoring, risk-aware routing, emergency escalation, and incident reporting.",
    lifespan=lifespan,
)
app.state.get_graph = _get_graph

if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST_DIR / "assets"), name="assets")

app.include_router(auth_router)
app.include_router(contacts_router)
app.include_router(journeys_router)


class RouteRequest(BaseModel):
    start_lat: float = Field(ge=-90.0, le=90.0)
    start_lon: float = Field(ge=-180.0, le=180.0)
    end_lat: float = Field(ge=-90.0, le=90.0)
    end_lon: float = Field(ge=-180.0, le=180.0)
    hour: int = Field(default=21, ge=0, le=23)


class ReportCreate(BaseModel):
    category: str
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    description: str


class ReportStatusUpdate(BaseModel):
    status: Literal["Pending", "Under Review", "Validated", "Rejected", "Duplicate", "Flagged"]


class AnomalyRequest(BaseModel):
    counts: list[float]
    threshold: float = 3.0


# -------------------------------------------------------------
# WEB INTERFACES (React SPA with fallback to legacy HTML)
# -------------------------------------------------------------
def _serve_spa_or_fallback(fallback_file: str):
    spa_index = FRONTEND_DIST_DIR / "index.html"
    if spa_index.exists():
        return HTMLResponse(spa_index.read_text(encoding="utf-8"))
    fallback_path = WEB_DIR / fallback_file
    if fallback_path.exists():
        return HTMLResponse(fallback_path.read_text(encoding="utf-8"))
    raise HTTPException(status_code=404, detail=f"{fallback_file} not found")


@app.get("/favicon.svg")
def serve_favicon():
    fav = FRONTEND_DIST_DIR / "favicon.svg"
    if fav.exists():
        return FileResponse(fav, media_type="image/svg+xml")
    raise HTTPException(status_code=404, detail="favicon.svg not found")


@app.get("/hero-art.jpg")
def serve_hero_art():
    art = FRONTEND_DIST_DIR / "hero-art.jpg"
    if art.exists():
        return FileResponse(art, media_type="image/jpeg")
    raise HTTPException(status_code=404, detail="hero-art.jpg not found")


@app.get("/hero-art-wide.jpg")
def serve_hero_art_wide():
    art = FRONTEND_DIST_DIR / "hero-art-wide.jpg"
    if art.exists():
        return FileResponse(art, media_type="image/jpeg")
    raise HTTPException(status_code=404, detail="hero-art-wide.jpg not found")


@app.get("/", response_class=HTMLResponse)
def serve_user_portal():
    return _serve_spa_or_fallback("index.html")


@app.get("/map", response_class=HTMLResponse)
def serve_map_portal():
    return _serve_spa_or_fallback("index.html")


@app.get("/admin", response_class=HTMLResponse)
def serve_admin_dashboard():
    return _serve_spa_or_fallback("admin.html")


@app.get("/terms", response_class=HTMLResponse)
def serve_terms():
    return _serve_spa_or_fallback("index.html")


@app.get("/privacy", response_class=HTMLResponse)
def serve_privacy():
    return _serve_spa_or_fallback("index.html")


# -------------------------------------------------------------
# GEOSPATIAL, ROUTING, GEOCODING & INCIDENT APIS
# -------------------------------------------------------------
@app.get("/health")
def health():
    return {
        "status": "ok",
        "active_city": ACTIVE_CITY,
        "city_config": CITIES[ACTIVE_CITY],
        "scored_graph_loaded": _get_graph() is not None,
    }


@app.get("/api/geocode")
def geocode_destination(q: str = Query(min_length=2, max_length=200)):
    try:
        results = search_places_nominatim(q)
        return {"query": q, "results": results}
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Geocoding service unavailable: {exc}",
        ) from exc


@app.get("/pois")
def get_safety_pois():
    pois_path = DATA_PROCESSED_DIR / f"{ACTIVE_CITY}_pois.geojson"
    if pois_path.exists():
        try:
            data = json.loads(pois_path.read_text(encoding="utf-8"))
            results = []
            for feat in data.get("features", []):
                coords = feat.get("geometry", {}).get("coordinates", [])
                props = feat.get("properties", {})
                if len(coords) >= 2:
                    results.append(
                        {
                            "name": props.get("name", props.get("safety_category", "Safety Facility")),
                            "category": props.get("safety_category", "amenity"),
                            "lat": coords[1],
                            "lon": coords[0],
                        }
                    )
            if results:
                return results
        except Exception:
            pass
    return DEFAULT_DURGAPUR_POIS


@app.get("/safety-map")
def get_safety_map():
    h3_path = DATA_PROCESSED_DIR / f"{ACTIVE_CITY}_h3_risk.geojson"
    if h3_path.exists():
        return json.loads(h3_path.read_text(encoding="utf-8"))

    # Immediate fallback so map loads seamlessly before offline OSM pipeline runs
    features = []
    base_lat, base_lon = 23.5204, 87.3119
    for i, dx in enumerate([-0.02, -0.01, 0.0, 0.01, 0.02]):
        for j, dy in enumerate([-0.02, -0.01, 0.0, 0.01, 0.02]):
            lat = base_lat + dx
            lon = base_lon + dy
            risk = round(0.20 + 0.12 * (abs(i - 2) + abs(j - 2)), 2)
            d = 0.005
            poly = [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]
            features.append(
                {
                    "type": "Feature",
                    "properties": {
                        "h3_cell": f"mock_durgapur_hex_{i}_{j}",
                        "mean_risk": min(0.85, risk),
                        "regional_prior_name": "West Bengal (NCRB 2023 Prior)",
                    },
                    "geometry": {"type": "Polygon", "coordinates": [poly]},
                }
            )
    return {"type": "FeatureCollection", "features": features}


@app.post("/safe-routes")
def get_safe_routes(req: RouteRequest):
    return compute_route_options(
        graph=_get_app_graph_direct(),
        start_lat=req.start_lat,
        start_lon=req.start_lon,
        end_lat=req.end_lat,
        end_lon=req.end_lon,
        hour=req.hour,
    )


def _get_app_graph_direct():
    return _get_graph()


@app.post("/reports", status_code=201)
def submit_report(payload: ReportCreate, db: Session = Depends(get_db)):
    report = IncidentReport(
        category=payload.category,
        lat=payload.lat,
        lon=payload.lon,
        description=payload.description,
        status="Pending",
        created_at=datetime.now(timezone.utc),
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return {
        "id": report.id,
        "category": report.category,
        "lat": report.lat,
        "lon": report.lon,
        "description": report.description,
        "status": report.status,
        "created_at": report.created_at.isoformat(),
    }


@app.get("/reports")
def list_reports(status: str | None = None, db: Session = Depends(get_db)):
    stmt = select(IncidentReport).order_by(IncidentReport.created_at.desc())
    if status:
        stmt = stmt.where(IncidentReport.status == status)
    rows = list(db.scalars(stmt))
    return [
        {
            "id": r.id,
            "category": r.category,
            "lat": r.lat,
            "lon": r.lon,
            "description": r.description,
            "status": r.status,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@app.patch("/reports/{report_id}/status")
def update_report_status(report_id: str, body: ReportStatusUpdate, db: Session = Depends(get_db)):
    report = db.get(IncidentReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    report.status = body.status
    db.commit()
    db.refresh(report)
    return {
        "id": report.id,
        "category": report.category,
        "lat": report.lat,
        "lon": report.lon,
        "description": report.description,
        "status": report.status,
        "created_at": report.created_at.isoformat(),
    }


@app.get("/hotspots")
def get_hotspots(min_cluster_size: int = 2, db: Session = Depends(get_db)):
    validated_rows = list(
        db.scalars(select(IncidentReport).where(IncidentReport.status == "Validated"))
    )
    validated = [
        {"lat": r.lat, "lon": r.lon, "category": r.category} for r in validated_rows
    ]
    return {
        "validated_report_count": len(validated),
        "hotspots": detect_hotspots(validated, min_cluster_size=min_cluster_size),
    }


@app.post("/anomalies/check")
def check_anomalies(req: AnomalyRequest):
    return {"anomalies": detect_count_anomalies(req.counts, threshold=req.threshold)}

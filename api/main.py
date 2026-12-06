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
from api.models import IncidentReport, User
from api.auth import get_current_user, require_admin
from api.routers.auth_router import router as auth_router
from api.routers.contacts_router import router as contacts_router
from api.routers.journeys_router import router as journeys_router
from api.routers.shares_router import router as shares_router
from api.routers.mobile_router import router as mobile_router
from api.services.monitor_scheduler import monitor_loop
from api.services.push_service import push_loop, enqueue_push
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
    push_task = asyncio.create_task(push_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        for task in (monitor_task, push_task):
            task.cancel()
        await asyncio.gather(monitor_task, push_task, return_exceptions=True)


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
app.include_router(shares_router)
app.include_router(mobile_router)


class RouteRequest(BaseModel):
    start_lat: float = Field(ge=-90.0, le=90.0)
    start_lon: float = Field(ge=-180.0, le=180.0)
    end_lat: float = Field(ge=-90.0, le=90.0)
    end_lon: float = Field(ge=-180.0, le=180.0)
    hour: int = Field(default=21, ge=0, le=23)


class ReportCreate(BaseModel):
    category: str = Field(min_length=1, max_length=120)
    lat: float = Field(ge=-90.0, le=90.0)
    lon: float = Field(ge=-180.0, le=180.0)
    description: str = Field(min_length=5, max_length=4000)


class ReportStatusUpdate(BaseModel):
    status: Literal["Pending", "Under Review", "Validated", "Rejected", "Duplicate", "Flagged", "Resolved"]


class AnomalyRequest(BaseModel):
    counts: list[float]
    threshold: float = 3.0


# -------------------------------------------------------------
# WEB INTERFACES (React SPA with fallback to legacy HTML)
# -------------------------------------------------------------
def _serve_spa_or_fallback(fallback_file: str):
    spa_index = FRONTEND_DIST_DIR / "index.html"
    if spa_index.exists():
        html = spa_index.read_text(encoding="utf-8")
        # Local handoff only: archives are ignored and not deployed with source.
        # Same-origin download avoids relying on a second preview gateway/port.
        if (BASE_DIR / "deliverables" / "OMEN-SECURE-source.zip").is_file():
            download_link = (
                '<a href="/download-source" target="_blank" rel="noopener noreferrer" '
                'style="position:fixed;bottom:18px;'
                'left:18px;z-index:99999;padding:14px 18px;background:#1E4B8F;'
                'color:white;border-radius:10px;font:600 14px sans-serif;'
                'box-shadow:0 3px 12px #0004">Download ZIP ↗ (new tab)</a>'
            )
            html = html.replace("</body>", download_link + "</body>")
        return HTMLResponse(html, headers={"Cache-Control": "no-store"})
    fallback_path = WEB_DIR / fallback_file
    if fallback_path.exists():
        return HTMLResponse(fallback_path.read_text(encoding="utf-8"))
    raise HTTPException(status_code=404, detail=f"{fallback_file} not found")


@app.get("/download-source", include_in_schema=False)
def download_source():
    """Serve only the explicitly packaged, credential-free handoff archive."""
    archive = BASE_DIR / "deliverables" / "OMEN-SECURE-source.zip"
    if not archive.is_file():
        raise HTTPException(status_code=404, detail="Source archive not packaged on this server")
    return FileResponse(
        archive,
        media_type="application/zip",
        filename="OMEN-SECURE-source.zip",
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"},
    )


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


@app.get("/api/journey-readiness")
def journey_readiness():
    from api.settings import get_settings
    settings = get_settings()
    sms_ready = (
        settings.sms_provider == "twilio" and bool(settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number)
    ) or (settings.sms_provider == "webhook" and bool(settings.sms_webhook_url))
    return {
        "routing_ready": _get_graph() is not None,
        "sms_ready": sms_ready,
        "live_sharing_ready": bool(settings.public_base_url),
        "call_mode": settings.call_provider,
        "push_enabled": settings.push_enabled,
        "password_recovery_ready": bool(settings.email_webhook_url),
        "safety_check_timeout_seconds": settings.safety_check_timeout_seconds,
        "warning": "Keep this page open with GPS and connectivity enabled. Browsers cannot guarantee background tracking or silently dial emergency services.",
    }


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

    return {"type": "FeatureCollection", "features": [],
            "data_available": False, "warning": "No scored safety map has been generated for this city."}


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
def submit_report(payload: ReportCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    report = IncidentReport(
        user_id=user.id,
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
def list_reports(status: str | None = None, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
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
def update_report_status(report_id: str, body: ReportStatusUpdate, admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    report = db.get(IncidentReport, report_id)
    if not report:
        raise HTTPException(status_code=404, detail="Report not found")
    changed = report.status != body.status
    report.status = body.status
    if changed and report.user_id:
        enqueue_push(db, report.user_id, "Hazard report updated", f"Your report status is now {report.status}.",
                     {"report_id": report.id, "type": "REPORT_STATUS_UPDATED"})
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

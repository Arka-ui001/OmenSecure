"""Safe Journey Monitoring REST and Server-Sent Events (SSE) endpoints."""

import asyncio
import json
from fastapi import APIRouter, Depends, HTTPException, Request, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.auth import get_current_user
from api.database import get_db
from api.models import (
    EmergencyNotification,
    JourneyLocation,
    JourneyRoute,
    SafeJourney,
    SafetyIncident,
    User,
)
from api.schemas import (
    ConfirmSafeRequest,
    JourneyCreateRequest,
    JourneyResponse,
    JourneyRouteResponse,
    LocationUpdateRequest,
    RecalculateRouteRequest,
    ReportDangerRequest,
)
from api.services.journey_service import (
    cancel_safe_journey,
    complete_safe_journey,
    confirm_user_safety,
    create_safe_journey,
    get_active_route,
    get_open_incident,
    get_owned_journey,
    process_gps_update,
    recalculate_journey_route,
    report_user_danger,
    start_safe_journey,
)
from api.services.realtime import event_bus
from api.services.state_machine import ACTIVE_SESSION_STATES

router = APIRouter(prefix="/api/journeys", tags=["Safe Journeys"])


def _get_app_graph(request: Request):
    getter = getattr(request.app.state, "get_graph", None)
    return getter() if getter else None


def _serialize_route(route: JourneyRoute | None) -> JourneyRouteResponse | None:
    if not route:
        return None
    return JourneyRouteResponse(
        id=route.id,
        version=route.version,
        route_label=route.route_label,
        coordinates=json.loads(route.coordinates_json),
        segments=json.loads(route.segments_json),
        distance_m=route.distance_m,
        estimated_duration_s=route.estimated_duration_s,
        mean_predicted_risk=route.mean_predicted_risk,
    )


def _serialize_journey(
    db: Session, journey: SafeJourney, route: JourneyRoute | None = None
) -> JourneyResponse:
    active_route = route or get_active_route(db, journey.id)
    open_incident = get_open_incident(db, journey.id)
    return JourneyResponse(
        id=journey.id,
        state=journey.state.value,
        start_lat=journey.start_lat,
        start_lon=journey.start_lon,
        start_accuracy_m=journey.start_accuracy_m,
        start_is_manual=journey.start_is_manual,
        dest_lat=journey.dest_lat,
        dest_lon=journey.dest_lon,
        dest_label=journey.dest_label,
        travel_hour=journey.travel_hour,
        notify_contacts_on_arrival=journey.notify_contacts_on_arrival,
        consent_confirmed=journey.consent_confirmed,
        consecutive_deviation_count=journey.consecutive_deviation_count,
        arrival_prompt_shown=journey.arrival_prompt_shown,
        started_at=journey.started_at,
        last_location_at=journey.last_location_at,
        completed_at=journey.completed_at,
        cancelled_at=journey.cancelled_at,
        created_at=journey.created_at,
        active_route=_serialize_route(active_route),
        safety_check_timeout_at=open_incident.timeout_at if open_incident else None,
        safety_check_reason=open_incident.trigger_type.value if open_incident else None,
    )


@router.post("", response_model=JourneyResponse, status_code=status.HTTP_201_CREATED)
def create_journey(
    payload: JourneyCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey, route = create_safe_journey(
        db,
        current_user,
        start_lat=payload.start_lat,
        start_lon=payload.start_lon,
        start_accuracy_m=payload.start_accuracy_m,
        start_is_manual=payload.start_is_manual,
        dest_lat=payload.dest_lat,
        dest_lon=payload.dest_lon,
        dest_label=payload.dest_label,
        route_label=payload.route_label,
        travel_hour=payload.travel_hour,
        consent_confirmed=payload.consent_confirmed,
        notify_contacts_on_arrival=payload.notify_contacts_on_arrival,
        graph=_get_app_graph(request),
    )
    return _serialize_journey(db, journey, route)


@router.post("/{journey_id}/start", response_model=JourneyResponse)
def start_journey(
    journey_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey = start_safe_journey(db, current_user, journey_id)
    return _serialize_journey(db, journey)


@router.get("/current")
def get_current_journey(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey = db.scalar(
        select(SafeJourney)
        .where(
            SafeJourney.user_id == current_user.id,
            SafeJourney.state.in_(list(ACTIVE_SESSION_STATES)),
        )
        .order_by(SafeJourney.created_at.desc())
    )
    if not journey:
        return {"active": False, "journey": None}
    return {"active": True, "journey": _serialize_journey(db, journey)}


@router.post("/{journey_id}/locations")
def post_location_update(
    journey_id: str,
    payload: LocationUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return process_gps_update(
        db,
        current_user,
        journey_id,
        latitude=payload.latitude,
        longitude=payload.longitude,
        accuracy_m=payload.accuracy_m,
        recorded_at=payload.recorded_at,
        speed_mps=payload.speed_mps,
        heading_deg=payload.heading_deg,
    )


@router.get("/{journey_id}/locations")
def get_location_trail(journey_id: str, limit: int = Query(default=500, ge=1, le=1000),
                       current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    journey = get_owned_journey(db, journey_id, current_user)
    rows = list(db.scalars(select(JourneyLocation).where(
        JourneyLocation.journey_id == journey.id, JourneyLocation.is_accurate.is_(True)
    ).order_by(JourneyLocation.recorded_at.desc()).limit(limit)))
    return {"locations": [{"latitude": row.latitude, "longitude": row.longitude,
                           "recorded_at": row.recorded_at} for row in reversed(rows)]}


@router.get("/{journey_id}/location/latest")
def get_latest_location(
    journey_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey = get_owned_journey(db, journey_id, current_user)
    loc = db.scalar(
        select(JourneyLocation)
        .where(JourneyLocation.journey_id == journey.id)
        .order_by(JourneyLocation.recorded_at.desc())
    )
    if not loc:
        return {"journey_id": journey.id, "location": None}
    return {
        "journey_id": journey.id,
        "location": {
            "latitude": loc.latitude,
            "longitude": loc.longitude,
            "accuracy_m": loc.accuracy_m,
            "speed_mps": loc.speed_mps,
            "heading_deg": loc.heading_deg,
            "distance_to_route_m": loc.distance_to_route_m,
            "is_accurate": loc.is_accurate,
            "recorded_at": loc.recorded_at,
        },
    }


@router.post("/{journey_id}/confirm-safe")
def confirm_safe(
    journey_id: str,
    payload: ConfirmSafeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = confirm_user_safety(
        db,
        current_user,
        journey_id,
        current_lat=payload.current_lat,
        current_lon=payload.current_lon,
        accuracy_m=payload.accuracy_m,
        graph=_get_app_graph(request),
    )
    return {
        "journey": _serialize_journey(db, res["journey"], res["route"]),
        "recalculated_route": _serialize_route(res["route"]),
        "reroute_error": res["reroute_error"],
    }


@router.post("/{journey_id}/recalculate", response_model=JourneyRouteResponse)
def recalculate_route(
    journey_id: str,
    payload: RecalculateRouteRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    route = recalculate_journey_route(
        db,
        current_user,
        journey_id=journey_id,
        current_lat=payload.current_lat,
        current_lon=payload.current_lon,
        graph=_get_app_graph(request),
    )
    return _serialize_route(route)


@router.post("/{journey_id}/report-danger")
def report_danger(
    journey_id: str,
    payload: ReportDangerRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = report_user_danger(
        db,
        current_user,
        journey_id,
        latitude=payload.latitude if payload else None,
        longitude=payload.longitude if payload else None,
    )
    return {
        "journey": _serialize_journey(db, res["journey"]),
        "incident_id": res["incident"].id,
        "incident_status": res["incident"].status.value,
        "notifications": [
            {
                "id": n.id,
                "channel": n.channel.value,
                "recipient": n.recipient,
                "status": n.status.value,
                "provider": n.provider_name,
                "provider_message_id": n.provider_message_id,
                "error_detail": n.error_detail,
            }
            for n in res["notifications"]
        ],
    }


@router.post("/{journey_id}/cancel", response_model=JourneyResponse)
def cancel_journey(
    journey_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey = cancel_safe_journey(db, current_user, journey_id)
    return _serialize_journey(db, journey)


@router.post("/{journey_id}/complete")
def complete_journey(
    journey_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = complete_safe_journey(db, current_user, journey_id)
    return {
        "journey": _serialize_journey(db, res["journey"]),
        "arrival_notifications": res["arrival_notifications"],
    }


@router.get("/{journey_id}/escalation")
def get_escalation_status(
    journey_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey = get_owned_journey(db, journey_id, current_user)
    incidents = list(
        db.scalars(
            select(SafetyIncident)
            .where(SafetyIncident.journey_id == journey.id)
            .order_by(SafetyIncident.created_at.desc())
        )
    )
    if not incidents:
        return {"journey_id": journey.id, "state": journey.state.value, "incident": None, "notifications": []}

    latest = incidents[0]
    notifs = list(
        db.scalars(
            select(EmergencyNotification)
            .where(EmergencyNotification.incident_id == latest.id)
            .order_by(EmergencyNotification.created_at.asc())
        )
    )
    return {
        "journey_id": journey.id,
        "state": journey.state.value,
        "incident": {
            "id": latest.id,
            "trigger_type": latest.trigger_type.value,
            "status": latest.status.value,
            "timeout_at": latest.timeout_at,
            "escalated_at": latest.escalated_at,
            "safety_confirmed_at": latest.safety_confirmed_at,
        },
        "notifications": [
            {
                "id": n.id,
                "channel": n.channel.value,
                "recipient": n.recipient,
                "status": n.status.value,
                "provider": n.provider_name,
                "provider_message_id": n.provider_message_id,
                "error_detail": n.error_detail,
                "created_at": n.created_at,
            }
            for n in notifs
        ],
    }


@router.get("/{journey_id}/events")
async def stream_journey_events(
    journey_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    journey = get_owned_journey(db, journey_id, current_user)
    queue = event_bus.subscribe(journey.id)

    async def _event_generator():
        try:
            initial = {"journey_id": journey.id, "state": journey.state.value}
            yield f"event: connected\ndata: {json.dumps(initial)}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    msg = await asyncio.wait_for(queue.get(), timeout=15.0)
                    yield msg
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            event_bus.unsubscribe(journey.id, queue)

    return StreamingResponse(
        _event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )

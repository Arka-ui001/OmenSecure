"""Safe Journey Monitoring core lifecycle, deviation check, and arrival handling."""

import json
from datetime import datetime, timedelta, timezone
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.models import (
    EmergencyContact,
    IncidentStatus,
    IncidentTriggerType,
    JourneyLocation,
    JourneyEvent,
    JourneyRoute,
    JourneyState,
    SafeJourney,
    SafetyIncident,
    User,
)
from api.services.escalation_service import execute_escalation
from api.services.geo import distance_to_route_meters, haversine_meters
from api.services.notifications import CallProvider, SmsProvider, get_sms_provider
from api.services.realtime import event_bus
from api.services.routing_service import compute_route_options
from api.services.state_machine import (
    ACTIVE_SESSION_STATES,
    TERMINAL_STATES,
    record_journey_event,
    transition_journey,
)
from api.settings import get_settings


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_owned_journey(db: Session, journey_id: str, user: User, *, lock: bool = False) -> SafeJourney:
    statement = select(SafeJourney).where(SafeJourney.id == journey_id)
    if lock:
        statement = statement.with_for_update()
    journey = db.scalar(statement)
    if not journey:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Journey not found")
    if journey.user_id != user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: you do not own this journey",
        )
    return journey


def get_active_route(db: Session, journey_id: str) -> JourneyRoute | None:
    return db.scalar(
        select(JourneyRoute)
        .where(JourneyRoute.journey_id == journey_id, JourneyRoute.is_active.is_(True))
        .order_by(JourneyRoute.version.desc())
    )


def get_open_incident(db: Session, journey_id: str) -> SafetyIncident | None:
    return db.scalar(
        select(SafetyIncident)
        .where(
            SafetyIncident.journey_id == journey_id,
            SafetyIncident.status.in_([IncidentStatus.OPEN, IncidentStatus.ESCALATING]),
        )
        .order_by(SafetyIncident.created_at.desc())
    )


def _has_unusual_stop(db: Session, journey: SafeJourney, recorded_at: datetime,
                      latitude: float, longitude: float) -> bool:
    """Sustained, well-sampled stop away from destination, not a single GPS jump.

    Only explicit safety confirmation resets this window; noisy or missing GPS
    breaks continuity. This is a check-in heuristic, not a danger classifier.
    """
    settings = get_settings()
    seconds = settings.unusual_stop_seconds
    if seconds <= 0:
        return False
    baseline = db.scalar(select(JourneyEvent.created_at).where(
        JourneyEvent.journey_id == journey.id,
        JourneyEvent.event_type == "USER_CONFIRMED_SAFE",
    ).order_by(JourneyEvent.created_at.desc()).limit(1)) or journey.started_at
    start = recorded_at - timedelta(seconds=seconds)
    if baseline and _ensure_utc(baseline) > start:
        return False
    rows = list(db.scalars(select(JourneyLocation).where(
        JourneyLocation.journey_id == journey.id,
        JourneyLocation.recorded_at >= start - timedelta(seconds=30),
        JourneyLocation.recorded_at <= recorded_at,
    ).order_by(JourneyLocation.recorded_at.desc()).limit(500)))
    if len(rows) < 3 or _ensure_utc(rows[-1].recorded_at) > start:
        return False
    for row in rows:
        if not row.is_accurate or haversine_meters(latitude, longitude, row.latitude, row.longitude) > settings.unusual_stop_radius_meters:
            return False
    return all((_ensure_utc(a.recorded_at) - _ensure_utc(b.recorded_at)).total_seconds()
               <= min(45, settings.connection_loss_grace_seconds)
               for a, b in zip(rows, rows[1:]))


def create_safe_journey(
    db: Session,
    user: User,
    *,
    start_lat: float,
    start_lon: float,
    start_accuracy_m: float | None,
    start_is_manual: bool,
    dest_lat: float,
    dest_lon: float,
    dest_label: str | None,
    route_label: str,
    travel_hour: int,
    consent_confirmed: bool,
    notify_contacts_on_arrival: bool,
    graph: Any | None,
) -> tuple[SafeJourney, JourneyRoute]:
    if not consent_confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Explicit monitoring and escalation authorization is required before creating a journey.",
        )

    # Serialize session creation per user in PostgreSQL.
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    existing_active = db.scalar(
        select(SafeJourney).where(
            SafeJourney.user_id == user.id,
            SafeJourney.state.in_(list(ACTIVE_SESSION_STATES)),
        )
    )
    if existing_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"An active journey session already exists ({existing_active.id} in state {existing_active.state.value}).",
        )

    if start_is_manual:
        raise HTTPException(400, "Live monitoring requires GPS permission; manual origins are for route previews only.")
    if not start_is_manual:
        if start_accuracy_m is None or start_accuracy_m <= 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Valid GPS accuracy (meters) is required for live GPS initiation.",
            )

    route_bundle = compute_route_options(
        graph=graph,
        start_lat=start_lat,
        start_lon=start_lon,
        end_lat=dest_lat,
        end_lon=dest_lon,
        hour=travel_hour,
    )
    chosen = next(
        (r for r in route_bundle["routes"] if r["label"] == route_label),
        route_bundle["routes"][0],
    )

    now = datetime.now(timezone.utc)
    journey = SafeJourney(
        user_id=user.id,
        state=JourneyState.CREATED,
        start_lat=start_lat,
        start_lon=start_lon,
        start_accuracy_m=start_accuracy_m,
        start_is_manual=start_is_manual,
        dest_lat=dest_lat,
        dest_lon=dest_lon,
        dest_label=dest_label,
        travel_hour=travel_hour,
        notify_contacts_on_arrival=notify_contacts_on_arrival,
        consent_confirmed=True,
        consent_confirmed_at=now,
    )
    db.add(journey)
    db.flush()

    route = JourneyRoute(
        journey_id=journey.id,
        version=1,
        route_label=chosen["label"],
        coordinates_json=json.dumps(chosen["coordinates"]),
        segments_json=json.dumps(chosen.get("segments", [])),
        distance_m=float(chosen["total_distance_m"]),
        estimated_duration_s=int(chosen["estimated_duration_s"]),
        mean_predicted_risk=float(chosen["mean_predicted_risk"]),
        is_active=True,
    )
    db.add(route)
    record_journey_event(
        db,
        journey,
        event_type="JOURNEY_CREATED",
        actor="USER",
        detail={"start_is_manual": start_is_manual, "route_label": route.route_label},
    )
    db.commit()
    db.refresh(journey)
    db.refresh(route)
    return journey, route


def start_safe_journey(db: Session, user: User, journey_id: str) -> SafeJourney:
    journey = get_owned_journey(db, journey_id, user, lock=True)
    if journey.state != JourneyState.CREATED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Journey can only be started from CREATED state (current: {journey.state.value})",
        )
    transition_journey(
        db,
        journey,
        JourneyState.ACTIVE,
        actor="USER",
        event_type="JOURNEY_STARTED",
    )
    journey.last_location_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(journey)
    event_bus.publish(journey.id, "state_change", {"journey_id": journey.id, "state": journey.state.value})
    return journey


def process_gps_update(
    db: Session,
    user: User,
    journey_id: str,
    *,
    latitude: float,
    longitude: float,
    accuracy_m: float,
    recorded_at: datetime,
    speed_mps: float | None = None,
    heading_deg: float | None = None,
) -> dict[str, Any]:
    settings = get_settings()
    journey = get_owned_journey(db, journey_id, user, lock=True)

    if journey.state in TERMINAL_STATES or journey.state == JourneyState.CREATED:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot ingest GPS location while journey is {journey.state.value}",
        )

    now = datetime.now(timezone.utc)
    rec_utc = _ensure_utc(recorded_at)

    # Reject stale (> max_location_age_seconds) or far-future (> 30s) timestamps
    age_s = (now - rec_utc).total_seconds()
    if age_s > settings.max_location_age_seconds:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Stale GPS reading rejected (age {int(age_s)}s exceeds {settings.max_location_age_seconds}s)",
        )
    if rec_utc > now + timedelta(seconds=30):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Future-dated GPS timestamp rejected",
        )

    # Reject duplicate or out-of-order updates relative to the last stored location
    last_loc = db.scalar(
        select(JourneyLocation)
        .where(JourneyLocation.journey_id == journey.id)
        .order_by(JourneyLocation.recorded_at.desc())
    )
    if last_loc is not None:
        last_rec = _ensure_utc(last_loc.recorded_at)
        if rec_utc <= last_rec:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Duplicate or out-of-order GPS timestamp rejected",
            )

    pending_incident = get_open_incident(db, journey.id)
    if journey.state == JourneyState.CONNECTION_LOST:
        transition_journey(
            db,
            journey,
            JourneyState.DEVIATION_CHECK if pending_incident and pending_incident.status == IncidentStatus.OPEN else JourneyState.ACTIVE,
            actor="SYSTEM_MONITOR",
            event_type="CONNECTION_RESTORED",
        )

    active_route = get_active_route(db, journey.id)
    route_coords = json.loads(active_route.coordinates_json) if active_route else []
    dist_to_route_m = distance_to_route_meters(latitude, longitude, route_coords)
    dist_to_dest_m = round(haversine_meters(latitude, longitude, journey.dest_lat, journey.dest_lon), 2)
    is_accurate = accuracy_m <= settings.max_accepted_gps_accuracy_meters

    expires_at = now + timedelta(days=settings.location_retention_days)
    loc_row = JourneyLocation(
        journey_id=journey.id,
        latitude=latitude,
        longitude=longitude,
        accuracy_m=accuracy_m,
        speed_mps=speed_mps,
        heading_deg=heading_deg,
        distance_to_route_m=dist_to_route_m,
        is_accurate=is_accurate,
        recorded_at=rec_utc,
        received_at=now,
        expires_at=expires_at,
    )
    db.add(loc_row)
    journey.last_location_at = now
    db.flush()

    deviation_triggered = False
    arrival_detected = False
    open_incident = get_open_incident(db, journey.id)

    if is_accurate:
        # 1. Arrival proximity check (requires consecutive accurate readings)
        if dist_to_dest_m <= settings.arrival_radius_meters:
            journey.consecutive_arrival_count += 1
            if journey.consecutive_arrival_count >= settings.consecutive_arrival_count:
                journey.arrival_prompt_shown = True
                arrival_detected = True
        else:
            journey.consecutive_arrival_count = 0

        # 2. Route deviation check (only while ACTIVE and not suppressed after safety confirmation)
        if journey.state == JourneyState.ACTIVE and not journey.deviation_suppressed_until_recalc:
            if dist_to_route_m - accuracy_m > settings.deviation_threshold_meters and not arrival_detected:
                journey.consecutive_deviation_count += 1
                if journey.consecutive_deviation_count >= settings.consecutive_deviation_count:
                    timeout_at = now + timedelta(seconds=settings.safety_check_timeout_seconds)
                    route_ver = active_route.version if active_route else 1
                    incident = SafetyIncident(
                        journey_id=journey.id,
                        user_id=user.id,
                        trigger_type=IncidentTriggerType.DEVIATION_DETECTED,
                        status=IncidentStatus.OPEN,
                        idempotency_key=f"deviation:{journey.id}:v{route_ver}:{loc_row.id}",
                        trigger_lat=latitude,
                        trigger_lon=longitude,
                        timeout_at=timeout_at,
                    )
                    db.add(incident)
                    transition_journey(
                        db,
                        journey,
                        JourneyState.DEVIATION_CHECK,
                        actor="SYSTEM_MONITOR",
                        event_type="DEVIATION_CONFIRMED",
                        detail={
                            "distance_to_route_m": dist_to_route_m,
                            "consecutive_count": journey.consecutive_deviation_count,
                            "timeout_at": timeout_at.isoformat(),
                        },
                    )
                    open_incident = incident
                    deviation_triggered = True
            else:
                journey.consecutive_deviation_count = 0
                # If the user returns cleanly onto the route after suppression, re-enable monitoring
                if journey.deviation_suppressed_until_recalc and dist_to_route_m <= settings.deviation_threshold_meters:
                    journey.deviation_suppressed_until_recalc = False

    if not is_accurate:
        # Unreliable samples must not count towards *consecutive* evidence.
        journey.consecutive_deviation_count = 0
        journey.consecutive_arrival_count = 0

    unusual_stop_triggered = False
    if (is_accurate and journey.state == JourneyState.ACTIVE and not open_incident
            and dist_to_dest_m > settings.arrival_radius_meters
            and _has_unusual_stop(db, journey, rec_utc, latitude, longitude)):
        open_incident = SafetyIncident(
            journey_id=journey.id, user_id=user.id,
            trigger_type=IncidentTriggerType.UNUSUAL_STOP, status=IncidentStatus.OPEN,
            idempotency_key=f"stop:{journey.id}:{loc_row.id}",
            trigger_lat=latitude, trigger_lon=longitude,
            timeout_at=now + timedelta(seconds=settings.safety_check_timeout_seconds),
        )
        db.add(open_incident)
        transition_journey(db, journey, JourneyState.DEVIATION_CHECK, actor="SYSTEM_MONITOR",
                           event_type="UNUSUAL_STOP_DETECTED")
        unusual_stop_triggered = True

    # Adaptive monitoring interval recommendation
    is_moving = (speed_mps is not None and speed_mps >= 0.8) or journey.state == JourneyState.DEVIATION_CHECK
    recommended_interval_s = (
        settings.moving_interval_seconds if is_moving else settings.stationary_interval_seconds
    )

    db.commit()
    db.refresh(journey)

    payload = {
        "journey_id": journey.id,
        "state": journey.state.value,
        "distance_to_route_m": dist_to_route_m,
        "distance_to_destination_m": dist_to_dest_m,
        "is_accurate": is_accurate,
        "consecutive_deviation_count": journey.consecutive_deviation_count,
        "arrival_detected": arrival_detected,
        "deviation_triggered": deviation_triggered,
        "unusual_stop_triggered": unusual_stop_triggered,
        "safety_check_reason": open_incident.trigger_type.value if open_incident else None,
        "recommended_interval_seconds": recommended_interval_s,
        "high_accuracy_recommended": bool(is_moving or journey.state == JourneyState.DEVIATION_CHECK),
        "safety_check_timeout_at": (
            _ensure_utc(open_incident.timeout_at).isoformat()
            if open_incident and open_incident.timeout_at
            else None
        ),
    }

    event_bus.publish(journey.id, "location_update", payload)
    return payload


def confirm_user_safety(
    db: Session,
    user: User,
    journey_id: str,
    *,
    current_lat: float | None,
    current_lon: float | None,
    accuracy_m: float | None,
    graph: Any | None,
) -> dict[str, Any]:
    journey = get_owned_journey(db, journey_id, user, lock=True)
    if journey.state in TERMINAL_STATES or journey.state in {JourneyState.CREATED, JourneyState.ESCALATING}:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot confirm safety on a {journey.state.value} journey",
        )

    now = datetime.now(timezone.utc)
    open_incident = get_open_incident(db, journey.id)
    if open_incident and open_incident.status == IncidentStatus.OPEN:
        open_incident.status = IncidentStatus.CONFIRMED_SAFE
        open_incident.safety_confirmed_at = now
        open_incident.timeout_at = None
        open_incident.resolved_at = now

    journey.consecutive_deviation_count = 0
    # Prevent duplicate alert if recalculation fails or while transitioning
    journey.deviation_suppressed_until_recalc = True

    if journey.state != JourneyState.ACTIVE:
        transition_journey(
            db,
            journey,
            JourneyState.ACTIVE,
            actor="USER",
            event_type="USER_CONFIRMED_SAFE",
            detail={"lat": current_lat, "lon": current_lon, "accuracy_m": accuracy_m},
        )
    else:
        record_journey_event(
            db,
            journey,
            event_type="USER_CONFIRMED_SAFE",
            actor="USER",
            detail={"lat": current_lat, "lon": current_lon},
        )

    # Recalculate route from actual current GPS coordinates to the unchanged original destination
    reroute_error = None
    new_route = None
    try:
        if current_lat is None or current_lon is None:
            raise HTTPException(422, "Safety confirmed; obtain fresh GPS and request rerouting.")
        new_route = recalculate_journey_route(
            db,
            user,
            journey_id=journey.id,
            current_lat=current_lat,
            current_lon=current_lon,
            graph=graph,
            commit=False,
        )

    except HTTPException as exc:
        # A routing outage must not erase the user's explicit safety response.
        new_route = None
        reroute_error = str(exc.detail)

    # Resume monitoring even during a routing outage; never suppress it indefinitely.
    journey.deviation_suppressed_until_recalc = False
    if current_lat is not None and current_lon is not None:
        journey.last_location_at = now
    db.commit()
    db.refresh(journey)
    if new_route:
        db.refresh(new_route)

    event_bus.publish(
        journey.id,
        "safety_confirmed",
        {
            "journey_id": journey.id,
            "state": journey.state.value,
            "route_version": new_route.version if new_route else None,
        },
    )
    return {"journey": journey, "route": new_route, "reroute_error": reroute_error}


def recalculate_journey_route(
    db: Session,
    user: User,
    *,
    journey_id: str,
    current_lat: float,
    current_lon: float,
    graph: Any | None,
    commit: bool = True,
) -> JourneyRoute:
    journey = get_owned_journey(db, journey_id, user, lock=True)
    if journey.state in TERMINAL_STATES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot recalculate route for {journey.state.value} journey",
        )

    prev_route = get_active_route(db, journey.id)
    preferred_label = prev_route.route_label if prev_route else "lower_predicted_risk"
    next_version = (prev_route.version + 1) if prev_route else 1

    route_bundle = compute_route_options(
        graph=graph,
        start_lat=current_lat,
        start_lon=current_lon,
        end_lat=journey.dest_lat,
        end_lon=journey.dest_lon,
        hour=journey.travel_hour,
    )
    chosen = next(
        (r for r in route_bundle["routes"] if r["label"] == preferred_label),
        route_bundle["routes"][0],
    )

    if prev_route:
        prev_route.is_active = False

    new_route = JourneyRoute(
        journey_id=journey.id,
        version=next_version,
        route_label=chosen["label"],
        coordinates_json=json.dumps(chosen["coordinates"]),
        segments_json=json.dumps(chosen.get("segments", [])),
        distance_m=float(chosen["total_distance_m"]),
        estimated_duration_s=int(chosen["estimated_duration_s"]),
        mean_predicted_risk=float(chosen["mean_predicted_risk"]),
        is_active=True,
    )
    db.add(new_route)
    record_journey_event(
        db,
        journey,
        event_type="ROUTE_RECALCULATED",
        actor="USER",
        detail={"version": next_version, "from": [current_lat, current_lon]},
    )

    if commit:
        db.commit()
        db.refresh(new_route)
    return new_route


def report_user_danger(
    db: Session,
    user: User,
    journey_id: str,
    *,
    latitude: float | None = None,
    longitude: float | None = None,
    sms_provider: SmsProvider | None = None,
    call_provider: CallProvider | None = None,
) -> dict[str, Any]:
    journey = get_owned_journey(db, journey_id, user, lock=True)
    if journey.state in TERMINAL_STATES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Journey is already {journey.state.value}",
        )

    last_loc = db.scalar(
        select(JourneyLocation)
        .where(JourneyLocation.journey_id == journey.id)
        .order_by(JourneyLocation.recorded_at.desc())
    )
    eff_lat = latitude if latitude is not None else (last_loc.latitude if last_loc else journey.start_lat)
    eff_lon = longitude if longitude is not None else (last_loc.longitude if last_loc else journey.start_lon)

    incident = get_open_incident(db, journey.id)
    if not incident:
        incident = SafetyIncident(
            journey_id=journey.id,
            user_id=user.id,
            trigger_type=IncidentTriggerType.USER_SOS,
            status=IncidentStatus.OPEN,
            idempotency_key=f"sos:{journey.id}:{journey.state.value}",
            trigger_lat=eff_lat,
            trigger_lon=eff_lon,
            timeout_at=None,
        )
        db.add(incident)
        db.flush()
    else:
        incident.trigger_lat = eff_lat
        incident.trigger_lon = eff_lon

    result = execute_escalation(
        db,
        journey,
        incident,
        actor="USER",
        sms_provider=sms_provider,
        call_provider=call_provider,
    )
    db.commit()
    db.refresh(journey)
    db.refresh(incident)
    return {"journey": journey, "incident": incident, **result}


def complete_safe_journey(
    db: Session,
    user: User,
    journey_id: str,
    *,
    sms_provider: SmsProvider | None = None,
) -> dict[str, Any]:
    journey = get_owned_journey(db, journey_id, user, lock=True)
    if journey.state in TERMINAL_STATES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Journey is already {journey.state.value}",
        )

    now = datetime.now(timezone.utc)
    open_incident = get_open_incident(db, journey.id)
    if open_incident:
        open_incident.status = IncidentStatus.RESOLVED
        open_incident.timeout_at = None
        open_incident.resolved_at = now

    transition_journey(
        db,
        journey,
        JourneyState.COMPLETED,
        actor="USER",
        event_type="JOURNEY_COMPLETED",
    )

    arrival_notifications = []
    if journey.notify_contacts_on_arrival:
        sms = sms_provider or get_sms_provider()
        contacts = list(
            db.scalars(
                select(EmergencyContact).where(
                    EmergencyContact.user_id == user.id,
                    EmergencyContact.verified.is_(True),
                EmergencyContact.notification_enabled.is_(True),
                )
            )
        )
        msg = f"OMEN SECURE Update: {user.name} has completed their Safe Journey ({journey.id}) safely."
        for c in contacts:
            res = sms.send_sms(c.phone, msg)
            arrival_notifications.append(
                {
                    "recipient": c.phone,
                    "status": res.status.value,
                    "provider": res.provider_name,
                    "error_detail": res.error_detail,
                }
            )

    db.commit()
    db.refresh(journey)
    event_bus.publish(journey.id, "state_change", {"journey_id": journey.id, "state": journey.state.value})
    return {"journey": journey, "arrival_notifications": arrival_notifications}


def cancel_safe_journey(db: Session, user: User, journey_id: str) -> SafeJourney:
    journey = get_owned_journey(db, journey_id, user, lock=True)
    if journey.state in TERMINAL_STATES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Journey is already {journey.state.value}",
        )

    now = datetime.now(timezone.utc)
    open_incident = get_open_incident(db, journey.id)
    if open_incident:
        open_incident.status = IncidentStatus.CANCELLED
        open_incident.timeout_at = None
        open_incident.resolved_at = now

    transition_journey(
        db,
        journey,
        JourneyState.CANCELLED,
        actor="USER",
        event_type="JOURNEY_CANCELLED",
    )
    db.commit()
    db.refresh(journey)
    event_bus.publish(journey.id, "state_change", {"journey_id": journey.id, "state": journey.state.value})
    return journey

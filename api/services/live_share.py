"""Incident-scoped, expiring bearer links. No account token is exposed to contacts."""

from datetime import datetime, timedelta, timezone

import jwt
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.models import IncidentStatus, JourneyLocation, SafeJourney, SafetyIncident
from api.settings import get_settings


def create_live_share_url(incident: SafetyIncident) -> str | None:
    settings = get_settings()
    if not settings.public_base_url:
        return None
    now = datetime.now(timezone.utc)
    token = jwt.encode(
        {"sub": incident.id, "aud": "live-location", "iat": now,
         "exp": now + timedelta(hours=settings.live_share_hours)},
        settings.jwt_secret_key, algorithm=settings.jwt_algorithm,
    )
    # A fragment is not sent to web-server access logs or as a Referer.
    return f"{settings.public_base_url}/track#{token}"


def get_shared_location(db: Session, token: str) -> dict:
    settings = get_settings()
    try:
        claims = jwt.decode(token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm],
                            audience="live-location", options={"require": ["exp", "sub", "aud"]})
    except jwt.InvalidTokenError as exc:
        raise HTTPException(401, "Live-location link is invalid or expired") from exc
    incident = db.get(SafetyIncident, claims["sub"])
    if not incident or incident.status != IncidentStatus.ESCALATING:
        raise HTTPException(410, "Location sharing has ended")
    if not incident.journey_id:
        timestamp = incident.location_recorded_at or incident.created_at
        if timestamp.tzinfo is None:
            timestamp = timestamp.replace(tzinfo=timezone.utc)
        return {"latitude": incident.trigger_lat, "longitude": incident.trigger_lon,
                "accuracy_m": None, "recorded_at": timestamp,
                "stale": (datetime.now(timezone.utc) - timestamp).total_seconds() > settings.connection_loss_grace_seconds,
                "state": incident.status.value}
    journey = db.get(SafeJourney, incident.journey_id)
    if not journey or journey.state.value in {"COMPLETED", "CANCELLED"}:
        raise HTTPException(410, "Location sharing has ended")
    loc = db.scalar(select(JourneyLocation).where(JourneyLocation.journey_id == journey.id)
                    .order_by(JourneyLocation.recorded_at.desc()).limit(1))
    timestamp = loc.recorded_at if loc else incident.escalated_at
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=timezone.utc)
    return {
        "latitude": loc.latitude if loc else incident.trigger_lat,
        "longitude": loc.longitude if loc else incident.trigger_lon,
        "accuracy_m": loc.accuracy_m if loc else None,
        "recorded_at": timestamp,
        "stale": loc is None or (datetime.now(timezone.utc) - timestamp).total_seconds() > settings.connection_loss_grace_seconds,
        "state": journey.state.value,
    }

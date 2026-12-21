"""Persistent backend monitoring scheduler for timeouts, connection loss, and retention."""

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from api.database import get_session_factory
from api.models import (
    IncidentStatus,
    JourneyLocation,
    JourneyState,
    PasswordReset,
    SafeJourney,
    SafetyIncident,
)
from api.services.escalation_service import execute_escalation
from api.services.notifications import CallProvider, SmsProvider
from api.services.rate_limit import purge_expired_rate_limits
from api.services.realtime import event_bus
from api.services.state_machine import TERMINAL_STATES, transition_journey
from api.settings import get_settings

logger = logging.getLogger("omen.monitor")


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def run_monitor_tick(
    db: Session,
    *,
    now: datetime | None = None,
    sms_provider: SmsProvider | None = None,
    call_provider: CallProvider | None = None,
    dispatch_outbox: bool = True,
) -> dict[str, int]:
    """Execute one monitoring sweep across all persisted journeys and incidents."""
    settings = get_settings()
    current = _utc(now) if now else datetime.now(timezone.utc)

    escalated_count = 0
    connection_lost_count = 0

    # 1. Timeout checks -> automatic idempotent escalation (works even if browser closed)
    due_incidents = list(
        db.scalars(
            select(SafetyIncident).where(
                SafetyIncident.status == IncidentStatus.OPEN,
                SafetyIncident.timeout_at.is_not(None),
                SafetyIncident.timeout_at <= current,
            )
        )
    )

    for incident in due_incidents:
        journey = db.scalar(select(SafeJourney).where(SafeJourney.id == incident.journey_id)
                            .with_for_update().execution_options(populate_existing=True))
        db.refresh(incident, with_for_update=True)
        if incident.status != IncidentStatus.OPEN or incident.timeout_at is None:
            continue
        if not journey or journey.state in TERMINAL_STATES:
            incident.status = IncidentStatus.CANCELLED
            incident.timeout_at = None
            continue
        if incident.safety_confirmed_at is not None or incident.escalated_at is not None:
            continue

        res = execute_escalation(
            db,
            journey,
            incident,
            actor="SCHEDULER",
            sms_provider=sms_provider,
            call_provider=call_provider,
            dispatch_outbox=dispatch_outbox,
        )
        if res.get("escalated") and not res.get("idempotent_replay"):
            escalated_count += 1

    # 2. Connection-loss detection (does NOT treat connection loss as confirmed danger)
    grace_cutoff = current - timedelta(seconds=settings.connection_loss_grace_seconds)
    active_journeys = list(
        db.scalars(
            select(SafeJourney).where(
                SafeJourney.state.in_([JourneyState.ACTIVE, JourneyState.DEVIATION_CHECK])
            )
        )
    )
    for journey in active_journeys:
        db.refresh(journey, with_for_update=True)
        if journey.state not in {JourneyState.ACTIVE, JourneyState.DEVIATION_CHECK}:
            continue
        last_seen = journey.last_location_at or journey.started_at
        if last_seen is not None and _utc(last_seen) < grace_cutoff:
            transition_journey(
                db,
                journey,
                JourneyState.CONNECTION_LOST,
                actor="SCHEDULER",
                event_type="CONNECTION_LOST_DETECTED",
                detail={"last_location_at": _utc(last_seen).isoformat()},
            )
            connection_lost_count += 1
            event_bus.publish(
                journey.id,
                "connection_lost",
                {
                    "journey_id": journey.id,
                    "state": JourneyState.CONNECTION_LOST.value,
                    "last_location_at": _utc(last_seen).isoformat(),
                },
            )

    # 3. Location, incident-coordinate, and auth-housekeeping retention enforcement
    purged_res = db.execute(delete(JourneyLocation).where(JourneyLocation.expires_at <= current))
    purged_count = int(purged_res.rowcount or 0)

    incident_cutoff = current - timedelta(days=max(1, settings.location_retention_days))
    purged_incidents_res = db.execute(
        update(SafetyIncident)
        .where(
            SafetyIncident.status.in_(
                [IncidentStatus.CONFIRMED_SAFE, IncidentStatus.RESOLVED, IncidentStatus.CANCELLED]
            ),
            SafetyIncident.created_at <= incident_cutoff,
            SafetyIncident.location_purged_at.is_(None),
        )
        .values(trigger_lat=None, trigger_lon=None, location_purged_at=current)
        .execution_options(synchronize_session="fetch")
    )
    purged_incidents = int(purged_incidents_res.rowcount or 0)

    reset_cutoff = current - timedelta(days=7)
    db.execute(
        delete(PasswordReset)
        .where(PasswordReset.expires_at <= reset_cutoff)
        .execution_options(synchronize_session=False)
    )
    purge_expired_rate_limits(db, now=current)

    db.commit()
    return {
        "escalated": escalated_count,
        "connection_lost": connection_lost_count,
        "purged_locations": purged_count,
        "purged_incident_locations": purged_incidents,
    }


async def monitor_loop(stop_event: asyncio.Event) -> None:
    settings = get_settings()
    interval = max(1, settings.background_monitor_tick_seconds)
    while not stop_event.is_set():
        try:
            def sweep():
                with get_session_factory()() as db:
                    run_monitor_tick(db, dispatch_outbox=False)
            # Blocking DB/provider calls must not freeze SSE and incoming GPS requests.
            await asyncio.to_thread(sweep)
        except Exception as exc:
            logger.warning("Monitor scheduler tick error: %s", exc)

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            pass

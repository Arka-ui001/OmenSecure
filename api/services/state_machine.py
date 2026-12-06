"""Journey lifecycle state machine with strict transition validation and event auditing."""

import json
from datetime import datetime, timezone
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from api.models import JourneyEvent, JourneyState, SafeJourney
from api.services.push_service import enqueue_journey_event

TERMINAL_STATES = {JourneyState.COMPLETED, JourneyState.CANCELLED}
ACTIVE_SESSION_STATES = {
    JourneyState.CREATED,
    JourneyState.ACTIVE,
    JourneyState.DEVIATION_CHECK,
    JourneyState.EMERGENCY_PENDING,
    JourneyState.ESCALATING,
    JourneyState.CONNECTION_LOST,
}

ALLOWED_TRANSITIONS: dict[JourneyState, set[JourneyState]] = {
    JourneyState.CREATED: {
        JourneyState.ACTIVE,
        JourneyState.CANCELLED,
    },
    JourneyState.ACTIVE: {
        JourneyState.DEVIATION_CHECK,
        JourneyState.EMERGENCY_PENDING,
        JourneyState.ESCALATING,
        JourneyState.CONNECTION_LOST,
        JourneyState.COMPLETED,
        JourneyState.CANCELLED,
    },
    JourneyState.DEVIATION_CHECK: {
        JourneyState.ACTIVE,
        JourneyState.EMERGENCY_PENDING,
        JourneyState.ESCALATING,
        JourneyState.CONNECTION_LOST,
        JourneyState.COMPLETED,
        JourneyState.CANCELLED,
    },
    JourneyState.EMERGENCY_PENDING: {
        JourneyState.ACTIVE,
        JourneyState.ESCALATING,
        JourneyState.COMPLETED,
        JourneyState.CANCELLED,
    },
    JourneyState.ESCALATING: {
        JourneyState.COMPLETED,
        JourneyState.CANCELLED,
    },
    JourneyState.CONNECTION_LOST: {
        JourneyState.ACTIVE,
        JourneyState.DEVIATION_CHECK,
        JourneyState.EMERGENCY_PENDING,
        JourneyState.ESCALATING,
        JourneyState.COMPLETED,
        JourneyState.CANCELLED,
    },
    JourneyState.COMPLETED: set(),
    JourneyState.CANCELLED: set(),
}


def transition_journey(
    db: Session,
    journey: SafeJourney,
    target_state: JourneyState,
    *,
    actor: str = "USER",
    event_type: str,
    detail: dict | None = None,
) -> SafeJourney:
    """Validate and apply a state transition, recording an immutable JourneyEvent."""
    current = journey.state
    if current == target_state:
        return journey

    allowed = ALLOWED_TRANSITIONS.get(current, set())
    if target_state not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid journey transition from {current.value} to {target_state.value}",
        )

    now = datetime.now(timezone.utc)
    journey.state = target_state
    journey.updated_at = now
    if target_state == JourneyState.ACTIVE and journey.started_at is None:
        journey.started_at = now
    elif target_state == JourneyState.COMPLETED:
        journey.completed_at = now
    elif target_state == JourneyState.CANCELLED:
        journey.cancelled_at = now

    event = JourneyEvent(
        journey_id=journey.id,
        event_type=event_type,
        from_state=current.value,
        to_state=target_state.value,
        actor=actor,
        detail_json=json.dumps(detail) if detail is not None else None,
        created_at=now,
    )
    db.add(event)
    enqueue_journey_event(db, journey, event)
    return journey


def record_journey_event(
    db: Session,
    journey: SafeJourney,
    *,
    event_type: str,
    actor: str = "SYSTEM_MONITOR",
    detail: dict | None = None,
) -> JourneyEvent:
    event = JourneyEvent(
        journey_id=journey.id,
        event_type=event_type,
        from_state=journey.state.value,
        to_state=journey.state.value,
        actor=actor,
        detail_json=json.dumps(detail) if detail is not None else None,
        created_at=datetime.now(timezone.utc),
    )
    db.add(event)
    enqueue_journey_event(db, journey, event)
    return event

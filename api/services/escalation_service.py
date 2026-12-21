"""Idempotent emergency escalation workflow for SMS and emergency calling."""

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from api.database import get_session_factory
from api.models import (
    EmergencyContact,
    EmergencyNotification,
    IncidentStatus,
    JourneyState,
    JourneyLocation,
    NotificationChannel,
    NotificationStatus,
    SafeJourney,
    SafetyIncident,
    User,
)
from api.services.notifications import (
    CallProvider,
    DeviceAssistedCallProvider,
    SmsProvider,
    get_call_provider,
    get_sms_provider,
    invoke_call_provider,
    invoke_sms_provider,
)
from api.services.realtime import event_bus
from api.services.live_share import create_live_share_url
from api.services.state_machine import TERMINAL_STATES, transition_journey
from api.settings import get_settings

logger = logging.getLogger("omen.delivery")


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _callback_url(provider_name: str) -> str | None:
    base = get_settings().public_base_url
    if not base:
        return None
    if provider_name in {"twilio", "twilio_voice"}:
        return f"{base}/api/webhooks/twilio/status"
    return f"{base}/api/webhooks/delivery-status"


def format_emergency_message(
    user: User,
    journey: SafeJourney | None,
    lat: float,
    lon: float,
    location_timestamp: datetime | None,
    live_url: str | None = None,
) -> str:
    ts_str = (location_timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime(
        "%Y-%m-%d %H:%M:%S UTC"
    )
    map_link = f"https://maps.google.com/?q={lat:.6f},{lon:.6f}"
    who = user.name or user.email
    return (
        f"EMERGENCY ALERT from OMEN SECURE: {who} may need immediate help. "
        f"Last known GPS: {lat:.6f}, {lon:.6f} ({map_link}) at {ts_str}. "
        f"Reference: {journey.id if journey else 'standalone SOS'}. "
        + (f"Live location (private link): {live_url}" if live_url else "Live link unavailable; this is a last-known-location pin only.")
    )


def execute_escalation(
    db: Session,
    journey: SafeJourney | None,
    incident: SafetyIncident,
    *,
    actor: str = "USER",
    sms_provider: SmsProvider | None = None,
    call_provider: CallProvider | None = None,
    dispatch_outbox: bool = True,
) -> dict:
    """Execute emergency escalation once per SafetyIncident (idempotent transactional outbox)."""
    # Recheck state before escalating
    if (journey and journey.state in TERMINAL_STATES) or incident.status in {
        IncidentStatus.CONFIRMED_SAFE,
        IncidentStatus.CANCELLED,
        IncidentStatus.RESOLVED,
    }:
        return {"escalated": False, "reason": "Journey or incident already closed", "notifications": []}

    existing_notifications = list(
        db.scalars(select(EmergencyNotification).where(EmergencyNotification.incident_id == incident.id))
    )
    needs_call = True  # Same contact-calling workflow for explicit and timed-out alerts.
    if incident.escalated_at is not None and existing_notifications and (
        not needs_call or any(n.channel == NotificationChannel.CALL for n in existing_notifications)
    ):
        return {
            "escalated": True,
            "idempotent_replay": True,
            "incident_id": incident.id,
            "notifications": existing_notifications,
        }

    now = datetime.now(timezone.utc)
    if journey and journey.state != JourneyState.ESCALATING:
        transition_journey(
            db,
            journey,
            JourneyState.ESCALATING,
            actor=actor,
            event_type="EMERGENCY_ESCALATION_STARTED",
            detail={"incident_id": incident.id, "trigger_type": incident.trigger_type.value},
        )

    incident.status = IncidentStatus.ESCALATING
    incident.escalated_at = now
    incident.timeout_at = None

    user = db.get(User, incident.user_id)
    verified_contacts = list(
        db.scalars(
            select(EmergencyContact).where(
                EmergencyContact.user_id == incident.user_id,
                EmergencyContact.verified.is_(True),
                EmergencyContact.notification_enabled.is_(True),
            )
        )
    )

    latest = db.scalar(select(JourneyLocation).where(JourneyLocation.journey_id == journey.id)
                       .order_by(JourneyLocation.recorded_at.desc()).limit(1)) if journey else None
    # Timeout alerts use the newest reading, not the position where deviation began.
    lat = latest.latitude if latest and actor != "USER" else incident.trigger_lat
    lon = latest.longitude if latest and actor != "USER" else incident.trigger_lon
    loc_ts = latest.recorded_at if latest else (incident.location_recorded_at or (journey.started_at if journey else None) or now)
    alert_text = format_emergency_message(user, journey, lat, lon, loc_ts, create_live_share_url(incident))

    sms = sms_provider or get_sms_provider()
    call = call_provider or get_call_provider()
    max_attempts = max(1, get_settings().delivery_max_attempts)

    created_notifications: list[EmergencyNotification] = []

    if not verified_contacts:
        notif = EmergencyNotification(
            incident_id=incident.id,
            journey_id=journey.id if journey else None,
            contact_id=None,
            channel=NotificationChannel.SMS,
            recipient="NO_VERIFIED_CONTACTS",
            message_body=alert_text,
            provider_name="system",
            status=NotificationStatus.FAILED,
            error_detail="No enabled, verified emergency contacts configured for this user.",
            attempt_count=1,
            max_attempts=1,
            idempotency_key=f"{incident.id}:SMS:NO_VERIFIED_CONTACTS",
        )
        db.add(notif)
        created_notifications.append(notif)
    else:
        for contact in verified_contacts:
            existing = db.scalar(
                select(EmergencyNotification).where(
                    EmergencyNotification.incident_id == incident.id,
                    EmergencyNotification.channel == NotificationChannel.SMS,
                    EmergencyNotification.recipient == contact.phone,
                )
            )
            if existing:
                created_notifications.append(existing)
                continue

            notif = EmergencyNotification(
                incident_id=incident.id,
                journey_id=journey.id if journey else None,
                contact_id=contact.id,
                channel=NotificationChannel.SMS,
                recipient=contact.phone,
                message_body=alert_text,
                provider_name=getattr(sms, "provider_name", get_settings().sms_provider),
                status=NotificationStatus.PENDING,
                attempt_count=0,
                max_attempts=max_attempts,
                idempotency_key=f"{incident.id}:SMS:{contact.phone}",
                next_attempt_at=now,
            )
            db.add(notif)
            created_notifications.append(notif)

    if needs_call:
        if not verified_contacts:
            call = DeviceAssistedCallProvider()
        # Emergency calling workflow: cloud providers call trusted contacts, never public emergency short codes.
        # Device-assisted callers open 112 on the user's own phone.
        call_target = verified_contacts[0].phone if verified_contacts and not isinstance(call, DeviceAssistedCallProvider) else "112"
        existing_call = db.scalar(
            select(EmergencyNotification).where(
                EmergencyNotification.incident_id == incident.id,
                EmergencyNotification.channel == NotificationChannel.CALL,
                EmergencyNotification.recipient == call_target,
            )
        )
        if existing_call:
            created_notifications.append(existing_call)
        else:
            call_notif = EmergencyNotification(
                incident_id=incident.id,
                journey_id=journey.id if journey else None,
                contact_id=verified_contacts[0].id if verified_contacts else None,
                channel=NotificationChannel.CALL,
                recipient=call_target,
                message_body=f"Emergency call workflow for {call_target}",
                provider_name="device_assisted" if isinstance(call, DeviceAssistedCallProvider) else get_settings().call_provider,
                status=NotificationStatus.PENDING,
                attempt_count=0,
                max_attempts=1 if isinstance(call, DeviceAssistedCallProvider) else max_attempts,
                idempotency_key=f"{incident.id}:CALL:{call_target}",
                next_attempt_at=now,
            )
            db.add(call_notif)
            created_notifications.append(call_notif)

    db.flush()
    if dispatch_outbox:
        dispatch_pending_notifications(
            db,
            incident_id=incident.id,
            now=now,
            sms_provider=sms,
            call_provider=call,
        )

    if journey:
        event_bus.publish(
            journey.id,
            "escalation",
            {
                "journey_id": journey.id,
                "state": journey.state.value,
                "incident_id": incident.id,
                "status": incident.status.value,
                "notifications": [
                    {
                        "id": n.id,
                        "channel": n.channel.value,
                        "recipient": n.recipient,
                        "status": n.status.value,
                        "provider": n.provider_name,
                        "error_detail": n.error_detail,
                    }
                    for n in created_notifications
                ],
            },
        )

    return {
        "escalated": True,
        "idempotent_replay": False,
        "incident_id": incident.id,
        "notifications": created_notifications,
    }


def dispatch_pending_notifications(
    db: Session,
    *,
    incident_id: str | None = None,
    now: datetime | None = None,
    sms_provider: SmsProvider | None = None,
    call_provider: CallProvider | None = None,
    worker_id: str = "worker",
    batch_size: int = 20,
) -> int:
    """Claim and dispatch due outbox notifications with bounded exponential retry."""
    current = _utc(now) if now else datetime.now(timezone.utc)
    stale_claim_cutoff = current - timedelta(seconds=60)

    query = select(EmergencyNotification).where(
        EmergencyNotification.status.in_([NotificationStatus.PENDING, NotificationStatus.FAILED]),
        EmergencyNotification.attempt_count < EmergencyNotification.max_attempts,
        or_(EmergencyNotification.next_attempt_at.is_(None), EmergencyNotification.next_attempt_at <= current),
        or_(EmergencyNotification.claimed_at.is_(None), EmergencyNotification.claimed_at <= stale_claim_cutoff),
    )
    if incident_id is not None:
        query = query.where(EmergencyNotification.incident_id == incident_id)
    query = query.order_by(EmergencyNotification.created_at.asc()).limit(batch_size).with_for_update(skip_locked=True)

    due_rows = list(db.scalars(query))
    if not due_rows:
        return 0

    sms = sms_provider or get_sms_provider()
    call = call_provider or get_call_provider()
    processed = 0

    for row in due_rows:
        row.claimed_at = current
        row.claimed_by = worker_id
        db.flush()

        idem_key = row.idempotency_key or f"{row.incident_id}:{row.channel.value}:{row.recipient}"
        if row.channel == NotificationChannel.SMS:
            cb_url = _callback_url(get_settings().sms_provider)
            res = invoke_sms_provider(
                sms,
                row.recipient,
                row.message_body,
                idempotency_key=idem_key,
                status_callback_url=cb_url,
            )
        else:
            effective_call = DeviceAssistedCallProvider() if row.recipient == "112" else call
            cb_url = None if isinstance(effective_call, DeviceAssistedCallProvider) else _callback_url(get_settings().call_provider)
            res = invoke_call_provider(
                effective_call,
                row.recipient,
                idempotency_key=idem_key,
                status_callback_url=cb_url,
            )

        row.attempt_count += 1
        row.provider_name = res.provider_name
        if res.provider_message_id:
            row.provider_message_id = res.provider_message_id
        row.status = res.status
        row.error_detail = res.error_detail
        row.claimed_at = None
        row.claimed_by = None

        if res.status == NotificationStatus.DELIVERED:
            row.delivered_at = current
            row.next_attempt_at = None
        elif res.status == NotificationStatus.FAILED and res.retryable and row.attempt_count < row.max_attempts:
            delay_s = min(300, 15 * (2 ** (row.attempt_count - 1)))
            row.next_attempt_at = current + timedelta(seconds=delay_s)
        else:
            row.next_attempt_at = None
        processed += 1

    db.flush()
    return processed


async def delivery_loop(stop_event: asyncio.Event) -> None:
    """Independent outbox worker that dispatches emergency SMS/voice alerts off the monitor/API loops."""
    worker_id = f"delivery-{uuid4().hex[:8]}"
    interval = max(1, get_settings().delivery_worker_tick_seconds)
    while not stop_event.is_set():
        try:
            def sweep() -> None:
                with get_session_factory()() as db:
                    count = dispatch_pending_notifications(db, worker_id=worker_id)
                    if count:
                        db.commit()

            await asyncio.to_thread(sweep)
        except Exception as exc:
            logger.warning("Delivery outbox tick error: %s", exc)

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=interval)
        except asyncio.TimeoutError:
            pass

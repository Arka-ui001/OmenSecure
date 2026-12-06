"""Idempotent emergency escalation workflow for SMS and emergency calling."""

from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.models import (
    EmergencyContact,
    EmergencyNotification,
    IncidentStatus,
    JourneyState,
    NotificationChannel,
    NotificationStatus,
    SafeJourney,
    SafetyIncident,
    User,
)
from api.services.notifications import (
    CallProvider,
    SmsProvider,
    get_call_provider,
    get_sms_provider,
)
from api.services.realtime import event_bus
from api.services.state_machine import TERMINAL_STATES, transition_journey


def format_emergency_message(
    user: User,
    journey: SafeJourney,
    lat: float,
    lon: float,
    location_timestamp: datetime | None,
) -> str:
    ts_str = (location_timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc).strftime(
        "%Y-%m-%d %H:%M:%S UTC"
    )
    map_link = f"https://maps.google.com/?q={lat:.6f},{lon:.6f}"
    who = user.name or user.email
    return (
        f"EMERGENCY ALERT from OMEN SECURE: {who} may need immediate help. "
        f"Last known GPS: {lat:.6f}, {lon:.6f} ({map_link}) at {ts_str}. "
        f"Journey Ref: {journey.id}."
    )


def execute_escalation(
    db: Session,
    journey: SafeJourney,
    incident: SafetyIncident,
    *,
    actor: str = "USER",
    sms_provider: SmsProvider | None = None,
    call_provider: CallProvider | None = None,
) -> dict:
    """Execute emergency escalation once per SafetyIncident (idempotent)."""
    # Recheck state before escalating
    if journey.state in TERMINAL_STATES or incident.status in {
        IncidentStatus.CONFIRMED_SAFE,
        IncidentStatus.CANCELLED,
        IncidentStatus.RESOLVED,
    }:
        return {"escalated": False, "reason": "Journey or incident already closed", "notifications": []}

    existing_notifications = list(
        db.scalars(select(EmergencyNotification).where(EmergencyNotification.incident_id == incident.id))
    )
    if incident.escalated_at is not None and existing_notifications:
        return {
            "escalated": True,
            "idempotent_replay": True,
            "incident_id": incident.id,
            "notifications": existing_notifications,
        }

    now = datetime.now(timezone.utc)
    if journey.state != JourneyState.ESCALATING:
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

    user = db.get(User, journey.user_id)
    verified_contacts = list(
        db.scalars(
            select(EmergencyContact).where(
                EmergencyContact.user_id == journey.user_id,
                EmergencyContact.verified.is_(True),
            )
        )
    )

    lat = incident.trigger_lat
    lon = incident.trigger_lon
    loc_ts = journey.last_location_at or now
    alert_text = format_emergency_message(user, journey, lat, lon, loc_ts)

    sms = sms_provider or get_sms_provider()
    call = call_provider or get_call_provider()

    created_notifications: list[EmergencyNotification] = []

    if not verified_contacts:
        notif = EmergencyNotification(
            incident_id=incident.id,
            journey_id=journey.id,
            contact_id=None,
            channel=NotificationChannel.SMS,
            recipient="NO_VERIFIED_CONTACTS",
            message_body=alert_text,
            provider_name="system",
            status=NotificationStatus.FAILED,
            error_detail="No verified emergency contacts configured for this user.",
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

            res = sms.send_sms(contact.phone, alert_text)
            notif = EmergencyNotification(
                incident_id=incident.id,
                journey_id=journey.id,
                contact_id=contact.id,
                channel=NotificationChannel.SMS,
                recipient=contact.phone,
                message_body=alert_text,
                provider_name=res.provider_name,
                provider_message_id=res.provider_message_id,
                status=res.status,
                error_detail=res.error_detail,
            )
            db.add(notif)
            created_notifications.append(notif)

    # Emergency calling workflow
    call_target = verified_contacts[0].phone if verified_contacts else "112"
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
        call_res = call.initiate_call(call_target)
        call_notif = EmergencyNotification(
            incident_id=incident.id,
            journey_id=journey.id,
            contact_id=verified_contacts[0].id if verified_contacts else None,
            channel=NotificationChannel.CALL,
            recipient=call_target,
            message_body=f"Emergency call workflow for {call_target}",
            provider_name=call_res.provider_name,
            provider_message_id=call_res.provider_message_id,
            status=call_res.status,
            error_detail=call_res.error_detail,
        )
        db.add(call_notif)
        created_notifications.append(call_notif)

    db.flush()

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

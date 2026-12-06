"""Idempotent emergency escalation workflow for SMS and emergency calling."""

from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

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
)
from api.services.realtime import event_bus
from api.services.live_share import create_live_share_url
from api.services.state_machine import TERMINAL_STATES, transition_journey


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
) -> dict:
    """Execute emergency escalation once per SafetyIncident (idempotent)."""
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
                journey_id=journey.id if journey else None,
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

    if needs_call:
        if not verified_contacts:
            call = DeviceAssistedCallProvider()
        # Emergency calling workflow
        # Cloud providers call trusted contacts, never public emergency short codes.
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
            call_res = call.initiate_call(call_target)
            call_notif = EmergencyNotification(
                incident_id=incident.id,
                journey_id=journey.id if journey else None,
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

"""Transactional Expo push outbox. Gateway acceptance != delivery to a device."""
import json
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session
from api.models import PushDevice, PushMessage, SafeJourney, JourneyState
from api.settings import get_settings


def enqueue_push(db: Session, user_id: str, title: str, body: str, data: dict, event_id: str | None = None):
    event_id = event_id or str(uuid4())
    for device in db.scalars(select(PushDevice).where(PushDevice.user_id == user_id, PushDevice.enabled.is_(True))):
        if not db.scalar(select(PushMessage.id).where(PushMessage.event_id == event_id, PushMessage.device_id == device.id)):
            db.add(PushMessage(event_id=event_id, device_id=device.id, title=title, body=body,
                               data_json=json.dumps(data), status='PENDING', attempts=0))


def run_push_tick(db: Session, client=None):
    settings = get_settings()
    if not settings.push_enabled:
        return
    now = datetime.now(timezone.utc)
    rows = list(db.scalars(select(PushMessage).where(
        PushMessage.status.in_(['PENDING', 'RETRY', 'ACCEPTED']), PushMessage.next_attempt_at <= now
    ).order_by(PushMessage.next_attempt_at).limit(50).with_for_update(skip_locked=True)))
    owned_client = client is None
    client = client or httpx.Client(timeout=8)
    headers = {'Authorization': f'Bearer {settings.expo_access_token}'} if settings.expo_access_token else {}
    try:
        for row in rows:
            device = db.get(PushDevice, row.device_id)
            if not device or not device.enabled:
                row.status = 'DISABLED'
                continue
            try:
                data = json.loads(row.data_json)
                if row.status != 'ACCEPTED':
                    if (now - row.created_at.replace(tzinfo=timezone.utc)).total_seconds() > 300:
                        row.status = 'EXPIRED'
                        continue
                    if data.get('type') in {'DEVIATION_CONFIRMED', 'UNUSUAL_STOP_DETECTED'}:
                        journey = db.get(SafeJourney, data.get('journey_id'))
                        if not journey or journey.state not in {JourneyState.DEVIATION_CHECK, JourneyState.CONNECTION_LOST}:
                            row.status = 'CANCELLED'
                            continue
                row.attempts += 1
                if row.status == 'ACCEPTED':
                    response = client.post('https://exp.host/--/api/v2/push/getReceipts', json={'ids': [row.ticket_id]}, headers=headers)
                    response.raise_for_status()
                    result = response.json()['data'].get(row.ticket_id)
                    if result is None:
                        if (now - row.created_at.replace(tzinfo=timezone.utc)).total_seconds() > 86400:
                            row.status = 'UNKNOWN'
                            row.error_detail = 'No gateway receipt after 24 hours'
                        row.next_attempt_at = now + timedelta(minutes=5)
                        continue
                    row.status = 'PROVIDER_CONFIRMED' if result.get('status') == 'ok' else 'FAILED'
                    if row.status == 'FAILED':
                        row.error_detail = str(result.get('details', {}).get('error', 'Gateway receipt failure'))[:300]
                else:
                    response = client.post('https://exp.host/--/api/v2/push/send', json={
                        'to': device.token, 'title': row.title, 'body': row.body, 'data': json.loads(row.data_json),
                        'sound': 'default', 'priority': 'high', 'channelId': 'journey-safety',
                        'ttl': 300,
                    }, headers=headers)
                    response.raise_for_status()
                    result = response.json()['data']
                    if isinstance(result, list):
                        result = result[0]
                    if result.get('status') != 'ok':
                        reason = result.get('details', {}).get('error', 'Gateway rejected push')
                        row.error_detail = str(reason)[:300]
                        row.status = 'FAILED'
                        if reason == 'DeviceNotRegistered':
                            device.enabled = False
                        elif row.attempts < 5:
                            row.status = 'RETRY'
                    else:
                        row.ticket_id = result['id']
                        row.status = 'ACCEPTED'
                        row.error_detail = None
                if row.error_detail == 'DeviceNotRegistered':
                    device.enabled = False
                row.next_attempt_at = now + timedelta(seconds=max(30, min(900, 2 ** min(row.attempts, 9))))
            except Exception:
                # Do not persist provider bodies, access tokens, or recipient identifiers in errors.
                if row.status != 'ACCEPTED':
                    row.status = 'RETRY' if row.attempts < 5 else 'FAILED'
                row.error_detail = 'Push gateway unavailable; device delivery is not confirmed'
                row.next_attempt_at = now + timedelta(minutes=2)
        db.commit()
    finally:
        if owned_client:
            client.close()


def enqueue_journey_event(db, journey, event):
    messages = {
        'JOURNEY_STARTED': ('Journey started', 'Background location monitoring should now be active.'),
        'DEVIATION_CONFIRMED': ('Are you safe?', 'Your location appears to be away from your planned route. Are you safe?'),
        'UNUSUAL_STOP_DETECTED': ('Are you safe?', 'An unusually long stop was detected. Open OMEN SECURE to respond.'),
        'EMERGENCY_ESCALATION_STARTED': ('Emergency escalation', 'Open OMEN SECURE to check actual notification and calling status.'),
        'CONNECTION_LOST_DETECTED': ('Monitoring interrupted', 'Location updates stopped. Check location permission, connectivity, and battery restrictions.'),
        'JOURNEY_COMPLETED': ('Journey completed', 'Monitoring and live location sharing have ended.'),
        'JOURNEY_CANCELLED': ('Journey cancelled', 'Monitoring and live location sharing have ended.'),
    }
    if event.event_type in messages:
        db.flush()
        title, body = messages[event.event_type]
        enqueue_push(db, journey.user_id, title, body, {'journey_id': journey.id, 'type': event.event_type}, event.id)


async def push_loop(stop_event):
    """Provider delays must not stall the safety-deadline monitor."""
    import asyncio
    import logging
    from api.database import get_session_factory
    while not stop_event.is_set():
        try:
            if get_settings().push_enabled:
                def sweep():
                    with get_session_factory()() as db:
                        run_push_tick(db)
                await asyncio.to_thread(sweep)
        except Exception:
            logging.getLogger('omen.push').warning('Push delivery sweep failed; persisted messages will be retried')
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=5)
        except asyncio.TimeoutError:
            pass

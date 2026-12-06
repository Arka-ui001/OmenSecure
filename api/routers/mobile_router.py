"""Missing mobile capabilities, extending the existing backend and domain tables."""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Literal
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, EmailStr, Field, field_validator
from sqlalchemy import select, delete
from sqlalchemy.orm import Session

from api.auth import get_current_user, hash_password, require_admin
from api.database import get_db
from api.models import (User, SafeJourney, SafetyIncident, IncidentStatus, IncidentTriggerType, JourneyState,
                        EmergencyNotification, PushDevice, PushMessage, PasswordReset, IncidentReport)
from api.routers.auth_router import _to_user_response
from api.routers.journeys_router import _serialize_journey
from api.schemas import LocationUpdateRequest
from api.services.escalation_service import execute_escalation
from api.services.journey_service import report_user_danger, _ensure_utc
from api.services.state_machine import ACTIVE_SESSION_STATES
from api.services.push_service import enqueue_push
from api.settings import get_settings

router = APIRouter(prefix='/api', tags=['Mobile'])


class ProfileUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=32)
    notify_on_arrival: bool = False


@router.patch('/account/profile')
def update_profile(body: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.name = body.name.strip()
    if len(user.name) < 2:
        raise HTTPException(422, 'A name is required')
    user.phone = body.phone
    user.notify_on_arrival = body.notify_on_arrival
    db.commit()
    return _to_user_response(user)


class ForgotPassword(BaseModel):
    email: EmailStr


class ResetPassword(BaseModel):
    token: str = Field(min_length=32, max_length=128)
    password: str = Field(min_length=8, max_length=72)

    @field_validator('password')
    @classmethod
    def password_bytes(cls, value):
        if len(value.encode()) > 72:
            raise ValueError('Password must be at most 72 UTF-8 bytes')
        return value


@router.post('/auth/forgot-password', status_code=202)
def forgot_password(body: ForgotPassword, db: Session = Depends(get_db)):
    settings = get_settings()
    if not settings.email_webhook_url:
        raise HTTPException(503, 'Password recovery email service is not configured')
    user = db.scalar(select(User).where(User.email == str(body.email).strip().lower()).with_for_update())
    if user:
        # Keep only one unused reset credential. Never return or log reset tokens.
        now = datetime.now(timezone.utc)
        recent = db.scalar(select(PasswordReset).where(PasswordReset.user_id == user.id,
                           PasswordReset.expires_at > now + timedelta(minutes=14)))
        if not recent:
            token = secrets.token_urlsafe(32)
            db.add(PasswordReset(user_id=user.id, token_hash=hashlib.sha256(token.encode()).hexdigest(),
                                 expires_at=now + timedelta(minutes=15)))
            headers = {'Authorization': f'Bearer {settings.email_webhook_token}'} if settings.email_webhook_token else {}
            try:
                with httpx.Client(timeout=8) as client:
                    response = client.post(settings.email_webhook_url, headers=headers, json={
                        'to': user.email, 'subject': 'Reset your OMEN SECURE password',
                        'text': f'Your single-use reset code (expires in 15 minutes): {token}. Enter it in the OMEN SECURE app. If you did not request this, ignore it.'})
                    response.raise_for_status()
                db.commit()
            except Exception:
                db.rollback()  # Deliberately indistinguishable from an unknown account.
    return {'message': 'If an account exists and email delivery is available, a reset code will be sent.'}


@router.post('/auth/reset-password')
def reset_password(body: ResetPassword, db: Session = Depends(get_db)):
    record = db.scalar(select(PasswordReset).where(PasswordReset.token_hash == hashlib.sha256(body.token.encode()).hexdigest()).with_for_update())
    now = datetime.now(timezone.utc)
    if not record or record.used_at or _ensure_utc(record.expires_at) <= now:
        raise HTTPException(400, 'Reset code is invalid or expired')
    user = db.scalar(select(User).where(User.id == record.user_id).with_for_update())
    user.password_hash = hash_password(body.password)
    user.auth_version += 1
    record.used_at = now
    for device in db.scalars(select(PushDevice).where(PushDevice.user_id == user.id)):
        device.enabled = False
    db.commit()
    return {'message': 'Password updated. Sign in again on your devices.'}


@router.get('/account/journeys')
def history(limit: int = Query(30, ge=1, le=100), offset: int = Query(0, ge=0), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(SafeJourney).where(SafeJourney.user_id == user.id).order_by(SafeJourney.created_at.desc()).offset(offset).limit(limit))
    return [_serialize_journey(db, row) for row in rows]


def _notifications(db, incident_id):
    return [{'id': row.id, 'channel': row.channel.value, 'recipient': row.recipient, 'status': row.status.value,
             'provider': row.provider_name, 'error_detail': row.error_detail}
            for row in db.scalars(select(EmergencyNotification).where(EmergencyNotification.incident_id == incident_id))]


def _incident_response(db, incident):
    return {'incident_id': incident.id, 'journey_id': incident.journey_id, 'state': incident.status.value,
            'recorded_at': incident.location_recorded_at, 'notifications': _notifications(db, incident.id)}


@router.get('/account/incidents')
def incidents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(SafetyIncident).where(SafetyIncident.user_id == user.id).order_by(SafetyIncident.created_at.desc()).limit(50))
    return [{'id': row.id, 'journey_id': row.journey_id, 'trigger_type': row.trigger_type.value,
             'status': row.status.value, 'created_at': row.created_at} for row in rows]


class DeviceRegistration(BaseModel):
    token: str = Field(pattern=r'^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_\-]+\]$', max_length=256)
    platform: Literal['android', 'ios']


@router.post('/devices')
def register_device(body: DeviceRegistration, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    device = db.scalar(select(PushDevice).where(PushDevice.token == body.token).with_for_update())
    if device and device.user_id != user.id:
        if device.enabled:
            raise HTTPException(409, 'This device is registered to another account; sign out there first')
        # An explicit unregister permits account switching, but old-account
        # messages must never transfer to the next account on the same phone.
        db.execute(delete(PushMessage).where(PushMessage.device_id == device.id))
        device.user_id = user.id
        device.platform = body.platform
    if not device:
        device = PushDevice(user_id=user.id, token=body.token, platform=body.platform, enabled=True)
        db.add(device)
    device.enabled = True
    db.commit()
    return {'id': device.id, 'enabled': device.enabled}


@router.delete('/devices/{device_id}', status_code=204)
def unregister_device(device_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    device = db.get(PushDevice, device_id)
    if not device or device.user_id != user.id:
        raise HTTPException(404, 'Device not found')
    device.enabled = False
    db.commit()


@router.get('/devices/notifications/status')
def push_status(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(select(PushMessage).join(PushDevice).where(PushDevice.user_id == user.id).order_by(PushMessage.created_at.desc()).limit(20)).scalars()
    return [{'id': row.id, 'title': row.title, 'status': row.status, 'error_detail': row.error_detail, 'created_at': row.created_at} for row in rows]


class EmergencyCreate(LocationUpdateRequest):
    request_id: UUID
    consent_confirmed: bool


@router.post('/emergencies', status_code=201)
def sos(body: EmergencyCreate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not body.consent_confirmed:
        raise HTTPException(400, 'Authorize emergency contact notification before sending SOS')
    now = datetime.now(timezone.utc)
    age = (now - _ensure_utc(body.recorded_at)).total_seconds()
    if age > get_settings().max_location_age_seconds or age < -30:
        raise HTTPException(422, 'GPS is stale or future-dated')
    db.scalar(select(User).where(User.id == user.id).with_for_update())
    active = db.scalar(select(SafeJourney).where(SafeJourney.user_id == user.id,
                       SafeJourney.state.in_(list(ACTIVE_SESSION_STATES - {JourneyState.CREATED}))))
    if active:
        result = report_user_danger(db, user, active.id, latitude=body.latitude, longitude=body.longitude)
        return _incident_response(db, result['incident'])
    key = f'mobile-sos:{user.id}:{body.request_id}'
    incident = db.scalar(select(SafetyIncident).where(SafetyIncident.user_id == user.id,
                         SafetyIncident.journey_id.is_(None), SafetyIncident.status == IncidentStatus.ESCALATING).with_for_update())
    if not incident:
        incident = db.scalar(select(SafetyIncident).where(SafetyIncident.idempotency_key == key))
    if not incident:
        incident = SafetyIncident(user_id=user.id, journey_id=None, trigger_type=IncidentTriggerType.USER_SOS,
                                  status=IncidentStatus.OPEN, idempotency_key=key, trigger_lat=body.latitude,
                                  trigger_lon=body.longitude, location_recorded_at=body.recorded_at)
        db.add(incident)
        db.flush()
        execute_escalation(db, None, incident)
        enqueue_push(db, user.id, 'Emergency escalation', 'Open OMEN SECURE to check provider status.', {'incident_id': incident.id, 'type': 'SOS'})
        db.commit()
    return _incident_response(db, incident)


def _owned_incident(db, user, incident_id):
    incident = db.scalar(select(SafetyIncident).where(SafetyIncident.id == incident_id).with_for_update())
    if not incident or incident.user_id != user.id:
        raise HTTPException(404, 'Incident not found')
    return incident


@router.get('/emergencies/{incident_id}')
def emergency_status(incident_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _incident_response(db, _owned_incident(db, user, incident_id))


@router.post('/emergencies/{incident_id}/locations')
def update_emergency_location(incident_id: str, body: LocationUpdateRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = _owned_incident(db, user, incident_id)
    if incident.journey_id or incident.status != IncidentStatus.ESCALATING:
        raise HTTPException(409, 'Standalone emergency is not active')
    age = (datetime.now(timezone.utc) - _ensure_utc(body.recorded_at)).total_seconds()
    if age > get_settings().max_location_age_seconds or age < -30:
        raise HTTPException(422, 'GPS is stale or future-dated')
    if incident.location_recorded_at and _ensure_utc(body.recorded_at) <= _ensure_utc(incident.location_recorded_at):
        raise HTTPException(409, 'Duplicate or out-of-order location')
    incident.trigger_lat, incident.trigger_lon = body.latitude, body.longitude
    incident.location_recorded_at = body.recorded_at
    db.commit()
    return {'state': incident.status.value}


@router.post('/emergencies/{incident_id}/resolve')
def resolve_emergency(incident_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    incident = _owned_incident(db, user, incident_id)
    if incident.journey_id:
        raise HTTPException(409, 'Complete or cancel the linked journey to end its monitoring')
    incident.status = IncidentStatus.RESOLVED
    incident.resolved_at = datetime.now(timezone.utc)
    db.commit()
    return _incident_response(db, incident)


@router.get('/reports/mine')
def my_reports(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return [dict(id=r.id, category=r.category, description=r.description, lat=r.lat, lon=r.lon,
                 status=r.status, created_at=r.created_at) for r in db.scalars(select(IncidentReport).where(
                     IncidentReport.user_id == user.id).order_by(IncidentReport.created_at.desc()).limit(100))]


@router.get('/resources')
def resources():
    return {'legal': {
                'terms': ['OMEN SECURE provides comparative environmental risk evaluations and walking routes using OpenStreetMap data. It is not a guarantee of safety.', 'In immediate danger, contact emergency services directly: 112 (Police), 102 (Ambulance), or 1091 (Women Helpline). App notifications and contact calling depend on permissions, connectivity and external providers.', 'Community reports enter an administrative review queue. Do not submit fraudulent, defamatory or personally identifying content.', 'Background monitoring may be interrupted by force-stop, disabled GPS, revoked permissions, battery restrictions or operating-system policies.'],
                'privacy': ['Route comparisons are processed by the server. During an explicitly started journey, timestamped GPS readings are stored for up to the configured retention period (default 30 days).', 'Hazard reports are associated with the signed-in submitter so that they can view status. Public area alerts exclude account identifiers. Administrators can review report contents.', 'Emergency SMS/voice providers process contact phone numbers and alert contents. A private live link grants location access until the incident ends or the link expires; anyone you forward it to can use it.', 'Native maps use the device map provider. Push tokens are stored for notification delivery. Lock-screen alerts do not contain GPS coordinates. Disabling push does not cancel server-side SMS escalation.', 'Completing or cancelling a journey ends its monitoring and revokes the live link; already-sent notifications cannot be recalled. No legal compliance certification or guaranteed emergency response is claimed.']},
            'helplines': [{'label': 'Emergency Helpline (Police)', 'number': '112'},
                         {'label': 'Medical Assistance (Ambulance)', 'number': '102'},
                         {'label': 'Women Helpline', 'number': '1091'}],
            'notice': 'These are the existing website helplines. OMEN SECURE does not replace emergency services.',
            'terms_path': '/terms', 'privacy_path': '/privacy'}


@router.get('/admin/incidents')
def admin_incidents(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    # Operational state only; no movement history or arbitrary coordinates.
    return [{'id': row.id, 'journey_id': row.journey_id, 'status': row.status.value,
             'trigger_type': row.trigger_type.value, 'created_at': row.created_at}
            for row in db.scalars(select(SafetyIncident).order_by(SafetyIncident.created_at.desc()).limit(100))]


@router.get('/area-alerts')
def area_alerts(db: Session = Depends(get_db)):
    return [dict(id=r.id, category=r.category, description=r.description, lat=r.lat, lon=r.lon,
                 status=r.status, created_at=r.created_at) for r in db.scalars(select(IncidentReport).where(
                     IncidentReport.status == 'Validated').order_by(IncidentReport.created_at.desc()).limit(100))]

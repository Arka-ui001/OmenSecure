"""Emergency trusted contact CRUD and verification endpoints."""

import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.auth import get_current_user, hash_password, verify_password
from api.database import get_db
from api.models import EmergencyContact, NotificationStatus, User
from api.schemas import (
    ContactCreateRequest,
    ContactResponse,
    ContactUpdateRequest,
    ContactVerifyRequest,
)
from api.services.notifications import get_sms_provider
from api.services.rate_limit import client_ip, enforce_rate_limit

OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_MAX_FAILED_ATTEMPTS = 5
OTP_LOCKOUT_MINUTES = 15

router = APIRouter(prefix="/api/contacts", tags=["Emergency Contacts"])


def _to_contact_response(c: EmergencyContact) -> ContactResponse:
    return ContactResponse(
        id=c.id,
        name=c.name,
        phone=c.phone,
        relationship_label=c.relationship_label,
        verified=c.verified,
        notification_enabled=c.notification_enabled,
        verified_at=c.verified_at,
        created_at=c.created_at,
    )


def _utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)


def _issue_verification_otp(contact: EmergencyContact, *, enforce_cooldown: bool = False) -> dict:
    now = datetime.now(timezone.utc)
    if enforce_cooldown and contact.verification_last_sent_at is not None:
        elapsed = (now - _utc(contact.verification_last_sent_at)).total_seconds()
        if elapsed < OTP_RESEND_COOLDOWN_SECONDS:
            wait_s = max(1, int(OTP_RESEND_COOLDOWN_SECONDS - elapsed))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {wait_s} seconds before requesting another verification code.",
                headers={"Retry-After": str(wait_s)},
            )
    if contact.verification_locked_until is not None and now < _utc(contact.verification_locked_until):
        wait_s = max(1, int((_utc(contact.verification_locked_until) - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Verification temporarily locked due to too many failed attempts. Try again later.",
            headers={"Retry-After": str(wait_s)},
        )

    otp = f"{secrets.randbelow(900000) + 100000}"
    contact.verification_code_hash = hash_password(otp)
    contact.verification_expires_at = now + timedelta(minutes=15)
    contact.verification_attempts = 0
    contact.verification_locked_until = None
    contact.verification_last_sent_at = now
    sms = get_sms_provider()
    res = sms.send_sms(
        contact.phone,
        f"OMEN SECURE verification code: {otp}. Share this code to confirm your emergency contact status.",
    )
    return {
        "provider": res.provider_name,
        "status": res.status.value,
        "error_detail": res.error_detail,
    }


@router.get("", response_model=list[ContactResponse])
def list_contacts(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = list(
        db.scalars(
            select(EmergencyContact)
            .where(EmergencyContact.user_id == current_user.id)
            .order_by(EmergencyContact.created_at.asc())
        )
    )
    return [_to_contact_response(r) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_contact(
    payload: ContactCreateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    existing = db.scalar(
        select(EmergencyContact).where(
            EmergencyContact.user_id == current_user.id,
            EmergencyContact.phone == payload.phone,
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This phone number is already in your emergency contacts",
        )

    contact = EmergencyContact(
        user_id=current_user.id,
        name=payload.name.strip(),
        phone=payload.phone,
        relationship_label=payload.relationship_label.strip() if payload.relationship_label else None,
        verified=False,
        notification_enabled=payload.notification_enabled,
    )
    sms_status = _issue_verification_otp(contact)
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return {"contact": _to_contact_response(contact), "verification_dispatch": sms_status}


@router.post("/{contact_id}/request-verification")
def request_verification(
    contact_id: str,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(
        db,
        scope="otp_issue_user",
        subject=f"{current_user.id}:{client_ip(request)}",
        limit=10,
        window_seconds=3600,
        detail="Too many verification code requests. Please try again later.",
    )
    contact = db.scalar(
        select(EmergencyContact).where(EmergencyContact.id == contact_id).with_for_update()
    )
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency contact not found")

    sms_status = _issue_verification_otp(contact, enforce_cooldown=True)
    db.commit()
    return {"contact_id": contact.id, "verification_dispatch": sms_status}


@router.post("/{contact_id}/verify", response_model=ContactResponse)
def verify_contact(
    contact_id: str,
    payload: ContactVerifyRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    enforce_rate_limit(
        db,
        scope="otp_verify_ip",
        subject=f"{current_user.id}:{client_ip(request)}",
        limit=20,
        window_seconds=900,
        detail="Too many verification attempts. Please wait before trying again.",
    )
    contact = db.scalar(
        select(EmergencyContact).where(EmergencyContact.id == contact_id).with_for_update()
    )
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency contact not found")

    if contact.verified:
        return _to_contact_response(contact)

    now = datetime.now(timezone.utc)
    if contact.verification_locked_until is not None and now < _utc(contact.verification_locked_until):
        wait_s = max(1, int((_utc(contact.verification_locked_until) - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Verification temporarily locked due to too many failed attempts. Request a new code later.",
            headers={"Retry-After": str(wait_s)},
        )

    if not contact.verification_code_hash or not contact.verification_expires_at:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active verification code")

    exp = _utc(contact.verification_expires_at)
    if now > exp:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Verification code has expired")

    if not verify_password(payload.code.strip(), contact.verification_code_hash):
        contact.verification_attempts += 1
        if contact.verification_attempts >= OTP_MAX_FAILED_ATTEMPTS:
            contact.verification_locked_until = now + timedelta(minutes=OTP_LOCKOUT_MINUTES)
            contact.verification_code_hash = None
            contact.verification_expires_at = None
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed verification attempts. Verification locked for 15 minutes.",
                headers={"Retry-After": str(OTP_LOCKOUT_MINUTES * 60)},
            )
        db.commit()
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid verification code")

    contact.verified = True
    contact.verified_at = now
    contact.verification_code_hash = None
    contact.verification_expires_at = None
    contact.verification_attempts = 0
    contact.verification_locked_until = None
    db.commit()
    db.refresh(contact)
    return _to_contact_response(contact)


@router.patch("/{contact_id}", response_model=ContactResponse)
def update_contact(
    contact_id: str,
    payload: ContactUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = db.get(EmergencyContact, contact_id)
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency contact not found")

    if payload.notification_enabled is not None:
        contact.notification_enabled = payload.notification_enabled
    if payload.name is not None:
        contact.name = payload.name.strip()
    if payload.relationship_label is not None:
        contact.relationship_label = payload.relationship_label.strip() or None
    if payload.phone is not None and payload.phone.strip() != contact.phone:
        cleaned = payload.phone.strip().replace(" ", "").replace("-", "")
        contact.phone = cleaned
        # Require re-verification whenever the phone number changes
        contact.verified = False
        contact.verified_at = None
        _issue_verification_otp(contact)

    db.commit()
    db.refresh(contact)
    return _to_contact_response(contact)


@router.delete("/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_contact(
    contact_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = db.get(EmergencyContact, contact_id)
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency contact not found")
    db.delete(contact)
    db.commit()

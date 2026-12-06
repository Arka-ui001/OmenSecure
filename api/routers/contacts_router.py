"""Emergency trusted contact CRUD and verification endpoints."""

import secrets
from datetime import datetime, timedelta, timezone
from fastapi import APIRouter, Depends, HTTPException, status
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


def _issue_verification_otp(contact: EmergencyContact) -> dict:
    otp = f"{secrets.randbelow(900000) + 100000}"
    contact.verification_code_hash = hash_password(otp)
    contact.verification_expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)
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
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = db.get(EmergencyContact, contact_id)
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency contact not found")

    sms_status = _issue_verification_otp(contact)
    db.commit()
    return {"contact_id": contact.id, "verification_dispatch": sms_status}


@router.post("/{contact_id}/verify", response_model=ContactResponse)
def verify_contact(
    contact_id: str,
    payload: ContactVerifyRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    contact = db.get(EmergencyContact, contact_id)
    if not contact or contact.user_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Emergency contact not found")

    if contact.verified:
        return _to_contact_response(contact)

    now = datetime.now(timezone.utc)
    if not contact.verification_code_hash or not contact.verification_expires_at:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No active verification code")

    exp = contact.verification_expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if now > exp:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Verification code has expired")

    if not verify_password(payload.code.strip(), contact.verification_code_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid verification code")

    contact.verified = True
    contact.verified_at = now
    contact.verification_code_hash = None
    contact.verification_expires_at = None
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

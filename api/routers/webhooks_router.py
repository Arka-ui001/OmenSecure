"""Authenticated and signed provider delivery/call-status callbacks."""

from __future__ import annotations

import base64
import hashlib
import hmac
from datetime import datetime, timezone
from urllib.parse import parse_qs
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.database import get_db
from api.models import EmergencyNotification, NotificationStatus
from api.settings import get_settings

router = APIRouter(prefix="/api/webhooks", tags=["Delivery Webhooks"])


def _map_provider_status(raw: str) -> NotificationStatus:
    s = raw.strip().lower()
    if s in {"delivered", "completed"}:
        return NotificationStatus.DELIVERED
    if s in {"queued", "sending", "sent", "accepted", "initiated", "ringing", "in-progress", "answered"}:
        return NotificationStatus.ACCEPTED
    if s in {"failed", "undelivered", "busy", "no-answer", "canceled", "cancelled"}:
        return NotificationStatus.FAILED
    if s in {"device_action_required"}:
        return NotificationStatus.DEVICE_ACTION_REQUIRED
    return NotificationStatus.UNKNOWN


def _twilio_signature_valid(url: str, params: dict[str, str], auth_token: str, signature: str) -> bool:
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params.keys()))
    digest = hmac.new(auth_token.encode("utf-8"), payload.encode("utf-8"), hashlib.sha1).digest()
    expected = base64.b64encode(digest).decode("ascii")
    return hmac.compare_digest(expected, signature.strip())


@router.post("/twilio/status")
async def twilio_status_callback(request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    if not settings.twilio_auth_token:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Twilio auth token is not configured")

    signature = request.headers.get("X-Twilio-Signature", "")
    if not signature:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing X-Twilio-Signature")

    raw_body = (await request.body()).decode("utf-8")
    parsed = parse_qs(raw_body, keep_blank_values=True)
    params = {str(k): str(v[0]) if v else "" for k, v in parsed.items()}

    candidate_urls = [str(request.url)]
    if settings.public_base_url:
        qs = f"?{request.url.query}" if request.url.query else ""
        candidate_urls.insert(0, f"{settings.public_base_url}{request.url.path}{qs}")

    if not any(_twilio_signature_valid(u, params, settings.twilio_auth_token, signature) for u in candidate_urls):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid Twilio signature")

    sid = params.get("MessageSid") or params.get("CallSid") or params.get("SmsSid")
    raw_status = params.get("MessageStatus") or params.get("CallStatus") or params.get("SmsStatus") or "unknown"
    if not sid:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Missing MessageSid or CallSid")

    notif = db.scalar(
        select(EmergencyNotification)
        .where(EmergencyNotification.provider_message_id == sid)
        .with_for_update()
    )
    if not notif:
        return {"updated": False}

    now = datetime.now(timezone.utc)
    mapped = _map_provider_status(raw_status)
    notif.status = mapped
    notif.last_callback_at = now
    notif.last_callback_raw_status = raw_status[:64]
    if mapped == NotificationStatus.DELIVERED and notif.delivered_at is None:
        notif.delivered_at = now
    if mapped == NotificationStatus.FAILED:
        err = params.get("ErrorMessage") or params.get("ErrorCode")
        if err:
            notif.error_detail = f"Provider callback: {str(err)[:250]}"
    db.commit()
    return {"updated": True, "status": notif.status.value}


@router.post("/delivery-status")
async def generic_delivery_callback(request: Request, db: Session = Depends(get_db)):
    settings = get_settings()
    secret = settings.delivery_webhook_secret
    if not secret:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Delivery webhook secret is not configured")

    raw_body = await request.body()
    auth_header = request.headers.get("Authorization", "")
    sig_header = request.headers.get("X-Webhook-Signature", "")

    authorized = False
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        authorized = hmac.compare_digest(token, secret)
    elif sig_header:
        expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        provided = sig_header.removeprefix("sha256=").strip()
        authorized = hmac.compare_digest(expected, provided)

    if not authorized:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid delivery callback credentials")

    data = await request.json()
    notif_id = data.get("notification_id")
    msg_id = data.get("provider_message_id") or data.get("message_id")
    raw_status = str(data.get("status") or "unknown")
    if not notif_id and not msg_id:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Provide notification_id or provider_message_id")

    query = select(EmergencyNotification)
    if notif_id:
        query = query.where(EmergencyNotification.id == str(notif_id))
    else:
        query = query.where(EmergencyNotification.provider_message_id == str(msg_id))

    notif = db.scalar(query.with_for_update())
    if not notif:
        return {"updated": False}

    now = datetime.now(timezone.utc)
    mapped = _map_provider_status(raw_status)
    notif.status = mapped
    notif.last_callback_at = now
    notif.last_callback_raw_status = raw_status[:64]
    if mapped == NotificationStatus.DELIVERED and notif.delivered_at is None:
        notif.delivered_at = now
    if mapped == NotificationStatus.FAILED and data.get("error_detail"):
        notif.error_detail = str(data["error_detail"])[:300]
    db.commit()
    return {"updated": True, "status": notif.status.value}

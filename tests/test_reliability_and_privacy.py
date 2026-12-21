"""Tests for transactional outbox, signed delivery callbacks, abuse controls, account lifecycle, and retention."""

import base64
import hashlib
import hmac
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from api.models import (
    EmergencyContact,
    EmergencyNotification,
    IncidentReport,
    IncidentStatus,
    IncidentTriggerType,
    NotificationChannel,
    NotificationStatus,
    SafeJourney,
    SafetyIncident,
    User,
)
from api.services.escalation_service import dispatch_pending_notifications
from api.services.monitor_scheduler import run_monitor_tick
from api.services.notifications import DispatchResult
from test_safe_journey import test_env


def _register_and_verify_user(client, factory, email: str, password: str = "StrongPassword123!"):
    reg = client.post(
        "/api/auth/register",
        json={"name": "Test User", "email": email, "password": password},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    uid = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}
    contact_resp = client.post(
        "/api/contacts",
        json={"name": "Trusted Contact", "phone": "+919876543210"},
        headers=headers,
    )
    assert contact_resp.status_code == 201
    cid = contact_resp.json()["contact"]["id"]
    with factory() as db:
        c = db.get(EmergencyContact, cid)
        c.verified = True
        c.verified_at = datetime.now(timezone.utc)
        db.commit()
    return token, headers, uid


class FakeSmsProvider:
    def send_sms(self, to_phone: str, message: str):
        return DispatchResult(
            provider_name="twilio",
            status=NotificationStatus.ACCEPTED,
            provider_message_id=f"sms-{to_phone}",
        )


class FakeCallProvider:
    def initiate_call(self, to_phone: str, twiml_url: str | None = None):
        return DispatchResult(
            provider_name="twilio_voice",
            status=NotificationStatus.ACCEPTED,
            provider_message_id=f"call-{to_phone}",
        )


class TransientSmsProvider:
    def __init__(self, fail_times: int = 1):
        self.fail_times = fail_times
        self.calls: list[tuple[str, str | None]] = []

    def send_sms(self, to_phone: str, message: str, *, idempotency_key: str | None = None):
        self.calls.append((to_phone, idempotency_key))
        if len(self.calls) <= self.fail_times:
            return DispatchResult(
                provider_name="webhook",
                status=NotificationStatus.FAILED,
                error_detail="Transient 503",
                retryable=True,
            )
        return DispatchResult(
            provider_name="webhook",
            status=NotificationStatus.ACCEPTED,
            provider_message_id=f"msg-{len(self.calls)}",
        )


def test_transactional_outbox_defers_dispatch_and_retries_transient_failures(test_env):
    client, factory = test_env
    _, headers, _ = _register_and_verify_user(client, factory, "outbox@example.com")

    c_resp = client.post(
        "/api/journeys",
        json={
            "start_lat": 23.5365,
            "start_lon": 87.2942,
            "start_accuracy_m": 10.0,
            "start_is_manual": False,
            "dest_lat": 23.548,
            "dest_lon": 87.293,
            "route_label": "shortest",
            "consent_confirmed": True,
        },
        headers=headers,
    )
    jid = c_resp.json()["id"]
    client.post(f"/api/journeys/{jid}/start", json={"latitude": 23.5365, "longitude": 87.2942, "accuracy_m": 10.0}, headers=headers)

    # Trigger deviation check
    t0 = datetime.now(timezone.utc) - timedelta(seconds=10)
    for i in range(3):
        client.post(
            f"/api/journeys/{jid}/locations",
            json={
                "latitude": 23.5600,
                "longitude": 87.3200,
                "accuracy_m": 10.0,
                "recorded_at": (t0 + timedelta(seconds=i * 2)).isoformat(),
            },
            headers=headers,
        )

    # Monitor sweep with dispatch_outbox=False must enqueue PENDING rows without blocking on HTTP
    with factory() as db:
        tick = run_monitor_tick(
            db,
            now=datetime.now(timezone.utc) + timedelta(minutes=2),
            dispatch_outbox=False,
        )
        assert tick["escalated"] == 1
        notifs = list(db.scalars(select(EmergencyNotification)))
        assert len(notifs) == 2
        assert all(n.status == NotificationStatus.PENDING for n in notifs)
        assert all(n.attempt_count == 0 for n in notifs)

    # First delivery worker attempt: transient failure -> schedules retry backoff
    transient_sms = TransientSmsProvider(fail_times=1)
    call_provider = FakeCallProvider()
    t1 = datetime.now(timezone.utc) + timedelta(minutes=2, seconds=1)
    with factory() as db:
        processed = dispatch_pending_notifications(db, now=t1, sms_provider=transient_sms, call_provider=call_provider)
        db.commit()
        assert processed == 2
        sms_row = db.scalar(select(EmergencyNotification).where(EmergencyNotification.channel == NotificationChannel.SMS))
        assert sms_row.status == NotificationStatus.FAILED
        assert sms_row.attempt_count == 1
        assert sms_row.next_attempt_at is not None

    # Before backoff window expires, worker does not retry prematurely
    with factory() as db:
        assert dispatch_pending_notifications(db, now=t1 + timedelta(seconds=5), sms_provider=transient_sms, call_provider=call_provider) == 0

    # After backoff window expires, worker retries and succeeds with same idempotency_key
    with factory() as db:
        processed2 = dispatch_pending_notifications(db, now=t1 + timedelta(seconds=20), sms_provider=transient_sms, call_provider=call_provider)
        db.commit()
        assert processed2 == 1
        sms_row = db.scalar(select(EmergencyNotification).where(EmergencyNotification.channel == NotificationChannel.SMS))
        assert sms_row.status == NotificationStatus.ACCEPTED
        assert sms_row.attempt_count == 2
        assert sms_row.provider_message_id == "msg-2"
        assert transient_sms.calls[0][1] == transient_sms.calls[1][1]


def test_signed_delivery_and_twilio_callbacks(test_env, monkeypatch):
    client, factory = test_env
    _, headers, _ = _register_and_verify_user(client, factory, "cb@example.com")

    c_resp = client.post(
        "/api/journeys",
        json={
            "start_lat": 23.5365,
            "start_lon": 87.2942,
            "start_accuracy_m": 10.0,
            "start_is_manual": False,
            "dest_lat": 23.548,
            "dest_lon": 87.293,
            "route_label": "shortest",
            "consent_confirmed": True,
        },
        headers=headers,
    )
    jid = c_resp.json()["id"]
    client.post(f"/api/journeys/{jid}/start", json={"latitude": 23.5365, "longitude": 87.2942, "accuracy_m": 10.0}, headers=headers)
    with factory() as db:
        from api.services.journey_service import report_user_danger
        user = db.scalar(select(User).where(User.email == "cb@example.com"))
        res = report_user_danger(db, user, jid, sms_provider=FakeSmsProvider(), call_provider=FakeCallProvider())
        db.commit()
        sms_notif = next(n for n in res["notifications"] if n.channel == NotificationChannel.SMS)
        sid = sms_notif.provider_message_id

    from api.settings import get_settings
    settings = get_settings()
    monkeypatch.setattr(settings, "delivery_webhook_secret", "top-secret-delivery")
    monkeypatch.setattr(settings, "twilio_auth_token", "twilio-secret-token")

    # Generic callback rejects wrong signature
    bad = client.post(
        "/api/webhooks/delivery-status",
        json={"provider_message_id": sid, "status": "delivered"},
        headers={"Authorization": "Bearer wrong"},
    )
    assert bad.status_code == 401

    # Generic callback accepts valid Bearer secret and marks DELIVERED
    ok = client.post(
        "/api/webhooks/delivery-status",
        json={"provider_message_id": sid, "status": "delivered"},
        headers={"Authorization": "Bearer top-secret-delivery"},
    )
    assert ok.status_code == 200
    assert ok.json()["status"] == "DELIVERED"

    # Twilio callback validates X-Twilio-Signature
    params = {"MessageSid": sid, "MessageStatus": "failed", "ErrorMessage": "Carrier rejected"}
    url = "http://testserver/api/webhooks/twilio/status"
    payload = url + "".join(f"{k}{params[k]}" for k in sorted(params.keys()))
    sig = base64.b64encode(hmac.new(b"twilio-secret-token", payload.encode(), hashlib.sha1).digest()).decode()

    tw_bad = client.post("/api/webhooks/twilio/status", data=params, headers={"X-Twilio-Signature": "bad"})
    assert tw_bad.status_code == 401

    tw_ok = client.post("/api/webhooks/twilio/status", data=params, headers={"X-Twilio-Signature": sig})
    assert tw_ok.status_code == 200
    assert tw_ok.json()["status"] == "FAILED"


def test_otp_lockout_and_resend_cooldown(test_env):
    client, _ = test_env
    reg = client.post(
        "/api/auth/register",
        json={"name": "OTP User", "email": "otp@example.com", "password": "Password123!"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    c = client.post(
        "/api/contacts",
        json={"name": "Sister", "phone": "+919876543211"},
        headers=headers,
    ).json()["contact"]

    # Resend immediately hits 60s cooldown
    resend = client.post(f"/api/contacts/{c['id']}/request-verification", headers=headers)
    assert resend.status_code == 429

    # 5 failed verification attempts lock OTP verification
    for i in range(4):
        r = client.post(f"/api/contacts/{c['id']}/verify", json={"code": "000000"}, headers=headers)
        assert r.status_code == 400
    r5 = client.post(f"/api/contacts/{c['id']}/verify", json={"code": "000000"}, headers=headers)
    assert r5.status_code == 429


def test_account_export_delete_and_incident_location_retention(test_env):
    client, factory = test_env
    _, headers, uid = _register_and_verify_user(client, factory, "privacy@example.com")

    # Create a Validated report and a Pending report
    p_rep = client.post(
        "/reports",
        json={"category": "Poor Lighting", "lat": 23.53, "lon": 87.29, "description": "Dark alley near bus stop"},
        headers=headers,
    ).json()
    v_rep = client.post(
        "/reports",
        json={"category": "Stalking", "lat": 23.54, "lon": 87.30, "description": "Repeated harassment reported here"},
        headers=headers,
    ).json()
    with factory() as db:
        rep = db.get(IncidentReport, v_rep["id"])
        rep.status = "Validated"
        # Add an old resolved incident to verify coordinate retention purge
        old_inc = SafetyIncident(
            user_id=uid,
            journey_id=None,
            trigger_type=IncidentTriggerType.USER_SOS,
            status=IncidentStatus.RESOLVED,
            idempotency_key="old-resolved-inc",
            trigger_lat=23.53,
            trigger_lon=87.29,
            created_at=datetime.now(timezone.utc) - timedelta(days=45),
        )
        db.add(old_inc)
        db.commit()

        tick = run_monitor_tick(db, now=datetime.now(timezone.utc), dispatch_outbox=False)
        assert tick["purged_incident_locations"] == 1
        db.refresh(old_inc)
        assert old_inc.trigger_lat is None
        assert old_inc.trigger_lon is None
        assert old_inc.location_purged_at is not None

    # Export data
    exp = client.get("/api/account/export", headers=headers)
    assert exp.status_code == 200
    assert exp.json()["profile"]["email"] == "privacy@example.com"
    assert len(exp.json()["reports"]) == 2

    # Wrong password rejected
    bad_del = client.post(
        "/api/account/delete",
        json={"password": "WrongPassword!", "confirm_text": "DELETE"},
        headers=headers,
    )
    assert bad_del.status_code == 401

    # Clean deletion succeeds, old token is rejected, Validated report stays anonymized
    ok_del = client.post(
        "/api/account/delete",
        json={"password": "StrongPassword123!", "confirm_text": "DELETE"},
        headers=headers,
    )
    assert ok_del.status_code == 200
    assert ok_del.json()["deleted"] is True
    assert client.get("/api/auth/me", headers=headers).status_code == 401

    with factory() as db:
        assert db.get(IncidentReport, p_rep["id"]) is None
        kept = db.get(IncidentReport, v_rep["id"])
        assert kept is not None
        assert kept.user_id is None


def test_postgres_concurrent_confirm_safe_vs_timeout():
    import os
    import threading
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker
    from api.models import JourneyState
    from api.services.journey_service import confirm_user_safety

    pg_url = os.getenv("TEST_POSTGRES_URL")
    if not pg_url:
        pytest.skip("Requires TEST_POSTGRES_URL for PostgreSQL row-lock concurrency test")

    engine = create_engine(pg_url)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with Session() as db:
        u = User(name="PG User", email=f"pg-{datetime.now(timezone.utc).timestamp()}@example.com", password_hash="x")
        db.add(u)
        db.flush()
        j = SafeJourney(
            user_id=u.id,
            state=JourneyState.DEVIATION_CHECK,
            start_lat=23.53,
            start_lon=87.29,
            dest_lat=23.54,
            dest_lon=87.30,
            consent_confirmed=True,
            started_at=datetime.now(timezone.utc) - timedelta(minutes=2),
        )
        db.add(j)
        db.flush()
        inc = SafetyIncident(
            journey_id=j.id,
            user_id=u.id,
            trigger_type=IncidentTriggerType.DEVIATION_DETECTED,
            status=IncidentStatus.OPEN,
            idempotency_key=f"pg-race-{j.id}",
            trigger_lat=23.53,
            trigger_lon=87.29,
            timeout_at=datetime.now(timezone.utc) - timedelta(seconds=1),
        )
        db.add(inc)
        db.commit()
        uid, jid, iid = u.id, j.id, inc.id

    barrier = threading.Barrier(2)
    results: dict[str, object] = {}

    def do_confirm():
        with Session() as db:
            user = db.get(User, uid)
            barrier.wait(timeout=5)
            try:
                res = confirm_user_safety(db, user, jid)
                db.commit()
                results["confirm"] = res["journey"].state.value
            except Exception as exc:
                db.rollback()
                results["confirm_err"] = str(exc)

    def do_timeout():
        with Session() as db:
            barrier.wait(timeout=5)
            res = run_monitor_tick(db, now=datetime.now(timezone.utc), dispatch_outbox=False)
            results["timeout"] = res["escalated"]

    t1 = threading.Thread(target=do_confirm)
    t2 = threading.Thread(target=do_timeout)
    t1.start()
    t2.start()
    t1.join(timeout=10)
    t2.join(timeout=10)

    with Session() as db:
        final_j = db.get(SafeJourney, jid)
        final_inc = db.get(SafetyIncident, iid)
        # Exactly one outcome wins cleanly: either CONFIRMED_SAFE+ACTIVE or ESCALATING
        assert (final_inc.status == IncidentStatus.CONFIRMED_SAFE and final_j.state == JourneyState.ACTIVE) or (
            final_inc.status == IncidentStatus.ESCALATING and final_j.state == JourneyState.ESCALATING
        )
        db.execute(text("DELETE FROM users WHERE id = :uid"), {"uid": uid})
        db.commit()
    engine.dispose()

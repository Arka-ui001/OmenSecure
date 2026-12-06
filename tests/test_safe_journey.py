"""Comprehensive tests for Safe Journey Monitoring lifecycle, escalation, and security."""

from datetime import datetime, timedelta, timezone
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from api.auth import hash_password
from api.database import Base, get_db
from api.main import app
from api.models import (
    EmergencyContact,
    EmergencyNotification,
    IncidentStatus,
    JourneyLocation,
    JourneyState,
    NotificationChannel,
    NotificationStatus,
    SafeJourney,
    SafetyIncident,
    User,
)
from api.services.journey_service import complete_safe_journey, report_user_danger
from api.services.monitor_scheduler import run_monitor_tick
from api.services.notifications import DispatchResult


class SuccessSmsProvider:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str]] = []

    def send_sms(self, to_phone: str, message: str) -> DispatchResult:
        self.sent.append((to_phone, message))
        return DispatchResult(
            provider_name="stub_sms",
            status=NotificationStatus.ACCEPTED,
            provider_message_id=f"msg-{len(self.sent)}",
        )


class FailingSmsProvider:
    def send_sms(self, to_phone: str, message: str) -> DispatchResult:
        return DispatchResult(
            provider_name="stub_sms",
            status=NotificationStatus.FAILED,
            error_detail="Provider HTTP 503: Upstream SMS gateway unavailable",
        )


class SuccessCallProvider:
    def __init__(self) -> None:
        self.calls: list[str] = []

    def initiate_call(self, to_phone: str, twiml_url: str | None = None) -> DispatchResult:
        self.calls.append(to_phone)
        return DispatchResult(
            provider_name="stub_voice",
            status=NotificationStatus.ACCEPTED,
            provider_message_id=f"call-{len(self.calls)}",
        )


class FailingCallProvider:
    def initiate_call(self, to_phone: str, twiml_url: str | None = None) -> DispatchResult:
        return DispatchResult(
            provider_name="stub_voice",
            status=NotificationStatus.FAILED,
            error_detail="Voice gateway rejected call request",
        )


@pytest.fixture()
def test_env(monkeypatch):
    # Lifecycle tests isolate routing; production never invents a route. Actual
    # graph geometry/risk behavior is covered in test_routing.py.
    def test_routes(**kwargs):
        coords = [[kwargs['start_lat'], kwargs['start_lon']], [kwargs['end_lat'], kwargs['end_lon']]]
        return {"routes": [{"label": label, "coordinates": coords, "segments": [],
                "total_distance_m": 1500, "estimated_duration_s": 1100,
                "mean_predicted_risk": 0.3} for label in ['shortest', 'lower_predicted_risk']]}
    monkeypatch.setattr('api.services.journey_service.compute_route_options', test_routes)
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    Base.metadata.create_all(bind=engine)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as client:
        yield client, TestingSessionLocal

    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)


def _register_and_login(client: TestClient, email: str, name: str = "Ananya Sen") -> tuple[dict, str]:
    resp = client.post(
        "/api/auth/register",
        json={"name": name, "email": email, "phone": "+919800000001", "password": "StrongPassword123"},
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}, resp.json()["user"]["id"]


def _add_verified_contact(db_session, user_id: str, name: str, phone: str, verified: bool = True) -> EmergencyContact:
    contact = EmergencyContact(
        user_id=user_id,
        name=name,
        phone=phone,
        relationship_label="Parent",
        verified=verified,
        verified_at=datetime.now(timezone.utc) if verified else None,
    )
    db_session.add(contact)
    db_session.commit()
    db_session.refresh(contact)
    return contact


def _create_and_start_journey(client: TestClient, headers: dict) -> dict:
    create_resp = client.post(
        "/api/journeys",
        headers=headers,
        json={
            "start_lat": 23.5350,
            "start_lon": 87.2950,
            "start_accuracy_m": 12.0,
            "start_is_manual": False,
            "dest_lat": 23.5480,
            "dest_lon": 87.2930,
            "dest_label": "NIT Durgapur",
            "route_label": "lower_predicted_risk",
            "travel_hour": 21,
            "consent_confirmed": True,
            "notify_contacts_on_arrival": True,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    journey = create_resp.json()
    assert journey["state"] == "CREATED"
    assert journey["active_route"] is not None

    start_resp = client.post(f"/api/journeys/{journey['id']}/start", headers=headers)
    assert start_resp.status_code == 200, start_resp.text
    started = start_resp.json()
    assert started["state"] == "ACTIVE"
    return started


def test_journey_create_start_and_prevent_duplicate(test_env):
    client, _ = test_env
    headers, _ = _register_and_login(client, "user1@example.com")

    # Missing consent must be rejected
    bad_resp = client.post(
        "/api/journeys",
        headers=headers,
        json={
            "start_lat": 23.5350,
            "start_lon": 87.2950,
            "start_accuracy_m": 10.0,
            "start_is_manual": False,
            "dest_lat": 23.5480,
            "dest_lon": 87.2930,
            "consent_confirmed": False,
        },
    )
    assert bad_resp.status_code == 400

    journey = _create_and_start_journey(client, headers)

    # Duplicate active journey must be rejected
    dup_resp = client.post(
        "/api/journeys",
        headers=headers,
        json={
            "start_lat": 23.5350,
            "start_lon": 87.2950,
            "start_accuracy_m": 10.0,
            "start_is_manual": False,
            "dest_lat": 23.5480,
            "dest_lon": 87.2930,
            "consent_confirmed": True,
        },
    )
    assert dup_resp.status_code == 409

    # Starting an already ACTIVE journey must fail state transition check
    re_start = client.post(f"/api/journeys/{journey['id']}/start", headers=headers)
    assert re_start.status_code == 409


def test_gps_validation_and_false_positive_drift(test_env):
    client, _ = test_env
    headers, _ = _register_and_login(client, "drift@example.com")
    journey = _create_and_start_journey(client, headers)
    jid = journey["id"]

    t0 = datetime.now(timezone.utc) - timedelta(seconds=20)

    # 1. Valid on-route reading
    r1 = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5350,
            "longitude": 87.2950,
            "accuracy_m": 10.0,
            "recorded_at": t0.isoformat(),
            "speed_mps": 1.4,
        },
    )
    assert r1.status_code == 200
    assert r1.json()["state"] == "ACTIVE"
    assert r1.json()["recommended_interval_seconds"] == 5

    # 2. Duplicate timestamp rejected
    dup = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5351,
            "longitude": 87.2951,
            "accuracy_m": 10.0,
            "recorded_at": t0.isoformat(),
        },
    )
    assert dup.status_code == 409

    # 3. Stale timestamp rejected
    stale = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5351,
            "longitude": 87.2951,
            "accuracy_m": 10.0,
            "recorded_at": (t0 - timedelta(minutes=15)).isoformat(),
        },
    )
    assert stale.status_code == 422

    # 4. Inaccurate reading far off-route (accuracy_m = 120 > 50m threshold) must NOT trigger deviation
    for idx in range(1, 5):
        r_noisy = client.post(
            f"/api/journeys/{jid}/locations",
            headers=headers,
            json={
                "latitude": 23.5500,
                "longitude": 87.3400,
                "accuracy_m": 120.0,
                "recorded_at": (t0 + timedelta(seconds=idx)).isoformat(),
            },
        )
        assert r_noisy.status_code == 200
        assert r_noisy.json()["is_accurate"] is False
        assert r_noisy.json()["state"] == "ACTIVE"
        assert r_noisy.json()["consecutive_deviation_count"] == 0

    # 5. Single accurate off-route reading followed by on-route reading resets count (no false alert)
    r_blip = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5400,
            "longitude": 87.3200,
            "accuracy_m": 12.0,
            "recorded_at": (t0 + timedelta(seconds=10)).isoformat(),
        },
    )
    assert r_blip.status_code == 200
    assert r_blip.json()["consecutive_deviation_count"] == 1
    assert r_blip.json()["state"] == "ACTIVE"

    r_back = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5350,
            "longitude": 87.2950,
            "accuracy_m": 12.0,
            "recorded_at": (t0 + timedelta(seconds=15)).isoformat(),
            "speed_mps": 0.1,
        },
    )
    assert r_back.status_code == 200
    assert r_back.json()["consecutive_deviation_count"] == 0
    assert r_back.json()["recommended_interval_seconds"] == 15


def test_deviation_confirmation_safe_recalculation(test_env):
    client, SessionLocal = test_env
    headers, _ = _register_and_login(client, "safe@example.com")
    journey = _create_and_start_journey(client, headers)
    jid = journey["id"]

    t0 = datetime.now(timezone.utc) - timedelta(seconds=30)
    # 3 consecutive accurate off-route updates trigger DEVIATION_CHECK
    for i in range(3):
        resp = client.post(
            f"/api/journeys/{jid}/locations",
            headers=headers,
            json={
                "latitude": 23.5410 + i * 0.0002,
                "longitude": 87.3250,
                "accuracy_m": 10.0,
                "recorded_at": (t0 + timedelta(seconds=i * 5)).isoformat(),
            },
        )
        assert resp.status_code == 200

    assert resp.json()["state"] == "DEVIATION_CHECK"
    assert resp.json()["deviation_triggered"] is True
    assert resp.json()["safety_check_timeout_at"] is not None

    # Confirm safety: cancels incident, recalculates route from current GPS to original destination
    confirm = client.post(
        f"/api/journeys/{jid}/confirm-safe",
        headers=headers,
        json={"current_lat": 23.5414, "current_lon": 87.3250, "accuracy_m": 10.0},
    )
    assert confirm.status_code == 200, confirm.text
    body = confirm.json()
    assert body["journey"]["state"] == "ACTIVE"
    assert body["recalculated_route"]["version"] == 2
    assert body["recalculated_route"]["coordinates"][0] == [23.5414, 87.3250]
    assert body["recalculated_route"]["coordinates"][-1] == [23.548, 87.293]

    # Verify incident marked CONFIRMED_SAFE and scheduler does NOT escalate it
    with SessionLocal() as db:
        inc = db.query(SafetyIncident).filter_by(journey_id=jid).first()
        assert inc.status == IncidentStatus.CONFIRMED_SAFE
        assert inc.timeout_at is None
        sms = SuccessSmsProvider()
        tick = run_monitor_tick(db, now=datetime.now(timezone.utc) + timedelta(minutes=5), sms_provider=sms)
        assert tick["escalated"] == 0
        assert len(sms.sent) == 0


def test_user_reported_danger_and_idempotent_escalation(test_env):
    client, SessionLocal = test_env
    headers, uid = _register_and_login(client, "sos@example.com", name="Riya Das")
    with SessionLocal() as db:
        _add_verified_contact(db, uid, "Mom", "+919876543210", verified=True)
        _add_verified_contact(db, uid, "Unverified Friend", "+919111111111", verified=False)

    journey = _create_and_start_journey(client, headers)
    jid = journey["id"]

    sms = SuccessSmsProvider()
    call = SuccessCallProvider()
    with SessionLocal() as db:
        j = db.get(SafeJourney, jid)
        u = db.get(User, uid)
        res = report_user_danger(db, u, jid, latitude=23.539, longitude=87.310, sms_provider=sms, call_provider=call)
        assert res["journey"].state == JourneyState.ESCALATING
        # Only the verified contact gets SMS (unverified contact is excluded!)
        assert len(sms.sent) == 1
        assert sms.sent[0][0] == "+919876543210"
        assert "Riya Das" in sms.sent[0][1]
        assert "https://maps.google.com/?q=23.539000,87.310000" in sms.sent[0][1]
        assert jid in sms.sent[0][1]
        assert call.calls == ["+919876543210"]

        # Calling report_user_danger again must be idempotent (no duplicate SMS/call)
        res2 = report_user_danger(db, u, jid, latitude=23.539, longitude=87.310, sms_provider=sms, call_provider=call)
        assert res2["idempotent_replay"] is True
        assert len(sms.sent) == 1
        assert len(call.calls) == 1

    # Verify escalation status endpoint returns real notification rows
    esc_resp = client.get(f"/api/journeys/{jid}/escalation", headers=headers)
    assert esc_resp.status_code == 200
    assert len(esc_resp.json()["notifications"]) == 2  # 1 SMS + 1 CALL


def test_automatic_timeout_escalation_and_provider_failures(test_env):
    client, SessionLocal = test_env
    headers, uid = _register_and_login(client, "timeout@example.com")
    with SessionLocal() as db:
        _add_verified_contact(db, uid, "Dad", "+919800011223", verified=True)

    journey = _create_and_start_journey(client, headers)
    jid = journey["id"]

    t0 = datetime.now(timezone.utc) - timedelta(seconds=30)
    for i in range(3):
        client.post(
            f"/api/journeys/{jid}/locations",
            headers=headers,
            json={
                "latitude": 23.5410 + i * 0.0002,
                "longitude": 87.3250,
                "accuracy_m": 10.0,
                "recorded_at": (t0 + timedelta(seconds=i * 5)).isoformat(),
            },
        )

    # Simulate timeout expiring while frontend is closed, with failing SMS & calling providers
    with SessionLocal() as db:
        future_now = datetime.now(timezone.utc) + timedelta(seconds=120)
        tick = run_monitor_tick(
            db,
            now=future_now,
            sms_provider=FailingSmsProvider(),
            call_provider=FailingCallProvider(),
        )
        assert tick["escalated"] == 1
        j = db.get(SafeJourney, jid)
        assert j.state == JourneyState.ESCALATING

        notifs = db.query(EmergencyNotification).filter_by(journey_id=jid).all()
        assert len(notifs) == 2  # Timed-out and explicit danger use the same configured contact workflow.
        assert all(n.status == NotificationStatus.FAILED for n in notifs)
        assert any("Unavailable".lower() in (n.error_detail or "").lower() for n in notifs)

        # Running tick again does NOT create duplicate notifications
        tick2 = run_monitor_tick(
            db,
            now=future_now + timedelta(seconds=10),
            sms_provider=FailingSmsProvider(),
            call_provider=FailingCallProvider(),
        )
        assert tick2["escalated"] == 0


def test_connection_loss_does_not_mark_danger_but_escalates_open_incident(test_env):
    client, SessionLocal = test_env
    headers, uid = _register_and_login(client, "offline@example.com")
    with SessionLocal() as db:
        _add_verified_contact(db, uid, "Sister", "+919876500000", verified=True)

    # Case A: Normal active journey loses connection -> CONNECTION_LOST, NOT ESCALATING
    journey = _create_and_start_journey(client, headers)
    jid = journey["id"]
    with SessionLocal() as db:
        tick = run_monitor_tick(db, now=datetime.now(timezone.utc) + timedelta(seconds=180))
        assert tick["connection_lost"] == 1
        assert tick["escalated"] == 0
        j = db.get(SafeJourney, jid)
        assert j.state == JourneyState.CONNECTION_LOST

    # Re-establish connection via valid GPS update -> resumes ACTIVE
    res = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5350,
            "longitude": 87.2950,
            "accuracy_m": 10.0,
            "recorded_at": datetime.now(timezone.utc).isoformat(),
        },
    )
    assert res.status_code == 200
    assert res.json()["state"] == "ACTIVE"

    # Case B: Journey in DEVIATION_CHECK loses connection -> CONNECTION_LOST, then STILL escalates on timeout!
    t1 = datetime.now(timezone.utc) + timedelta(seconds=2)
    for i in range(3):
        client.post(
            f"/api/journeys/{jid}/locations",
            headers=headers,
            json={
                "latitude": 23.5410 + i * 0.0001,
                "longitude": 87.3250,
                "accuracy_m": 10.0,
                "recorded_at": (t1 + timedelta(seconds=i * 2)).isoformat(),
            },
        )
    sms = SuccessSmsProvider()
    with SessionLocal() as db:
        tick2 = run_monitor_tick(
            db,
            now=datetime.now(timezone.utc) + timedelta(seconds=200),
            sms_provider=sms,
            call_provider=SuccessCallProvider(),
        )
        assert tick2["escalated"] == 1
        assert len(sms.sent) == 1


def test_arrival_detection_and_journey_completion(test_env):
    client, SessionLocal = test_env
    headers, uid = _register_and_login(client, "arrive@example.com")
    with SessionLocal() as db:
        _add_verified_contact(db, uid, "Mom", "+919876543211", verified=True)

    journey = _create_and_start_journey(client, headers)
    jid = journey["id"]
    t0 = datetime.now(timezone.utc) - timedelta(seconds=10)

    # First accurate reading at destination -> not yet flagged until consecutive count (2)
    r1 = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5480,
            "longitude": 87.2930,
            "accuracy_m": 10.0,
            "recorded_at": t0.isoformat(),
        },
    )
    assert r1.status_code == 200
    assert r1.json()["arrival_detected"] is False

    # Second consecutive accurate reading at destination -> arrival_detected True
    r2 = client.post(
        f"/api/journeys/{jid}/locations",
        headers=headers,
        json={
            "latitude": 23.5480,
            "longitude": 87.2930,
            "accuracy_m": 10.0,
            "recorded_at": (t0 + timedelta(seconds=5)).isoformat(),
        },
    )
    assert r2.status_code == 200
    assert r2.json()["arrival_detected"] is True

    sms = SuccessSmsProvider()
    with SessionLocal() as db:
        u = db.get(User, uid)
        comp = complete_safe_journey(db, u, jid, sms_provider=sms)
        assert comp["journey"].state == JourneyState.COMPLETED
        assert len(sms.sent) == 1
        assert "completed their Safe Journey" in sms.sent[0][1]


def test_unauthorized_cross_user_access_blocked(test_env):
    client, _ = test_env
    h_user1, _ = _register_and_login(client, "owner@example.com")
    h_user2, _ = _register_and_login(client, "intruder@example.com")

    journey = _create_and_start_journey(client, h_user1)
    jid = journey["id"]

    # Unauthenticated access blocked
    assert client.get(f"/api/journeys/{jid}/location/latest").status_code == 401

    # Another user accessing owner's journey or GPS location gets 403 Forbidden
    assert client.get(f"/api/journeys/{jid}/location/latest", headers=h_user2).status_code == 403
    assert client.post(f"/api/journeys/{jid}/report-danger", headers=h_user2).status_code == 403
    assert client.post(f"/api/journeys/{jid}/cancel", headers=h_user2).status_code == 403


def _gps(client, headers, jid, when=None, lat=23.54, lon=87.325, accuracy=10):
    return client.post(f'/api/journeys/{jid}/locations', headers=headers, json={
        'latitude': lat, 'longitude': lon, 'accuracy_m': accuracy,
        'recorded_at': (when or datetime.now(timezone.utc)).isoformat(),
    })


def test_live_share_updates_expires_and_is_revoked(test_env, monkeypatch):
    import jwt
    from api.settings import get_settings
    from api.services.live_share import create_live_share_url
    client, SessionLocal = test_env
    monkeypatch.setattr(get_settings(), 'public_base_url', 'https://omen.example')
    headers, uid = _register_and_login(client, 'share@example.com')
    with SessionLocal() as db:
        _add_verified_contact(db, uid, 'Mom', '+919876543210')
    journey = _create_and_start_journey(client, headers)
    jid = journey['id']
    assert _gps(client, headers, jid).status_code == 200
    sms = SuccessSmsProvider()
    with SessionLocal() as db:
        result = report_user_danger(db, db.get(User, uid), jid, sms_provider=sms, call_provider=SuccessCallProvider())
        url = create_live_share_url(result['incident'])
    token = url.split('#')[1]
    assert 'https://omen.example/track#' in sms.sent[0][1]
    auth = {'Authorization': f'Bearer {token}'}
    # Share credentials cannot authenticate as the owner or grant history access.
    assert client.get('/api/journeys/current', headers=auth).status_code == 401
    assert client.get('/api/shares/location', headers=headers).status_code == 401
    assert client.get('/api/shares/location').status_code == 401
    first = client.get('/api/shares/location', headers=auth)
    assert first.status_code == 200
    assert first.headers['cache-control'] == 'no-store'
    assert first.json()['longitude'] == 87.325
    assert _gps(client, headers, jid, datetime.now(timezone.utc) + timedelta(seconds=1), lon=87.326).status_code == 200
    assert client.get('/api/shares/location', headers=auth).json()['longitude'] == 87.326
    expired = jwt.encode({'sub': result['incident'].id, 'aud': 'live-location',
                          'exp': datetime.now(timezone.utc) - timedelta(seconds=1)},
                         get_settings().jwt_secret_key, algorithm=get_settings().jwt_algorithm)
    assert client.get('/api/shares/location', headers={'Authorization': f'Bearer {expired}'}).status_code == 401
    client.post(f'/api/journeys/{jid}/complete', headers=headers)
    assert client.get('/api/shares/location', headers=auth).status_code == 410


def test_timeout_uses_latest_location_and_explicit_sos_adds_call(test_env):
    client, SessionLocal = test_env
    headers, uid = _register_and_login(client, 'latest@example.com')
    with SessionLocal() as db:
        _add_verified_contact(db, uid, 'Dad', '+919876543210')
    jid = _create_and_start_journey(client, headers)['id']
    t0 = datetime.now(timezone.utc) - timedelta(seconds=30)
    for i in range(4):
        assert _gps(client, headers, jid, t0 + timedelta(seconds=i*5), lon=87.325+i*.001).status_code == 200
    sms, call = SuccessSmsProvider(), SuccessCallProvider()
    with SessionLocal() as db:
        run_monitor_tick(db, now=datetime.now(timezone.utc)+timedelta(seconds=120), sms_provider=sms, call_provider=call)
        assert '87.328000' in sms.sent[0][1]
        assert len(sms.sent) == 1
        assert call.calls == ['+919876543210']
        report_user_danger(db, db.get(User, uid), jid, sms_provider=sms, call_provider=call)
        assert len(sms.sent) == 1
        assert call.calls == ['+919876543210']


def test_confirm_safe_survives_routing_outage(test_env, monkeypatch):
    from fastapi import HTTPException
    client, SessionLocal = test_env
    headers, _ = _register_and_login(client, 'route-outage@example.com')
    jid = _create_and_start_journey(client, headers)['id']
    t0 = datetime.now(timezone.utc)-timedelta(seconds=20)
    for i in range(3):
        _gps(client, headers, jid, t0+timedelta(seconds=i*5))
    def unavailable(**kwargs):
        raise HTTPException(503, 'Road routing unavailable')
    monkeypatch.setattr('api.services.journey_service.compute_route_options', unavailable)
    result = client.post(f'/api/journeys/{jid}/confirm-safe', headers=headers,
                         json={'current_lat': 23.54, 'current_lon': 87.325, 'accuracy_m': 10})
    assert result.status_code == 200
    assert result.json()['journey']['state'] == 'ACTIVE'
    assert result.json()['recalculated_route'] is None
    assert result.json()['reroute_error']
    with SessionLocal() as db:
        assert db.query(SafetyIncident).filter_by(journey_id=jid).one().status == IncidentStatus.CONFIRMED_SAFE
        assert run_monitor_tick(db, now=datetime.now(timezone.utc)+timedelta(minutes=2))['escalated'] == 0


def test_stationary_check_requires_continuous_accurate_samples(test_env, monkeypatch):
    from api.settings import get_settings
    client, SessionLocal = test_env
    monkeypatch.setattr(get_settings(), 'unusual_stop_seconds', 30)
    headers, _ = _register_and_login(client, 'stop@example.com')
    jid = _create_and_start_journey(client, headers)['id']
    t0 = datetime.now(timezone.utc)-timedelta(seconds=40)
    with SessionLocal() as db:
        db.get(SafeJourney, jid).started_at = t0-timedelta(seconds=1)
        db.commit()
    # On route and away from destination: stopping, not route deviation.
    for i in range(3):
        result = _gps(client, headers, jid, t0+timedelta(seconds=i*15), lat=23.535, lon=87.295)
        assert result.status_code == 200
    assert result.json()['state'] == 'DEVIATION_CHECK'
    assert result.json()['unusual_stop_triggered'] is True
    assert result.json()['safety_check_reason'] == 'UNUSUAL_STOP'


def test_poor_accuracy_breaks_consecutive_deviations_and_trail_is_private(test_env):
    client, _ = test_env
    headers, _ = _register_and_login(client, 'sequence@example.com')
    other, _ = _register_and_login(client, 'sequence-other@example.com')
    jid = _create_and_start_journey(client, headers)['id']
    t0 = datetime.now(timezone.utc)-timedelta(seconds=40)
    for i, accuracy in enumerate([10, 10, 100, 10, 10]):
        result = _gps(client, headers, jid, t0+timedelta(seconds=i*5), accuracy=accuracy)
    assert result.json()['state'] == 'ACTIVE'
    assert result.json()['consecutive_deviation_count'] == 2
    assert client.get(f'/api/journeys/{jid}/locations', headers=other).status_code == 403
    trail = client.get(f'/api/journeys/{jid}/locations?limit=2', headers=headers)
    assert len(trail.json()['locations']) == 2
    assert client.post(f'/api/journeys/{jid}/report-danger', headers=headers, json={'latitude': 23.54}).status_code == 422

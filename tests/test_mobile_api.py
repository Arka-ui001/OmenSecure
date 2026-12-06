"""Native API contract tests. Network/provider fakes are confined to this module."""
import json
import re
from datetime import datetime, timedelta, timezone
from uuid import uuid4
import httpx
from sqlalchemy import select

from test_safe_journey import (test_env, _register_and_login, _create_and_start_journey,
                              _add_verified_contact, _gps, SuccessSmsProvider, SuccessCallProvider)
from api.models import User, PasswordReset, PushDevice, PushMessage, SafetyIncident, IncidentReport
from api.settings import get_settings
from api.services.push_service import run_push_tick
from api.services.live_share import create_live_share_url


def test_profile_and_private_history(test_env):
    client, factory = test_env
    headers, uid = _register_and_login(client, 'profile@example.com')
    other, _ = _register_and_login(client, 'profile-other@example.com')
    response = client.patch('/api/account/profile', headers=headers, json={'name':'New Name','phone':'+919876543210','notify_on_arrival':True})
    assert response.status_code == 200
    assert response.json()['notify_on_arrival'] is True
    journey = _create_and_start_journey(client, headers)
    assert client.get('/api/account/journeys', headers=headers).json()[0]['id'] == journey['id']
    assert client.get('/api/account/journeys', headers=other).json() == []
    assert client.get('/api/account/journeys').status_code == 401
    assert client.patch('/api/account/profile', headers=headers, json={'name':'  '}).status_code == 422


def test_hazard_owner_and_admin_authorization(test_env):
    client, factory = test_env
    headers, uid = _register_and_login(client, 'reporter@example.com')
    other, _ = _register_and_login(client, 'reporter-other@example.com')
    admin_headers, aid = _register_and_login(client, 'admin@example.com')
    body={'category':'Poor Lighting','lat':23.53,'lon':87.29,'description':'Broken light near the crossing'}
    assert client.post('/reports', json=body).status_code == 401
    result=client.post('/reports',headers=headers,json=body)
    assert result.status_code == 201
    rid=result.json()['id']
    assert client.get('/api/reports/mine',headers=other).json() == []
    assert client.get('/api/reports/mine',headers=headers).json()[0]['status'] == 'Pending'
    assert client.get('/api/area-alerts').json() == []
    assert client.get('/reports',headers=headers).status_code == 403
    assert client.patch(f'/reports/{rid}/status',headers=headers,json={'status':'Validated'}).status_code == 403
    assert client.get('/api/admin/incidents',headers=headers).status_code == 403
    with factory() as db:
        db.get(User,aid).role='admin';db.commit()
    assert client.patch(f'/reports/{rid}/status',headers=admin_headers,json={'status':'Validated'}).status_code == 200
    alert=client.get('/api/area-alerts').json()[0]
    assert alert['status']=='Validated' and 'user_id' not in alert
    assert client.get('/reports',headers=admin_headers).status_code == 200
    assert client.patch(f'/reports/{rid}/status',headers=admin_headers,json={'status':'Resolved'}).status_code == 200
    assert client.get('/api/area-alerts').json()==[]


def test_password_reset_single_use_revokes_sessions(test_env, monkeypatch):
    client, factory = test_env
    headers, uid = _register_and_login(client, 'reset@example.com')
    monkeypatch.setattr(get_settings(),'email_webhook_url','https://mail.example/send')
    delivered=[]
    class MailClient:
        def __init__(self,**kwargs):pass
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def post(self,url,**kwargs):
            delivered.append(kwargs['json']);return httpx.Response(202,request=httpx.Request('POST',url))
    monkeypatch.setattr('api.routers.mobile_router.httpx.Client',MailClient)
    response=client.post('/api/auth/forgot-password',json={'email':'reset@example.com'})
    assert response.status_code==202 and 'token' not in response.json()
    token=re.search(r'minutes\): ([A-Za-z0-9_-]+)',delivered[0]['text']).group(1)
    with factory() as db:
        assert db.scalar(select(PasswordReset)).token_hash != token
    result=client.post('/api/auth/reset-password',json={'token':token,'password':'NewStrongPassword123'})
    assert result.status_code==200
    assert client.get('/api/auth/me',headers=headers).status_code==401
    assert client.post('/api/auth/reset-password',json={'token':token,'password':'AnotherPassword123'}).status_code==400
    assert client.post('/api/auth/login',json={'email':'reset@example.com','password':'NewStrongPassword123'}).status_code==200
    unknown=client.post('/api/auth/forgot-password',json={'email':'unknown@example.com'})
    assert unknown.json()==response.json()


def test_recovery_unconfigured_and_utf8_passwords(test_env,monkeypatch):
    client,_=test_env
    monkeypatch.setattr(get_settings(),'email_webhook_url','')
    assert client.post('/api/auth/forgot-password',json={'email':'unknown@example.com'}).status_code==503
    assert client.post('/api/auth/register',json={'name':'User','email':'long@example.com','password':'é'*50}).status_code==422


def test_standalone_sos_idempotency_locations_and_revocation(test_env,monkeypatch):
    client,factory=test_env
    sms,call=SuccessSmsProvider(),SuccessCallProvider()
    monkeypatch.setattr('api.services.escalation_service.get_sms_provider',lambda:sms)
    monkeypatch.setattr('api.services.escalation_service.get_call_provider',lambda:call)
    monkeypatch.setattr(get_settings(),'public_base_url','https://omen.example')
    headers,uid=_register_and_login(client,'standalone@example.com')
    other,_=_register_and_login(client,'standalone-other@example.com')
    with factory() as db:_add_verified_contact(db,uid,'Mom','+919876543210')
    body={'latitude':23.53,'longitude':87.29,'accuracy_m':10,'recorded_at':datetime.now(timezone.utc).isoformat(),'request_id':str(uuid4()),'consent_confirmed':True}
    response=client.post('/api/emergencies',headers=headers,json=body)
    assert response.status_code==201,response.text
    incident=response.json();iid=incident['incident_id']
    assert incident['journey_id'] is None and len(incident['notifications'])==2
    assert len(sms.sent)==1 and len(call.calls)==1
    assert client.post('/api/emergencies',headers=headers,json=body).json()['incident_id']==iid
    assert len(sms.sent)==1 and len(call.calls)==1
    assert client.get(f'/api/emergencies/{iid}',headers=other).status_code==404
    with factory() as db:token=create_live_share_url(db.get(SafetyIncident,iid)).split('#')[1]
    shared={'Authorization':f'Bearer {token}'}
    assert client.get('/api/shares/location',headers=shared).json()['latitude']==23.53
    update={k:v for k,v in body.items() if k not in ['request_id','consent_confirmed']}
    update['latitude']=23.54;update['recorded_at']=(datetime.now(timezone.utc)+timedelta(seconds=1)).isoformat()
    assert client.post(f'/api/emergencies/{iid}/locations',headers=headers,json=update).status_code==200
    assert client.get('/api/shares/location',headers=shared).json()['latitude']==23.54
    assert client.post(f'/api/emergencies/{iid}/locations',headers=headers,json=update).status_code==409
    assert client.post(f'/api/emergencies/{iid}/resolve',headers=headers).status_code==200
    assert client.get('/api/shares/location',headers=shared).status_code==410


def test_sos_reuses_active_journey_and_reports_real_failure(test_env):
    client,_=test_env
    headers,_=_register_and_login(client,'sos-existing@example.com')
    jid=_create_and_start_journey(client,headers)['id']
    response=client.post('/api/emergencies',headers=headers,json={'latitude':23.53,'longitude':87.29,'accuracy_m':10,'recorded_at':datetime.now(timezone.utc).isoformat(),'request_id':str(uuid4()),'consent_confirmed':True})
    assert response.status_code==201,response.text
    assert response.json()['journey_id']==jid
    notifications=response.json()['notifications']
    assert any(n['status']=='FAILED' for n in notifications)  # no verified contacts
    assert any(n['status']=='DEVICE_ACTION_REQUIRED' for n in notifications)


def test_push_outbox_persists_checks_receipts_and_deduplicates(test_env,monkeypatch):
    client,factory=test_env
    headers,uid=_register_and_login(client,'push@example.com')
    device=client.post('/api/devices',headers=headers,json={'token':'ExponentPushToken[test-device]','platform':'android'})
    assert device.status_code==200
    jid=_create_and_start_journey(client,headers)['id']
    monkeypatch.setattr(get_settings(),'push_enabled',True)
    requests=[]
    def handler(request):
        requests.append(request)
        if str(request.url).endswith('getReceipts'):return httpx.Response(200,json={'data':{'ticket-1':{'status':'ok'}}})
        return httpx.Response(200,json={'data':{'status':'ok','id':'ticket-1'}})
    with factory() as db, httpx.Client(transport=httpx.MockTransport(handler)) as provider:
        assert db.scalar(select(PushMessage)).status=='PENDING'
        run_push_tick(db,provider)
        message=db.scalar(select(PushMessage));assert message.status=='ACCEPTED'
        run_push_tick(db,provider);assert len(requests)==1  # next-attempt scheduling
        message.next_attempt_at=datetime.now(timezone.utc)-timedelta(seconds=1);db.commit()
        run_push_tick(db,provider);assert message.status=='PROVIDER_CONFIRMED'
        run_push_tick(db,provider);assert len(requests)==2
    result=client.get('/api/devices/notifications/status',headers=headers)
    assert result.json()[0]['status']=='PROVIDER_CONFIRMED'
    assert 'token' not in result.text


def test_push_failure_retry_and_disabled_device(test_env,monkeypatch):
    client,factory=test_env
    headers,uid=_register_and_login(client,'push-fail@example.com')
    other,_=_register_and_login(client,'push-other@example.com')
    registration=client.post('/api/devices',headers=headers,json={'token':'ExpoPushToken[failure-device]','platform':'ios'}).json()
    assert client.delete('/api/devices/'+registration['id'],headers=other).status_code==404
    _create_and_start_journey(client,headers)
    monkeypatch.setattr(get_settings(),'push_enabled',True)
    def failed(request):return httpx.Response(503,json={'error':'unavailable'})
    with factory() as db,httpx.Client(transport=httpx.MockTransport(failed)) as provider:
        run_push_tick(db,provider);row=db.scalar(select(PushMessage));assert row.status=='RETRY'
        assert 'unavailable' in row.error_detail
        row.next_attempt_at=datetime.now(timezone.utc)-timedelta(seconds=1);db.commit()
        def gone(request):return httpx.Response(200,json={'data':{'status':'error','details':{'error':'DeviceNotRegistered'}}})
        with httpx.Client(transport=httpx.MockTransport(gone)) as gone_provider:run_push_tick(db,gone_provider)
        assert row.status=='FAILED'
        assert not db.get(PushDevice,registration['id']).enabled


def test_contact_crud_requires_real_otp(test_env,monkeypatch):
    client,_=test_env
    headers,_=_register_and_login(client,'contacts-native@example.com')
    sms=SuccessSmsProvider()
    monkeypatch.setattr('api.routers.contacts_router.get_sms_provider',lambda:sms)
    result=client.post('/api/contacts',headers=headers,json={'name':'Mom','phone':'+919876543210'})
    assert result.status_code==201
    cid=result.json()['contact']['id']
    assert not result.json()['contact']['verified']
    code=re.search(r'code: (\d{6})',sms.sent[0][1]).group(1)
    assert code not in result.text
    assert client.post(f'/api/contacts/{cid}/verify',headers=headers,json={'code':code}).json()['verified']
    updated=client.patch(f'/api/contacts/{cid}',headers=headers,json={'phone':'+919876543211'})
    assert updated.status_code==200 and not updated.json()['verified']
    assert client.patch(f'/api/contacts/{cid}',headers=headers,json={'phone':'letters-only'}).status_code==422
    assert client.delete(f'/api/contacts/{cid}',headers=headers).status_code==204


def test_cancelled_checkin_does_not_send_obsolete_push(test_env,monkeypatch):
    client,factory=test_env
    headers,_=_register_and_login(client,'obsolete-push@example.com')
    client.post('/api/devices',headers=headers,json={'token':'ExpoPushToken[obsolete-device]','platform':'android'})
    jid=_create_and_start_journey(client,headers)['id']
    start=datetime.now(timezone.utc)-timedelta(seconds=20)
    for i in range(3):_gps(client,headers,jid,start+timedelta(seconds=i*5))
    result=client.post(f'/api/journeys/{jid}/confirm-safe',headers=headers,json={'current_lat':23.54,'current_lon':87.325,'accuracy_m':10})
    assert result.status_code==200
    monkeypatch.setattr(get_settings(),'push_enabled',True)
    sent=[]
    def provider(request):
        sent.append(json.loads(request.content));return httpx.Response(200,json={'data':{'status':'ok','id':'ticket-test'}})
    with factory() as db,httpx.Client(transport=httpx.MockTransport(provider)) as gateway:
        run_push_tick(db,gateway)
        assert not any(p.get('data',{}).get('type')=='DEVIATION_CONFIRMED' for p in sent)
        assert any(r.status=='CANCELLED' for r in db.scalars(select(PushMessage)))


def test_push_token_can_transfer_only_after_explicit_unregister(test_env):
    client,factory=test_env
    first,_=_register_and_login(client,'switch-one@example.com')
    second,_=_register_and_login(client,'switch-two@example.com')
    body={'token':'ExpoPushToken[shared-install]','platform':'android'}
    registration=client.post('/api/devices',headers=first,json=body).json()
    _create_and_start_journey(client,first)
    assert client.post('/api/devices',headers=second,json=body).status_code==409
    assert client.delete('/api/devices/'+registration['id'],headers=first).status_code==204
    assert client.post('/api/devices',headers=second,json=body).status_code==200
    assert client.get('/api/devices/notifications/status',headers=second).json()==[]


def test_safety_acknowledgement_does_not_wait_for_new_gps(test_env):
    client,factory=test_env
    headers,_=_register_and_login(client,'ack-no-gps@example.com')
    jid=_create_and_start_journey(client,headers)['id']
    start=datetime.now(timezone.utc)-timedelta(seconds=20)
    for i in range(3):_gps(client,headers,jid,start+timedelta(seconds=i*5))
    result=client.post(f'/api/journeys/{jid}/confirm-safe',headers=headers,json={})
    assert result.status_code==200,result.text
    assert result.json()['journey']['state']=='ACTIVE'
    assert result.json()['journey']['safety_check_timeout_at'] is None
    assert result.json()['journey']['dest_lat']==23.548
    assert result.json()['recalculated_route'] is None


def test_disabled_trusted_contact_is_excluded_from_sos(test_env,monkeypatch):
    client,factory=test_env
    headers,uid=_register_and_login(client,'disabled-contact@example.com')
    with factory() as db:
        contact=_add_verified_contact(db,uid,'Mom','+919876543210')
        cid=contact.id
    assert client.patch(f'/api/contacts/{cid}',headers=headers,json={'notification_enabled':False}).json()['notification_enabled'] is False
    sms=SuccessSmsProvider()
    monkeypatch.setattr('api.services.escalation_service.get_sms_provider',lambda:sms)
    response=client.post('/api/emergencies',headers=headers,json={'latitude':23.53,'longitude':87.29,'accuracy_m':10,'recorded_at':datetime.now(timezone.utc).isoformat(),'request_id':str(uuid4()),'consent_confirmed':True})
    assert response.status_code==201
    assert sms.sent==[]
    assert any(n['status']=='FAILED' for n in response.json()['notifications'])


def test_report_status_push_targets_owner_and_ignores_unchanged_status(test_env):
    client, factory = test_env
    owner, uid = _register_and_login(client, 'report-push@example.com')
    other, _ = _register_and_login(client, 'report-push-other@example.com')
    admin, aid = _register_and_login(client, 'report-push-admin@example.com')
    owner_device = client.post('/api/devices', headers=owner, json={
        'token': 'ExpoPushToken[report-owner]', 'platform': 'ios'
    }).json()['id']
    client.post('/api/devices', headers=other, json={
        'token': 'ExpoPushToken[report-other]', 'platform': 'android'
    })
    rid = client.post('/reports', headers=owner, json={
        'category': 'Poor Lighting', 'lat': 23.53, 'lon': 87.29,
        'description': 'Street light is out'
    }).json()['id']
    with factory() as db:
        db.get(User, aid).role = 'admin'
        db.commit()
    # Authorization failures and no-op updates must not send notifications.
    assert client.patch(f'/reports/{rid}/status', headers=other,
                        json={'status': 'Validated'}).status_code == 403
    assert client.patch(f'/reports/{rid}/status', headers=admin,
                        json={'status': 'Pending'}).status_code == 200
    with factory() as db:
        assert list(db.scalars(select(PushMessage))) == []
    for _ in range(2):
        assert client.patch(f'/reports/{rid}/status', headers=admin,
                            json={'status': 'Validated'}).status_code == 200
    with factory() as db:
        messages = list(db.scalars(select(PushMessage)))
        assert len(messages) == 1
        assert messages[0].device_id == owner_device
        assert json.loads(messages[0].data_json) == {
            'report_id': rid, 'type': 'REPORT_STATUS_UPDATED'
        }
        assert '23.53' not in messages[0].body

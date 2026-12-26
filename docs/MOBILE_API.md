# Native API integration contract

The source of truth is the existing FastAPI OpenAPI document at `/openapi.json` (interactive `/docs`) and the generated snapshot `docs/openapi.json`. This is **not a Spring Boot contract**: no Java service exists in this checkout. Pointing the app at an unrelated Spring service is not supported without adapting/verifying its actual contract.

All private endpoints require `Authorization: Bearer <JWT>`. Native credentials are loaded from SecureStore; never pass account JWTs in push payloads, map URLs, or live-share links. Invalid/expired/revoked sessions return 401. Admin operations additionally check the user's persisted role, not a client-provided role. Body/coordinate validation errors return 422; session conflicts return 409. Service configuration failures are not successful operations.

| Feature | Existing or extended endpoint | Access / notes |
|---|---|---|
| Register, login, identity | `POST /api/auth/register`, `/login`; `GET /api/auth/me` | Register/login public, identity authenticated. JWT response includes actual user. |
| Profile/settings | `PATCH /api/account/profile` | Owner; name, phone, arrival preference. |
| Account data export | `GET /api/account/export` | Owner; exports profile, contacts (no OTP hashes), journeys, locations, incidents, reports, and device metadata (no push tokens). |
| Account deletion | `POST /api/account/delete` | Owner + current password + `"DELETE"` confirmation; blocked (`409`) while a journey or `ESCALATING` SOS is active. Anonymizes `Validated` alerts and deletes personal records. |
| Password recovery | `POST /api/auth/forgot-password`, `/reset-password` | Public; configured server email gateway, generic request response, one-use reset code. Resets revoke previous sessions/devices. |
| Contacts | `GET/POST /api/contacts`; `PATCH/DELETE /api/contacts/{id}` | Owner only. International `+` format; phone changes require re-verification. `notification_enabled` selects trusted recipients. |
| Verify contact | `POST /api/contacts/{id}/request-verification`, `/verify` | Real provider OTP. Unverified or disabled recipients are excluded from emergency/arrival messages. |
| Destination search | `GET /api/geocode?q=…` | Nominatim; actual results, external network required. |
| Route alternatives | `POST /safe-routes` | Actual scored OSM graph; no invented fallback. 503 missing data; 422 unsupported coverage/disconnected route. |
| Service readiness | `GET /api/journey-readiness` | Configuration presence only, not a provider health/delivery guarantee. |
| Journey creation/start | `POST /api/journeys`; `POST /api/journeys/{id}/start` | Owner, consent and actual GPS required. Route is recomputed server-side from submitted coordinates. |
| Active journey | `GET /api/journeys/current` | `{active, journey}` including versioned route, server safety deadline and reason. |
| GPS ingestion | `POST /api/journeys/{id}/locations` | Body below. Age/order/accuracy validated by existing journey service. |
| Current point / trail | `GET /api/journeys/{id}/location/latest`; `GET /api/journeys/{id}/locations?limit=500` | Owner only; bounded trail, no arbitrary cross-user tracking. |
| Safety acknowledgement | `POST /api/journeys/{id}/confirm-safe` | Empty body acknowledges immediately without waiting for GPS. Optional paired `current_lat/current_lon` also attempts routing. No fabricated position is required to cancel a check-in. |
| Fresh reroute | `POST /api/journeys/{id}/recalculate` | `{current_lat, current_lon}` to the unchanged original destination. Native client obtains actual GPS after acknowledgement. |
| Danger/escalation | `POST /api/journeys/{id}/report-danger`; `GET /api/journeys/{id}/escalation` | Existing escalation service, persisted notification states, SMS/voice provider failures visible. |
| Complete/cancel | `POST /api/journeys/{id}/complete`, `/cancel` | End session, resolve/cancel incident and revoke sharing. Closing the app does neither. |
| Live UI events | `GET /api/journeys/{id}/events` | Web SSE remains. Native uses push + authoritative polling; no browser EventSource dependency. |
| History / incidents | `GET /api/account/journeys?limit=20&offset=0`; `GET /api/account/incidents` | Owner only, real persisted rows. |
| Standalone SOS | `POST /api/emergencies` | GPS body + `request_id` UUID + explicit `consent_confirmed`. Reuses active journey escalation if present; otherwise creates an incident, not a fake route. |
| Standalone status / updates / resolve | `GET /api/emergencies/{id}`; `POST /locations`, `/resolve` | Owner only. Linked journey incidents must be ended through journey lifecycle. |
| Push registration | `POST /api/devices`; `DELETE /api/devices/{id}` | Authenticated Expo token/platform; explicit unregister disables it. Old messages cannot transfer to a new account on a shared phone. |
| Push statuses | `GET /api/devices/notifications/status` | Own devices only. PENDING/RETRY/ACCEPTED/PROVIDER_CONFIRMED/FAILED/etc. No token exposure. |
| Hazard submission | `POST /reports` | Authenticated, actual GPS or chosen map coordinates. No image-upload support exists. |
| Own hazard status | `GET /api/reports/mine` | Owner only; real raw backend status. `Validated` is the existing verified state, not renamed to a fake status. |
| Area alerts | `GET /api/area-alerts` | Public, only Validated reports; no submitter ID. |
| Safety facilities / layer | `GET /pois`, `/safety-map` | Existing facilities/scored data; empty scored layer when unavailable. |
| Resources | `GET /api/resources` | Website's actual 112/102/1091 labels and legal/resource information. No invented partnerships or external resource CMS. |
| Admin report operations | `GET /reports`; `PATCH /reports/{id}/status` | Server-enforced admin role. Existing web dashboard retained. Review changes enqueue an owner push if registered. |
| Admin emergency overview | `GET /api/admin/incidents` | Operational IDs/status/type/timestamp only; no full location history. |
| Delivery callbacks | `POST /api/webhooks/twilio/status`; `POST /api/webhooks/delivery-status` | Signed/authenticated provider callbacks (`X-Twilio-Signature` HMAC-SHA1 or Bearer/HMAC-SHA256 `DELIVERY_WEBHOOK_SECRET`) updating `DELIVERED`/`FAILED`/`UNKNOWN`. |
| Contact live viewer | `/track#<incident-capability>`; `GET /api/shares/location` | Separate expiring audience-scoped capability, not account authentication. Revoked on incident/journey end; timestamps/staleness shown. |

## Location body

```json
{
  "latitude": 23.53,
  "longitude": 87.29,
  "accuracy_m": 12,
  "recorded_at": "2026-12-06T12:00:00Z",
  "speed_mps": 1.3,
  "heading_deg": 90
}
```

The example above illustrates the schema **only**. Production `tracking.ts` exclusively obtains these values from native `LocationObject` readings. Journey ID is in the authenticated path. No retry replaces `recorded_at` with upload time.

## Push design

Journey transitions and report status changes enqueue database rows in the same transaction as their domain event. A **separate push loop** dispatches through Expo HTTP v2 with exponential scheduling and checks receipt tickets. Provider delays do not run on the async event loop or in the safety monitor's push loop. Messages have a short TTL; obsolete pending check-in pushes are cancelled after safety confirmation/cancellation. Gateway ticket acceptance is not device acknowledgement. A crash between provider send and DB commit can still duplicate an external send; exactly-once delivery is not claimed.

Lock-screen payloads omit coordinates and contact phone numbers. Notification taps open a native check-in, journey, emergency status or report screen; each screen reconciles actual authenticated backend state. Contacts receive SMS/voice, not unsolicited app push: there is no verified contact-to-app-account subscription model in the existing backend.

## Operational limits & abuse-control policy

- **Transactional outbox & idempotency**: `execute_escalation` writes `PENDING` `EmergencyNotification` rows in the same DB transaction as `SafetyIncident.escalated_at`. `delivery_loop` claims due rows with `FOR UPDATE SKIP LOCKED` and retries transient failures with bounded exponential backoff, sending `Idempotency-Key` (webhook) and `StatusCallback` (Twilio) when `PUBLIC_BASE_URL` is configured. A crash between external provider acceptance and DB commit can still duplicate an external send; exactly-once delivery is not claimed.
- **Rate limits & OTP protection**: Durable DB-backed rate limits (`rate_limit_buckets`) protect `/api/auth/register`, `/api/auth/login`, `/api/auth/forgot-password`, `/api/auth/reset-password`, `/api/devices`, and contact OTP endpoints. Contact OTP issuance enforces a 60-second resend cooldown, and 5 failed verification attempts lock OTP verification for 15 minutes and invalidate the active code.
- **Emergency safety policy**: Ordinary throttling never suppresses an already-authorized `report-danger`, `confirm-safe`, idempotent `POST /api/emergencies` replay, or active journey escalation. Rate limiting on `POST /api/emergencies` applies only to creating >10 distinct new standalone SOS incidents within 5 minutes, and directs the user to dial `112` immediately.
- **Still unimplemented / external**: Role provisioning is operator-only. Hazard attachments, turn-by-turn voice navigation, arbitrary destination changes mid-journey, contact app subscriptions, and refresh tokens are not implemented.

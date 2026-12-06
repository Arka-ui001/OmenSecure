# OMEN SECURE

FastAPI + React website and a genuine React Native mobile client for safety-aware walking routes, GPS journey monitoring, and contact escalation. Environmental risk scores are comparative estimates, **not guarantees of personal safety**.

## Source ZIP download

A source snapshot is included at [`deliverables/OMEN-SECURE-source.zip`](deliverables/OMEN-SECURE-source.zip) on branch `arena/0ac65d0c-omensecure`. Open that file on GitHub and choose **Download raw file**. This is source code, **not an APK**; extract it and read `START-HERE.md` for Android build instructions.

## Native mobile conversion

The native client is in [`mobile/`](mobile/README.md), with Expo development/release configuration for Android and iOS, SecureStore authentication, native background location, backend push, SOS, contacts, reports, history and preserved OMEN SECURE branding. **No Spring Boot/Java service exists in this checkout**; the app reuses this FastAPI backend and PostgreSQL-compatible schema. See [architecture](docs/MOBILE_ARCHITECTURE.md), [API contract](docs/MOBILE_API.md), and [actual QA results/release gates](docs/MOBILE_QA.md). Native code has not been physically device-tested or signed in this sandbox; production readiness is not claimed.

## Safe Journey flow

1. Sign in, add emergency contacts, and verify their phones via SMS.
2. Click **Start Safe Journey**, choose a destination, and allow browser GPS access. Manual coordinates can preview routes but cannot start live monitoring.
3. Compare shortest-distance and lower-predicted-risk walking routes. Starting obtains a fresh GPS fix and saves a versioned route on the server.
4. Keep the map open. Green is the planned road route; blue dashes show accepted GPS readings. GPS ingestion validates coordinates, age, timestamp order, and accuracy. Route checks use the full road geometry (including bends), not straight lines between road junctions.
5. A sustained deviation (default: three accurate readings more than 80m beyond the accuracy margin) or an unusual stop (default: 5 minutes within 35m, away from the destination, with continuous accurate readings) starts an **Are you safe?** check-in.
   - **I'm Safe**: closes the incident and reroutes from current coordinates to the original destination. A routing outage does not discard the safety response; the UI reports that rerouting failed.
   - **No response for 60 seconds**: the backend scheduler sends verified contacts a last-known map pin plus a private, expiring live-location link when configured. This deadline still runs if the page closes. It also runs the configured calling workflow (trusted-contact cloud voice or device-action-required), **never silently calling public emergency services from a SIM**.
   - **I Need Help**: starts contact escalation immediately and opens `tel:112` on the device. The device/browser may require confirmation. An optional cloud voice provider calls a trusted contact, **not public emergency short codes**.
6. Confirm arrival or cancel to stop tracking and revoke shared links. Links also expire after 12 hours by default. Sharing returns only current/last-known coordinates, accuracy, timestamp, and state—not the account token, contacts, or full journey history.

GPS loss alone is not proof of danger. The server marks the connection lost; an already-open check-in still expires and escalates. Live links clearly flag stale locations. A web browser **cannot guarantee background/locked-screen tracking or make a silent SIM call**. Use HTTPS (localhost is permitted for local development), keep the page open, and enable location and connectivity. For guaranteed background collection, a native mobile client is required.

## Local setup

Python 3.11+ and a Node version supported by Vite 8 are required.

```sh
python -m venv .venv
source .venv/bin/activate       # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env
# Set OMEN_JWT_SECRET to the output of:
python -c "import secrets; print(secrets.token_urlsafe(48))"
alembic upgrade head
npm ci --prefix frontend
npm run build --prefix frontend
uvicorn api.main:app --host 0.0.0.0 --port 8000
```

Open `/`, `/map`, or `/docs`. SQLite works for local development. **Use PostgreSQL in production**: journey mutations and scheduler sweeps use row locks to serialize check-in responses, GPS updates, and escalation. Keep the JWT secret stable across restarts/workers; the ephemeral fallback invalidates existing sessions and live links on restart. Never deploy the example JWT secret.

For frontend development, run the API on port 8000 and `npm run dev --prefix frontend`. Vite proxies API and tracking-viewer requests to the backend; browser code uses same-origin URLs, including in hosted previews.

### Real road and safety data (required for journey routing)

On a machine with OpenStreetMap/Nominatim/Overpass access:

```sh
python -m ml.fetch_osm      # Walking network, road geometry, lighting tags, safety POIs
python -m ml.risk_engine    # Scored GraphML and safety-map GeoJSON
```

The active city is configured in `config.py` (default Durgapur; Kolkata is also defined). Artifacts go in ignored `data/processed/`; copy them to the same path on your server, then restart it. Locations outside supported road coverage are rejected instead of snapping to another city. The API returns **503 when the scored graph is absent**, never invented road geometry or fabricated route scores. The safety layer is empty until real scored data exists.

Optional: put the NCRB CSV inputs in `data/raw/` and run `python -m ml.preprocess_ncrb` before scoring. Without those inputs, the risk engine explicitly uses a default regional prior; scores primarily reflect environmental proxies such as isolation, proximity to help, POI density, and lighting. These are not validated street-level crime probabilities.

### Automatic SMS and live sharing

Configure `.env`:

- `SMS_PROVIDER=twilio` with `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`; **or**
- `SMS_PROVIDER=webhook` with `SMS_WEBHOOK_URL` and optionally `SMS_WEBHOOK_TOKEN`. The gateway receives JSON `{ "to": "+91…", "message": "…" }`; a 2xx response means accepted, not proven delivered.
- `PUBLIC_BASE_URL=https://your-public-host` so contacts can open `/track`. In a hosted preview use the API-facing public origin (or Vite origin with its tracking/API proxy), not localhost.
- `CALL_PROVIDER=device_assisted` (default). Optional `twilio_voice` also requires `TWILIO_VOICE_TWIML_URL` and Twilio credentials for trusted-contact calls.

Provider credentials belong in `.env`, not source control. Native push additionally uses `PUSH_ENABLED`, an EAS project with FCM/APNs credentials, and optionally `EXPO_ACCESS_TOKEN`; password recovery uses an authenticated `EMAIL_WEBHOOK_URL` gateway. See the mobile README for these integrations. Twilio trial accounts may restrict recipients. Contacts must receive and enter real verification codes; the app does not expose or bypass OTPs. Without a configured SMS service, notification records honestly say `NOT_CONFIGURED`, not “sent”. `ACCEPTED` means the gateway accepted the request, not confirmed delivery.

`GET /api/journey-readiness` reports routing/SMS/live-link configuration without exposing secrets; journey setup displays warnings. Configuration presence does not prove provider health. Verify end-to-end delivery on a test contact before relying on the system.

### Monitoring and deployment notes

- Server monitoring must remain running to enforce check-in deadlines; timestamps/incidents survive restarts in the database.
- Database records deduplicate notifications during normal retries. A process crash between an external provider accepting a send and the database commit can still duplicate a message; this is **not** an exactly-once delivery guarantee. Production hardening should use a transactional outbox and provider idempotency support.
- SSE is in-process; the browser also polls persisted state every 10 seconds to recover missed events/reconnects. Use a shared broker for immediate events across multiple workers. The scheduler performs blocking DB/provider work off the async server event loop.
- Live links are bearer capabilities: anyone receiving a link can view its location until expiry/revocation. They use separate audience-scoped credentials, the URL fragment keeps tokens out of access logs/referrers, and the viewer/API use `no-store`. Map tiles/links use external map providers; loading the map discloses the displayed coordinates to that provider.
- GPS history is automatically purged after `LOCATION_RETENTION_DAYS` (default 30). `/api/journeys/{id}/locations` is owner-only and bounded for map restoration.
- Thresholds and provider settings are listed in `.env.example`. Rebuild/restart after configuration changes. For an existing database, back it up and run `alembic upgrade head`: `0002_native_mobile` adds native account/push/report-ownership and standalone-incident support; `0003_contact_preferences` adds recipient preferences. Downgrades remove new data and must not be run casually against production.
- This is not a replacement for emergency services. Device permissions, missing road data, lost connectivity, provider failures, and battery-saving policies can prevent assistance.

## Tests

```sh
python -m pytest -q
npm run build --prefix frontend
npm run lint --prefix frontend
```

Tests cover journey lifecycle, real curved road geometry and parallel-edge selection, route coverage failures, GPS validation, sustained-stop checks, safe-response rerouting/outages, server-side timeouts, latest-location alerts, SMS/call deduplication, live-link updates/expiry/revocation, and cross-user access. Providers are stubbed; tests do not place calls or send real SMS. Real-device GPS, browser call handoff, and delivery require deployment testing.

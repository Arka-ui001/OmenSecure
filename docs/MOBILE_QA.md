# Mobile conversion QA and release status

Date: 2026-12-06. **This is an implementation/test report, not a production-readiness certificate.**

## Checks actually run in this workspace

| Check | Result | What it does / does not prove |
|---|---|---|
| Python backend suite | **32 passed, 1 skipped** | Real FastAPI/SQLite API integration, ownership/RBAC, contact OTP CRUD/preferences, account reset/session revocation, history, lifecycle/GPS validation, rerouting and outage acknowledgement, timed escalation, standalone SOS, live links, push outbox failures/receipts/obsolete alerts/account switching. Providers/network are stubbed only in tests. |
| Actual Alembic SQLite upgrade/downgrade/re-upgrade | **Passed** | Includes the additive native migrations, not only `metadata.create_all`. Downgrade deletes new data; this is not a production rollback recommendation. |
| PostgreSQL migration execution | **Not run locally (1 skipped test)** | No PostgreSQL service in the sandbox. CI workflow provides an isolated PostgreSQL 16 database through `TEST_POSTGRES_URL`; that workflow has been added but not executed here. Row-lock concurrency/load testing remains required. |
| TypeScript `tsc --noEmit` | **Passed** | Native sources typecheck against the installed Expo 58 / RN 0.88 packages. Not a device run. |
| Native client policy/geometry tests | **5 passed** | Bounded/sorted/deduplicated GPS retries, stale/future/invalid reading rejection, real timestamps, zero-degree coordinates, terminal-state handling, approximate remaining-route distance. These are not mocked claims of real GPS/OS delivery. |
| Expo Android+iOS prebuild | **Passed** | Native projects generated from app config. Android location/background/foreground-service/notification permissions and iOS location usage strings/background modes inspected. Library manifests still require actual native build merging. |
| Android Hermes/Metro export | **Passed** | Real native Android JS bundle and brand/font assets exported. **Not an APK/AAB or Gradle build.** |
| iOS Hermes/Metro export | **Passed** | Real native iOS JS bundle and brand/font assets exported. **Not an IPA or Xcode build.** |
| Existing React website build | **Passed** | Preserved web/admin source compiles. Bundle-size advisory remains. |
| Existing web lint | **0 errors, existing hook warnings** | Does not substitute for UI/device regression testing. |
| npm dependency audit (native client) | **0 critical/high; 3 moderate** | Remaining transitive findings: `minimatch`, `@expo/fingerprint`, `expo`. Review/remediate before a production release according to your policy. No forced cross-major dependency override is retained. |

The three moderate audit entries trace to the fingerprint build tooling’s `minimatch` chain (including GHSA-g3hv-75wg-m249). The audit’s suggested automatic resolution downgrades Expo to SDK 52, which is not an acceptable compatible patch; no blind `npm audit fix --force` was used. This is a documented unresolved finding, not an assertion that it has no risk.

The initially attempted older Expo dependency set was upgraded to the current installed compatible SDK 58 set after dependency/compatibility checks. All final claims above refer to the checked-in package/lockfile, not an earlier SDK attempt.

No production source uses fake GPS, hardcoded provider success, generated journey history, or sample report seeding. Synthetic road graphs and provider fakes exist only in automated tests. The old admin sample-report injection action was removed; anomaly checks now use actual report dates/counts.

## Implemented and wired, but physical/provider acceptance remains open

- Six native tabs and stack screens; original hero, artwork, shield/icon style, Inter/Playfair fonts, editorial colors/cards/footer adapted to mobile.
- Register/login/profile/settings/recovery, SecureStore JWTs, expiration handling, real contact add/edit/remove/verify/recipient preferences.
- Real device GPS capture, native map pins and road polylines, destination geocoding, route alternatives, explicit journey/monitoring/escalation consent.
- Module-scope native background location task, Android location foreground service configuration and iOS background mode, bounded secure GPS buffer, timestamp-preserving retries, current backend journey/trail restoration, explicit resume, remote-end reconciliation and permission/task/last-acknowledgement status.
- Immediate safe acknowledgement before new GPS acquisition; new route to unchanged destination; native safety screen with server deadline display (the UI clock never escalates).
- Backend timeout/manual escalation, standalone SOS incident (no fake journey), verified enabled-recipient SMS/cloud contact calling, private expiring location viewer, explicit device dialer and real dispatch-status display.
- Database push outbox, separate dispatch loop, retry scheduling/receipts, disabled-token handling, stale-check-in suppression, deep links, registration/revocation/account switching.
- Hazard map/GPS submissions and real owner/status history, validated area alerts, existing resources/helplines, user journey/incident dashboard, separate web admin with backend RBAC and minimal emergency operational status.

## Required physical Android and iOS acceptance matrix — NOT RUN HERE

Use dedicated test accounts and **consenting test contacts**, never public emergency numbers, for notification/calling tests. Test dialer presentation separately without connecting a test call to an emergency operator.

1. Install a signed development build. Verify the preserved brand/hero/font layout on small/large phones, tablets, rotation, large accessibility text and screen readers; check SOS reachability and touch targets.
2. Register/login/update profile; recover a password through the actual email gateway; confirm old sessions are rejected and no reset code/token appears in logs.
3. Add/edit/remove contacts; receive real OTPs; verify; disable one recipient; confirm unverified/disabled phones receive **no** emergency/arrival notifications.
4. Grant foreground precise GPS; deny once and verify clear recovery; search an actual in-coverage destination; pin a destination; compare real graph routes/distances/time; observe a truthful error when road data/geocoding/maps are unavailable.
5. Explicitly authorize/start a journey. Verify Android persistent service notification and iOS background-location indicator. Check database readings match actual device coordinates/accuracy/capture timestamps.
6. Switch apps and lock the screen for at least 20–30 minutes, both while walking and stationary. Check actual upload intervals, battery/thermal impact, iOS scheduling, OEM battery saver and Android Doze behavior. Never infer success from a registered task alone.
7. In a controlled safe setting, deviate from the route. Verify the backend detects multiple accurate off-route samples, push arrives while locked, the native check-in opens directly, and the displayed deadline matches the backend.
8. Tap **I'm Safe** close to expiry. Verify server acknowledgement cancels the pending incident before GPS reacquisition, original destination remains unchanged, and fresh GPS rerouting succeeds or reports a real outage. Ensure obsolete queued pushes do not re-prompt after confirmation.
9. With test contacts, trigger SOS. Verify actual SMS and supported trusted-contact cloud voice statuses, timestamp/map/live link, location updates and explicit native dialer failure/success-of-handoff (not call-connection claims).
10. Do not respond to a check-in; background/close/disconnect the client. Confirm the **server** escalates exactly according to its configured deadline, handles idempotent retries and flags stale last-known GPS. Measure provider delays under multiple simultaneous incidents.
11. Disable GPS/revoke background permission/remove data connectivity. Verify clear interruption/staleness, bounded retry storage, no invented fresh readings and correct resume. Re-enable services and check timestamp order/duplicate handling.
12. Restart/relaunch during active monitoring; verify the same backend session/trail is restored. Force-stop and relaunch separately; confirm no promised execution after force-stop and that explicit resume works.
13. Complete/cancel the journey on this device and from the web client; verify native tracking eventually stops, the server does not accept ended-session readings and live links return 410.
14. Create standalone SOS without a journey; enable supported emergency tracking; reopen and resolve it. Confirm no fake journey/route is created and the private link is revoked.
15. Submit a hazard at real GPS and at a chosen map pin. Review it through an authenticated admin account. Verify owner status push/history and public alerts only when actually Validated; test Rejected/Resolved transitions.
16. Verify app restart/notification deep links with expired authentication, a different signed-in account and stale notification payloads. Confirm another user's journey/contact/incident/report history cannot be accessed.
17. Exercise SMS/voice/email/push provider rejection, timeouts, revoked push tokens, absent FCM/APNs credentials and native dialer unavailability. No action may be labelled delivered/connected solely because a button was pressed.

## External services / credentials still required

- Reachable HTTPS API deployment, backed-up PostgreSQL database, stable JWT secret, a continuously running safety scheduler and push worker.
- Real scored OSM walking graph and geocoding egress; correct active-city configuration. No road data was downloaded in this network-restricted sandbox.
- Restricted Android Maps key/billing; optional iOS Google Maps setup (Apple Maps is default).
- Expo/EAS project, FCM v1 Android configuration, APNs/iOS signing and permission; optional Expo server access token.
- Actual SMS gateway/Twilio sender and approved test recipients; optional Twilio Voice number and TwiML; email recovery gateway.
- Android SDK/JDK/Gradle/device, macOS/Xcode/CocoaPods/Apple Developer signing and physical iOS device. Neither toolchain nor device was available here.

## Additional production release hardening (not falsely claimed complete)

- Run the physical matrix above and full PostgreSQL/row-lock/concurrency/load tests. Add native UI/OS integration tests and continuous device coverage; pure TypeScript tests cannot verify permissions or background execution.
- Deploy per-account/IP rate limits for auth, OTP/resends, reset email, SOS and device registration; abuse controls and operational alerting. The current OTP flow has expiry but no durable failed-attempt counter. Do not expose it at production scale without these controls.
- Existing SMS/voice provider requests are synchronous; slow providers can delay safety sweeps. Move these to a transactional delivery outbox with provider idempotency where available, signed delivery/call-status callbacks, retries and monitoring. Current database deduplication does not guarantee exactly-once external effects after a crash.
- Complete app-store privacy disclosures, background-location justification/review, permissions notices and data-retention/deletion/export policy. An in-app account-deletion/export workflow and refresh-token service are **not** implemented; account deletion is a store-release gate, not a placeholder button.
- Review remaining dependency audit findings and all signing/API restrictions; configure backups, key rotation, tracing without GPS/token logging, gateway availability/SLAs and incident response.
- The standalone incident stores its last GPS coordinate separately from journey history; define/enforce an appropriate incident retention policy. Current automatic GPS retention covers journey-location rows, not every audit/report/incident record.
- No claim is made of guaranteed background execution, emergency-service dispatch, legal compliance certification, or that a calculated route is safe.

# OMEN SECURE native mobile client

A genuine React Native client in the existing repository, using its actual FastAPI APIs and PostgreSQL-compatible domain model. This checkout contains **no Spring Boot backend**. The website/admin portal remain in `frontend/` and are not embedded in a WebView.

**Status:** implemented and API-contract tested; Android/iOS JS bundles and native prebuild configuration checked. **Not yet physically device-tested, signed, store-approved, or production-certified.** See [QA and release gates](../docs/MOBILE_QA.md).

## Stack and structure

- Expo SDK 58 development/release build, React Native 0.88, TypeScript, React Navigation stack + six bottom tabs.
- `App.tsx`: Inter / Playfair Display fonts, original editorial palette, native navigation, always-accessible SOS, push deep links.
- `src/screens`: Home, Routes, Journey/check-in, SOS, Contacts, Report, Resources/legal, Profile/recovery, History, Tools.
- `src/services/tracking.ts`: module-level TaskManager registration, actual native Location readings, secure tracking context, bounded timestamp-preserving retry queue, server-recommended upload cadence, stop/reconcile handling.
- `src/services/notifications.ts`: Android high-importance channel, native permission, Expo/EAS device token registration, revocation. Push is backend driven, never the source of an escalation timer.
- `src/services/storage.ts`: Keychain/Keystore SecureStore (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` for locked-screen access after first unlock). No tokens in AsyncStorage or logs.
- `assets`: existing website hero artwork and a rasterized version of the repository shield. `scripts/icon.cjs` regenerates the icon from the existing SVG. Fonts are bundled from the matching licensed Google Fonts npm packages, not downloaded at runtime.
- `app.config.ts`: **source of truth** for Android/iOS native configuration. Expo Continuous Native Generation creates `android/` and `ios/` reproducibly; generated native trees are intentionally ignored rather than hand-maintained duplicates.

## Backend setup

Follow the root README for Python, `.env`, real scored OSM graph generation, and PostgreSQL. Back up an existing database before migrations:

```sh
source .venv/bin/activate
alembic upgrade head
uvicorn api.main:app --host 0.0.0.0 --port 8000
```

New migrations add report ownership, standalone incident support, reset credentials, device registrations, a push outbox, and contact notification preferences. Existing reports without an owner remain reviewable by administrators but cannot be retroactively assigned to an arbitrary user.

Set a stable, high-entropy `OMEN_JWT_SECRET`. A reset revokes existing JWT sessions. The default JWT lifetime is 12 hours; there is no refresh-token service. On expiration the native task stops uploads and the app asks the user to sign in and resume. The server does **not** mark the journey completed.

## Mobile setup

Use Node **22.13+** (or a version supported by the installed Expo/RN engines) and npm. Keep `package-lock.json`; do not use forced dependency upgrades across SDKs.

```sh
cd mobile
npm ci
cp .env.example .env
# Set EXPO_PUBLIC_API_URL to a real HTTPS backend origin reachable by the PHONE.
# Set EXPO_PUBLIC_EAS_PROJECT_ID to your actual EAS project ID.
npm run typecheck
npm test
npm run prebuild
```

Expo CLI reads `mobile/.env`. `EXPO_PUBLIC_*` values are compiled into the app; changing them requires reloading/rebuilding the bundle. **Never place Twilio, email gateway, Expo access tokens, signing credentials, or database passwords in those variables.**

A physical phone's `localhost` is the phone, not the development machine. Use the deployed HTTPS API or a reachable HTTPS development origin. Cleartext HTTP is permitted by the JS client only in development; native network policies may also block it. Release mode requires HTTPS. A hosted API preview origin works for the API; it does not turn a native app into a browser preview.

### Android development build

Install Android Studio, the SDK/build tools requested by generated Gradle, a supported JDK, and platform tools. Configure a physical Android device with USB debugging, or use an emulator for non-delivery UI tests.

1. Choose an application ID you control in `.env`.
2. Enable Maps SDK for Android and configure billing/API restrictions. Set `GOOGLE_MAPS_ANDROID_API_KEY`; restrict it by package name and signing certificate SHA-1. Map keys are not secret once shipped in an APK—platform restrictions are mandatory.
3. For remote push, register the app in Firebase, configure FCM v1 credentials in EAS, put your real `google-services.json` outside Git, and set `GOOGLE_SERVICES_JSON` to its local path.
4. Build and install:

```sh
npm run android -- --device
npm start
```

Android background location uses an Expo native **location foreground service**, with a persistent notification. The app asks for foreground access first and background access at explicit journey start. On Android versions that send the user to settings, select **Allow all the time**, enable precise location, and return to the app. Notifications require their own OS permission.

### iOS development build

Use macOS with Xcode, the SDK/CocoaPods required by the generated project, and an Apple Developer team for physical-device signing and push entitlements.

1. Set a bundle ID you control. Apple Maps is the default map provider; an iOS Google Maps key is optional.
2. Associate the correct app ID/APNs credentials with the EAS project. Enable Push Notifications and background location modes for your signing configuration.
3. Build/install on an actual device:

```sh
npm run ios -- --device
npm start
```

The config includes location/background permission text, `location` and `remote-notification` background modes, and Expo location/notification native plugins. Choose **Always** location when prompted through iOS settings/upgrades. The blue background-location indicator is intentional. The OS controls delivery cadence; Android time intervals are not guarantees on iOS.

**Expo Go is not a valid background-location/push acceptance environment.** Use the development build produced above or a signed release build.

### EAS builds

Create/link an EAS project you own, set `EXPO_PUBLIC_EAS_PROJECT_ID`, configure signing credentials using the EAS CLI, and provide environment variables/files through EAS environments. Do not paste secrets into chat or commit them.

```sh
npx eas-cli build --profile development --platform android
npx eas-cli build --profile development --platform ios
# After all device/provider release gates pass:
npx eas-cli build --profile production --platform android
npx eas-cli build --profile production --platform ios
```

`eas.json` supplies development, internal preview, and production profiles. Android production builds normally produce an AAB; iOS builds need an Apple account, distribution signing, and provisioning. No signed binary is supplied by this sandbox.

## Real provider configuration

Server `.env`:

- SMS: `SMS_PROVIDER=twilio` + account SID/auth token/from number, or `SMS_PROVIDER=webhook` + authenticated `SMS_WEBHOOK_URL`. Contacts must enter actual verification codes. Enable/disable each verified contact in the native contact screen.
- Calling: `CALL_PROVIDER=device_assisted` records `DEVICE_ACTION_REQUIRED`; native explicit dialer buttons open 112/102. Optional `twilio_voice` calls an enabled verified trusted contact using `TWILIO_VOICE_TWIML_URL`. Both explicit danger and missed-deadline escalation run this configured workflow. No backend silently calls public emergency short codes from a user's SIM.
- Live links: `PUBLIC_BASE_URL` must be the browser-reachable HTTPS API origin; links expire and are revoked when the incident/journey ends.
- Push: `PUSH_ENABLED=true`; optionally `EXPO_ACCESS_TOKEN` if push security is enabled on your Expo project. Configure EAS FCM v1/APNs credentials. Native Profile registers the device after OS permission. Devices are not registered by unauthenticated users.
- Password recovery: `EMAIL_WEBHOOK_URL` and optionally `EMAIL_WEBHOOK_TOKEN`. The gateway accepts `POST {to, subject, text}` and must deliver that email. The reset code is one-use, SHA-256 hashed at rest, valid for 15 minutes, and never returned in an API response. Generic recovery responses do not prove delivery.

`ACCEPTED` means a provider accepted a request. Push `PROVIDER_CONFIRMED` means an Expo gateway receipt, not that the user read it. A dialer opening does not confirm a connected call. The screens show actual persisted status/error values rather than simulated success.

## Background and restart semantics

- No GPS monitoring begins merely by opening a screen. The user explicitly authorizes monitoring/escalation and starts a journey; creating a route preview does not start a task.
- Native tasks are registered at module scope in `index.ts` before React. While supported by the OS, collection continues across app switches/locked screens independently of the React screen lifecycle.
- Device locations retain their real capture timestamps and accuracy. Up to six recent points are securely buffered; points older than five minutes, future/invalid readings and duplicates are discarded, never relabelled fresh. This deliberately is **not** an unlimited movement-history store.
- The backend still runs all deadlines. Push and foreground five-second state reconciliation keep the UI informed; neither UI timers nor a force-stopped JS runtime trigger escalation.
- Reopening restores the active backend journey and trail. If the native registration survived, it continues. If the OS stopped it, the user can explicitly resume with current permissions; completing/cancelling or resolving standalone SOS stops tracking and revokes links. Headless ingestion also stops when it learns the session ended remotely.
- Standalone SOS does not fabricate a journey/route. It creates a real incident; the user can separately authorize background emergency location updates and explicitly resolve it.
- Force-stop, revoked permissions, disabled services, first-unlock restrictions, airplane mode, vendor battery savers, loss of power and OS scheduling can interrupt monitoring. The app shows permission/task/last-acknowledged status; stale contact locations remain timestamped. It cannot execute after an OS force-stop or guarantee emergency assistance.

## Test/build commands

```sh
npm run typecheck
npm test
npx expo prebuild --no-install --platform all
npx expo export --platform android --output-dir dist/android
npx expo export --platform ios --output-dir dist/ios
```

Exports verify JS/Hermes bundling, **not Gradle/Xcode compilation or real background execution**. See `docs/MOBILE_QA.md` for exact tested/not-tested results, audit findings and physical-device acceptance steps.

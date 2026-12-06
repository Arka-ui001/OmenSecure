# Downloaded OMEN SECURE project — start here

This ZIP contains the current source code, assets, lockfiles, backend, migrations, tests and build instructions. It is **not an APK** and cannot be installed directly on a phone. No signed/compiled native binary has been produced in this environment.

## To get an Android APK

You need a computer with Node.js 22.13+ and an Expo account. Extract the ZIP and open a terminal in its `OmenSecure/mobile` folder:

```sh
npm ci
npx eas-cli login
npx eas-cli init
```

Link/create your own EAS project. Read `mobile/README.md` and `mobile/.env.example` before building:

1. Run/deploy the included FastAPI backend, apply its database migrations, and set `EXPO_PUBLIC_API_URL` to its phone-reachable HTTPS origin. A source ZIP does not host the backend for you.
2. Set `EXPO_PUBLIC_EAS_PROJECT_ID` to your real project ID and configure a restricted Android Maps API key.
3. Make the public variables and required files available to the **EAS cloud build**, not just a local terminal. Never put backend secrets into EXPO_PUBLIC variables.
4. For Android remote push, supply your own Firebase configuration file and EAS FCM credentials. If you do not yet have that file, leave `GOOGLE_SERVICES_JSON` unset rather than pointing to a nonexistent example file; push will remain unconfigured and cannot be accepted as tested.
5. Build the existing internal preview profile:

```sh
npx eas-cli build --platform android --profile preview
```

EAS will provide a build/download link when successful. Open that link on your Android phone and install the resulting APK. The preview profile is a standalone internal build and does not need a Metro development server. Do not use Expo Go to validate background location or remote push.

## What can be tested without external providers?

With the API reachable: registration, login, profile, app navigation and account-owned report/history flows. Maps need a configured Maps key; route search needs real scored road data/geocoding. Contact verification/recovery/escalation/push require their actual configured providers. Missing credentials must show errors, not simulated success.

For local automated tests and backend setup, see the root README. For native build steps and credential details, see `mobile/README.md`. For the actual executed checks, known gaps and physical-device acceptance checklist, see `docs/MOBILE_QA.md`.

Use consenting test contacts for SMS/voice tests; never place test calls to public emergency numbers. Background monitoring and assistance are not guaranteed. This is an implementation for integration testing, not a production-certified safety product.

## Included / excluded

Included: current implementation source snapshot, original brand assets, package lockfiles, configuration examples, backend migrations and documentation.

Excluded: `.git`, local databases, private `.env` files/credentials, dependencies, generated native trees, build outputs and large road datasets. Install dependencies and generate native projects using the documented commands. The scored walking graph must be obtained through the repository's documented pipeline before real routes can work.

# Apex Watch Dogs v2

Guard tours with NFC checkpoint scans, officer reports, panic alerts, Watch Mode, pass-downs, GPS tracking and a
client portal, for Apex Secured Solutions. One codebase runs as the Android app, the iPhone app and the web app.

Copyright (c) 2026 Eddy Alvarado. All rights reserved.

**To get it running: [SETUP.md](SETUP.md).**

## What's in here
| Folder | What it is |
|---|---|
| `apps/web` | The app (React + Vite + Tailwind). Officer screens, Manage (supervisors/admins), client portal. `android/` and `ios/` are the native Capacitor projects. |
| `functions` | Cloud Functions: PIN sign-in, users, patrols, inbox checks for scans/reports/panic, secure-tag check, report PDF + email, push alerts, GPS off-property alerts, missed tours, shift summaries, nightly backup. |
| `packages/shared` | Types, validation, limits and paths used by both the app and the server. Starter report forms. |
| `firebase` | Firestore + Storage security rules, indexes (GPS points delete themselves after ~30 days). |
| `tests/rules` | 49 tests that try to break the security rules as every role (run in GitHub Actions). |
| `scripts` | One-time setup (company, admin, report forms) and the v1 → v2 data move. |
| `.github/workflows` | CI, Deploy Firebase, Setup and migrate, Android app, iPhone build check. |

## How a scan works
1. Officer taps the phone on a tag. The app saves a small "inbox" item (works with no signal).
2. When it reaches Firebase, the `processInbox` function checks it: tag belongs to this property, officer is assigned
   there, GPS (if required), secure-tag signature and counter, patrol order, double taps.
3. Only then is the scan recorded and the patrol updated. The officer sees "Counted ✓" or the reason it wasn't.

## Checks
```
npm install
npm run typecheck     # shared, functions, app, scripts
npm test              # 46 unit tests
npm run test:rules    # security rules (needs Java; runs in CI)
npm run build
```

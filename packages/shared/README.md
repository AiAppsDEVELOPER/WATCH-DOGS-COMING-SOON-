# @awd/shared — Apex Watch Dogs v2

Types, validation (zod) and constants used by **both** the app and Cloud Functions, so the phone and the server always agree on what valid data looks like. The server's check is the one that counts.

| File | What's in it |
|---|---|
| `constants.ts` | Roles, statuses, NFC tag types, every limit (PIN length, lockout, photo size, GPS retention…) |
| `paths.ts` | Every Firestore and Storage path. Nothing else builds paths by hand. |
| `claims.ts` | What's stamped on each sign-in token (company, role, properties). Officers locked to one post. |
| `nfc.ts` | Tag serial clean-up, NTAG 424 DNA secure-tag URL reading |
| `geo.ts` | Distance, geofence (circle or polygon, with GPS-accuracy slack), impossible-speed check |
| `time.ts` | Shift windows in each property's own time zone, daylight-saving safe |
| `schemas/org.ts` | Company, users (PIN or email login), properties |
| `schemas/patrol.ts` | Checkpoints, tours, patrols, scans |
| `schemas/reports.ts` | Report templates (11 field types) and reports; builds the answer checker from a template |
| `schemas/post.ts` | Message board, post orders, contacts, pass-downs, briefing acks |
| `schemas/safety.ts` | Panic / Watch Mode alerts, GPS points |
| `schemas/inbox.ts` | Offline-safe inbox and the plain-English reject reasons officers see |
| `schemas/callable.ts` | Every function the app calls, with inputs, results and error messages |

```
npm install
npm run typecheck
npm test        # 14 tests
npm run build   # → dist/ (ESM + CommonJS + types)
```

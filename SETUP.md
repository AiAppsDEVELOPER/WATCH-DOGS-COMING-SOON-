# Apex Watch Dogs v2 — setup and go-live

Everything here can be done from a phone browser (GitHub, Firebase console, Google Cloud console, Netlify).
Do the steps in order. **The live v1 app keeps working until step 9.**

---

## No GitHub Actions? Use Google Cloud Shell instead
If GitHub won't start the Actions workflows, do every step from **shell.cloud.google.com** (free, works on a phone):
```
git clone https://github.com/AiAppsDEVELOPER/WATCH-DOGS-COMING-SOON-.git wd && cd wd
bash scripts/cloudshell.sh check                 # all tests
bash scripts/cloudshell.sh deploy-functions      # step 4
bash scripts/cloudshell.sh setup you@example.com # step 5
bash scripts/cloudshell.sh migrate-dry           # step 6.1
bash scripts/cloudshell.sh migrate               # step 6.2
bash scripts/cloudshell.sh go-live               # step 9.1 (when you're ready to switch)
```
It asks you to sign in once and for the Gmail app password the first time. You still need the Blaze plan (step 2).
For the website, link Netlify to the repo (step 9.2) — Netlify builds it on its own servers, not GitHub's.

## 1. Put the code on GitHub
1. Create a **private** repository named `apex-watch-dogs` on github.com.
2. Upload the contents of this folder to it (or ask Claude to push it for you once the repo exists).
3. Open the **Actions** tab. The **CI** workflow runs by itself: types, 46 unit tests, both builds, and the
   security-rules tests against Firebase's emulator. It should go green ✔.

## 2. Firebase project (`apex-watch-dogs-45c00`)
1. Firebase console → ⚙ **Usage and billing** → switch to **Blaze**. Then Google Cloud console → **Billing → Budgets & alerts** → create a **$50/month** budget alert.
2. Firebase console → **Firestore Database**: note the **location** shown next to the database.
   - `nam5 (United States)` → region **us-central1** (the default; nothing to change)
   - `us-east1` → region **us-east1**
3. Firebase console → **Storage** → Get started (if not already on).

## 3. Let GitHub deploy for you (one service account)
1. Google Cloud console → **IAM & Admin → Service accounts** → **Create service account** `github-deploy`.
   Give it these roles: **Editor**, **Cloud Functions Admin**, **Secret Manager Admin**, **Service Account User**, **Firebase Admin**.
2. Open it → **Keys → Add key → JSON**. A file downloads.
3. GitHub repo → **Settings → Secrets and variables → Actions**:
   - **Secrets** (keep private):
     - `FIREBASE_SERVICE_ACCOUNT` = the whole JSON file's text
     - `SMTP_USER` = the Gmail address that sends emails (e.g. operationshub.timeclock@gmail.com)
     - `SMTP_PASS` = that Gmail's **app password** (Google Account → Security → 2-Step Verification → App passwords)
   - **Variables**:
     - `FIREBASE_PROJECT_ID` = `apex-watch-dogs-45c00`
     - `FUNCTIONS_REGION` = the region from step 2.2
     - `LEGACY_WEB_API_KEY` = `AIzaSyDXju9RsKFInxIl-RC-927UDWmLDt-HvEE` (lets officers keep their current PINs)
     - `APP_URL` = `https://apexwatchdogs.netlify.app`
     - optional `BACKUP_BUCKET` = `gs://apex-watch-dogs-45c00-backups` (create that bucket first) for nightly backups

> If your region isn't us-central1, also change `VITE_FUNCTIONS_REGION` in `apps/web/.env.production`.

## 4. Deploy the server (functions only)
Actions → **Deploy Firebase** → Run workflow → choose **functions**.
This also creates the email secrets and two random secure-tag keys in Google Cloud → Secret Manager.
**Don't pick the rules yet** — the new rules would lock out the v1 app.

## 5. First-time setup
Actions → **Setup and migrate** → job **setup**, admin email = your email.
It creates the company (sign-in code **APEX**), makes you admin, and adds the 8 starter report forms.
If your email didn't have a login yet, the run's log shows a one-time link to set your password.

## 6. Move the v1 data
1. Run **Setup and migrate** → **migrate (dry run — only counts)**. Read the counts and notes in the log.
2. Run it again with **migrate (write)**. v1 data is copied, never changed.
   Officers keep their Employee ID + PIN (checked once against their old login, then stored as a hash).

## 7. Android app
Actions → **Android app** → Run workflow → download **watch-dogs-debug-apk** from the run → install on a test phone.
For Google Play add these secrets, then run it again to get a signed `.aab`:
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
The package name stays `com.apexsecured.watchdogs`. To update the listing you already have, Play must accept the new
upload key: Play Console → **App integrity → App signing → Request upload key reset**.

## 8. iPhone app
Needs an Apple Developer account ($99/yr). In developer.apple.com create the App ID `com.apexsecured.watchdogs` with
**NFC Tag Reading** and **Push Notifications** turned on. The **iPhone app (build check)** workflow proves it compiles.
Signing and sending to TestFlight needs either a Mac with Xcode (`npm run ios -w apps/web`) or a cloud build service
such as Codemagic or Ionic Appflow pointed at this repo (`apps/web/ios/App/App.xcworkspace`).

## 9. Switch over (one evening, ~15 minutes)
1. Actions → **Deploy Firebase** → **functions,firestore,storage** (rules + indexes go live; v1 stops working now).
2. Netlify → your `apexwatchdogs` site → **Site configuration → Build & deploy → Link repository** → pick this repo.
   `netlify.toml` already has the build settings. (Or drag the prebuilt `netlify-site.zip` contents onto Deploys.)
3. Sign in at apexwatchdogs.netlify.app (Email tab), check your properties, checkpoints, tours.
4. Have one officer sign in with **Company code APEX + Employee ID + PIN** and scan one checkpoint.
5. Turn off the v1 Email Robot: script.google.com → the robot project → Triggers → delete the 5-minute trigger.

## 10. Optional extras
- **Push alerts on phones:** Firebase console → Project settings → add an Android app (`com.apexsecured.watchdogs`)
  and an iOS app; put `google-services.json` in the GitHub secret `GOOGLE_SERVICES_JSON` (the Android workflow uses it),
  add `GoogleService-Info.plist` to the iOS project, and upload your APNs key under Cloud Messaging.
- **Secure (uncopyable) tags:** NTAG 424 DNA. Program them with NXP's **TagWriter** app: SUN/SDM on, URL
  `https://apexwatchdogs.netlify.app/t?p={PICC data}&c={CMAC}`, SDM meta-read key = `SUN_META_KEY`, SDM file-read key =
  `SUN_FILE_KEY` (both in Google Cloud → Secret Manager). Then in the app: Manage → Checkpoints → tap the tag to register it.
- **App Check:** create a reCAPTCHA v3 key, set `VITE_RECAPTCHA_SITE_KEY`, then variable `ENFORCE_APP_CHECK=true` and redeploy.

## Costs to expect (Blaze)
Firestore reads/writes, Cloud Functions (every-5-minute job + each scan/report), Storage for photos. At your size
(40+ properties, ~200 people) this is usually a small monthly amount, which is why the $50 alert is there.

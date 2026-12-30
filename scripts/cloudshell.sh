#!/usr/bin/env bash
# Apex Watch Dogs v2 — run everything from Google Cloud Shell (shell.cloud.google.com), no GitHub Actions needed.
#
#   bash scripts/cloudshell.sh check              types + 46 unit tests + 49 security-rules tests
#   bash scripts/cloudshell.sh deploy-functions   server only (the v1 app keeps working)
#   bash scripts/cloudshell.sh setup you@email    company APEX, you as admin, 8 report forms
#   bash scripts/cloudshell.sh migrate-dry        count the v1 data that would move
#   bash scripts/cloudshell.sh migrate            move the v1 data (v1 is not changed)
#   bash scripts/cloudshell.sh go-live            rules + indexes go live (v1 app stops working)
#
# Settings (optional): PROJECT=apex-watch-dogs-45c00  FUNCTIONS_REGION=us-central1
set -euo pipefail

PROJECT="${PROJECT:-apex-watch-dogs-45c00}"
REGION="${FUNCTIONS_REGION:-us-central1}"
cd "$(dirname "$0")/.."

step() { printf '\n\033[1;31m▶ %s\033[0m\n' "$*"; }

install() {
  if [ ! -d node_modules ]; then step "Installing (first time only, ~2 min)"; npm install --no-audit --no-fund; fi
}

google_login() {
  gcloud config set project "$PROJECT" >/dev/null 2>&1
  if ! gcloud auth application-default print-access-token >/dev/null 2>&1; then
    step "Sign in once so the scripts can reach your Firebase project"
    gcloud auth application-default login
  fi
  export GOOGLE_CLOUD_PROJECT="$PROJECT" GCLOUD_PROJECT="$PROJECT" FIREBASE_PROJECT_ID="$PROJECT"
}

firebase_login() {
  if ! npx --yes firebase-tools@13 projects:list >/dev/null 2>&1; then
    step "Sign in to Firebase once (open the link, approve, paste the code back here)"
    npx --yes firebase-tools@13 login --no-localhost
  fi
}

secrets() {
  step "Checking secrets (email login + secure-tag keys)"
  gcloud services enable secretmanager.googleapis.com --project "$PROJECT" >/dev/null
  for s in SUN_META_KEY SUN_FILE_KEY; do
    if ! gcloud secrets describe "$s" --project "$PROJECT" >/dev/null 2>&1; then
      openssl rand -hex 16 | tr -d '\n' | gcloud secrets create "$s" --data-file=- --replication-policy=automatic --project "$PROJECT" >/dev/null
      echo "  created $s (random; view it in Secret Manager when you program NTAG 424 tags)"
    fi
  done
  for s in SMTP_USER SMTP_PASS; do
    if ! gcloud secrets describe "$s" --project "$PROJECT" >/dev/null 2>&1; then
      if [ "$s" = SMTP_USER ]; then read -rp "  Gmail address that sends the app's emails: " v
      else read -rsp "  That Gmail's 16-letter app password (hidden): " v; echo; fi
      printf '%s' "$v" | gcloud secrets create "$s" --data-file=- --replication-policy=automatic --project "$PROJECT" >/dev/null
      echo "  saved $s"
    fi
  done
}

functions_env() {
  cat > functions/.env <<ENV
FUNCTIONS_REGION=$REGION
APP_URL=${APP_URL:-https://apexwatchdogs.netlify.app}
LEGACY_WEB_API_KEY=${LEGACY_WEB_API_KEY:-AIzaSyDXju9RsKFInxIl-RC-927UDWmLDt-HvEE}
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
MAIL_FROM_NAME=Apex Watch Dogs
BACKUP_BUCKET=${BACKUP_BUCKET:-}
ENFORCE_APP_CHECK=false
ENV
}

deploy() {
  install; google_login; firebase_login; secrets; functions_env
  step "Building the server"
  npm run build -w functions
  step "Deploying: $1"
  npx --yes firebase-tools@13 deploy --only "$1" --project "$PROJECT" --force
}

case "${1:-check}" in
  check)
    install
    step "Type checks"; npm run typecheck
    step "Unit tests"; npm test
    step "Security-rules tests (starts Firebase's emulator)"; npm run test:rules
    step "All checks passed ✔"
    ;;
  deploy-functions) deploy functions ;;
  setup)
    [ -n "${2:-}" ] || { echo "Usage: bash scripts/cloudshell.sh setup you@example.com"; exit 1; }
    install; google_login
    ADMIN_EMAIL="$2" npm run setup -w scripts
    ;;
  migrate-dry) install; google_login; DRY_RUN=true npm run migrate -w scripts ;;
  migrate) install; google_login; DRY_RUN=false STORAGE_BUCKET="${STORAGE_BUCKET:-$PROJECT.firebasestorage.app}" npm run migrate -w scripts ;;
  go-live) deploy functions,firestore,storage ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac

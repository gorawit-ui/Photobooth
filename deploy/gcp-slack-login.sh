#!/usr/bin/env bash
# Turn on "Login with Slack" for the booth (run once, from Cloud Shell, inside this repository):
#   bash deploy/gcp-slack-login.sh
# Needs a Slack app (see docs/google-cloud.md, step 4). Asks for its Client ID and Client Secret,
# keeps them in Secret Manager, then redeploys the site behind Slack login.
# Turn it off again:  bash deploy/gcp-slack-login.sh --off
set -euo pipefail
cd "$(dirname "$0")/.."
PROJECT_ID="$(gcloud config get-value project 2>/dev/null || true)"
REGION="${REGION:-asia-southeast1}"
SERVICE="${SERVICE:-tdfb-photobooth}"
[ -z "$PROJECT_ID" ] && { echo "รัน  gcloud config set project <PROJECT_ID>  ก่อน"; exit 1; }
gcloud services enable secretmanager.googleapis.com run.googleapis.com

if [ "${1:-}" = "--off" ]; then
  for s in booth-slack-client-id booth-slack-client-secret booth-cookie-secret booth-allowed-email-domains; do
    gcloud secrets delete "$s" --quiet 2>/dev/null || true
  done
  echo "▶ ปิด Login with Slack แล้ว กำลัง deploy เว็บแบบไม่ต้อง login"
  exec bash deploy/gcp-deploy.sh
fi

URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)"
if [ -z "$URL" ]; then
  echo "ยังไม่มีเว็บบน Cloud Run: รัน  bash deploy/gcp-deploy.sh  ก่อน 1 ครั้ง แล้วรันสคริปต์นี้อีกครั้ง"
  exit 1
fi
echo "Redirect URL ที่ต้องใส่ใน Slack app (OAuth & Permissions → Redirect URLs):"
echo "    $URL/oauth2/callback"
echo
read -r -p "Slack Client ID: " CLIENT_ID
read -r -s -p "Slack Client Secret (พิมพ์แล้วจะไม่แสดง): " CLIENT_SECRET; echo
read -r -p "อีเมลโดเมนที่อนุญาต [tdfb.co] (ใส่ * = ทุกคนใน Slack workspace): " DOMAINS
DOMAINS="${DOMAINS:-tdfb.co}"
[ -z "$CLIENT_ID" ] || [ -z "$CLIENT_SECRET" ] && { echo "ต้องใส่ Client ID และ Client Secret"; exit 1; }

put() { # name value — create or add a new version
  if gcloud secrets describe "$1" >/dev/null 2>&1; then printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=- >/dev/null
  else printf '%s' "$2" | gcloud secrets create "$1" --replication-policy=automatic --data-file=- >/dev/null; fi
}
put booth-slack-client-id "$CLIENT_ID"
put booth-slack-client-secret "$CLIENT_SECRET"
put booth-allowed-email-domains "$DOMAINS"
gcloud secrets describe booth-cookie-secret >/dev/null 2>&1 || put booth-cookie-secret "$(head -c 32 /dev/urandom | base64 | tr -d '\n' | tr '+/' '-_')"

# Cloud Run's runtime account must be able to read the secrets.
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
RUN_SA="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)' 2>/dev/null || true)"
RUN_SA="${RUN_SA:-$PROJECT_NUMBER-compute@developer.gserviceaccount.com}"
for s in booth-slack-client-secret booth-cookie-secret; do
  gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:$RUN_SA" --role=roles/secretmanager.secretAccessor >/dev/null
done
echo "▶ เก็บค่าใน Secret Manager แล้ว กำลัง deploy เว็บพร้อม Login with Slack"
exec bash deploy/gcp-deploy.sh

#!/usr/bin/env bash
# Deploy / update the booth on Cloud Run. Run from Google Cloud Shell, inside this repository:
#   bash deploy/gcp-deploy.sh
# Optional env: REGION (asia-southeast1)  SERVICE (tdfb-photobooth)  DRIVE_UPLOAD_URL (overrides .env.production)
# If Slack login was set up (deploy/gcp-slack-login.sh), it stays on: the site is rebuilt behind it.
# Safe to run again: every run deploys the current code as a new revision.
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
REGION="${REGION:-asia-southeast1}"            # Singapore, closest to Thailand
SERVICE="${SERVICE:-tdfb-photobooth}"
REPO="${REPO:-photobooth}"
DRIVE_URL="${DRIVE_UPLOAD_URL:-}"

if [ -z "$PROJECT_ID" ] || [ "$PROJECT_ID" = "(unset)" ]; then
  echo "ยังไม่ได้เลือก project: รัน  gcloud config set project <PROJECT_ID>  แล้วรันสคริปต์นี้อีกครั้ง"
  exit 1
fi
cd "$(dirname "$0")/.."
echo "▶ project=$PROJECT_ID  region=$REGION  service=$SERVICE"
gcloud config set project "$PROJECT_ID" >/dev/null

echo "▶ เปิด API ที่ต้องใช้ (ครั้งแรกใช้เวลา ~1 นาที)"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

# New projects build with the Compute Engine default account, which may lack build rights.
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:$PROJECT_NUMBER-compute@developer.gserviceaccount.com" \
  --role=roles/cloudbuild.builds.builder --condition=None >/dev/null 2>&1 \
  || echo "  (ข้าม: ให้สิทธิ์ build ไม่ได้ ถ้า build ล้มเหลวเรื่องสิทธิ์ ให้ Owner ของ project รันสคริปต์นี้)"

if ! gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1; then
  echo "▶ สร้างที่เก็บ image ($REPO)"
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" --description="TDFB Photo Booth"
fi

# Slack login is on when its secrets exist (created by deploy/gcp-slack-login.sh).
SLACK=0
if gcloud secrets describe booth-slack-client-secret >/dev/null 2>&1; then SLACK=1; fi
DOCKERFILE=Dockerfile; [ "$SLACK" = 1 ] && DOCKERFILE=deploy/Dockerfile.slack

TAG="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S)-$([ "$SLACK" = 1 ] && echo slack || echo web)"
IMAGE="$REGION-docker.pkg.dev/$PROJECT_ID/$REPO/$SERVICE:$TAG"

echo "▶ build ($IMAGE)"
gcloud builds submit --config deploy/cloudbuild.yaml \
  --substitutions="_IMAGE=$IMAGE,_DRIVE_URL=$DRIVE_URL,_DOCKERFILE=$DOCKERFILE" .

echo "▶ deploy ไป Cloud Run $([ "$SLACK" = 1 ] && echo '(มี Login with Slack)')"
ARGS=(--image "$IMAGE" --region "$REGION" --port 8080 --allow-unauthenticated
      --cpu 1 --memory 256Mi --min-instances 0 --max-instances 3)
if [ "$SLACK" = 1 ]; then
  # Callback URL must match what is registered in the Slack app.
  URL_NOW="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)' 2>/dev/null || true)"
  CLIENT_ID="$(gcloud secrets versions access latest --secret=booth-slack-client-id)"
  DOMAINS="$(gcloud secrets versions access latest --secret=booth-allowed-email-domains 2>/dev/null || echo '*')"
  ARGS+=(--set-env-vars "OAUTH2_PROXY_CLIENT_ID=$CLIENT_ID,OAUTH2_PROXY_EMAIL_DOMAINS=$DOMAINS,OAUTH2_PROXY_REDIRECT_URL=${URL_NOW}/oauth2/callback"
         --set-secrets "OAUTH2_PROXY_CLIENT_SECRET=booth-slack-client-secret:latest,OAUTH2_PROXY_COOKIE_SECRET=booth-cookie-secret:latest")
else
  ARGS+=(--clear-secrets --clear-env-vars)
fi
gcloud run deploy "$SERVICE" "${ARGS[@]}"

URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
echo
echo "✅ เว็บพร้อมแล้ว: $URL"
[ "$SLACK" = 1 ] && echo "   Login with Slack เปิดอยู่ · หน้ารับรูปจาก QR ($URL/photo.html) เปิดได้โดยไม่ต้อง login"
echo "   (ถ้าเปิดแล้วขึ้น 403 Forbidden: องค์กรอาจห้ามเปิด public — ให้ admin อนุญาต allUsers สำหรับ Cloud Run service นี้)"

#!/usr/bin/env bash
# One command, from Google Cloud Shell, inside this repository:
#   bash deploy/gcp-deploy.sh
# Optional:  DRIVE_UPLOAD_URL=https://script.google.com/macros/s/…/exec  REGION=asia-southeast1  SERVICE=tdfb-photobooth
# Enables the APIs, builds the site with Cloud Build, deploys it to Cloud Run (public HTTPS URL).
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
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

if ! gcloud artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1; then
  echo "▶ สร้างที่เก็บ image ($REPO)"
  gcloud artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" --description="TDFB Photo Booth"
fi

TAG="$(git rev-parse --short HEAD 2>/dev/null || date +%Y%m%d%H%M%S)"
IMAGE="$REGION-docker.pkg.dev/$PROJECT_ID/$REPO/$SERVICE:$TAG"

echo "▶ build ($IMAGE)"
gcloud builds submit --config deploy/cloudbuild.yaml --substitutions="_IMAGE=$IMAGE,_DRIVE_URL=$DRIVE_URL" .

echo "▶ deploy ไป Cloud Run"
gcloud run deploy "$SERVICE" \
  --image "$IMAGE" \
  --region "$REGION" \
  --port 8080 \
  --allow-unauthenticated \
  --cpu 1 --memory 256Mi \
  --min-instances 0 --max-instances 3

URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
echo
echo "✅ เว็บพร้อมแล้ว: $URL"
echo "   (ถ้าเปิดแล้วขึ้น 403 Forbidden: องค์กรอาจห้ามเปิด public — ให้ admin อนุญาต allUsers สำหรับ Cloud Run service นี้)"

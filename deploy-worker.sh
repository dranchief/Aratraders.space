#!/usr/bin/env bash
set -euo pipefail

# One-command deployment script for Ahraxhy 24/7 Always-On Worker on Google Cloud Run
# with min-instances=1 (never sleeps) and a Static Egress IP via Cloud NAT for Binance/Bybit Whitelist.
#
# Usage:
#   PROJECT_ID="your-gcp-project" REGION="europe-west1" VPC_CONNECTOR="ahraxhy-nat-connector" ./deploy-worker.sh

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-europe-west1}"
SERVICE_NAME="${SERVICE_NAME:-ahraxhy-24-7-worker}"
IMAGE="gcr.io/${PROJECT_ID}/${SERVICE_NAME}:latest"

echo "Building Ahraxhy 24/7 Worker image: ${IMAGE}"
gcloud builds submit --project "${PROJECT_ID}" --config /dev/stdin . <<EOF
steps:
  - name: 'gcr.io/cloud-builders/docker'
    args: ['build', '-f', 'Dockerfile.worker', '-t', '${IMAGE}', '.']
images: ['${IMAGE}']
EOF

DEPLOY_FLAGS=(
  --project "${PROJECT_ID}"
  --region "${REGION}"
  --image "${IMAGE}"
  --port 4040
  --min-instances 1
  --max-instances 2
  --no-cpu-throttling
  --memory 1Gi
)

if [[ -n "${VPC_CONNECTOR:-}" ]]; then
  DEPLOY_FLAGS+=(--vpc-connector "${VPC_CONNECTOR}" --vpc-egress all-traffic)
fi

echo "Deploying Always-On Worker (${SERVICE_NAME})..."
gcloud run deploy "${SERVICE_NAME}" "${DEPLOY_FLAGS[@]}"
echo "Done! Whitelist your Cloud NAT Static Egress IP on Binance/Bybit API Management and set AHRAXHY_STATIC_EGRESS_IP."

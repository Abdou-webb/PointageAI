#!/usr/bin/env bash
# Construit et publie les trois images, puis met à jour le serveur.
#   REGISTRY=ghcr.io/org/pointage TAG=$(git rev-parse --short HEAD) ./scripts/deploy.sh user@serveur
set -euo pipefail

HOST="${1:?usage: deploy.sh user@serveur}"
REGISTRY="${REGISTRY:?REGISTRY manquant}"
TAG="${TAG:-$(git rev-parse --short HEAD)}"

docker build -t "$REGISTRY/web:$TAG" -f apps/web/Dockerfile .
docker build -t "$REGISTRY/workers:$TAG" -f workers/Dockerfile .
docker build -t "$REGISTRY/ocr:$TAG" apps/ocr-service
for img in web workers ocr; do docker push "$REGISTRY/$img:$TAG"; done

ssh "$HOST" "cd /srv/pointage && sed -i 's/^TAG=.*/TAG=$TAG/' infra/.env.prod \
  && docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod pull \
  && docker compose -f infra/docker-compose.prod.yml --env-file infra/.env.prod up -d"
echo "déployé : $TAG"

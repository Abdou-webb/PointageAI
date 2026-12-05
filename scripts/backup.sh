#!/usr/bin/env bash
# Sauvegarde quotidienne : dump PostgreSQL + miroir du dossier des fichiers déposés.
# Crontab (serveur de prod) :
#   15 2 * * * /srv/pointage/scripts/backup.sh >> /var/log/pointage-backup.log 2>&1
# Les WAL sont archivés en continu par PostgreSQL (archive_command, cf. docker-compose.prod.yml).
set -euo pipefail

COMPOSE="docker compose -f /srv/pointage/infra/docker-compose.prod.yml --env-file /srv/pointage/infra/.env.prod"
BACKUP_DIR="${BACKUP_DIR:-/srv/pointage/backups}"
KEEP_DAYS="${KEEP_DAYS:-35}"
STAMP="$(date +%Y%m%d-%H%M)"

mkdir -p "$BACKUP_DIR/db" "$BACKUP_DIR/files"

echo "[$(date -Is)] dump base"
$COMPOSE exec -T postgres pg_dump -U pointage -d pointage --format=custom --compress=9 \
  > "$BACKUP_DIR/db/pointage-$STAMP.dump"

# contrôle minimal : un dump illisible ne doit pas passer pour une sauvegarde
$COMPOSE exec -T postgres pg_restore --list < "$BACKUP_DIR/db/pointage-$STAMP.dump" > /dev/null

echo "[$(date -Is)] miroir des fichiers"
rsync -a --delete "${FILES_DIR:-/srv/pointage/files}/" "$BACKUP_DIR/files/"

echo "[$(date -Is)] rotation (> $KEEP_DAYS jours)"
find "$BACKUP_DIR/db" -name 'pointage-*.dump' -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR/wal" -type f -mtime +"$KEEP_DAYS" -delete 2>/dev/null || true

echo "[$(date -Is)] ok : $(du -h "$BACKUP_DIR/db/pointage-$STAMP.dump" | cut -f1)"
# Copier ensuite $BACKUP_DIR hors du serveur (rsync vers un 2e site au Maroc).

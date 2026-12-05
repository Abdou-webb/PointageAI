#!/usr/bin/env bash
# Test de restauration mensuel : restaure le dernier dump dans une base jetable
# et vérifie quelques comptages. Une sauvegarde jamais restaurée n'est pas une sauvegarde.
#   0 4 1 * * /srv/pointage/scripts/restore-test.sh >> /var/log/pointage-restore.log 2>&1
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/srv/pointage/backups}"
DUMP="$(ls -1t "$BACKUP_DIR"/db/pointage-*.dump | head -1)"
NAME="pointage-restore-test-$$"

echo "[$(date -Is)] restauration de $DUMP"
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=test postgres:16-alpine > /dev/null
trap 'docker stop "$NAME" > /dev/null' EXIT

for _ in $(seq 1 30); do
  docker exec "$NAME" pg_isready -U postgres > /dev/null 2>&1 && break
  sleep 2
done

docker exec "$NAME" createdb -U postgres pointage
docker exec -i "$NAME" pg_restore -U postgres -d pointage --no-owner --exit-on-error < "$DUMP"

q() { docker exec "$NAME" psql -U postgres -d pointage -tAc "$1"; }
EMPLOYEES=$(q "select count(*) from employees")
ENTRIES=$(q "select count(*) from timesheet_entries")
AUDIT=$(q "select count(*) from audit_log")
LAST=$(q "select max(at) from audit_log")

echo "employés=$EMPLOYEES pointages=$ENTRIES audit=$AUDIT dernière action=$LAST"
if [ "$EMPLOYEES" -eq 0 ]; then
  echo "ÉCHEC : base restaurée vide" >&2
  exit 1
fi
echo "[$(date -Is)] restauration ok"

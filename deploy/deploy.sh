#!/usr/bin/env bash
{
set -uo pipefail

REPO_DIR="${REPO_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)}"
DEPLOY_DIR="${DEPLOY_DIR:?DEPLOY_DIR is required}"
HEALTH_URL="${HEALTH_URL:-https://127.0.0.1:8000/api/health}"
REQUEST_FILE="$DEPLOY_DIR/request"
STATUS_FILE="$DEPLOY_DIR/status.json"
LOG_FILE="$DEPLOY_DIR/deploy.log"
RESTART_NOTICE_SECONDS="${RESTART_NOTICE_SECONDS:-10}"

exec 9>"$DEPLOY_DIR/deploy.lock"
flock -n 9 || exit 0

requested_by=""
if [ -f "$REQUEST_FILE" ]; then
  requested_by="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("requestedBy", ""))' "$REQUEST_FILE" 2>/dev/null || true)"
  rm -f "$REQUEST_FILE"
fi

started_at="$(date +%s%3N)"
previous_commit="$(git -C "$REPO_DIR" rev-parse --short HEAD)"

write_status() {
  local state="$1" message="$2" finished="${3:-}" restart_at="${4:-}"
  local commit subject
  commit="$(git -C "$REPO_DIR" rev-parse --short HEAD)"
  subject="$(git -C "$REPO_DIR" log -1 --format=%s)"
  python3 - "$STATUS_FILE" "$state" "$message" "$commit" "$subject" "$previous_commit" "$started_at" "$finished" "$requested_by" "$restart_at" <<'PY'
import json, os, sys
path, state, message, commit, subject, previous, started, finished, requested_by, restart_at = sys.argv[1:]
data = {
    "state": state,
    "message": message,
    "commit": commit,
    "commitSubject": subject,
    "previousCommit": previous,
    "startedAt": int(started),
    "finishedAt": int(finished) if finished else None,
    "requestedBy": requested_by,
    "restartAt": int(restart_at) if restart_at else None,
}
temporary = path + ".tmp"
with open(temporary, "w") as handle:
    json.dump(data, handle)
os.replace(temporary, path)
PY
}

finish() {
  write_status "$1" "$2" "$(date +%s%3N)"
  echo "== $2" >>"$LOG_FILE"
  exit 0
}

: >"$LOG_FILE"
write_status running "Buscando cambios"
echo "== Buscando cambios en GitHub" >>"$LOG_FILE"
cd "$REPO_DIR" || finish failed "No se encontró el repositorio"

git fetch origin >>"$LOG_FILE" 2>&1 || finish failed "No se pudo conectar con GitHub"
if [ "$(git rev-parse HEAD)" = "$(git rev-parse '@{u}')" ]; then
  finish up_to_date "Ya está al día, no hay cambios nuevos"
fi

git log --format='  %h %s' 'HEAD..@{u}' >>"$LOG_FILE"
git merge --ff-only '@{u}' >>"$LOG_FILE" 2>&1 || finish failed "No se pudo bajar el código: hay cambios locales en el servidor"

write_status running "Construyendo la imagen"
echo "== Construyendo la imagen" >>"$LOG_FILE"
if ! docker compose build --progress plain >>"$LOG_FILE" 2>&1; then
  git reset --keep "$previous_commit" >>"$LOG_FILE" 2>&1
  finish failed "Falló la construcción; sigue la versión anterior"
fi

restart_at="$(( $(date +%s%3N) + RESTART_NOTICE_SECONDS * 1000 ))"
write_status restarting "Avisando a los usuarios del reinicio" "" "$restart_at"
echo "== Avisando a los usuarios: reinicio en ${RESTART_NOTICE_SECONDS} s" >>"$LOG_FILE"
sleep $(( RESTART_NOTICE_SECONDS + 1 ))

write_status running "Desplegando"
echo "== Desplegando" >>"$LOG_FILE"
docker compose up -d --remove-orphans >>"$LOG_FILE" 2>&1 || finish failed "No se pudieron arrancar los contenedores"

for _ in $(seq 1 30); do
  if curl -fsk --max-time 3 "$HEALTH_URL" >/dev/null 2>&1; then
    finish success "Desplegado correctamente"
  fi
  sleep 2
done
finish failed "Los contenedores arrancaron pero la app no responde"
}

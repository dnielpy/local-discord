#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATA_PATH="$(grep -E '^DATA_PATH=' "$REPO_DIR/.env" | cut -d= -f2-)"
DATA_PATH="${DATA_PATH:-$REPO_DIR/data}"
DEPLOY_DIR="$DATA_PATH/deploy"
SERVICE_USER="${SUDO_USER:-$(id -un)}"
DATA_MOUNT="$(findmnt -no TARGET --target "$DATA_PATH")"
MOUNT_UNIT="$(systemd-escape --path --suffix=mount "$DATA_MOUNT")"

mkdir -p "$DEPLOY_DIR"
chown "$SERVICE_USER" "$DEPLOY_DIR"
if [ ! -f "$DEPLOY_DIR/status.json" ]; then
  printf '{"state":"idle","message":""}\n' >"$DEPLOY_DIR/status.json"
  chown "$SERVICE_USER" "$DEPLOY_DIR/status.json"
fi

cat >/etc/systemd/system/localdiscord-deploy.service <<UNIT
[Unit]
Description=Local Discord deploy

[Service]
Type=oneshot
User=$SERVICE_USER
Environment=REPO_DIR=$REPO_DIR
Environment=DEPLOY_DIR=$DEPLOY_DIR
ExecStart=/usr/bin/bash $REPO_DIR/deploy/deploy.sh
UNIT

cat >/etc/systemd/system/localdiscord-deploy.path <<UNIT
[Unit]
Description=Watch for Local Discord deploy requests
After=$MOUNT_UNIT

[Path]
PathExists=$DEPLOY_DIR/request
Unit=localdiscord-deploy.service

[Install]
WantedBy=multi-user.target $MOUNT_UNIT
UNIT

systemctl daemon-reload
systemctl reenable localdiscord-deploy.path
systemctl start localdiscord-deploy.path
echo "Deploy agent watching $DEPLOY_DIR/request"

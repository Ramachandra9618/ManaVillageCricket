#!/usr/bin/env bash
# Build and (re)start Mana Village Cricket. Run after setup-server.sh, and again after every code update:
#
#   cd ~/mana-village-cricket && git pull && sudo bash deploy/deploy.sh
#
# Steps: copy the code to /opt/mvc/app, install packages, build the API and website, back up the database,
# apply database migrations, restart both services, check they answer.
set -euo pipefail

APP_USER=mvc
APP_DIR=/opt/mvc/app
ENV_DIR=/etc/mvc
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ $EUID -ne 0 ]]; then echo "Run with sudo." >&2; exit 1; fi
DOMAIN="$(cat "$ENV_DIR/domain")"
log() { echo -e "\n==> $*"; }

if grep -q '^PHONE_VERIFICATION=sms' "$ENV_DIR/api.env" && ! grep -q '^SMS_GATEWAY_PASSWORD=.' "$ENV_DIR/api.env"; then
  echo "Set SMS_GATEWAY_USERNAME and SMS_GATEWAY_PASSWORD in $ENV_DIR/api.env first (deploy/README.md, step 6)." >&2
  exit 1
fi

if [[ "$REPO_DIR" != "$APP_DIR" ]]; then
  log "Copying the code to $APP_DIR"
  rsync -a --delete --exclude node_modules --exclude .git --exclude '.next*' --exclude 'dist*' --exclude apps/android "$REPO_DIR/" "$APP_DIR/"
  chown -R "$APP_USER:$APP_USER" "$APP_DIR"
fi

as_app() { sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && set -a && source '$ENV_DIR/$1' && set +a && $2"; }

log "Installing packages"
as_app api.env "npm ci --no-audit --no-fund"

log "Building the API"
as_app api.env "cd services/backend && npx tsc -p tsconfig.build.json"

log "Building the website (live updates via https://$DOMAIN)"
as_app web.env "npm run build -w apps/web"

if sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = 'mana_village_cricket'" | grep -q 1; then
  log "Backing up the database before migrating"
  sudo -u postgres /usr/local/bin/mvc-backup pre-deploy
fi

log "Applying database migrations"
as_app api.env "cd services/backend && npx typeorm migration:run -d dist/database/data-source.js"

log "Restarting"
systemctl restart mvc-api mvc-web

log "Checking"
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:4000/api/v1/health >/dev/null && curl -fsS -o /dev/null http://127.0.0.1:3000/; then
    echo "API and website are up: https://$DOMAIN"
    exit 0
  fi
  sleep 2
done
echo "Not answering yet. Look at: journalctl -u mvc-api -n 50  and  journalctl -u mvc-web -n 50" >&2
exit 1

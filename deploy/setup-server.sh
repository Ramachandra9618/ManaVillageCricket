#!/usr/bin/env bash
# One-time server setup for Mana Village Cricket on Ubuntu 22.04 / 24.04 (x86_64 or ARM, e.g. Oracle Cloud
# Always Free Ampere A1). No Docker: Node.js 22, PostgreSQL 16, Caddy (automatic HTTPS) and systemd.
#
#   sudo DOMAIN=manacricket.duckdns.org ADMIN_EMAIL=you@example.com bash deploy/setup-server.sh
#
# Safe to run again: it keeps existing passwords and secrets. Then run deploy/deploy.sh to build and start.
set -euo pipefail

: "${DOMAIN:?Set DOMAIN, e.g. DOMAIN=manacricket.duckdns.org}"
ADMIN_EMAIL="${ADMIN_EMAIL:-}"
APP_USER=mvc
APP_DIR=/opt/mvc/app
ENV_DIR=/etc/mvc
DB_NAME=mana_village_cricket
DB_USER=mvc
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ $EUID -ne 0 ]]; then echo "Run with sudo." >&2; exit 1; fi
log() { echo -e "\n==> $*"; }

log "Installing packages (Node.js 22, PostgreSQL 16, Caddy)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl ca-certificates gnupg lsb-release debian-keyring debian-archive-keyring apt-transport-https rsync iptables-persistent openssl
if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v psql >/dev/null; then
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" > /etc/apt/sources.list.d/pgdg.list
  apt-get update -y
  apt-get install -y postgresql-16 postgresql-contrib-16
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

log "Creating the app user and folders"
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/mvc --shell /bin/bash "$APP_USER"
install -d -o "$APP_USER" -g "$APP_USER" /opt/mvc "$APP_DIR"
install -d -m 750 -o root -g "$APP_USER" "$ENV_DIR"
install -d -m 750 -o postgres -g postgres /var/backups/mvc

log "Copying the code to $APP_DIR"
rsync -a --delete --exclude node_modules --exclude .git --exclude '.next*' --exclude 'dist*' --exclude apps/android "$REPO_DIR/" "$APP_DIR/"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

log "Database"
systemctl enable --now postgresql
if [[ ! -f "$ENV_DIR/db-password" ]]; then
  openssl rand -hex 24 > "$ENV_DIR/db-password"
  chmod 600 "$ENV_DIR/db-password"
fi
DB_PASSWORD="$(cat "$ENV_DIR/db-password")"
sudo -u postgres psql -v ON_ERROR_STOP=1 -q <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '$DB_USER') THEN
    CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASSWORD';
  ELSE
    ALTER ROLE $DB_USER PASSWORD '$DB_PASSWORD';
  END IF;
END \$\$;
SQL
sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname = '$DB_NAME'" | grep -q 1 || sudo -u postgres createdb -O "$DB_USER" "$DB_NAME"
sudo -u postgres psql -v ON_ERROR_STOP=1 -q -d "$DB_NAME" -c "CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS fuzzystrmatch; CREATE EXTENSION IF NOT EXISTS citext;"

log "Settings in $ENV_DIR (created once; edit api.env for SMS)"
if [[ ! -f "$ENV_DIR/api.env" ]]; then
  cat > "$ENV_DIR/api.env" <<ENV
NODE_ENV=production
HOST=127.0.0.1
PORT=4000
CORS_ORIGINS=https://$DOMAIN
DATABASE_URL=postgres://$DB_USER:$DB_PASSWORD@127.0.0.1:5432/$DB_NAME
JWT_ACCESS_SECRET=$(openssl rand -hex 48)
JWT_ACCESS_TTL_SECONDS=900
REFRESH_TOKEN_TTL_DAYS=30
OTP_PEPPER=$(openssl rand -hex 48)
OTP_TTL_SECONDS=300
OTP_RESEND_COOLDOWN_SECONDS=30
OTP_MAX_SENDS_PER_HOUR=5
OTP_MAX_ATTEMPTS=5
OTP_DEV_ECHO=false
RATE_LIMIT_ENABLED=true
# SMS for sign-up codes: the "SMS Gateway for Android" app (see deploy/README.md, step 6).
SMS_PROVIDER=android-gateway
SMS_GATEWAY_URL=https://api.sms-gate.app/3rdparty/v1/messages
SMS_GATEWAY_USERNAME=CHANGE_ME
SMS_GATEWAY_PASSWORD=CHANGE_ME
ENV
fi
cat > "$ENV_DIR/web.env" <<ENV
NODE_ENV=production
BACKEND_URL=http://127.0.0.1:4000
NEXT_PUBLIC_LIVE_URL=https://$DOMAIN
ENV
echo "$DOMAIN" > "$ENV_DIR/domain"
chown root:"$APP_USER" "$ENV_DIR"/*.env "$ENV_DIR/domain"
chmod 640 "$ENV_DIR"/*.env

log "Services (systemd) and HTTPS (Caddy)"
install -m 644 "$APP_DIR/deploy/systemd/mvc-api.service" /etc/systemd/system/mvc-api.service
install -m 644 "$APP_DIR/deploy/systemd/mvc-web.service" /etc/systemd/system/mvc-web.service
systemctl daemon-reload
systemctl enable mvc-api mvc-web
sed -e "s/{\$DOMAIN}/$DOMAIN/g" -e "s/{\$ADMIN_EMAIL}/${ADMIN_EMAIL:-admin@$DOMAIN}/g" "$APP_DIR/deploy/Caddyfile" > /etc/caddy/Caddyfile
systemctl enable caddy
systemctl reload caddy || systemctl restart caddy

log "Firewall: allow web traffic (Oracle Ubuntu images block it by default)"
for port in 80 443; do
  iptables -C INPUT -p tcp --dport "$port" -m state --state NEW -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport "$port" -m state --state NEW -j ACCEPT
done
netfilter-persistent save >/dev/null

log "Daily database backup at 02:30 (kept 14 days)"
install -m 755 "$APP_DIR/deploy/backup.sh" /usr/local/bin/mvc-backup
install -m 755 "$APP_DIR/deploy/restore.sh" /usr/local/bin/mvc-restore
echo "30 2 * * * postgres /usr/local/bin/mvc-backup" > /etc/cron.d/mvc-backup

log "Done. Next:"
echo "  1. Put your SMS gateway login in $ENV_DIR/api.env (SMS_GATEWAY_USERNAME / SMS_GATEWAY_PASSWORD)."
echo "  2. sudo bash $APP_DIR/deploy/deploy.sh"
echo "  3. Open https://$DOMAIN"

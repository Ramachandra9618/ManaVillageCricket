#!/usr/bin/env bash
# Restore a backup made by mvc-backup. This REPLACES the current data.
#   sudo mvc-restore /var/backups/mvc/mana_village_cricket-20270101-023000.dump
set -euo pipefail
FILE="${1:?Give the .dump file to restore}"
[[ -f "$FILE" ]] || { echo "No such file: $FILE" >&2; exit 1; }
read -r -p "Replace ALL current data with $FILE? Type yes: " answer
[[ "$answer" == "yes" ]] || { echo "Cancelled."; exit 1; }
systemctl stop mvc-web mvc-api
sudo -u postgres /usr/local/bin/mvc-backup before-restore
sudo -u postgres pg_restore --clean --if-exists --no-owner --role=mvc -d mana_village_cricket "$FILE"
systemctl start mvc-api mvc-web
echo "Restored $FILE."

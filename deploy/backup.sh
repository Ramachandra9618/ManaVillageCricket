#!/usr/bin/env bash
# Database backup (runs daily from cron as the postgres user, and before every deploy).
#   mvc-backup [label]     → /var/backups/mvc/mana_village_cricket-<time>[-label].dump
# Keeps 14 days. Copy the folder off the server now and then (see deploy/README.md, "Backups").
set -euo pipefail
DIR=/var/backups/mvc
FILE="$DIR/mana_village_cricket-$(date +%Y%m%d-%H%M%S)${1:+-$1}.dump"
pg_dump -Fc -d mana_village_cricket -f "$FILE.part"
mv "$FILE.part" "$FILE"
find "$DIR" -name 'mana_village_cricket-*.dump' -mtime +14 -delete
echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"

#!/bin/bash
# Sichert die PostgreSQL-Datenbank des Team-Portals (läuft auf dem Server als root, täglich per cron).
#   bash portal-sichern.sh [Datenbank]        Vorgabe: portal
# Ziel: /var/backups/portal/<Datenbank>-<JJJJ-MM-TT_hhmm>.dump (Format für pg_restore); Sicherungen älter als 14 Tage werden gelöscht.
# Die Dateien enthalten alle Daten des Portals, auch die Zugangs-Tokens: nur für root lesbar, nie einchecken.
# Nicht dabei: die Zeilen von kurs_wissen (Suchindex über öffentliche Doku, wird jeden Sonntag neu eingelesen).
set -euo pipefail
umask 077

DB="${1:-portal}"
ZIEL=/var/backups/portal
TAGE=14
DATEI="$ZIEL/$DB-$(date +%Y-%m-%d_%H%M).dump"

mkdir -p "$ZIEL"
# erst unter einem anderen Namen schreiben: Eine abgebrochene Sicherung sieht dann nie wie eine fertige aus
trap 'rm -f "$DATEI.teil"' EXIT
cd /
sudo -u postgres pg_dump -d "$DB" --exclude-table-data=public.kurs_wissen -Fc > "$DATEI.teil"
pg_restore -l "$DATEI.teil" > /dev/null
mv "$DATEI.teil" "$DATEI"
find "$ZIEL" -name "$DB-*.dump" -mtime +"$TAGE" -delete
echo "ok: $DATEI ($(du -h "$DATEI" | cut -f1))"

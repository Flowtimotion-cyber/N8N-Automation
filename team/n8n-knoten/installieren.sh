#!/bin/sh
# Installiert den eigenen n8n-Knoten „Medienspeicher: Adresse signieren“ (MedienSpeicherS3.node.js).
#
# Vorher die drei Dateien zusammen mit diesem Skript auf den Server kopieren, z. B. vom Repo-Wurzelordner aus:
#   scp team/n8n-knoten/installieren.sh team/n8n-knoten/MedienSpeicherS3.node.js \
#       team/n8n/C_MedienSpeicher.js team/n8n/C_MedienSpeicher_S3.js root@<server>:/root/medienspeicher-knoten/
# Dann auf dem Server als root (der Benutzer, unter dem n8n läuft):
#   sh /root/medienspeicher-knoten/installieren.sh
#   pm2 restart n8n        (n8n ist dabei einige Sekunden nicht erreichbar, auch die Webhooks)
#
# Ziel: ~/.n8n/custom/medienspeicher-s3/ (n8n lädt beim Start alle *.node.js aus ~/.n8n/custom).
# Erneut ausführen = aktualisieren; danach ebenfalls n8n neu starten.

QUELLE=$(cd "$(dirname "$0")" && pwd)
ZIEL="${N8N_USER_FOLDER:-$HOME}/.n8n/custom/medienspeicher-s3"
DATEIEN="MedienSpeicherS3.node.js C_MedienSpeicher.js C_MedienSpeicher_S3.js"

# Dateien suchen: neben dem Skript, sonst im Repo (../n8n/)
for D in $DATEIEN; do
	if [ ! -f "$QUELLE/$D" ] && [ ! -f "$QUELLE/../n8n/$D" ]; then
		echo "Fehlt: $D (weder in $QUELLE noch in $QUELLE/../n8n)"
		exit 1
	fi
done

# Kopieren
mkdir -p "$ZIEL" || exit 1
for D in $DATEIEN; do
	if [ -f "$QUELLE/$D" ]; then cp "$QUELLE/$D" "$ZIEL/$D"; else cp "$QUELLE/../n8n/$D" "$ZIEL/$D"; fi || exit 1
done
chmod 644 "$ZIEL"/*.js

# Probe: lädt der Knoten (Klassen gefunden, Syntax in Ordnung)?
if node -e "const k = require('$ZIEL/MedienSpeicherS3.node.js'); const d = new k.MedienSpeicherS3().description; console.log('Geladen: ' + d.displayName + ' (CUSTOM.' + d.name + ')');"; then
	echo "Installiert in $ZIEL:"
	ls -l "$ZIEL"
	echo
	echo "Jetzt n8n neu starten:  pm2 restart n8n"
	echo "Danach in n8n: Credential vom Typ „S3“ anlegen (Endpoint http://127.0.0.1:8333, Region us-east-1,"
	echo "Zugang und Geheimnis aus /etc/medienspeicher/s3.env, Force Path Style an)."
else
	echo "Der Knoten lässt sich nicht laden. n8n NICHT neu starten; Ordner $ZIEL prüfen oder entfernen."
	exit 1
fi

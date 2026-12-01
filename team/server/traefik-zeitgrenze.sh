#!/bin/sh
# Hebt die 60-Sekunden-Grenze von Traefik für eingehende Anfragen an (readTimeout).
#
# Hintergrund: Traefik v3 bricht jede Anfrage ab, die nach 60 s noch nicht vollständig
# angekommen ist (HTTP 499). Ein Video-Upload in den Medienspeicher (speicher.hm-storage.de)
# dauert bei ~4 MB/s für 1 GB gut 4 Minuten. Gemessen am 01.12.2026: Abbruch nach 60,25 s.
#
# Easypanel setzt die statische Traefik-Konfiguration nur über Umgebungsvariablen am
# Docker-Dienst easypanel-traefik. Ein Easypanel-Update kann den Dienst neu anlegen und
# die Variablen dabei verwerfen. Dieses Skript prüft das und setzt sie bei Bedarf wieder.
#
# Aufruf auf dem Server als root:
#   sh traefik-zeitgrenze.sh            prüfen (ändert nichts)
#   sh traefik-zeitgrenze.sh setzen     setzen, falls nötig (Traefik startet neu, alle
#                                       Seiten sind dabei einige Sekunden nicht erreichbar)

DIENST=easypanel-traefik
WERT=3600s	# 1 Stunde: 2 GB auch bei ~1 MB/s; 0 hieße „keine Grenze“
VARIABLEN="TRAEFIK_ENTRYPOINTS_HTTP_TRANSPORT_RESPONDINGTIMEOUTS_READTIMEOUT TRAEFIK_ENTRYPOINTS_HTTPS_TRANSPORT_RESPONDINGTIMEOUTS_READTIMEOUT"

UMGEBUNG=$(docker service inspect "$DIENST" --format '{{range .Spec.TaskTemplate.ContainerSpec.Env}}{{println .}}{{end}}') || {
	echo "Dienst $DIENST nicht gefunden."
	exit 2
}

FEHLT=""
for V in $VARIABLEN; do
	if echo "$UMGEBUNG" | grep -qx "$V=$WERT"; then
		echo "OK      $V=$WERT"
	else
		echo "FEHLT   $V=$WERT (jetzt: $(echo "$UMGEBUNG" | grep "^$V=" || echo 'nicht gesetzt, also 60s'))"
		FEHLT="$FEHLT --env-add $V=$WERT"
	fi
done

if [ -z "$FEHLT" ]; then
	echo "Zeitgrenze ist gesetzt."
	exit 0
fi

if [ "$1" != "setzen" ]; then
	echo "Zum Setzen:  sh $0 setzen"
	exit 1
fi

echo "Setze Zeitgrenze, Traefik startet neu ..."
# shellcheck disable=SC2086
docker service update --quiet --detach=false $FEHLT "$DIENST" || exit 1
echo "Fertig. Prüfen mit:  sh $0"

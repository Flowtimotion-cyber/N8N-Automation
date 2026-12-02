# Eigene PostgreSQL-Datenbank für das Team-Portal einrichten

Gilt für Test-Datenbanken (z. B. `portal_dev`) und später genauso für die echte Datenbank `portal`
(dann ohne `pg-testmitglieder.sql`, stattdessen die Daten aus Supabase, siehe Abschnitt „Umzug“ unten).

Welche Datenbank das Portal benutzt, steht in `docs/team/konfig.js`:

```js
const POSTGRE = { datenbank: 'portal_dev', zugang: 'Postgres account' };
```

- `zugang` = Name des EINEN n8n-Credentials, das alle Postgres-Knoten aller Workflows benutzen (die Generatoren tragen es ein)
- `datenbank` = Datenbank, auf die dieses Credential zeigen soll (nur Anzeige im Portal und in den Knoten-Notizen)

Umschalten auf eine andere Datenbank: in n8n im Credential „Postgres account“ das Feld **Database** ändern (wirkt sofort in allen
Workflows, ohne Neubau und Import) und in `konfig.js` `datenbank` nachziehen. Die Verbindung selbst (Host, Benutzer, Passwort)
steht nur im Credential in n8n. (Sollen später zwei Datenbanken gleichzeitig laufen, z. B. Echtbetrieb und Test, braucht es ein
zweites Credential und eigene Testkopien der Workflows.)

Platzhalter unten: `<DB>` = neue Datenbank (z. B. `portal_dev`), `<BENUTZER>` = Datenbank-Benutzer, mit dem n8n sich verbindet
(bisher `portal_test`; sein Passwort steht im n8n-Credential „Postgres account“).

## 0. Dateien bauen und auf den Server kopieren (lokal, Git Bash im Repo-Ordner)

```bash
npm run team:pg-schema
scp team/n8n/out/pg-schema.sql team/server/pg-testmitglieder.sql root@91.98.119.42:/tmp/
```

## 1. Herausfinden, wie PostgreSQL läuft (Server, als root)

```bash
ss -ltnp | grep 5432
docker ps --format '{{.Names}}  {{.Image}}  {{.Ports}}' | grep -i postgres
```

- Zeigt `ss` einen Prozess `postgres` und `docker ps` nichts: PostgreSQL läuft direkt auf dem Server → Variante **A**.
- Zeigt `docker ps` einen Container (z. B. von Easypanel): → Variante **B**, `<CONTAINER>` = dessen Name.

## 2. Datenbank anlegen (einmalig, als Administrator von PostgreSQL)

Die Rollen `anon`, `authenticated`, `service_role` (aus `pg-vorspann.sql`) darf nur der Administrator anlegen; sie gelten für den
ganzen Server und werden darum hier einmal angelegt. Alles andere spielt danach `<BENUTZER>` als Eigentümer der Datenbank ein.

**A** (direkt auf dem Server):

```bash
sudo -u postgres psql -v ON_ERROR_STOP=1 <<'SQL'
create database <DB> owner <BENUTZER>;
do $$ begin
	if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
	if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
	if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
SQL
```

**B** (Docker): dieselben Zeilen, aber mit `docker exec -i <CONTAINER> psql -U postgres -v ON_ERROR_STOP=1 <<'SQL'` statt
`sudo -u postgres psql -v ON_ERROR_STOP=1 <<'SQL'`.

Darf `<BENUTZER>` sich überhaupt mit der neuen Datenbank verbinden? In `pg_hba.conf` nachsehen:

```bash
sudo -u postgres psql -c 'show hba_file'          # A
grep -v '^#' <Pfad aus der Ausgabe> | grep -v '^$'
```

Steht dort der Datenbankname ausdrücklich (z. B. `host portal_test portal_test 127.0.0.1/32 scram-sha-256`), eine gleiche Zeile mit
`<DB>` ergänzen und neu laden: `sudo -u postgres psql -c 'select pg_reload_conf()'`. Steht dort `all`, ist nichts zu tun.

## 3. Schema und Test-Mitglieder einspielen (als `<BENUTZER>`)

**A**:

```bash
psql "host=127.0.0.1 dbname=<DB> user=<BENUTZER>" -v ON_ERROR_STOP=1 -1 -f /tmp/pg-schema.sql
psql "host=127.0.0.1 dbname=<DB> user=<BENUTZER>" -v ON_ERROR_STOP=1 -f /tmp/pg-testmitglieder.sql
```

**B**:

```bash
docker exec -i <CONTAINER> psql -U <BENUTZER> -d <DB> -v ON_ERROR_STOP=1 -1 < /tmp/pg-schema.sql
docker exec -i <CONTAINER> psql -U <BENUTZER> -d <DB> -v ON_ERROR_STOP=1 < /tmp/pg-testmitglieder.sql
```

`-1` spielt das Schema in einer Transaktion ein: Geht etwas schief, bleibt die Datenbank leer und man kann es nach der Korrektur
einfach wiederholen. Die letzte Ausgabe von `pg-testmitglieder.sql` zeigt die Test-Mitglieder mit ihren Codes
(Anmelden: `http://127.0.0.1:8788/team/#z=<token>`). Später wieder anzeigen:

```bash
psql "host=127.0.0.1 dbname=<DB> user=<BENUTZER>" -c 'select mitglied_id, name, rolle, token from team_mitglieder order by name'
```

Kontrolle (Stand 02.12.2026: 44 Tabellen und Sichten, 64 Funktionen):

```bash
psql "host=127.0.0.1 dbname=<DB> user=<BENUTZER>" -c "select count(*) as tabellen from information_schema.tables where table_schema = 'public'" \
	-c "select count(*) as funktionen from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'"
```

## 4. Credential in n8n umstellen

In n8n: Credentials → „Postgres account“ öffnen und nur ändern:

- Database: `<DB>`
- alles andere (Host, User, Password, Port, SSL) unverändert lassen → **Test** → **Save**

Das gilt sofort für alle Workflows mit Postgres-Knoten. Die Test-Codes der vorigen Datenbank gelten danach nicht mehr; die neuen zeigt
die Abfrage aus Schritt 3. In `docs/team/konfig.js` `datenbank` auf `<DB>` setzen.

## 5. Workflows importieren

Lokal `npm run team:bauen` und `npm run team:bauen-social`, dann in n8n:

- `team/n8n/out/portal-api.postgre.workflow.json` in den Workflow „TEAM: Portal-API v2 (PostgreSQL, Agenten)“ (NsBVEXrTZhGadD3s)
- `team/n8n/out/social.postgre.workflow.json` als neuen Workflow „TEAM: Social-Upload (PostgreSQL, S3)“

Nach dem Import in jedem Postgres-Knoten prüfen, dass das Credential „Postgres account“ ausgewählt ist, im Social-Workflow ebenso
das S3-Credential in den Knoten „…: signieren“ bzw.
„Upload-Adresse signieren“, „Bild-Adresse signieren“, „Lese-Adresse signieren“. Dann veröffentlichen.

## Umzug der echten Daten aus Supabase (später, wenn Supabase wieder läuft)

Statt Schritt 3: `pg_dump` des Schemas `public` aus Supabase (mit `--no-owner --no-privileges`), nach `pg-vorspann.sql` einspielen.
Eigene Anleitung folgt.

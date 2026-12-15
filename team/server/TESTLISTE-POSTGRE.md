# Testliste: Team-Portal mit eigenem PostgreSQL und S3 (Stand 02.12.2026)

Zum Abhaken. Geprüft wird das Portal über den TesterProxy mit `DATENBANK = 'postgre'` in `docs/team/konfig.js`
(Datenbank `portal_dev`, Credential „Postgres account“). Bei einem Fehler: Uhrzeit, Register und die Meldung notieren
und in n8n die Ausführung des betroffenen Workflows ansehen (ID reicht, den Rest lese ich per MCP).

> **Wichtig beim Import in n8n (Befund 10.12.2026):** Der Import über die Oberfläche („Import from File…“, Einfügen per Strg+V)
> übernimmt nur Knoten und Verbindungen, **nicht die Workflow-Einstellungen** aus der JSON-Datei – auch nicht in einen neuen, leeren
> Workflow. Nach jedem Import darum im Workflow „…“ → [Settings] von Hand setzen und [Save]:
> - **Timezone: Europe/Berlin** – sonst gilt der n8n-Standard „America/New_York“ und ein Zeitplan läuft 6 Stunden zu spät
>   (der Anhänge-Lauf „03:40“ startete um 09:40);
> - **Error Workflow** (PostgreSQL-Varianten: „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“, siehe A6).
>
> Die Generatoren schreiben beides in `settings` der JSON-Datei; wirksam wird das nur beim Import über die n8n-API.

## A. Vorbereitung

- [x] **A1 Server:** `storage.objects` in `portal_dev` entfernen (war im Vorspann bis heute angelegt; mit ihr schlägt jedes Senden mit Datei fehl):
  ```bash
  psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "drop table if exists storage.objects"
  ```
- [x] **A2 n8n:** zwei neue Workflows aus `team/n8n/out/` importieren (vorher lokal `npm run team:bauen-chat-helfer` und `npm run team:bauen-chat-anhaenge`):
  - `chat-helfer.postgre.workflow.json` → „TEAM: Chat-Helfer (Portal, PostgreSQL)“ (Webhook `team-chat-helfer-pg`)
  - `chat-anhaenge.postgre.workflow.json` → „TEAM: Anhänge (Portal, PostgreSQL, S3)“ (Webhook `team-anhang-pg`, dazu Zeitplan täglich 03:40)
- [x] **A3 n8n:** in beiden prüfen, dass die Credentials gewählt sind: „Postgres account“ (Postgres-Knoten), „OpenAI account“ (Helfer), „S3 account“ (Knoten „… signieren“ bei den Anhängen); Settings → Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ (siehe A6); veröffentlichen.
- [x] **A4 Portal:** TesterProxy läuft (`TesterProxy-Start.bat`), Seite mit **Strg+F5** neu laden (`konfig.js?v=8`).
- [x] **A5 Zugänge:** Codes aus `portal_dev` holen und zwei Fenster öffnen (das zweite als privates Fenster oder anderer Browser):
  ```bash
  psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select mitglied_id, name, rolle, token from team_mitglieder order by name"
  ```
  Fenster 1: Anna (admin) `http://127.0.0.1:8788/team/#z=<Code Anna>`, Fenster 2: Ben (dozent) `…#z=<Code Ben>`.
- [x] **A6 Fehlermeldung (03.12.):** eigener Fehler-Workflow für die PostgreSQL-Entwicklung, meldet per E-Mail (Spam-Bremse wie im „Überwacher“):
  1. lokal bauen (Adressen stehen nicht im Repo): `node team/n8n/bauen-fehler-meldung.mjs --an <Empfänger>[,<weitere>] --von "n8n Portal-Entwicklung <Absender des SMTP-Zugangs>"`
  2. `team/n8n/out/fehler-meldung.postgre.workflow.json` importieren → „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“, Credential „SMTP account“ prüfen, **veröffentlichen** (sonst ist er im Dropdown ausgegraut).
  3. in allen PostgreSQL-Workflows Settings → Error Workflow → diesen wählen → Save (ggf. Publish).

## B. Grundfunktionen (Portal-API)

- [x] **B1** Anna: Übersicht lädt, oben steht keine Fehlermeldung, auch nicht nach 2 Minuten (Hintergrund-Abfragen).
- [x] **B2** Aufgabe anlegen, Ben als Bearbeiter, speichern; ändern; als erledigt markieren.
- [x] **B3** Notiz anlegen, löschen, aus dem Papierkorb wiederherstellen.
- [x] **B4** Projekt anlegen; Arbeitszeit für heute erfassen.

## C. Nachrichten (Posteingang, Webhook `team-msgs-pg`)

- [x] **C1** Anna schreibt Ben eine Nachricht (Text mit Umlauten und Komma).
- [x] **C2** Ben: rotes Nachrichtensymbol erscheint (spätestens nach 60 s oder nach Neuladen), Nachricht öffnen → Symbol wird grau.
- [X] **C3** Ben: „als ungelesen“ → wieder rot.
- [x] **C4** Anna: „Gesendet“ zeigt die Nachricht; Anna bearbeitet den Text → Ben sieht den neuen Text mit „bearbeitet“.
- [x] **C5** Fehlerfall: Nachricht ohne Empfänger senden → Hinweis am Feld, nichts gesendet.

## D. Team-Chat (Webhook `team-chat-pg`)

- [x] **D1** Anna legt eine Gruppe „Test“ mit Ben an; Ben sieht den Chat in der Liste.
- [x] **D2** Anna schreibt mit @Ben (WhatsApp-Haken **nicht** setzen); Ben sieht die Nachricht und die Markierung.
- [x] **D3** Ben antwortet auf Annas Nachricht (Antworten-Knopf); Zitat erscheint, Klick springt zur Nachricht.
- [x] **D4** Smiley-Reaktion setzen und wieder wegnehmen.
- [x] **D5** Anna bearbeitet ihre Nachricht; Ben sieht die geänderte Fassung.
- [x] **D6** Anna fügt Clara hinzu (Chat-Einstellungen); Direktchat Anna ↔ Ben anlegen.

## E. Chat-Helfer (Webhook `team-chat-helfer-pg`, OpenAI, kleine Kosten)

- [x] **E1** Haken „KI korrigieren“, Text mit Fehlern („ich glaube das ich morgen komme“) senden → korrigierte Fassung steht im Feld, zweites Senden schickt sie.
- [x] **E2** 🎙️ Sprachnachricht (ein Satz) aufnehmen, ⏹ → Text steht im Eingabefeld.

## F. Dateien im Chat (Webhook `team-anhang-pg`, Speicher S3)

- [x] **F1** Anna hängt ein Bild (jpg/png) und ein PDF mit Umlaut im Namen an (z. B. „Plan März.pdf“) und sendet.
- [x] **F2** Bildvorschau erscheint im Verlauf (bei beiden), PDF lässt sich öffnen.
- [x] **F3** „⬇ Herunterladen“ speichert die Datei unter dem **Originalnamen** (auch mit Umlaut).
  - [x] **F3a** (nach Neuimport 03.12.) PDF im Browser öffnen, dort „Speichern“: Name mit Umlauten (vorher wurden sie zu `_`).
- [x] **F4** Anna entfernt die Datei und stellt sie wieder her; Ben kann sie **nicht** entfernen.
- [x] **F5** Abgelehnt mit verständlicher Meldung: Datei über 25 MB, Dateiart `.exe` oder `.mp4`.
  (03.12.: 51 MB abgelehnt, Meldung aber nur 2,6 s unten → jetzt Warnung mittig, rötlich, 10 s; erneut prüfen)
- [x] **F6** (Firefox) Dasselbe einmal in Firefox: Bilder sollten laden; Ladekreis bei Videos ist bekannt und kein Thema hier.

## G. Aufräumlauf der Dateien (optional)

- [x] **G1** Eine entfernte Datei künstlich „alt“ machen, dann in n8n im Workflow „TEAM: Anhänge (Portal, PostgreSQL, S3)“ den Zweig ab „Täglich 03:40“ von Hand ausführen:
  ```bash
  psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "update team_anhaenge set status = 'entfernt', entfernt_am = now() - interval '31 days' where name = 'Plan März.pdf'"
  ```
  Erwartet: „Aufräumen fertig“ meldet `geloescht: 1, vermerkt: 1`; die Datei ist im Speicher weg (Link geht nicht mehr).
  - [ ] **G1a** (nach Neuimport 03.12.) Zu alte Datei wiederherstellen: erst **im Portal entfernen**, dann nur das Datum altern
    (nicht den Status per SQL setzen – sonst bleibt die Kurzfassung an der Nachricht alt und das Portal zeigt die Datei weiter an):
    ```bash
    psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "update team_anhaenge set entfernt_am = now() - interval '31 days' where name = '<Name>.pdf'"
    ```
    Dann „Wiederherstellen“ → Meldung „Diese Datei lässt sich nicht mehr wiederherstellen.“ (vorher „Failed query: SELECT …“).

## H. Social Media (schon getestet, kurz gegenprüfen)

- [x] **H1** Register lädt (Kalender, Ideen); Idee anlegen; Video hochladen (Chrome), ansehen, herunterladen, freigeben, löschen.
- [x] **H2** (03.12.) Vorher in n8n `team/n8n/out/social-kommentare.postgre.workflow.json` importieren → „TEAM: Social-Kommentare (Portal, PostgreSQL)“ (Webhook `team-social-kommentare-pg`), Credential „Postgres account“, Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ (siehe A6), veröffentlichen; Portal mit Strg+F5 (`konfig.js?v=8`).
  Kalender: am Eintrag „💬 Kommentar“ oder im Editor des Beitrags „💬 Kommentare“ → Kommentar schreiben, „Nur kommentieren“ → erscheint am Eintrag (💬 1); „Änderung wünschen“ → Beitrag geht auf „In Arbeit“; Ben sieht beide nach Neuladen.
  (Bei veröffentlichten Beiträgen bietet das Portal „Änderung wünschen“ gar nicht an; die Sperre in der Datenbank prüft der automatische Test.)
- [x] **H3** (03.12.) Öffentliche Medien. Vorher:
  1. Server: neue Tabelle in `portal_dev` anlegen (Datei `supabase/team_social_medien.sql` auf den Server bringen):
     `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f team_social_medien.sql`
  2. n8n: `team/n8n/out/social.postgre.workflow.json` neu importieren (über „TEAM: Social-Upload (PostgreSQL, S3)“, Credentials wie bisher, veröffentlichen); Portal mit Strg+F5.

  Social Media → Karte „🌐 Öffentliche Medien für Beiträge“ → „+ Medium hochladen“ (oder im Video-Dialog „Fertig für einen Beitrag (öffentlich)“), ein .jpg und ein .mp4 (je bis 300 MB)
  → nach dem Upload steht die URL `https://hm-storage.de/TeamPortalDB/social-medien/JJJJ/MM/med_…` im Dialog, „URL kopieren“; das Medium erscheint in der Liste mit Datum, Name und URL.
  Die URL im privaten Browserfenster öffnen (ohne Anmeldung): Bild bzw. Video erscheint. URL im Beitrag ins Feld „Medien“ einfügen → Vorschau im Editor.
  Ben (dozent) sieht Annas Medium, aber ohne „Löschen“; Ben löscht sein eigenes; Anna (admin) löscht Bens → danach liefert die URL 404.
  Gegenprobe: .png im öffentlichen Weg → Meldung „Instagram nimmt Bilder nur als JPEG“. Der private Weg (Rohmaterial) arbeitet wie in H1.
- [x] **H4** (03.12.) Social-Hintergrundläufe als PostgreSQL-Varianten (gesperrt, **keine** Testläufe). Bauen: `node team/n8n/bauen-social-hintergrund.mjs`. Importiert:
  „SOCIAL: Freigabe-Erinnerung täglich (Momentum, PostgreSQL)“ und „SOCIAL: Plan & Änderungen (intern, Claude, PostgreSQL)“ (Webhook `social-plan-luecken-intern-pg`);
  je Credential „Postgres account“ an den Knoten „…: Datenbank“, Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“, veröffentlicht.
  Jeder Lauf bricht im Knoten „VORLÄUFIG gesperrt“ ab und meldet das per E-Mail (die Erinnerung täglich 08:31 → eine Mail am Tag).
- [x] **H5** (03.12., importiert) Veröffentlicher Instagram als PostgreSQL-Variante (gesperrt, **keine** Testläufe). Quelle: Export der Live-Fassung „SOCIAL: Veröffentlicher Instagram (Momentum)“
  in `team/n8n/social-veroeffentlicher-instagram.vorlage.json`. Importieren: `out/social-veroeffentlicher-instagram.postgre.workflow.json` → „SOCIAL: Veröffentlicher Instagram (Momentum, PostgreSQL)“.
  Credential „Postgres account“ an den sechs Knoten „…: Datenbank“ prüfen (Instagram- und Telegram-Knoten behalten ihre Zugänge), Error Workflow wie oben.
  Veröffentlichen nur, wenn alle 15 Minuten eine Sperr-Meldung in Kauf genommen wird (die Spam-Bremse schickt nach den ersten Mails nur noch etwa alle 6 Stunden eine);
  sonst importieren und erst zum Test veröffentlichen.
  Vor dem echten Test (postet auf das echte Instagram-Konto): Telegram-Knoten melden an Timos Chat – ggf. vorher umstellen.

## I. Diktat (Webhook `team-diktat-pg`, OpenAI, kleine Kosten)

Vorher:
1. Server: prüfen, ob die Tabelle da ist: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "\d team_diktate"`.
   Fehlt sie: Datei `supabase/team_diktate.sql` auf den Server bringen und mit `-f team_diktate.sql` ausführen.
2. n8n: `team/n8n/out/diktat.postgre.workflow.json` importieren → „TEAM: Diktat (PostgreSQL)“; Credential „Postgres account“ an „Mitglied prüfen“ und
   „Diktate (Datenbank)“, „OpenAI account“ an den beiden OpenAI-Knoten; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; veröffentlichen.
   Portal mit Strg+F5 (`konfig.js?v=9`).

- [x] **I1** Anna (admin): Register Diktat → kurze Aufnahme (ein, zwei Sätze), ⏹ → bereinigter Text und Zusammenfassung erscheinen; die Aufnahme steht unter „Letzte Diktate“.
- [x] **I2** „Ganzes Transkript“ öffnen → Text und Rohtranskript; „Neu zusammenfassen“ mit einer Vorlage (z. B. Aufgaben) → neue Zusammenfassung, **keine** zweite Zeile in der Liste.
- [x] **I3** Haken „KI darf lesen“ an und wieder aus (bleibt nach Neuladen so). Zuordnen zu einer Verkaufschance braucht die Liste aus der Vertriebs-API (noch Supabase, siehe K) und kann darum noch scheitern.
- [x] **I4** Ben (dozent) sieht das Register Diktat, aber **nicht** Annas Aufnahme. Clara (team) sieht das Register gar nicht (so gewollt: Diktat, Vertrieb, WhatsApp nur für admin, dozent, vertrieb).
- [x] **I5** Anna löscht die Aufnahme → verschwindet aus der Liste.
- [x] **I6** (optional) Längere Aufnahme mit Computerton (über 1 Minute): Stücke kommen an, am Ende eine Zusammenfassung, eine Zeile in der Liste.

## J. Anmelden, Abmelden, Person wechseln (Portal, unabhängig von der Datenbank)

Portal mit Strg+F5 neu laden (`konfig.js?v=9`, `index.html` geändert).

- [x] **J1** Oben rechts auf Bild/Name klicken → Menü mit Name und Rolle, „✏️ Meine Daten ändern“, „🔗 Mein Link kopieren“, „⎋ Abmelden“. Klick daneben oder Esc schließt es.
- [x] **J2** „Meine Daten ändern“ öffnet den Dialog „Meine Daten“; „Mein Link kopieren“ meldet „Dein persönlicher Link ist kopiert“. (03.12.: Link zeigte auf die öffentliche Adresse statt auf den Testserver → korrigiert, bitte nochmal)
- [x] **J3** Als Clara angemeldet: in der Adresszeile im selben Tab Bens Link (`…/team/#z=<Code Ben>`) eingeben, Enter → Seite lädt neu, oben steht Ben. (03.12.: blieb bei Clara → korrigiert, bitte nochmal)
- [x] **J4** „Abmelden“ → Anmeldeseite mit „Du bist abgemeldet …“; Bens Code ins Feld einfügen, „Anmelden“ → Ben ist angemeldet. Neu laden (F5) bleibt bei Ben.
- [x] **J5** Abmelden mit offenem, geändertem Dialog (z. B. Aufgabe bearbeitet, nicht gespeichert) → Rückfrage „ungespeicherte Änderungen“.
- [x] **J6** Handy-Breite (schmales Fenster): Name/Menü passt, Rolle ausgeblendet, Menü vollständig sichtbar.

## K. Was noch an Supabase hängt (Fehler hier sind erwartet)

ChatGPT-Werbung, KI Office, Klassenbuch, Webseiten-Statistik.
Diese Register zeigen Fehler oder „Zugang ungültig“, bis sie umgestellt sind. **Nicht erwartet** ist eine solche Meldung im Hintergrund
auf der Übersicht, im Posteingang oder im Chat (das wäre ein Fehler, bitte melden).

## L. Vertrieb (Webhook `team-vertrieb-pg`, Daten im **echten** Twenty)

Die PostgreSQL-Variante prüft nur das Mitglied in portal_dev; Chancen, Kontakte und Notizen liegen weiter im echten Twenty
(twenty.hm-storage.de, ein Test-Twenty gibt es nicht). Alles, was hier gespeichert wird, landet also wirklich dort.
Darum nur mit eigens angelegten Test-Datensätzen schreiben und sie danach in Twenty wieder löschen.

Vorher:
1. n8n: `team/n8n/out/vertrieb.postgre.workflow.json` importieren → „TEAM: Vertrieb-Pipeline (Twenty, PostgreSQL)“; Credential „Postgres account“ an
   „Mitglied prüfen“, „Twentyapi“ an „Twenty“ und „Twenty 2“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; veröffentlichen.
2. Portal mit Strg+F5 (`konfig.js?v=10`).

- [x] **L1** Anna (admin): Register Vertrieb → Pipeline lädt mit allen Chancen (Zahl unten „… Verkaufschancen in Twenty“ wie in Twenty), Zuständig-Liste gefüllt.
- [x] **L2** Übersicht → Reiter Vertrieb: Zahlen erscheinen (gleiche Quelle wie L1).
- [x] **L3** „+ Verkaufschance“ mit **neuem** Kontakt: Name „TEST Portal-PG (löschen)“, Vorname „Test“, Nachname „PG“, ohne E-Mail → „In Twenty gespeichert“;
  die Chance steht in der Pipeline, „In Twenty öffnen ↗“ zeigt sie mit dem neuen Kontakt.
- [x] **L4** Diese Chance per Ziehen in eine andere Spalte verschieben → bleibt nach ↻ dort.
- [x] **L5** Chance öffnen → Aktivität (Anruf) mit kurzem Text speichern → erscheint im Verlauf; in Twenty hängt die Notiz an Chance **und** Kontakt.
- [x] **L6** Im Dialog „Vorhandenen Kontakt aus Twenty suchen“: zwei Buchstaben eingeben → Treffer erscheinen (danach Abbrechen).
- [x] **L7** Register Diktat: **erst eine neue kurze Aufnahme machen** (⏹ → Text erscheint), dann unter „Lead aus der Pipeline wählen“ „TEST“ eintippen und „TEST Portal-PG (löschen)“ anklicken → „Als Aktivität in Twenty speichern“ → Meldung „Aktivität bei … gespeichert“, in Twenty hängt die Notiz an der Chance.
  (04.12.: Knopf blieb grau – er wird erst mit einem frischen Aufnahme-Ergebnis klickbar; ältere Aufnahmen aus „Letzte Diktate“ zählen nicht. So schon in der Supabase-Fassung.)
- [x] **L8** Clara (team) sieht das Register Vertrieb nicht; Ben (dozent) sieht es und kann die Liste laden.
- [x] **L9** Aufräumen: in Twenty die Chance „TEST Portal-PG (löschen)“, den Kontakt „Test PG“ und die Notizen löschen.

## M. WhatsApp-Inbox (Webhook `team-inbox-pg`, nur Testgespräche)

Die WhatsApp-Nummer selbst bleibt bei Meta auf dem bisherigen Eingang (Supabase); in portal_dev gibt es darum nur Testgespräche.
Deren Nummern sind ungültig (+49 0…): Meta nimmt das Senden zwar an (ein Haken), stellt aber nichts zu; an echte Personen geht nichts.

Vorher:
1. Server: `team/server/pg-testdaten-whatsapp.sql` hinbringen und ausführen:
   `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-whatsapp.sql` (kann wiederholt werden, setzt die Testgespräche zurück).
2. n8n: `team/n8n/out/wa-inbox.postgre.workflow.json` importieren → „TEAM: WhatsApp-Inbox (Portal, PostgreSQL)“; Credential „Postgres account“ an allen
   Datenbank-Knoten (Mitglied prüfen, Gespräche laden, Letzte Nachrichten, Gespräch laden, Nachrichten laden, Gespräch zum Senden, Ausgang speichern,
   Modus setzen, Status setzen, WhatsApp abwählen), „Whatsapp Momentum“ an „WhatsApp senden“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; veröffentlichen.
3. Portal mit Strg+F5 (`konfig.js?v=11`).

- [x] **M1** Anna (admin): Register WhatsApp, Filter oben auf „Offen“ (das Portal merkt sich den zuletzt gewählten Filter; unter „Mensch“ fehlt Anna, weil ihr Bot aktiv ist) → zwei Gespräche: „Test Anna (offenes Fenster)“ oben (letzte Nachricht „🎤 Sprachnachricht“), darunter „Test Bernd (Fenster zu)“.
- [x] **M2** „Test Anna“ öffnen → Verlauf mit drei Nachrichten (Kunde, Bot, Sprachnachricht).
- [x] **M3** In „Test Anna“ eine Antwort schreiben und senden → erscheint im Verlauf mit einem Haken (Meta hat sie angenommen; dass es die Nummer nicht gibt,
  meldet Meta erst später als Status an den Eingang A, der noch an Supabase hängt – darum bleibt es bei einem Haken). Danach ist der Bot bei Anna pausiert.
  (04.12.: so beobachtet; Meta prüft beim Senden nur das Format der Nummer.)
- [x] **M4** „Test Bernd“ öffnen → Antworten ist gesperrt bzw. Senden meldet „älter als 24 Stunden“.
- [x] **M5** Bei „Test Anna“ Bot pausieren und wieder einschalten → Anzeige wechselt, bleibt nach Neuladen.
- [x] **M6** „Test Anna“ als erledigt markieren und wieder öffnen (offen) → bleibt nach Neuladen.
- [x] **M7** Aufgabe für Ben anlegen, Haken „automatisch per WhatsApp informieren“ **aus** → Speichern ohne Fehlermeldung.
  Kontrolle auf dem Server (per SSH):
  `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select id, mitglied_id, aufgabe_id, titel, status, fehler, erstellt from kom_benachrichtigungen order by id desc limit 3;"`
  → oberste Zeile = die neue Aufgabe: `uebersprungen`, „im Portal abgewählt von mitglied:…“. Bleibt sie `offen`, kam die Abwahl nicht an (Fehler).
  Gibt es keine Zeile zur Aufgabe, hat Ben keine WhatsApp-Freigabe (dann fehlt auch der Haken) → siehe nächste Zeile.
  Der Haken erscheint nur, wenn Ben WhatsApp erlaubt und eine Nummer hat; in portal_dev vorher (ungültige Nummer, es wird nichts gesendet –
  die Warteschlange in portal_dev arbeitet ohnehin kein Workflow ab): `update team_mitglieder set whatsapp_ok = true, telefon = '+490000000003' where name = 'Ben';`
- [x] **M8** Clara (team) sieht das Register WhatsApp nicht; Ben (dozent) sieht es und kann die Liste laden.

## N. WhatsApp an Team bei neuer Aufgabe (zeitgesteuert, jede Minute)

Der Workflow holt jede Minute die offenen Einträge aus `kom_benachrichtigungen` (die legt der Trigger beim Zuweisen einer Aufgabe an,
siehe M7) und schickt die Meta-Vorlage „neue_aufgabe“. Er sendet **wirklich** über Meta – darum vorher sicherstellen, dass in portal_dev
nur Testnummern eine WhatsApp-Einwilligung haben.

Vorher:
1. Server, Kontrolle: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select name, telefon, whatsapp_ok from team_mitglieder where whatsapp_ok;"`
   → nur Ben mit `+490000000003` (aus M7). Steht dort eine echte Nummer: **nicht weitermachen**, erst melden.
2. n8n: `team/n8n/out/wa-team.postgre.workflow.json` importieren → „KOM: WhatsApp an Team bei neuer Aufgabe (PostgreSQL)“; Credential „Postgres account“
   an „Warteschlange holen“ und „Ergebnis melden“, „Whatsapp Momentum“ an „Vorlage geprüft?“ und „Vorlage senden“;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; veröffentlichen.
   (Den Live-Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“ nicht anfassen.)

Kontrolle jeweils auf dem Server:
`psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select id, mitglied_id, titel, status, versuche, fehler, gesendet from kom_benachrichtigungen order by id desc limit 5;"`

- [x] **N1** Nach höchstens zwei Minuten: Einträge, die vorher `offen` waren (z. B. die Gegenprobe aus M7), stehen auf `gesendet` mit Zeitpunkt in `gesendet`.
- [x] **N2** Anna legt eine neue Aufgabe für Ben an, Haken „automatisch per WhatsApp informieren“ **an** → zuerst `offen`, nach höchstens zwei Minuten `gesendet`, versuche = 1.
- [x] **N3** Anna legt eine Aufgabe für Clara an (keine Einwilligung) → Eintrag `uebersprungen`, fehler „kein Empfänger mit WhatsApp-Einwilligung“.
  (Der Haken ist für Clara aus und ausgegraut; der Eintrag kann auch „im Portal abgewählt“ heißen – beides in Ordnung.)
- [x] **N4** n8n: In den Ausführungen des neuen Workflows erscheinen keine Fehler (jede Minute ein grüner Lauf; die Einstellung „erfolgreiche Läufe nicht speichern“
  übernimmt der Import offenbar nicht). Der Fehler-Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ läuft dabei alle 15 Minuten grün –
  das ist der absichtlich gesperrte „SOCIAL: Veröffentlicher Instagram (Momentum, PostgreSQL)“ und wird nicht gemeldet.
- [x] **N5** Aufräumen: den neuen Workflow wieder **unpublishen**: öffnen → Menü ⋯ neben „Publish“ → „Unpublish“ (er läuft sonst jede Minute weiter).

## O. WhatsApp-Vorlage senden (Webhook `team-inbox-vorlage-pg`, nur Testgespräche)

Ist das 24-Stunden-Fenster eines Gesprächs zu, erlaubt WhatsApp nur bei Meta freigegebene Vorlagen. Getestet wird mit „Test Bernd (Fenster zu)“
aus Abschnitt M; dessen Nummer ist ungültig, an echte Personen geht nichts. Die Handy-App nutzt weiter den bisherigen Workflow (Supabase).

Vorher:
1. Falls nötig, die Testgespräche zurücksetzen: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-whatsapp.sql`.
2. n8n: `team/n8n/out/wa-vorlage.postgre.workflow.json` importieren → „TEAM: WhatsApp-Vorlage senden (App, PostgreSQL)“; Credential „Postgres account“ an
   „Mitglied prüfen“, „Gespräch laden“ und „Ausgang speichern“, „Whatsapp Momentum“ an „WhatsApp senden“;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**. (Den Live-Workflow ohne „PostgreSQL“ nicht anfassen.)
3. Portal mit Strg+F5 (`konfig.js?v=12`).

- [x] **O1** Anna (admin): Register WhatsApp → „Test Bernd (Fenster zu)“ öffnen → statt des freien Textfelds erscheint der Knopf „📋 Vorlage auswählen“.
  Anklicken, „Rückfrage zur Anfrage“ wählen, Vorname „Bernd“, Thema „Test“ → senden. Erwartet: grüne Meldung in der Mitte „✓ Vorlage gesendet. Sobald die Person antwortet, …“ (10 s, mit ✕ schließbar),
  die Vorlage steht im Verlauf (ein Haken, wie bei M3). Kommt stattdessen „Nicht gesendet: Diese Vorlage ist bei Meta (noch) nicht freigegeben.“,
  ist die Vorlage bei Meta nicht freigegeben – bitte melden (der Weg bis zu Meta ist dann trotzdem geprüft).
- [x] **O2** Kontrolle auf dem Server:
  `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select nachricht_id, absender, left(text, 50) as text, status from kom_nachrichten where konversation_id = 'wa:490000000002' order by zeit desc limit 2;"`
  → oberste Zeile: `absender` = mitglied:…, Text „Hallo Bernd, zu deiner Anfrage …“, `status` = gesendet.
- [x] **O3** Strg+F5, Gespräch wieder öffnen → die Vorlage steht weiter im Verlauf, und es erscheint wieder nur „Vorlage auswählen“, kein freies Textfeld:
  Freie Nachrichten erlaubt WhatsApp nur bis 24 Stunden nach der letzten Nachricht **des Kunden**; eine eigene Vorlage ändert daran nichts, erst Bernds Antwort.
- [x] **O4** n8n: In den Ausführungen von „TEAM: WhatsApp-Vorlage senden (App, PostgreSQL)“ keine Fehler. Der Workflow darf danach veröffentlicht bleiben
  (er läuft nur, wenn das Portal ihn aufruft).

## P. WhatsApp-Eingang und Bot (Workflows A und B, Webhook `wa-eingang-pg`, nur simuliert)

Meta schickt weiter an den Live-Eingang (Supabase). An `wa-eingang-pg` schickt nur Claude Testnachrichten mit `node team/server/wa-test.mjs`,
signiert mit einem eigenen **TEST**-App-Secret (zufällig erzeugt, liegt nur lokal in `team/server/wa-test.hide.json` und in portal_dev).
Der Bot antwortet wirklich: OpenAI wird gefragt, die Antwort geht über Meta an die (ungültige) Testnummer, Hinweise gehen per Telegram **an Timo**
(vorher Bescheid geben). Die Übergabe an Twenty ist in dieser Variante **aus** (`crm_aus`), sie wird nur geplant.

Vorher:
1. Claude: `node team/server/wa-test.mjs sql` → `team/server/wa-test.hide.sql` (TEST-Secret, Verify-Token, Prompt und Wissen des Bots aus `kommunikation/agent/`).
   Die Datei wie `pg-testdaten-whatsapp.sql` auf den Server kopieren, ausführen, danach dort löschen (sie enthält das TEST-Secret):
   `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f wa-test.hide.sql` → am Ende vier Zeilen `wa_app_secret`, `wa_prompt`, `wa_verify_token`, `wa_wissen`.
2. Testgespräche zurücksetzen: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-whatsapp.sql`.
3. n8n: **zuerst B** `team/n8n/out/wa-antwort.postgre.workflow.json` importieren → „KOM: WhatsApp Antwort (Workflow B, PostgreSQL)“; Credentials prüfen:
   „Postgres account“ an allen Datenbank-Knoten, „OpenAI account“ an „KI fragen“, „Whatsapp Momentum“ an „WhatsApp senden“, „Telegram Dialyse“
   an „Telegram an Timo“ und „Telegram: neuer Pipeline-Kontakt“, „Twentyapi“ an den Twenty-Knoten (laufen nicht); Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“;
   **Publish**. Dann Claude Bescheid geben: Claude trägt die ID von B in Workflow A ein und baut A neu.
4. n8n: danach **A** `team/n8n/out/wa-eingang.postgre.workflow.json` importieren → „KOM: WhatsApp Eingang (Workflow A, PostgreSQL)“; „Postgres account“
   an allen Datenbank-Knoten; Error Workflow wie oben; **Publish**. (Die Live-Workflows A und B ohne „PostgreSQL“ nicht anfassen.)

Claude schickt die Nachrichten und meldet, was zurückkam; du prüfst Portal, Server und n8n.
Kontrolle auf dem Server: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select konversation_id, richtung, absender, left(text, 60) as text, status from kom_nachrichten where konversation_id like 'wa:4900000000%' order by zeit desc limit 6;"`

- [x] **P1** Verifizierung (`wa-test.mjs verify`): richtiges Token → 200 mit Challenge, falsches → 403.
- [x] **P2** Falsche Signatur (`wa-test.mjs falsch 490000000009 Hallo`) → 401, in portal_dev entsteht nichts.
- [x] **P3** Erstkontakt „Hallo“ von 490000000009 → neues Gespräch im Portal (Register WhatsApp), darin die feste Begrüßung des Bots (absender ki);
  Telegram an Timo „💬 Neue WhatsApp-Anfrage“.
- [x] **P4** Frage von Anna (490000000001), z. B. „Was kostet der KI-Kurs?“ → KI-Antwort im Verlauf (ohne Preis, mit Hinweis aufs Fördervorgespräch);
  in n8n bei B im Knoten „Nachbereitung“: `crm.aktion` = nichts, `crm.grund` nennt `crm_aus`. In Twenty entsteht nichts.
- [x] **P5** Anna: „Bitte ruft mich an“ → Bot gibt ab: Gespräch steht im Portal unter „Mensch“ (rot wartend), Telegram „🙋 WhatsApp: Mensch gewünscht“.
  Eine weitere Nachricht von Anna bekommt **keine** Bot-Antwort mehr.
- [x] **P6** Bernd (490000000002, Modus Mensch) schreibt → Nachricht steht im Verlauf, keine Bot-Antwort.
- [x] **P7** Dieselbe Nachricht noch einmal (gleiche wamid; Claude schickt sie doppelt) → steht nur einmal im Verlauf, B läuft nicht noch einmal.
- [x] **P8** Status: Claude schickt „delivered“ und „read“ zur letzten Bot-Antwort → im Portal zwei Haken bzw. gelesen.
- [x] **P9** Ben (Team, 490000000003) schreibt „/kunde“ → Antwort „Kundenansicht an …“; danach „/team“ → „Teamansicht an …“.
  Eine normale Frage von Ben geht an den Portal-Assistenten; der hängt noch an Supabase und kennt Bens portal_dev-Token nicht –
  eine Fehlermeldung als Antwort ist hier erwartet.
- [x] **P10** n8n: In den Ausführungen von A und B (PostgreSQL) keine roten Läufe. Danach beide wieder **unpublishen**.

## Q. WhatsApp-Nachfassen (zeitgesteuert werktags 10:30, nur Testgespräche, von Hand gestartet)

Der Workflow fasst still gewordene WhatsApp-Leads nach: Stufe 1 nach 14 Tagen, Stufe 2 nach 21 Tagen per Meta-Vorlage, Stufe 3 (70 Tage) nur als Hinweis
ans Vertriebsteam im Posteingang; wer abgelehnt hat, wird gesperrt. Er sendet **wirklich** über Meta, darum nur mit den Testgesprächen
(ungültige Nummern, nach +49 folgt eine 0). **Nicht publishen**: Er wird nur von Hand gestartet, sonst liefe er werktags um 10:30 allein.

Vorher:
1. Server: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-nachfassen.sql` → Kontrolle listet die sechs Testgespräche (Lisa, Max, Nina, Olaf, Sara, Uwe).
2. Server, Kontrolle: Wer könnte sonst noch angeschrieben werden? Erwartet: **nur** Nummern, die mit `+490` beginnen. Steht dort eine echte Nummer: **nicht weitermachen**, erst melden.
   `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select konversation_id, telefon_e164, letzte_kunde_am from kom_konversationen where kanal = 'whatsapp' and marke = 'momentum' and status <> 'erledigt' and einwilligung <> 'widerrufen' and letzte_kunde_am between now() - interval '100 days' and now() - interval '14 days';"`
3. n8n: `team/n8n/out/wa-nachfassen.postgre.workflow.json` importieren → „TEAM: WhatsApp-Nachfassen (automatisch, PostgreSQL)“; Credential „Postgres account“
   an allen Datenbank-Knoten (Gespräche holen, Nachrichten holen, Protokoll holen, Versand speichern, Lead sperren, Vertrieb holen, Hinweis in Posteingang),
   „Whatsapp Momentum“ an „WhatsApp senden“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“. **Nicht** publishen.
   (Den Live-Workflow „TEAM: WhatsApp-Nachfassen (automatisch)“ nicht anfassen.)

Kontrolle auf dem Server:
`psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select konversation_id, aktion, details, erstellt from kom_audit where konversation_id like 'wa:49000000002%' order by erstellt desc limit 8;"`

- [x] **Q1** n8n: Workflow öffnen → „Execute workflow“. Erwartet: grüner Lauf; im Knoten „Fällige bestimmen“ fünf Items: zweimal `senden` (Lisa Stufe 1 mit Vorlage
  `nachfassen_interesse`, Max Stufe 2 mit `termin_angebot`), zweimal `sperren` (Nina, je ein Item für Sperre und Protokoll), einmal `vorschlag` (Olaf).
  Sara (sensibel) und Uwe (wartet auf uns) kommen nicht vor.
- [x] **Q2** Server: In `kom_audit` je ein neuer Eintrag `nachfassen` für Lisa (stufe 1) und Max (stufe 2), `nachfassen_sperre` für Nina, `nachfassen_vorschlag` für Olaf.
  Im Portal (Register WhatsApp) steht bei Lisa und Max die Nachfass-Nachricht als letzte Nachricht (absender system).
- [x] **Q3** Server: Nina ist gesperrt: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select einwilligung, einwilligung_am from kom_konversationen where konversation_id = 'wa:490000000023';"`
  → `widerrufen` mit Zeitpunkt.
- [x] **Q4** Portal: Anna (admin) hat im Posteingang die Nachricht „**WhatsApp-Lead seit 10 Wochen still:** Test Olaf (Stufe 3) (+490000000024) …“ (Absender: Team-Portal).
  Dieselbe Nachricht haben alle aktiven Menschen mit Rolle admin oder vertrieb.
- [x] **Q5** n8n: noch einmal „Execute workflow“. Erwartet: grüner Lauf, „Fällige bestimmen“ liefert nur `{ art: 'nichts' }` (Lisa und Max haben gerade eine Nachricht
  bekommen, Nina ist gesperrt, Olaf hat seinen Hinweis); es entstehen keine neuen Einträge in `kom_audit` und keine zweite Posteingangs-Nachricht.
- [x] **Q6** Aufräumen: nichts zu tun (der Workflow ist nicht veröffentlicht). Die Testgespräche können bleiben; `pg-testdaten-nachfassen.sql` setzt sie bei Bedarf zurück.

## R. Karsten-Brücke (Webhook `vertrieb-reaktivierung-antwort-pg`, nur simuliert)

Antwortet ein alter Lead auf eine Reaktivierungs-Mail, ruft GoHighLevel die Brücke auf; sie legt über die Portal-API eine Aufgabe für Karsten an.
GoHighLevel ruft weiter die Live-Brücke (Supabase). An die PostgreSQL-Variante schickt nur Claude Testaufrufe mit `node team/server/reakt-test.mjs`
und einem eigenen TEST-Secret (steht schon in der Importdatei). Karsten (Test) hat keine Handynummer: Es geht keine WhatsApp raus.

Vorher:
1. Server: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-reaktivierung.sql` → Kontrolle zeigt `m_karsten` (Karsten (Test), aktiv) und `agent-claude` mit `hat_code = t`.
2. n8n: Die Portal-API „TEAM: Portal-API v2 (PostgreSQL, Agenten)“ (Webhook `team-api-v2-pg`) muss veröffentlicht sein.
3. n8n: `team/n8n/out/reaktivierung-antwort.postgre.workflow.json` importieren → „VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe (PostgreSQL)“; Credential „Postgres account“
   an „Agenten-Token holen“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**. (Die Live-Brücke ohne „PostgreSQL“ nicht anfassen.)
   Dann Claude Bescheid geben.

Claude schickt die Aufrufe und meldet, was zurückkam; du prüfst im Portal (mit `konfig.js` auf `postgre`).

- [x] **R1** Falsches Secret (`reakt-test.mjs falsch`) → 401 „Kein gültiges Secret …“; im Portal entsteht nichts.
- [x] **R2** Aufruf „Testlead“, „Test GmbH“, Tag `reakt_2026-12_s1`, Kontakt `TEST_R1` → 200 mit `aufgabe_id` und `zustaendig: m_karsten`.
  Portal, Reiter Aufgaben: neue Aufgabe „Reaktivierung: Testlead, Test GmbH hat geantwortet (QCG) – anrufen“, Projekt Vertrieb, Bearbeiter **Karsten (Test)**
  (nicht „Claude“!), Prio 2, fällig heute, erstellt von Claude. In der Beschreibung der Link zum GoHighLevel-Kontakt `TEST_R1`.
- [x] **R3** Derselbe Aufruf gleich noch einmal → 200 mit `uebersprungen: doppelt`; keine zweite Aufgabe.
- [x] **R4** Aufruf mit Tag `reakt_2026-12_gesperrt` (Kontakt `TEST_R2`) → 200 mit `uebersprungen: gesperrt`; keine Aufgabe.
- [x] **R5** Aufruf mit Tag `reakt_2026-12_s2a` (Kontakt `TEST_R3`) → Aufgabe mit „(FBW)“ im Titel.
- [x] **R6** n8n: keine roten Läufe der neuen Brücke; danach **unpublishen**. Die Test-Aufgaben können bleiben (`pg-testdaten-reaktivierung.sql` löscht sie).

## S. Bot-Wissen laden (von Hand, schreibt nur in portal_dev)

Der Workflow holt Prompt und Wissen des WhatsApp-Bots aus GitHub (`kommunikation/agent/` auf Branch main) und schreibt beides nach `kom_einstellungen`
(`wa_prompt`, `wa_wissen`). Workflow B liest es bei jeder Kundenfrage. Für Testliste P hatte Claude das Wissen über `wa-test.hide.sql` eingespielt;
das übernimmt künftig dieser Workflow.

Vorher:
1. n8n: `team/n8n/out/wa-wissen.postgre.workflow.json` importieren → „KOM: Bot-Wissen laden (manuell, PostgreSQL)“; Credential „Postgres account“ an
   „In Datenbank speichern“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“. **Nicht** publishen (er hat nur einen Start von Hand).
   (Den Live-Workflow „KOM: Bot-Wissen laden (manuell)“ nicht anfassen.)

Kontrolle auf dem Server:
`psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select schluessel, length(wert) as zeichen, geaendert from kom_einstellungen where schluessel in ('wa_prompt', 'wa_wissen') order by 1;"`

- [x] **S1** n8n: „Execute workflow“ → grüner Lauf; der Knoten „Ergebnis“ zeigt `ok: true` und die Längen von prompt und wissen (je einige tausend Zeichen).
- [x] **S2** Server: Kontrolle oben → zwei Zeilen, `geaendert` = jetzt, `zeichen` wie in S1.
- [x] **S3** Server: Andere Einstellungen sind noch da: `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select schluessel from kom_einstellungen order by 1;"`
  → u. a. `wa_app_secret` (TEST-Secret aus Testliste P) ist weiter vorhanden.
- [x] **S4** n8n: noch einmal „Execute workflow“ → grün; Kontrolle oben zeigt weiterhin genau zwei Zeilen (ersetzt, nicht doppelt).

## T. Portal-Assistent (Webhook `team-assistent-pg`, Knopf „Assistent“ im Portal und Team-Weg von Workflow B)

Der Assistent liest alle Portaldaten mit `team_laden()` aus portal_dev und fragt OpenAI (kostet wenige Cent je Frage). Er ändert nichts in der Datenbank.
Das Portal wählt den Assistenten jetzt wie die anderen Endpunkte nach `DATENBANK` in `docs/team/konfig.js`.

Abkürzungen in diesem Abschnitt:
- **A-PG** = „KOM: WhatsApp Eingang (Workflow A, PostgreSQL)“, ID `TfFxiZXSZfmBae5E`: nimmt die (simulierten) WhatsApp-Nachrichten an und ruft B-PG auf.
- **B-PG** = „KOM: WhatsApp Antwort (Workflow B, PostgreSQL)“: beantwortet die Nachrichten; bei Teammitgliedern fragt er den Portal-Assistenten.
  B-PG fragt jetzt `team-assistent-pg` statt des Live-Assistenten.
- Beide stammen aus Testliste P. Die Live-Workflows „KOM: WhatsApp Eingang (Workflow A)“ und „KOM: WhatsApp Antwort (Workflow B)“ nicht anfassen.

Vorher:
1. n8n: `team/n8n/out/portal-assistent.postgre.workflow.json` importieren → „TEAM: Portal-Assistent (Fragen zu Firma und Portal, PostgreSQL)“;
   „Postgres account“ an „Team-Daten laden“, „OpenAI account“ an „OpenAI fragen“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“;
   **Publish**. (Den Live-Workflow „TEAM: Portal-Assistent (Fragen zu Firma und Portal)“ nicht anfassen.)
2. n8n: In B-PG im Knoten „Portal-Assistent fragen“ die URL auf `https://n8n.hm-storage.de/webhook/team-assistent-pg` ändern
   (so steht es jetzt in `team/n8n/out/wa-antwort.postgre.workflow.json`). Von Hand geändert behält B-PG seine ID; A-PG ruft B-PG über diese ID auf
   und muss deshalb nicht neu gebaut werden. Speichern.
   (B-PG darf schon jetzt nur von Workflows desselben Besitzers aufgerufen werden: `callerPolicy: workflowsFromSameOwner`, geprüft am 07.12.2026.)
3. Portal über den Proxy mit `DATENBANK = 'postgre'` öffnen (wie bei den anderen Testlisten): Anna `http://127.0.0.1:8788/team/#z=<Code Anna>`,
   Ben `…#z=<Code Ben>`.

- [x] **T1** Anna: im Reiter Notizen eine Notiz im Projekt „Firmenwissen“ anlegen, z. B. Titel „Aktuelles“, Inhalt „Kursstart am 12.01.2027“.
  Dann Knopf „Assistent“ unten rechts: „Wann ist Kursstart?“ → Antwort nennt den 12.01.2027 (das Wissen kommt aus portal_dev).
  n8n: grüner Lauf in „TEAM: Portal-Assistent (…, PostgreSQL)“, im Live-Assistenten kein neuer Lauf.
- [x] **T2** Anna: „Wer ist im Team?“ → nennt die Test-Mitglieder (Anna Muster, Ben Beispiel, Clara Probe, Dan Test), nicht das echte Team.
- [x] **T3** Ben: „Wie viele Stunden habe ich diesen Monat?“ → eigene Stunden. „Wie viele Stunden hat Anna?“ → nicht sichtbar
  (nur Admins und Murat sehen die Stunden anderer).
- [x] **T4** Falscher Code: Claude schickt eine Frage mit ungültigem Code an `team-assistent-pg` → 401 „Dein Zugang ist ungültig …“, keine Anfrage an OpenAI.
- [x] **T5** WhatsApp: A-PG und B-PG **publishen**; Claude schickt als Ben (490000000003) „Wann ist Kursstart?“ (`wa-test.mjs`) →
  Bot-Antwort mit dem Termin aus T1 im Portal (Register WhatsApp); in n8n bei B-PG im Knoten „Portal-Assistent fragen“ die Adresse `team-assistent-pg`.
  Danach A-PG und B-PG wieder **unpublishen**. (In Testliste P9 kam hier noch eine Fehlermeldung.)
- [x] **T6** n8n: Ausführungen ohne rote Läufe. Der Portal-Assistent (PostgreSQL) darf wie die anderen Portal-Workflows (PostgreSQL) veröffentlicht bleiben.

## U. Wochenstand für den Portal-Assistenten (zeitgesteuert montags 7 Uhr, von Hand gestartet, schreibt nur in portal_dev)

Der Workflow schreibt den „Wochenstand“ als Notiz ins Projekt „Firmenwissen“; der Portal-Assistent liest die letzten vier Wochenstände.
Montags (auch von Hand gestartet) fasst er die komplette Vorwoche zusammen, an anderen Tagen den Zwischenstand der laufenden Woche.
Beim ersten Lauf legt er außerdem das Projekt „Firmenwissen“ und die Startnotizen „Aktuelles“ und „Über Momentum“ an, falls sie fehlen.
**Telegram:** Montags schickt er Timo eine Nachricht, wenn es Verbesserungsvorschläge aus dem Kurs gibt (Autor `kurs:…`) – siehe U1.

Vorher:
1. n8n: `team/n8n/out/wochenstand.postgre.workflow.json` importieren → „TEAM: Wochenstand für den Portal-Assistenten (PostgreSQL)“;
   „Postgres account“ an „Team-Daten laden“ und „In Datenbank schreiben“, „Telegram Dialyse“ an „Telegram an Timo“; Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“. **Nicht** publishen (sonst läuft er jeden Montag um 7 Uhr).
   (Den Live-Workflow „TEAM: Wochenstand für den Portal-Assistenten“ nicht anfassen.)

Kontrolle auf dem Server:
`psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select notiz_id, titel, length(inhalt) as zeichen, geaendert from team_notizen where projekt = 'Firmenwissen' order by 1;"`

- [x] **U1** Server: Gibt es Kurs-Vorschläge? `psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select count(*) from team_vorschlaege where autor like 'kurs:%' and status in ('neu', 'geplant', 'in Arbeit');"`
  → erwartet 0. Ist die Zahl größer und ist Montag, geht beim Lauf eine Telegram-Nachricht an Timo – dann vorher Bescheid geben oder an einem anderen Tag testen.
- [x] **U2** n8n: „Execute workflow“ → grüner Lauf; „Schreiben prüfen“ zeigt `geschrieben` (Wochenstand plus fehlende Startnotizen/Projekt).
- [x] **U3** Server: Kontrolle oben → u. a. `n_ueber_momentum` (neu, falls sie fehlte), die Notiz „Aktuelles“ aus T1 unverändert, und
  `n_wochenstand_<Jahr>w<KW>` mit Titel „Wochenstand KW …“ (montags die Vorwoche).
- [x] **U4** Portal (Anna): Reiter Notizen → die Notiz „Wochenstand KW …“ im Projekt Firmenwissen mit den Abschnitten Erledigt, Neu angelegt, …, Überfällig.
  Assistent: „Was steht im letzten Wochenstand?“ → Antwort bezieht sich darauf (mit KW bzw. Datum).
- [x] **U5** n8n: noch einmal „Execute workflow“ → grün; Kontrolle oben: weiterhin genau eine Wochenstand-Notiz dieser Woche, `geaendert` neu (ersetzt, nicht doppelt).

## V. ChatGPT-Werbung (Webhook `team-ads-pg`, Register „ChatGPT-Werbung“, nur lesen)

Der Workflow prüft Mitglied und Rolle in portal_dev und holt die **echten** Kennzahlen der Anzeigenkampagne von der Quelle `ads-kpis`
(Zugangsdaten „Team-Portal KPI“). Er schreibt nichts, außer einem Zwischenspeicher von fünf Minuten im Workflow selbst.
Sichtbar ist das Register nur für Admins. Das Portal wählt den Workflow jetzt wie die anderen nach `DATENBANK` in `docs/team/konfig.js`.

Vorher:
1. n8n: `team/n8n/out/werbung.postgre.workflow.json` importieren → „TEAM: ChatGPT-Werbung (Portal, PostgreSQL)“; „Postgres account“ an
   „Mitglied prüfen“, „Team-Portal KPI“ an „Kennzahlen abrufen“; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**.
   (Den Live-Workflow „TEAM: ChatGPT-Werbung (Portal)“ nicht anfassen.)
2. Portal über den Proxy mit `DATENBANK = 'postgre'` öffnen: Anna (admin) und Dan (vertrieb).

- [x] **V1** Anna: Register „ChatGPT-Werbung“ → Kacheln, Trichter und Tabelle mit den echten Zahlen (wie im Live-Portal); n8n: grüner Lauf
  im Workflow „(Portal, PostgreSQL)“, im Live-Workflow kein neuer Lauf. (Erfolgreiche Läufe werden wie live nicht gespeichert – dann ist
  „keine roten Läufe“ das Zeichen.)
- [x] **V2** Anna: Zeitraum 7, 14 und 30 Tage durchklicken → Zahlen ändern sich; zweimal derselbe Zeitraum innerhalb von fünf Minuten kommt
  aus dem Zwischenspeicher (gleiche Zahlen, kein Warten).
- [x] **V3** Dan: kein Register „ChatGPT-Werbung“. Claude fragt `team-ads-pg` zusätzlich mit ungültigem Code ab → 401.

## W. Webseiten-Statistik (Webhook `team-web-pg`, [Übersicht] → [Dashboard] → [Webseiten], nur lesen)

Der Workflow prüft das Mitglied in portal_dev und liest die Zahlen aus der n8n-Data-Table **Web_Statistik** – dieselbe Tabelle wie
live (gefüllt von „WEB: Statistik speichern (intern)“). Er schreibt nichts. Zugang hat wie live jedes Mitglied, das nicht gesperrt ist.
Das Portal wählt den Workflow jetzt wie die anderen nach `DATENBANK` in `docs/team/konfig.js` (`konfig.js?v=13`).

Vorher:
1. n8n: `team/n8n/out/web-statistik.postgre.workflow.json` importieren → „TEAM: Webseiten-Statistik (Portal, PostgreSQL)“;
   „Postgres account“ an „Mitglied prüfen“; im Knoten „Statistik lesen“ muss die Data Table **Web_Statistik** ausgewählt sein;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**.
   (Den Live-Workflow „TEAM: Webseiten-Statistik (Portal)“ nicht anfassen.)
2. Portal über den Proxy mit `DATENBANK = 'postgre'` öffnen: Anna (admin) und Dan (vertrieb).

- [x] **W1** Anna: [Übersicht] → [Dashboard] → [Webseiten] (nicht das Register [Webseite] oben, das zeigt nur Aufgaben) → beide Karten (Momentum, Hermetik) mit Kacheln, „Besucher je Tag“, „Woher“,
  „Meistbesuchte Seiten“ und – wo eingerichtet – Google-Suche; dieselben Zahlen wie im Live-Portal. n8n: grüner Lauf im Workflow
  „(Portal, PostgreSQL)“, im Live-Workflow kein neuer Lauf.
- [x] **W2** Dan: derselbe Unterreiter zeigt dieselben Zahlen (keine Rollenprüfung, wie live).
- [x] **W3** Claude fragt `team-web-pg` mit ungültigem und mit unbekanntem Code ab → jeweils 401 „Dein Zugang ist ungültig …“.

## X. Klassenbuch (Webhook `team-klassenbuch-pg`, nur lesen)

Der Workflow prüft Mitglied und Rolle in portal_dev und liest das Klassenbuch des TEMP-Kurses aus den **echten** Notion-Datenbanken
(Kurstage und Teilnehmer, Zugangsdaten „Notion account“) – dieselben wie live. Er schreibt nichts. Sehen dürfen es nur `admin` und `dozent`.
Das Portal wählt den Workflow jetzt wie die anderen nach `DATENBANK` in `docs/team/konfig.js` (`konfig.js?v=14`).

Vorher:
1. n8n: `team/n8n/out/klassenbuch.postgre.workflow.json` importieren → „TEAM: Klassenbuch (Notion → Portal, PostgreSQL)“;
   „Postgres account“ an „Mitglied prüfen“, „Notion account“ an „Klassenbuch lesen“ und „Teilnehmer lesen“ (sollte schon eingetragen sein);
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**.
   (Den Live-Workflow „TEAM: Klassenbuch (Notion → Portal)“ nicht anfassen.)
2. Portal über den Proxy mit `DATENBANK = 'postgre'` öffnen: Anna (admin), Ben (dozent), Dan (vertrieb).

- [x] **X1** Anna: [Kurs & Teilnehmer] → Karte „📒 Klassenbuch KI-Kurs (TEMP.Akademie)“ mit Monaten, Kurstagen, Anwesenheit und Themen.
  (Vergleich mit live nicht möglich – Live-Portal hängt an der Supabase-Sperre; Lauf vom 08.12.: 99 Kurstage Juli–Dezember, 15 Teilnehmer.) n8n: grüner Lauf im Workflow „(Notion → Portal, PostgreSQL)“, im Live-Workflow kein neuer Lauf.
- [x] **X2** Anna: [Übersicht] → [Dashboard] → [Kurse & Teilnehmer] → Karte „Anwesenheit TEMP-Kurs je Woche“ mit Säulen.
- [x] **X3** Ben: wie X1 – das Klassenbuch erscheint.
- [x] **X4** Dan: in [Kurs & Teilnehmer] kein Klassenbuch; unter [Übersicht] → [Dashboard] → [Kurse & Teilnehmer] fehlt die Karte
  „Anwesenheit TEMP-Kurs je Woche (%)“ ganz (nur für admin/dozent, wie live).
- [x] **X5** Claude fragt `team-klassenbuch-pg` mit ungültigem und mit unbekanntem Code ab → jeweils 401 „Dein Zugang ist ungültig …“.

## Y. Kurs-Community (Webhook `kurs-community-pg`, Kursseiten, liest und schreibt)

Der Workflow liest und schreibt die Community in portal_dev (`kurs_community`; „Verbesserung vorschlagen“ in `team_vorschlaege`) und
meldet jeden neuen Beitrag wie live per **Telegram an Timo** (echter Chat, „Telegram Dialyse“) – Timo vorher Bescheid geben.
Die Kursseiten (Community, Startseite, Modul 1.1–1.3, Unternehmer-Modul) laden dafür jetzt `../team/konfig.js` und nehmen den Webhook
nach `DATENBANK`; ohne konfig.js bleibt die bisherige Adresse (`konfig.js?v=15`). Neu gegenüber live: Klappt Laden oder Speichern nicht,
zeigt die Kursseite eine Meldung (live: keine Antwort), und Telegram geht erst nach dem Speichern.

Vorher:
1. n8n: `team/n8n/out/kurs-community.postgre.workflow.json` importieren → „KURS: Community (Fragen, Antworten, Nachricht an Dozent, PostgreSQL)“;
   „Postgres account“ an „Community laden“ und „Beitrag speichern“, „Telegram Dialyse“ an „Telegram an Timo“;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**.
   (Den Live-Workflow „KURS: Community (Fragen, Antworten, Nachricht an Dozent)“ nicht anfassen.)
2. Proxy läuft, `DATENBANK = 'postgre'`. Kursseite `http://127.0.0.1:8788/community/` öffnen (Strg+F5) und dort mit einem Testnamen
   (z. B. „Testa Teilnehmer“) und dem Kurscode anmelden. Daneben das Portal als Anna.

- [x] **Y1** Community: Liste lädt ohne Fehlermeldung (bei leerer portal_dev ohne Beiträge, also „noch keine Fragen“). n8n: grüner Lauf im Workflow „(…, PostgreSQL)“,
  im Live-Workflow kein neuer Lauf.
- [x] **Y2** Community: Frage stellen (Modul 1.1) → erscheint in der Liste; Telegram an Timo „💬 Neue Frage in der Kurs-Community (Modul 1.1) …“.
- [x] **Y3** Portal (Anna): [Kurs & Teilnehmer] → die Frage aus Y2 ist da; dort beantworten → in der Community (neu laden) steht die Antwort
  mit „Dozent“-Kennzeichen unter der Frage.
  (08.12.: Die Antwort steht im Portal unter [Kurs & Teilnehmer] → „Community & Nachrichten“. Danach sprang das Portal nach oben – behoben:
  es bleibt jetzt beim beantworteten Eintrag, auch bei „Erledigt“ und „Verstecken“. Nachgeprüft: das Fenster zuckt noch kurz, der Eintrag bleibt im Blick – gut genug.)
- [x] **Y4** Community: auf die eigene Frage antworten → Antwort erscheint, Telegram „↪️ Neue Antwort …“.
- [x] **Y5** Community: Reiter „Dozent fragen“ → private Nachricht senden → erscheint nur dort (nicht bei den Fragen); im Portal unter
  [Kurs & Teilnehmer] sichtbar; Telegram „✉️ Private Nachricht …“.
- [x] **Y6** Kursseite `http://127.0.0.1:8788/modul-1-1/` → „💡 Verbesserung vorschlagen“ → Knopf **„🐞 Fehler gefunden“** anklicken (vorgewählt ist „✨ Idee / unklar“) → Text → senden → Portal [Vorschläge]: neuer Eintrag
  „🐞 Fehler im Kurs: …“ (Bereich Kurs & Teilnehmer; die Art steht nur im Titel); Telegram „🐞 Fehler im Kurs gemeldet …“.
  Gegenprobe mit „✨ Idee / unklar“: Titel „💡 Kurs-Idee: …“.
- [x] **Y7** Startseite `http://127.0.0.1:8788/` zeigt die neuesten Community-Fragen (aus portal_dev, nicht aus Supabase).
- [x] **Y8** Claude fragt `kurs-community-pg` mit falschem Kurscode und ohne Teilnehmer-ID ab → 403 bzw. 400 mit Text, nichts gespeichert. (08.12.: 403 / 400 / 403 wie erwartet.)

## Z. Kurs-Anfragen (Webhook `kurs-anfrage-pg`, Kursseiten Modul 1.2 und 1.3, schreibt)

Der Workflow legt zu jeder Zugangs- oder Angebotsanfrage eine Portal-Aufgabe für Timo samt Kommentar in portal_dev an
(`team_aufgaben`, `team_aufgaben_verlauf`). Die Anfrage selbst landet wie live in der **echten** n8n-Data-Table **Kurs_Anfragen**
(die auch das Kurs-Dashboard zeigt), und Timo bekommt wie live eine **Telegram-Nachricht** – Timo vorher Bescheid geben, Testzeilen
danach in Kurs_Anfragen löschen. Die Seiten Modul 1.2 und 1.3 nehmen den Webhook jetzt nach `DATENBANK` (`konfig.js?v=16`).
Neu gegenüber live: Scheitert die Portal-Aufgabe, wird kein Kommentar mehr versucht; der Fehler-Workflow meldet sich mit dem Grund.

Vorher:
1. n8n: `team/n8n/out/kurs-anfrage.postgre.workflow.json` importieren → „KURS: Anfragen von der Kursseite (Zugang + Angebot, PostgreSQL)“;
   „Postgres account“ an „Portal-Aufgabe anlegen“ und „Portal-Verlauf anlegen“, „Telegram Dialyse“ an „Kursleitung per Telegram informieren“;
   im Knoten „In Anfragen-Tabelle speichern“ muss die Data Table **Kurs_Anfragen** ausgewählt sein;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; **Publish**.
   (Den Live-Workflow „KURS: Anfragen von der Kursseite (Zugang + Angebot)“ nicht anfassen.)
2. Proxy läuft, `DATENBANK = 'postgre'`, Strg+F5. Im Kurs angemeldet wie bei Y (Name und Kurscode).

- [x] **Z1** `http://127.0.0.1:8788/modul-1-2/` → Level 1 „Dein Zugang zur Kurs-Instanz“ → Schritt „Zugang anfordern“ → Name und eine
  Test-Adresse eintragen, absenden → Bestätigung auf der Seite. n8n: grüner Lauf im Workflow „(…, PostgreSQL)“, im Live-Workflow keiner.
- [x] **Z2** Telegram an Timo „🔑 Neue Zugangsanfrage“ mit Kurs und E-Mail. (08.12.: laut Ausführung 207100 von Telegram angenommen.)
- [x] **Z3** Portal (Anna): [Aufgaben] → neue Aufgabe „Kurs-Zugang freischalten: <Test-Adresse>“ (Prio 1, Label Kurs, Projekt „Kurs Modul 1“; „Kurs:“ in der Beschreibung ist die Seite, also „Modul 1.2“),
  Beschreibung mit Kurs, Name, E-Mail und „So geht es weiter“, im Verlauf der Kommentar „@Timo neue Zugangsanfrage aus dem Kurs von …“.
  (Verantwortlich ist `m_timo`, den es in portal_dev nicht gibt – darum steht sie nicht unter „Für dich“.)
- [x] **Z4** `http://127.0.0.1:8788/modul-1-2/` → Level 8 → Schritt „Eigener Server: persönliches Angebot“ → ausfüllen, absenden →
  Aufgabe „Kurs-Angebotsanfrage: …“ im Portal, Telegram „🖥️ Neue Angebotsanfrage (eigener Server)“.
- [x] **Z5** n8n → Data tables → Kurs_Anfragen: beide Testzeilen sind da (typ zugang/angebot) → danach löschen.

## α. Störungswächter (zeitgesteuert, täglich 8 Uhr; hier nur von Hand gestartet, schreibt)

Der Wächter liest die Fragen im Kurs-Chat (n8n-Data-Table **Kurs_Chatfragen**, wie live) und legt bei Störungsmeldungen eine
Aufgabe für Claude (Prio 1, mit Kommentar) und bei Verbesserungsideen einen Vorschlag in portal_dev an; Timo bekommt je Meldung
eine **Telegram-Nachricht**. Neu: **Von Hand gestartet** prüft er die Chatfragen der **letzten 2 Stunden** (live meldete ein Handstart
nie etwas, weil n8n dabei die statischen Daten nicht speichert); zeitgesteuert merkt er sich wie bisher die zuletzt geprüfte Zeile.

**Nicht veröffentlichen:** Solange der Live-Workflow „KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe)“ läuft, bekäme Timo
jede Meldung doppelt. Die PostgreSQL-Variante wird erst beim Umschalten veröffentlicht (und der Live-Workflow dann zurückgezogen).

Vorher:
1. n8n: `team/n8n/out/stoerungswaechter.postgre.workflow.json` importieren → „KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe, PostgreSQL)“;
   „Postgres account“ an „Aufgabe im Portal anlegen“, „Telegram Dialyse“ an „Telegram an Timo“; in „Chatfragen lesen“ muss die
   Data Table **Kurs_Chatfragen** ausgewählt sein; Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; speichern, **nicht** Publish.
2. Proxy läuft, `DATENBANK = 'postgre'`, Strg+F5. Im Kurs angemeldet wie bei Y (Name und Kurscode). Timo vorher Bescheid geben.

- [x] **α1** `http://127.0.0.1:8788/modul-1-2/` → Chat-Assistent unten rechts: eine Frage mit „… geht nicht“ stellen (z. B. „Der Weiter-Knopf
  geht nicht“) und eine zweite mit einem Vorschlag (z. B. „Ein Vorschlag: die Schrift könnte größer sein“).
- [x] **α2** n8n → den Workflow „(…, PostgreSQL)“ öffnen → **Execute workflow** (innerhalb von 2 Stunden nach α1) → alle Knoten grün;
  „Störungen erkennen“ liefert zwei Meldungen, „Schreiben prüfen“ zeigt `geschrieben: 3`.
- [x] **α3** Telegram an Timo: „⚠️ Mögliche Störung im Kurs“ mit deinen Fragen und der Antwort des Assistenten, und „💡 Verbesserungsidee aus dem Kurs-Chat“.
- [x] **α4** Portal (Anna): [Aufgaben] → „Störung im Kurs: Der Weiter-Knopf geht nicht (<dein Name>)“, Prio 1, Label „🔥 Hohe Prio“, verantwortlich
  Claude, im Verlauf „Automatisch angelegt aus dem Kurs-Chat (Störungswächter)“.
- [x] **α5** Portal (Anna): [Vorschläge] → „💡 Kurs-Idee (Chat): Ein Vorschlag: …“, Bereich „Kurs & Teilnehmer“.
- [x] **α6** Danach die Testaufgabe und den Testvorschlag im Portal löschen (oder erledigt setzen). Die Chatfragen in Kurs_Chatfragen dürfen bleiben
  (das Kurs-Dashboard zeigt sie; bei Bedarf löschen).

## β. Arbeitszeit-Freigabe (zeitgesteuert, freitags 16 Uhr; hier nur von Hand gestartet, liest nur)

Der Workflow liest alle Portaldaten (`team_laden`) und schickt Timo eine Übersicht aller noch nicht freigegebenen Arbeitszeiten bis zur
laufenden Woche, je Person und KW, mit Link zum Portal (**echte Telegram-Nachricht**). Der WhatsApp-Knoten bleibt wie live ausgeschaltet.
Gibt es nichts freizugeben, geht keine Nachricht raus.

**Nicht veröffentlichen:** Solange „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe“ live läuft, bekäme Timo freitags zwei Nachrichten.

Vorher:
1. n8n: `team/n8n/out/zeiten-freigabe.postgre.workflow.json` importieren → „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe (PostgreSQL)“;
   „Postgres account“ an „Team-Daten laden“, „Telegram Dialyse“ an „Telegram an Timo (bis WhatsApp läuft)“;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; speichern, **nicht** Publish. Timo vorher Bescheid geben.
2. Proxy läuft, `DATENBANK = 'postgre'`, Strg+F5.

- [x] **β1** Portal (Clara): [Arbeitszeit] → zwei Einträge in dieser Woche erfassen, einen davon einreichen.
  Portal (Dan): [Arbeitszeit] → einen Eintrag erfassen und einreichen.
- [x] **β2** n8n → Workflow „(…, PostgreSQL)“ → **Execute workflow** → „Übersicht bauen“ liefert ein Item (text, kurz, kw, an);
  „WhatsApp an Timo“ ist ausgegraut und tut nichts.
- [x] **β3** Telegram an Timo: „Arbeitszeiten zur Freigabe (KW …)“ mit „Clara Probe (KW …): … Std – noch nicht eingereicht“ und
  „Dan Test (KW …): … Std – eingereicht“ (eine Zeile je Person und Woche, Summe der Stunden) und dem Link zum Team-Portal.
- [x] **β4** Portal (Anna): [Arbeitszeit] → die Einträge von Clara und Dan freigeben → in n8n erneut **Execute workflow** →
  „Übersicht bauen“ ohne Ausgabe, keine Telegram-Nachricht.
- [ ] **β5** Testeinträge im Portal löschen (falls gewünscht). (08.12.: bleiben vorerst stehen.)

## γ. Monatsabschluss Arbeitszeit (zeitgesteuert, täglich 8 Uhr an Tag 1–10; hier von Hand gestartet, schreibt)

An den ersten 10 Tagen eines Monats schließt der Workflow den Vormonat je Person **mit Vertrag** ab, sobald alle ihre Stunden des
Vormonats freigegeben sind (Zeile in `team_abrechnung`: gearbeitet, ausgezahlt, Überstundenkonto); fehlen Freigaben, bekommt Timo einen
Hinweis (**echte Telegram-Nachricht**). Nach Tag 10 tut er nichts – der Test geht also nur am 1.–10. eines Monats.
Neu: Scheitert das Speichern, bricht der Lauf mit dem Grund ab (live meldete er trotzdem „Abgeschlossen“).

**Nicht veröffentlichen:** Solange „TEAM: Monatsabschluss Arbeitszeit“ live läuft, bekäme Timo an Tag 1–10 zwei Nachrichten.

Vorher:
1. n8n: `team/n8n/out/monatsabschluss.postgre.workflow.json` importieren → „TEAM: Monatsabschluss Arbeitszeit (PostgreSQL)“;
   „Postgres account“ an „Team-Daten laden“ und „Abschlüsse speichern“, „Telegram Dialyse“ an „Telegram an Timo (bis WhatsApp läuft)“;
   Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“; speichern, **nicht** Publish. Timo vorher Bescheid geben.
2. Proxy läuft, `DATENBANK = 'postgre'`, Strg+F5.

- [x] **γ1** Portal (Clara): [Arbeitszeit] → Hinweis „Trag ein, wie viele Stunden …“ → Vertrag: 20 Stunden pro Monat, abrechnen ab
  01.11. des Vormonats → zwei Einträge im **Vormonat** erfassen (zusammen mehr als 20 Std, z. B. 2 × 12 Std) und einreichen.
  Portal (Dan): ebenso Vertrag 10 Std, ab 01.11., einen Eintrag im Vormonat erfassen und einreichen.
- [x] **γ2** Portal (Anna): [Arbeitszeit] → nur **Claras** Einträge im Vormonat freigeben (Dans bleiben eingereicht).
- [x] **γ3** n8n → Workflow „(…, PostgreSQL)“ → **Execute workflow** → „Monate abzuschließen?“ geht in den oberen (true-)Zweig,
  „Speichern prüfen“ zeigt `gespeichert: 1`; „WhatsApp an Timo“ ist ausgegraut.
- [x] **γ4** Telegram an Timo „Monatsabschluss <Vormonat>“: unter „Bitte noch freigeben …“ Dan Test mit 1 Eintrag, unter
  „Abgeschlossen, Monatsnachweis als PDF bereit“ Clara Probe mit 24 Std gearbeitet, 20 Std ausgezahlt, Überstundenkonto +4 Std; Link ins Portal.
- [x] **γ5** Portal (Clara): [Arbeitszeit] → Vormonat → „Monat abgeschlossen am …“, Überstundenkonto +4 Std.
- [x] **γ6** Erneut **Execute workflow** → nur der Hinweis zu Dan (unterer Zweig, nichts gespeichert); Clara wird nicht doppelt abgeschlossen.
- [x] **γ7** Portal (Anna): Dans Eintrag freigeben → **Execute workflow** → Telegram mit Dan unter „Abgeschlossen“; ein weiterer Lauf
  danach schickt nichts mehr.

## δ. Klassenbuch – Wochenlauf, Spalte Dozent (liest Zoom, Notion und Team-Portal; Testfassung schreibt nichts)

Vom Klassenbuch-Wochenlauf hingen nur die zwei Leseknoten für die Spalte **Dozent** an Supabase („Team-Zeiten lesen“, „Team-Mitglieder
lesen“). Die PostgreSQL-Fassung ersetzt genau diese zwei durch „Team-Auftrag“ + zwei Postgres-Knoten; alles andere ist wörtlich der
Live-Workflow. Der Live-Workflow enthält Zoom-Konto und Namen und liegt darum **nicht im Repo**, sondern nur lokal in
`team/n8n/out/klassenbuch-wochenlauf.live.json`; `npm run team:bauen-klassenbuch-wochenlauf` baut daraus zwei Dateien:
- `…postgre-test.workflow.json` – **zum Testen:** ohne Zeitplan, die drei Notion-Schreibknoten ausgeschaltet (das echte Klassenbuch bleibt unberührt)
- `…postgre.workflow.json` – für das Umschalten später (schreibt ins echte Klassenbuch; nie neben der Live-Fassung veröffentlichen)

Vorher:
1. n8n: `team/n8n/out/klassenbuch-wochenlauf.postgre-test.workflow.json` importieren → „TEST: Klassenbuch – Wochenlauf (Produktiv, PostgreSQL)“;
   prüfen: Zoom-Zugang an „Zoom Token holen“ (Basic Auth, heißt in n8n irreführend „Unnamed credential“), „Notion account“ an den Notion-Knoten, „Postgres account“ an „Team-Zeiten lesen“ und
   „Team-Mitglieder lesen“; „Klassenbuch aktualisieren“, „Klassenbuch anlegen“ und „Kursgruppen ergänzen“ sind ausgegraut. Speichern, **nicht** Publish.
2. Proxy läuft, `DATENBANK = 'postgre'`, Strg+F5.

- [x] **δ1** Portal (Ben, Rolle Dozent): [Arbeitszeit] → Eintrag an einem **Kurstag der letzten 7 Tage** (ein Tag, an dem das Zoom-Kurs-Meeting
  stattfand), Tätigkeit mit dem Wort „Dozent“ (z. B. „Dozent Modul 1“).
- [x] **δ2** n8n → Test-Workflow → **Execute workflow** → alle aktiven Knoten grün; „Team-Zeiten lesen“ zeigt Bens Eintrag
  (mitglied_id, datum, taetigkeit), „Team-Mitglieder lesen“ die Mitglieder aus portal_dev mit Rolle.
- [x] **δ3** „Kursgruppen & Dozent“ → Ausgabe: am Tag aus δ1 `dozent` = „Ben Beispiel“, an den anderen Kurstagen „Timo“; `team_ok` = true.
- [x] **δ4** Notion-Klassenbuch unverändert (die Schreibknoten sind aus).

## ε. Instagram-Momentaufnahme mit Datenbank-Weiche (zeitgesteuert, täglich 23:40; hier nur von Hand gestartet, schreibt)

Live (AocTzMhjKY7hClg3) schrieb die Portal-Tabellen `team_social_kennzahlen` und `team_social_konto_tag` mit zwei festen Supabase-Knoten.
Die neue Fassung (`npm run team:bauen-ig-momentaufnahme`) schreibt sie über C_DataBase und hat vorne die **Weiche**: Sie läuft nur, wenn
die Datenbank-Wahl in n8n (Datentabelle `Portal_Einstellungen`, Zeile `DATENBANK`) zu ihrer Variante passt, auch beim Handstart.
Instagram wird nur gelesen. Die n8n-Tabellen `Momentum_IG_Beitrag_Tag` / `Momentum_IG_Konto_Tag` bekommen die Zeilen von heute
(Upsert, dieselben Tabellen wie live; ein Testlauf überschreibt nur die Zeilen von heute mit frischen Werten).

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/ig-momentaufnahme.postgre.workflow.json` importieren → „SOCIAL: Instagram Momentaufnahme täglich (Momentum, PostgreSQL)“;
   prüfen: „Instagram  Momentum“ an „Konto lesen“, „Konto-Insights“, „Beiträge lesen“, „Insights Basis“, „Insights Zusatz“;
   „Postgres account“ an „Portal: in Datenbank speichern“; „Datenbank-Wahl lesen“ zeigt auf `Portal_Einstellungen`. Speichern, **nicht** Publish
   (live läuft die Supabase-Fassung ohne Weiche weiter; Umschalten erst nach Absprache mit Timo).

- [x] **ε1** n8n → Workflow → **Execute workflow** → alle Knoten grün; „Gewählte Variante?“ gibt 1 Item weiter; „Portal: Speichern prüfen“
  zeigt `geschrieben: ["team_social_kennzahlen", "team_social_konto_tag"]`.
- [x] **ε2** Server (per SSH anmelden), nacheinander:
  ```
  psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select media_id, typ, reichweite, aufrufe, stand from team_social_kennzahlen order by veroeffentlicht desc limit 5"
  psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -c "select datum, follower, beitraege, reichweite_tag from team_social_konto_tag order by datum desc limit 2"
  ```
  Erwartet: Befehl 1 zeigt die fünf neuesten Instagram-Beiträge, Spalte `stand` = heutiges Datum. (Fehlt ein Beitrag, hatte er in
  „Beitrag-Zeilen bauen“ einen Eintrag in `fehler`; solche Beiträge lässt die Momentaufnahme absichtlich aus, wie live.)
  Befehl 2 zeigt oben eine Zeile mit heutigem `datum`; `follower` = Follower-Zahl auf der Instagram-Seite von @momentumkiakademie,
  `beitraege` = Anzahl der Beiträge dort.
- [x] **ε3** Portal (Proxy, `DATENBANK = 'postgre'`, Strg+F5): [Social Media] → oben Knopf [📅 Kalender & Zahlen] (falls nicht schon aktiv) →
  - Kachelreihe ganz oben, breite Kachel rechts: **Follower** = `follower` aus ε2 (Befehl 2); daneben Beiträge, Reichweite (30 Tage) usw.
    (statt „Noch keine Instagram-Zahlen im Portal …“).
  - Weiter unten Karte **„Was wurde wann gepostet“**: Tabelle mit den Beiträgen aus ε2 (Befehl 1); Spalten Reichweite und Aufrufe
    = `reichweite` / `aufrufe` aus ε2.
- [x] **ε4** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Konto lesen“ läuft **nicht**.
- [x] **ε5** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“
  (beim Handstart ohne Fehler-Mail: n8n ruft den Fehler-Workflow nur bei automatischen Läufen auf).
- [x] **ε6** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“ (xyz gilt als keine Wahl); `-- zeigen` → beide postgre.

## ζ. Datenbank-Weiche in Anhänge-Aufräumlauf, Freigabe-Erinnerung und Veröffentlicher (PostgreSQL-Varianten)

Die zeitgesteuerten Teile bekommen vorne die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“): Sie laufen nur, wenn in
`Portal_Einstellungen` `DATENBANK = postgre` steht, auch beim Handstart. Beim Anhänge-Workflow nur der Aufräumlauf (Täglich 03:40),
der Webhook-Teil bleibt, wie er ist. Freigabe-Erinnerung und Veröffentlicher bleiben hinter der Weiche „VORLÄUFIG gesperrt“.
„Plan & Änderungen“ hat nur einen Webhook (ruft Claude auf) und bekommt keine Weiche.

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: diese drei Dateien importieren und jeweils den **bestehenden** Workflow gleichen Namens ersetzen (Zugänge prüfen wie beim letzten Import):
   - `team/n8n/out/chat-anhaenge.postgre.workflow.json` → „TEAM: Anhänge (Portal, PostgreSQL, S3)“ (danach wieder **Publish**, Fehler-Workflow wieder auf „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“)
   - `team/n8n/out/social-freigabe-erinnerung.postgre.workflow.json` → „SOCIAL: Freigabe-Erinnerung täglich (Momentum, PostgreSQL)“ (danach wieder **Publish**)
   - `team/n8n/out/social-veroeffentlicher-instagram.postgre.workflow.json` → „SOCIAL: Veröffentlicher Instagram (Momentum, PostgreSQL)“ (**nicht** Publish)

- [x] **ζ1** Datei-Anhänge im Team-Chat (Workflow „TEAM: Anhänge (Portal, PostgreSQL, S3)“):
  - n8n: Workflow öffnen → links unten „Täglich 03:40“ führt auf „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Aufräumen vorbereiten“;
    links oben „Anhang-API“ (Webhook) führt wie bisher auf „Eingang“.
  - Portal (Proxy, `DATENBANK = 'postgre'`, Strg+F5): [Chat] → ein Gespräch öffnen → unten links neben dem Eingabefeld 📎 (Datei anhängen) →
    kleine PDF- oder Bilddatei wählen → senden → die Datei erscheint im Verlauf; anklicken → öffnet sich (Bild groß bzw. PDF im neuen Tab).
- [x] **ζ2** Freigabe-Erinnerung: **Execute workflow** (Manuell testen) → „Gewählte Variante?“ gibt 1 Item weiter, dann Fehler „VORLÄUFIG gesperrt …“ (wie bisher).
- [x] **ζ3** Veröffentlicher: **Execute workflow** → ebenso Fehler „VORLÄUFIG gesperrt …“ hinter „Gewählte Variante?“; es wird **nichts** gepostet.
- [x] **ζ4** Gegenprobe: in `Portal_Einstellungen` `wert` von Hand auf `supabase` → ζ2 und ζ3 wiederholen → Lauf endet grün nach „Gewählte Variante?“
  (keine Ausgabe, keine Sperr-Meldung). Danach `npm run team:datenbank-wahl` → „n8n: supabase → postgre“.
- [x] **ζ5** Am nächsten Morgen: in n8n unter [Overview] → [Executions] → „TEAM: Anhänge (Portal, PostgreSQL, S3)“ der Lauf um 03:40 ist grün.

## η. Doku-Suche des Setup-Assistenten mit PostgreSQL (pgvector)

`kurs_wissen` (Suchindex über öffentliche Doku) wird nicht aus Supabase kopiert, sondern in PostgreSQL neu eingelesen
(`team/n8n/bauen-kurs-wissen.mjs`, Erweiterung pgvector in `portal` und `portal_dev`). Die drei PostgreSQL-Fassungen haben die Weiche.
Die Supabase-Fassungen mit Weiche werden erst beim Umstieg importiert (sonst verstummt der Chat der veröffentlichten Kursseiten).

- [x] **η1** pgvector installiert (`vector` 0.8.7) und in `portal` und `portal_dev` eingeschaltet.
- [x] **η2** Importiert und veröffentlicht: „KURS: Doku-Wissen – einen Teil einlesen (PostgreSQL)“ (FXY8L7mGJF3hGAfp),
  „KURS: Doku-Wissen für den Assistenten einlesen (PostgreSQL)“ (HBLIXUKZ6UcA0SOd), „KURS: Setup-Assistent (Chat mit Screenshots, PostgreSQL)“ (Dwsv77kpwgloqaqR).
- [x] **η3** „… einlesen (PostgreSQL)“ von Hand gestartet → alle Knoten grün.
- [x] **η4** Setup-Assistent (PostgreSQL) → [Open chat] → Frage zum Schedule Trigger → Antwort mit „Quelle: https://docs.n8n.io/…“.
- [x] **η5** Anzahl Abschnitte in `kurs_wissen` (Server): `sudo -u postgres psql -d portal_dev -c "select metadata->>'quelle' as quelle, count(*) from kurs_wissen group by 1 order by 1"`
  → drei Zeilen `claude-code`, `codex`, `n8n`, zusammen in der Größenordnung wie in Supabase (etwa 18.000).
  Ergebnis 09.12.2026: claude-code 8946, codex 2858, n8n 8860 (zusammen 20.664; die Doku ist seit dem letzten Supabase-Lauf gewachsen).
- [x] **η6** Kursseite im Browser (lokal oder nach Veröffentlichung) mit `DATENBANK = 'postgre'`: Chat unten rechts öffnen → Frage stellen → Antwort kommt
  (Netzwerk-Tab: Anfrage geht an `…/webhook/08ab5663-…/chat`).

## θ. Zeitzone der Workflows mit Zeitplan (Europe/Berlin)

Befund bei ζ5: Die PostgreSQL-Varianten (und „KURS: Doku-Wissen für den Assistenten einlesen“) standen auf der Standard-Zeitzone
„America/New_York“, weil der Import über die Oberfläche die Einstellungen nicht übernimmt (siehe Hinweis oben). Die Generatoren
`bauen-chat-anhaenge.mjs`, `bauen-wa-team.mjs` und `bauen-kurs-wissen.mjs` setzen `timezone` jetzt ebenfalls (die übrigen taten es schon).

- [x] **θ1** In n8n „…“ → [Settings] → Timezone „Europe/Berlin“ → [Save] bei den 14 Portal-Workflows mit Zeitplan:
  TEAM: Anhänge (Portal, PostgreSQL, S3) · SOCIAL: Freigabe-Erinnerung täglich (Momentum, PostgreSQL) ·
  KURS: Doku-Wissen für den Assistenten einlesen · KURS: Doku-Wissen für den Assistenten einlesen (PostgreSQL) ·
  KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe, PostgreSQL) · SOCIAL: Instagram Momentaufnahme täglich (Momentum, PostgreSQL) ·
  TEAM: Wochenstand für den Portal-Assistenten (PostgreSQL) · TEAM: Monatsabschluss Arbeitszeit (PostgreSQL) ·
  TEAM: WhatsApp-Nachfassen (automatisch, PostgreSQL) · TEAM: Arbeitszeiten – Freitag Bitte um Freigabe (PostgreSQL) ·
  SOCIAL: Veröffentlicher Instagram (Momentum, PostgreSQL) · KOM: WhatsApp an Team bei neuer Aufgabe (PostgreSQL) ·
  KOM: WhatsApp an Team bei neuer Aufgabe · TEAM: Vorschlag-Hinweis (Telegram)
- [x] **θ2** Per n8n-API nachgelesen (10.12.2026): alle 14 auf „Europe/Berlin“.
- [ ] **θ3** Am 11.12.: in n8n [Overview] → [Executions] → „TEAM: Anhänge (Portal, PostgreSQL, S3)“ startet um **03:40** (nicht 09:40) und ist grün.  
  **Nicht bestanden (11.12.2026):** Der Lauf war grün, startete aber wieder um 09:40 (08:40 UTC). Die Einstellung steht auf „Europe/Berlin“,
  doch die veröffentlichte Version stammt vom 09.12. Das Speichern der Einstellungen legt keine neue Version an, deshalb hat n8n den
  Zeitplan nicht neu angemeldet und rechnet weiter mit New-York-Zeit. Das Supabase-Original „TEAM: Anhänge (Portal)“ lief richtig um 03:40.
- [x] **θ3a** Bei den 5 Workflows aus θ1, die veröffentlicht sind: [Unpublish] → [Publish], damit n8n den Zeitplan mit „Europe/Berlin“
  neu anmeldet: TEAM: Anhänge (Portal, PostgreSQL, S3) · SOCIAL: Freigabe-Erinnerung täglich (Momentum, PostgreSQL) ·
  KURS: Doku-Wissen für den Assistenten einlesen · KURS: Doku-Wissen für den Assistenten einlesen (PostgreSQL) ·
  SOCIAL: Veröffentlicher Instagram (Momentum, PostgreSQL). Die übrigen 9 sind unveröffentlicht (Zeitzone per API am 11.12. geprüft:
  alle 14 „Europe/Berlin“) und bekommen die richtige Zeitzone, sobald sie veröffentlicht werden.
- [x] **θ3b** Am 12.12.: in n8n [Overview] → [Executions] → „TEAM: Anhänge (Portal, PostgreSQL, S3)“ startet um **03:40** und ist grün.  
  **Bestanden (per n8n-API am 14.12.2026 geprüft):** Anhänge lief am 12., 13. und 14.12. jeweils um 03:40 (02:40 UTC), alle grün.
  Die Freigabe-Erinnerung (PostgreSQL) startete an denselben Tagen um 08:31 mit „Europe/Berlin (UTC+01:00)“. Sie endet rot, aber nur
  wegen der gewollten Sperre im Knoten „VORLÄUFIG gesperrt“ (PostgreSQL-Hintergrundlauf noch ungetestet).
- [ ] **θ4** Offen, nach und nach beim nächsten Neuimport: die übrigen Portal-Workflows ohne Zeitplan (Zeitzone betrifft dort nur
  Datumsausdrücke wie `$now`) ebenfalls auf „Europe/Berlin“ stellen.

## ι. Datenbank-Weiche in „WhatsApp an Team bei neuer Aufgabe“ (PostgreSQL-Variante)

Hinter dem Takt „Jede Minute“ steht jetzt die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“), noch **vor** der Abfrage bei Meta:
Ist die andere Variante gewählt, endet der Lauf still, ohne Meta oder die Datenbank zu fragen. Der Workflow bleibt wie nach N5
**unveröffentlicht**; getestet wird mit **Execute workflow** (die Weiche gilt auch beim Handstart). Er sendet **wirklich** über Meta –
darum zuerst wie in N „Vorher 1“ prüfen, dass in portal_dev nur Ben mit `+490000000003` eine WhatsApp-Einwilligung hat.

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/wa-team.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „KOM: WhatsApp an Team bei neuer Aufgabe (PostgreSQL)“ ersetzen; Zugänge wie in N „Vorher 2“ prüfen. Danach „…“ → [Settings]
   (der Import übernimmt die Einstellungen nicht, siehe Hinweis oben): Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“, „Save successful production executions“ → „Do not save“ → [Save]. **Nicht** Publish.
   (Den Live-Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“ nicht anfassen.)

- [x] **ι1** Aufbau: „Jede Minute“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Vorlage geprüft?“ → … (11 Knoten).
- [x] **ι2** Gewählte Variante: **Execute workflow** → alle Knoten bis „Vorlage freigegeben?“ grün; gibt es offene Einträge
  (Kontrolle wie in N), stehen sie danach auf `gesendet` bzw. `uebersprungen`, sonst endet der Lauf nach „Warteschlange holen“/„Aufteilen“ ohne Fehler.
  Ergebnis 10.12.2026: grün bis einschließlich „Aufteilen“ (keine offenen Einträge, nichts gesendet).
- [x] **ι3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Vorlage geprüft?“ läuft **nicht**.
- [x] **ι4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **ι5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## κ. Datenbank-Weiche in „WhatsApp-Nachfassen“ (PostgreSQL-Variante)

Hinter dem Takt „Werktags 10:30“ steht jetzt die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“): Ist die andere Variante gewählt,
endet der Lauf still, ohne etwas zu lesen oder zu senden. Der Workflow bleibt wie in Q **unveröffentlicht**; getestet wird mit
**Execute workflow**. Er sendet **wirklich** über Meta – darum zuerst wie in Q „Vorher 2“ prüfen, dass nur Nummern mit `+490` in Frage kommen.

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/wa-nachfassen.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „TEAM: WhatsApp-Nachfassen (automatisch, PostgreSQL)“ ersetzen; Zugänge wie in Q „Vorher 3“ prüfen. Danach „…“ → [Settings]
   (der Import übernimmt die Einstellungen nicht, siehe Hinweis oben): Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]. **Nicht** Publish.
   (Den Live-Workflow „TEAM: WhatsApp-Nachfassen (automatisch)“ nicht anfassen.)

- [x] **κ1** Aufbau: „Werktags 10:30“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Abfragen vorbereiten“ → … (20 Knoten).
- [x] **κ2** Gewählte Variante: **Execute workflow** → grüner Lauf bis mindestens „Fällige bestimmen“ (welche Fälle dort stehen, hängt vom Alter
  der Testgespräche ab; Kontrolle wie in Q, gesendet wird höchstens an die `+490`-Testnummern).
- [x] **κ3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Abfragen vorbereiten“ läuft **nicht**.
- [x] **κ4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **κ5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## λ. Datenbank-Weiche in „Wochenstand für den Portal-Assistenten“ (PostgreSQL-Variante)

Hinter dem Takt „Montags 7 Uhr“ steht jetzt die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“): Ist die andere Variante gewählt,
endet der Lauf still, ohne zu lesen oder zu schreiben. Der Workflow bleibt wie in U **unveröffentlicht**; getestet wird mit **Execute workflow**.
Heute ist kein Montag: Der Lauf schreibt den Zwischenstand der laufenden Woche und schickt **kein** Telegram.

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/wochenstand.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „TEAM: Wochenstand für den Portal-Assistenten (PostgreSQL)“ ersetzen; Zugänge wie in U „Vorher 1“ prüfen. Danach „…“ → [Settings]
   (der Import übernimmt die Einstellungen nicht, siehe Hinweis oben): Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]. **Nicht** Publish.
   (Den Live-Workflow „TEAM: Wochenstand für den Portal-Assistenten“ nicht anfassen.)

- [x] **λ1** Aufbau: „Montags 7 Uhr“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Daten-Auftrag“ → … (10 Knoten).
- [x] **λ2** Gewählte Variante: **Execute workflow** → grüner Lauf; „Schreiben prüfen“ zeigt `geschrieben` (mindestens 1);
  Kontrolle wie in U: die Wochenstand-Notiz dieser Woche hat ein neues `geaendert`.
- [x] **λ3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Daten-Auftrag“ läuft **nicht**.
- [x] **λ4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **λ5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## μ. Datenbank-Weiche im „Störungswächter“ (PostgreSQL-Variante)

Hinter dem Takt „Täglich 8 Uhr“ steht jetzt die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“): Ist die andere Variante gewählt,
endet der Lauf still, ohne Chatfragen zu lesen, zu melden oder zu schreiben. Der Workflow bleibt wie in α **unveröffentlicht**; getestet
wird mit **Execute workflow**. Von Hand gestartet prüft er die Chatfragen der letzten 2 Stunden aus der **echten** Tabelle Kurs_Chatfragen:
Hat dort in dieser Zeit jemand eine Störung oder Idee geschrieben, bekommt Timo ein Telegram und in portal_dev entsteht eine Aufgabe bzw. ein Vorschlag.
Hinweis: Die nicht gewählte Variante rückt ihren gemerkten Stand nicht vor; wird später zu ihr zurückgewechselt, prüft ihr erster
zeitgesteuerter Lauf alle Fragen seit ihrem letzten eigenen Lauf.

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/stoerungswaechter.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe, PostgreSQL)“ ersetzen; Zugänge und Data Table wie in α „Vorher 1“ prüfen.
   Danach „…“ → [Settings] (der Import übernimmt die Einstellungen nicht, siehe Hinweis oben): Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]. **Nicht** Publish.
   (Den Live-Workflow „KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe)“ nicht anfassen.)

- [x] **μ1** Aufbau: „Täglich 8 Uhr“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Chatfragen lesen“ → … (9 Knoten).
- [x] **μ2** Gewählte Variante: **Execute workflow** → grüner Lauf; „Chatfragen lesen“ läuft. Ohne neue Störungen/Ideen der letzten 2 Stunden
  endet er nach „Störungen erkennen“ ohne Ausgabe (kein Telegram); sonst wie in α2–α5 (danach wie α6 aufräumen).
- [x] **μ3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Chatfragen lesen“ läuft **nicht**.
- [x] **μ4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **μ5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## ν. Datenbank-Weiche in „Arbeitszeiten – Freitag Bitte um Freigabe“ (PostgreSQL-Variante)

Hinter dem Takt „Freitags 16 Uhr“ steht jetzt die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“): Ist die andere Variante gewählt,
endet der Lauf still, ohne zu lesen oder zu senden. Der Workflow bleibt wie in β **unveröffentlicht**; getestet wird mit **Execute workflow**.
Gibt es in portal_dev nicht freigegebene Arbeitszeiten, bekommt Timo beim Handstart eine **echte Telegram-Nachricht** (nach β4 ist alles freigegeben).

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/zeiten-freigabe.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe (PostgreSQL)“ ersetzen; Zugänge wie in β „Vorher 1“ prüfen. Danach „…“ → [Settings]
   (der Import übernimmt die Einstellungen nicht, siehe Hinweis oben): Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]. **Nicht** Publish.
   (Den Live-Workflow „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe“ nicht anfassen.)

- [x] **ν1** Aufbau: „Freitags 16 Uhr“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Daten-Auftrag“ → … (8 Knoten).
- [x] **ν2** Gewählte Variante: **Execute workflow** → grüner Lauf; „Team-Daten laden“ läuft. Ist alles freigegeben, endet er nach
  „Übersicht bauen“ ohne Ausgabe (kein Telegram); sonst wie in β2/β3.
- [x] **ν3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Daten-Auftrag“ läuft **nicht**.
- [x] **ν4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **ν5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## ξ. Datenbank-Weiche im „Monatsabschluss Arbeitszeit“ (PostgreSQL-Variante)

Hinter dem Takt „Täglich 8 Uhr (Tag 1–10)“ steht jetzt die Weiche („Datenbank-Wahl lesen“ → „Gewählte Variante?“): Ist die andere Variante
gewählt, endet der Lauf still, ohne zu lesen, zu speichern oder zu senden. Der Workflow bleibt wie in γ **unveröffentlicht**; getestet wird
mit **Execute workflow**. Am 1.–10. eines Monats prüft der Lauf den Vormonat wirklich: Fehlen noch Freigaben oder ist jemand abzuschließen,
bekommt Timo eine **echte Telegram-Nachricht** (nach γ7 ist der November für Clara und Dan abgeschlossen → keine Nachricht).

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/monatsabschluss.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „TEAM: Monatsabschluss Arbeitszeit (PostgreSQL)“ ersetzen; Zugänge wie in γ „Vorher 1“ prüfen. Danach „…“ → [Settings]
   (der Import übernimmt die Einstellungen nicht, siehe Hinweis oben): Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]. **Nicht** Publish.
   (Den Live-Workflow „TEAM: Monatsabschluss Arbeitszeit“ nicht anfassen.)

- [x] **ξ1** Aufbau: „Täglich 8 Uhr (Tag 1–10)“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Daten-Auftrag“ → … (12 Knoten).
- [x] **ξ2** Gewählte Variante: **Execute workflow** → grüner Lauf; „Team-Daten laden“ läuft. Ist nichts zu tun (oder nach Tag 10),
  endet er nach „Monat prüfen“ ohne Ausgabe (kein Telegram); sonst wie in γ3/γ4.
- [x] **ξ3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Daten-Auftrag“ läuft **nicht**.
- [x] **ξ4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **ξ5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## ο. Datenbank-Weiche im „Klassenbuch – Wochenlauf“ (Testfassung PostgreSQL)

Hinter den Auslösern („Freitag 16:30“, „Manuell testen“) steht jetzt in allen Fassungen die Weiche („Datenbank-Wahl lesen“ →
„Gewählte Variante?“) vor „Konfiguration“. `npm run team:bauen-klassenbuch-wochenlauf` baut aus der lokalen Live-Datei jetzt **drei** Dateien:
die beiden aus δ (beide mit Weiche „postgre“) und neu `…supabase.workflow.json` = Live-Workflow plus Weiche „supabase“ (für das Umschalten
später; erst dann importieren). Getestet wird wie in δ mit der **Testfassung** (ohne Zeitplan, Notion-Schreibknoten aus).

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: neuen Workflow anlegen, `team/n8n/out/klassenbuch-wochenlauf.postgre-test.workflow.json` importieren und ihn von Hand
   „TEST: Klassenbuch – Wochenlauf (Produktiv, PostgreSQL)“ nennen (der Import übernimmt den Namen aus der Datei nicht; seit 10.12.2026:
   L5HbvSu0WixFfie1). Zugänge wie in δ „Vorher 1“ prüfen. Danach „…“ → [Settings]: Timezone „Europe/Berlin“, Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]. **Nicht** Publish. (Den Live-Workflow „Klassenbuch – Wochenlauf (Produktiv)“ nicht anfassen.)
3. **Pflicht vor jedem Execute:** 23 Knoten, „Klassenbuch aktualisieren“, „Klassenbuch anlegen“ und „Kursgruppen ergänzen“ **ausgegraut**.
   Sonst nicht starten – die Produktivfassung schreibt ins echte Notion-Klassenbuch.

> **Vorfall 10.12.2026:** Der erste Versuch lief versehentlich mit der **Produktivfassung** im Workflow „Klassenbuch – Wochenlauf (Produktiv,
> PostgreSQL)“ (ROg3ELB2zHiq8Psr, darin lag am 08.12. bei δ die Testfassung; der Name stammte nicht aus der Datei). Zwei Läufe (210449, 210463)
> schrieben ins echte Klassenbuch: Zeilen 07.12. und 08.12. angelegt (07.12. mit Dozent „Ben Beispiel“ aus portal_dev – **falsch**),
> Kursgruppen und Dozent „Timo“ bei 03.12./04.12. ergänzt, Anwesenheit der vier Tage neu geschrieben (gleiche Werte). Korrektur in Notion
> durch Timo (Kurt hat nur Gastzugang). ROg3 enthält weiter die Produktivfassung (mit Weiche) für das spätere Umschalten: **nicht von Hand starten**.

- [x] **ο1** Aufbau: „Manuell testen“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Konfiguration“ → … (23 Knoten).
- [x] **ο2** Gewählte Variante: **Execute workflow** → alle aktiven Knoten grün wie in δ2; „Kursgruppen & Dozent“ liefert die Kurstage
  der letzten 7 Tage (Dozent wie in δ3, sofern Bens Eintrag noch im Zeitraum liegt). Notion-Klassenbuch unverändert.
- [x] **ο3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  **Execute workflow** → Lauf endet grün nach „Gewählte Variante?“ (keine Ausgabe), „Konfiguration“ läuft **nicht**.
- [x] **ο4** Weiche, Wahl ungültig: `wert` auf `xyz` → **Execute workflow** → Fehler in „Gewählte Variante?“: „Datenbank-Wahl fehlt oder ist ungültig …“.
- [x] **ο5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre.

## π. Datenbank-Weiche (409) in „Webseiten-Statistik“ (Pilot für die Webhook-Workflows)

Beschluss 10.12.2026: Webhook-Workflows in zwei Varianten bekommen hinter dem Webhook die Weiche „Datenbank-Wahl lesen“ →
„Gewählte Variante?“ → „Richtige Variante?“. Ruft jemand die Adresse der **nicht gewählten** Variante auf (z. B. veraltete konfig.js im
Browser-Zwischenspeicher, Team-App), antwortet sie mit **HTTP 409** und `{ ok: false, fehler: "Falsche Datenbank-Variante: …", datenbank:
{ gewaehlt, variante } }` („Falsche Variante melden“); dahinter läuft nichts. Fehlt die Wahl oder ist sie ungültig, antwortet sie mit
**HTTP 503** und „Die Datenbank-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.“ („Wahl fehlt melden“) und bricht
danach mit Fehler ab („Wahl fehlt: Fehler auslösen“), damit der Fehler-Workflow meldet.
(Erster Durchlauf 10.12. mit Abbruch ohne Antwort: π1–π3, π5 ok; π4 zeigte nur „…gerade nicht erreichbar“ → 503-Zweig ergänzt, π neu.)
Pilot ist „TEAM: Webseiten-Statistik (Portal, PostgreSQL)“ (Webhook team-web-pg, **veröffentlicht**, das Portal nutzt ihn).

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: `team/n8n/out/web-statistik.postgre.workflow.json` importieren und den **bestehenden** Workflow
   „TEAM: Webseiten-Statistik (Portal, PostgreSQL)“ ersetzen; Zugänge prüfen (Postgres account). Danach „…“ → [Settings]
   (der Import übernimmt die Einstellungen nicht): Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save] → **Publish**
   (er war schon veröffentlicht; ohne Publish läuft die alte Fassung weiter).
   (Den Live-Workflow „TEAM: Webseiten-Statistik (Portal)“ nicht anfassen.)

- [x] **π1** Aufbau: „Web-API“ → „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Richtige Variante?“ mit drei Ausgängen:
  „Falsche Variante melden“ / „Wahl fehlt melden“ → „Wahl fehlt: Fehler auslösen“ / „Eingang“ → … (15 Knoten).
- [x] **π2** Gewählte Variante: Portal (TesterProxy) → [Übersicht] → [Dashboard] → [Webseiten] → Statistik erscheint wie bisher.
- [x] **π3** Weiche, andere Variante: in n8n [Overview] → [Data tables] → `Portal_Einstellungen` → `wert` von Hand auf `supabase` →
  im Portal [Webseiten] neu öffnen → Fehlermeldung „Falsche Datenbank-Variante: gewählt ist Supabase, diese Adresse gehört zu PostgreSQL.
  Bitte die Seite neu laden.“; in n8n [Executions] endet der Lauf grün in „Falsche Variante melden“, „Eingang“ läuft **nicht**.
- [x] **π4** Weiche, Wahl ungültig: `wert` auf `xyz` → [Webseiten] neu öffnen → Portal zeigt „Die Datenbank-Wahl fehlt oder ist ungültig.
  Bitte den Betreuer des Portals informieren.“; in n8n [Executions] Fehler in „Wahl fehlt: Fehler auslösen“: „Datenbank-Wahl fehlt oder ist
  ungültig …“, und „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ hat gleich danach einen Lauf.
- [x] **π5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre; [Webseiten] wieder wie π2.

## ρ. Datenbank-Weiche (409/503) in allen Webhook-Workflows der Gruppen A und B (PostgreSQL-Varianten)

Wie in π, jetzt für alle Webhook-Workflows, die es in beiden Varianten gibt und die Portal oder Kursseiten über `konfig.js` ansprechen.
Hinter dem Webhook stehen „Datenbank-Wahl lesen“ → „Gewählte Variante?“ → „Richtige Variante?“ (Ausgänge „Falsche Variante melden“ 409 /
„Wahl fehlt melden“ 503 → „Wahl fehlt: Fehler auslösen“ / weiter wie bisher). Besonderheiten:
- **Anhänge** hat schon die Weiche des Aufräumlaufs (03:40); die des Webhooks heißt deshalb „… (API)“, z. B. „Datenbank-Wahl lesen (API)“.
- **Kurs-Anfragen** antwortete bisher sofort beim Eingang. Jetzt sendet „Eingang bestätigen“ direkt hinter der Weiche `{"ok":true}` wie bisher.
- **Portal-API v2** entsteht aus der Supabase-Vorlage (team/n8n/bauen.mjs → `npm run team:bauen` bzw. `node team/n8n/bauen.mjs`).
- Nur die **PostgreSQL**-Varianten werden jetzt eingespielt. Die Supabase-Varianten mit Weiche kommen erst beim Umstieg (die Live-Workflows
  bleiben bis dahin unverändert, auch für die Team-App).
- Setup-Assistent (Chat) und WhatsApp-Eingang sind nicht dabei: der Chat hat seit η die stille Weiche, der Eingang wird gesondert behandelt.

Vorher:
1. `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
2. n8n: je Zeile die Datei aus `team/n8n/out/` importieren und den **bestehenden** Workflow ersetzen; Zugänge prüfen (Postgres account, S3,
   OpenAI, Twenty, Notion, Telegram, WhatsApp – was der Workflow vorher hatte). „…“ → [Settings]: Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ und Timezone „Europe/Berlin“ (der Import setzt sie zurück, siehe θ; wichtig vor allem
   bei **Anhänge** wegen des Laufs um 03:40) → [Save] → **Publish** (alle sind veröffentlicht).

   | Datei | Workflow | Knoten |
   |---|---|---|
   | portal-api.postgre.workflow.json | TEAM: Portal-API v2 (PostgreSQL, Agenten) | 28 |
   | nachrichten.postgre.workflow.json | TEAM: Nachrichten (Portal, PostgreSQL) | 14 |
   | chat.postgre.workflow.json | TEAM: Chat (Portal, PostgreSQL) | 14 |
   | chat-helfer.postgre.workflow.json | TEAM: Chat-Helfer (Portal, PostgreSQL) | 16 |
   | chat-anhaenge.postgre.workflow.json | TEAM: Anhänge (Portal, PostgreSQL, S3) | 34 |
   | diktat.postgre.workflow.json | TEAM: Diktat (PostgreSQL) | 20 |
   | wa-inbox.postgre.workflow.json | TEAM: WhatsApp-Inbox (Portal, PostgreSQL) | 32 |
   | wa-vorlage.postgre.workflow.json | TEAM: WhatsApp-Vorlage senden (App, PostgreSQL) | 20 |
   | portal-assistent.postgre.workflow.json | TEAM: Portal-Assistent (Fragen zu Firma und Portal, PostgreSQL) | 15 |
   | klassenbuch.postgre.workflow.json | TEAM: Klassenbuch (Notion → Portal, PostgreSQL) | 16 |
   | werbung.postgre.workflow.json | TEAM: ChatGPT-Werbung (Portal, PostgreSQL) | 14 |
   | vertrieb.postgre.workflow.json | TEAM: Vertrieb-Pipeline (Twenty, PostgreSQL) | 18 |
   | social.postgre.workflow.json | TEAM: Social-Upload (PostgreSQL, S3) | 44 |
   | social-kommentare.postgre.workflow.json | TEAM: Social-Kommentare (Portal, PostgreSQL) | 14 |
   | kurs-community.postgre.workflow.json | KURS: Community (Fragen, Antworten, Nachricht an Dozent, PostgreSQL) | 19 |
   | kurs-anfrage.postgre.workflow.json | KURS: Anfragen von der Kursseite (Zugang + Angebot, PostgreSQL) | 15 |

   (Die Live-Workflows ohne „PostgreSQL“ im Namen nicht anfassen.)

- [x] **ρ1** Aufbau: jeder der 16 Workflows hat die Knotenzahl aus der Tabelle; Stichprobe in zwei Workflows: „Richtige Variante?“ hat drei
  Ausgänge („Falsche Variante melden“ / „Wahl fehlt melden“ → „Wahl fehlt: Fehler auslösen“ / bisheriger erster Knoten).
- [x] **ρ2** Gewählte Variante (Portal über TesterProxy): Portal lädt (Aufgaben = Portal-API), [Nachrichten] öffnen, [Chat] öffnen, im Chat
  mit 🎙️ eine Sprachnachricht einsprechen bzw. den Haken „KI korrigieren“ nutzen (das ist der Chat-Helfer; der Assistent-Knopf „💬 Fragen?“ ist im Chat und in WhatsApp absichtlich ausgeblendet) und eine Datei anhängen, [Diktat] kurz aufnehmen, [WhatsApp] Inbox öffnen, [Klassenbuch], [Werbung], [Vertrieb],
  [Social Media] Kalender mit Kommentaren, Assistent (Knopf unten rechts) eine Frage – alles wie vor dem Import. Kursseite
  `http://127.0.0.1:8788/community/` lädt die Beiträge. (WhatsApp-Vorlage und Kurs-Anfrage nicht senden: echte Nachrichten.)
- [x] **ρ3** Weiche, andere Variante: Portal geöffnet lassen. [Data tables] → `Portal_Einstellungen` → `wert` auf `supabase` →
  im offenen Portal [Nachrichten], [Chat] und [Klassenbuch] öffnen → jeweils die Meldung „Falsche Datenbank-Variante: gewählt ist Supabase,
  diese Adresse gehört zu PostgreSQL. Bitte die Seite neu laden.“ Dann Portal neu laden → Karte „Keine Verbindung“ mit derselben Meldung
  (Portal-API). Die Community-Seite lädt keine Beiträge. In n8n [Executions] enden diese Läufe grün in „Falsche Variante melden“.
- [x] **ρ4** Weiche, Wahl ungültig: `wert` auf `xyz` → Portal neu laden → Karte „Keine Verbindung“ mit „Die Datenbank-Wahl fehlt oder ist
  ungültig. Bitte den Betreuer des Portals informieren.“; in n8n Fehler in „Wahl fehlt: Fehler auslösen“, „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ läuft danach.
- [x] **ρ5** Zurücksetzen: `npm run team:datenbank-wahl` → „n8n: (keine Wahl) → postgre“; `-- zeigen` → beide postgre; Portal wie ρ2.
- [x] Nachgeprüft per n8n-API (11.12.2026): alle 16 veröffentlicht, Knoten und Verbindungen wie in `team/n8n/out/`, „Richtige Variante?“ mit
  3 Ausgängen, Error Workflow und Timezone „Europe/Berlin“ gesetzt.
- [x] **ρ6** Neu: Anhänge mit Endung **.md** (als text/plain, an Datenbank und Bucket ändert sich nichts). n8n: `chat-anhaenge.postgre.workflow.json`
  importieren und „TEAM: Anhänge (Portal, PostgreSQL, S3)“ ersetzen; Zugänge (Postgres account, S3) prüfen, Error Workflow und Timezone
  „Europe/Berlin“ setzen → [Save] → Publish. Portal neu laden (Strg+F5) → [Chat] → Büroklammer → eine `.md`-Datei anhängen und senden →
  sie erscheint als Datei-Karte 📃; [Öffnen] zeigt den Text (auf Umlaute achten), der Download ⬇ behält den Namen mit `.md`. Eine `.html`-Datei wird weiter abgelehnt.

## σ. Gruppe D: Verteiler für die festen Adressen (Meta: wa-eingang, GoHighLevel: vertrieb-reaktivierung-antwort)

Meta und GoHighLevel kennen nur je eine Adresse und lesen `konfig.js` nicht. Diese feste Adresse übernimmt jetzt ein **Verteiler**:
Er liest die Datenbank-Wahl und reicht den Aufruf unverändert (Body byte-genau, Signatur bzw. Secret im Kopf) an `<adresse>-sb`
(Supabase) oder `<adresse>-pg` (PostgreSQL) weiter und gibt deren Antwort zurück. Fehlt die Wahl: 503 und Fehler-Workflow.
Die bisherigen Live-Workflows ziehen dafür auf `…-sb` um (Inhalt unverändert, nur Adresse neu und Webhook-Weiche davor);
die PostgreSQL-Varianten bekommen ebenfalls die Webhook-Weiche (409/503, falls jemand sie direkt aufruft).

- **A-SB** = „KOM: WhatsApp Eingang (Workflow A)“ (`ogODRRnEHNP5yg4B`, bisher live auf wa-eingang) → `wa-eingang-sb`
- **A-PG** = „KOM: WhatsApp Eingang (Workflow A, PostgreSQL)“ (`TfFxiZXSZfmBae5E`) → `wa-eingang-pg`
- **R-SB** = „VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe“ (`sJO0sRp9EZLpKtSV`, bisher live) → `vertrieb-reaktivierung-antwort-sb`
- **R-PG** = „VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe (PostgreSQL)“ (`odvLIVFqw94fcCMu`) → `vertrieb-reaktivierung-antwort-pg`
- **V-WA** = „KOM: WhatsApp Eingang – Verteiler (Meta)“ (neu) → `wa-eingang`
- **V-R** = „VERTRIEB: Reaktivierung Antwort – Verteiler (GoHighLevel)“ (neu) → `vertrieb-reaktivierung-antwort`

**Wichtig – echte Aufrufe bei Wahl postgre:** A-PG prüft die Meta-Signatur mit dem App-Secret aus portal_dev (dort steht nur das
TEST-Secret), R-PG das GoHighLevel-Secret aus seinem Code (nur TEST-Secret). Echte Nachrichten von Meta und Aufrufe von GoHighLevel
bekommen deshalb bei Wahl postgre **401**. Bei Wahl supabase scheitern sie an der Supabase-Sperre (wie schon seit 01.12.).
Echte Aufrufe kommen erst an, wenn die echten Secrets in der PostgreSQL-Variante stehen (eigener Schritt, mit Timo). Steht das echte
App-Secret dort, antwortet B-PG echten Kunden über Meta.

Einspielen (Reihenfolge wichtig: die feste Adresse muss frei sein, bevor ein Verteiler sie bekommt; dazwischen nimmt sie niemand an).
Nach jedem Import „…“ → [Settings]: **Error Workflow** wie angegeben, **Timezone** „Europe/Berlin“, **Save successful production
executions** „Do not save“ (Nachrichteninhalte, Telefonnummern) → [Save] → **Publish**:

| # | Datei aus `team/n8n/out/` | ersetzt bzw. neu | Knoten | Error Workflow |
|---|---|---|---|---|
| 1 | wa-eingang.postgre.workflow.json | ersetzt A-PG | 34 | PORTAL: Fehlermeldung (PostgreSQL-Entwicklung) |
| 2 | reaktivierung-antwort.postgre.workflow.json | ersetzt R-PG | 14 | PORTAL: Fehlermeldung (PostgreSQL-Entwicklung) |
| 3 | wa-eingang.supabase.workflow.json | ersetzt A-SB | 32 | ⚠️ Überwacher – Fehler-Benachrichtigung |
| 4 | verteiler-wa-eingang.workflow.json | **neu** V-WA | 14 | ⚠️ Überwacher – Fehler-Benachrichtigung |
| 5 | reaktivierung-antwort.supabase.workflow.json (enthält das echte Secret, nur lokal) | ersetzt R-SB | 13 | ⚠️ Überwacher – Fehler-Benachrichtigung |
| 6 | verteiler-reaktivierung-antwort.workflow.json | **neu** V-R | 11 | ⚠️ Überwacher – Fehler-Benachrichtigung |

Zugänge prüfen: A-PG/R-PG „Postgres account“; A-SB/R-SB „Supabase account“ (wie bisher). Die Verteiler brauchen keinen Zugang.
Zwischen 3 und 4 sowie zwischen 5 und 6 nimmt niemand die feste Adresse an (kurze Lücke, beschlossen 11.12.2026).

- [x] **σ1** Aufbau (prüft Claude per n8n-API): alle sechs veröffentlicht, Knotenzahl und Adressen wie oben, Einstellungen gesetzt.
  Befund 11.12.: alle sechs veröffentlicht, Adressen und Verbindungen wie gebaut, je Workflow +1 Knoten (eigener Notizzettel mit der
  Adresse). Error Workflow und Zeitzone überall richtig. **„Save successful production executions: Do not save“ fehlt** bei V-WA, V-R,
  A-PG und R-PG (erfolgreiche Läufe werden mit Inhalt gespeichert) → in σ2a nachholen.
- [x] **σ2** (erst nach σ2a bestanden) WhatsApp über den Verteiler, Wahl postgre (`npm run team:datenbank-wahl -- zeigen` → beide postgre):
  `node team/server/wa-test.mjs verify --verteiler` → „HTTP 200 12345“ und „HTTP 403“;
  `node team/server/wa-test.mjs senden 490000000001 "Hallo über den Verteiler" --verteiler` → „HTTP 200 EVENT_RECEIVED“, die Nachricht steht
  im Portal unter [WhatsApp]; `node team/server/wa-test.mjs falsch 490000000001 "x" --verteiler` → „HTTP 401 invalid signature“.
  In n8n [Executions]: je Aufruf ein Lauf von V-WA (Fehlerläufe nur bei Fehlern sichtbar) und A-PG.
  Befund 11.12.: Statuscodes richtig (200/403, 200, 401), aber **der Antworttext fehlte** („HTTP 200“ ohne „12345“). Meta braucht den
  Text bei der Verifizierung. Ursache: n8n legt die Antwort bei Antwortformat „Text“ unter `data` ab (nicht `body`), „12345“ dabei
  als Zahl. `C_Verteiler.antwort` liest jetzt `data` (Zahl/JSON wird wieder Text), Simulator und Tests angepasst.
- [x] **σ2a** Verteiler neu einspielen: V-WA und V-R in n8n öffnen → Unpublish → löschen (gibt die feste Adresse frei), dann
  `verteiler-wa-eingang.workflow.json` und `verteiler-reaktivierung-antwort.workflow.json` neu importieren, Einstellungen wie oben
  (Error Workflow, Timezone, Save successful production executions „Do not save“) → [Save] → Publish. Bei A-PG und R-PG nur
  [Settings] → Save successful production executions „Do not save“ → [Save]. Danach σ2 wiederholen: `verify --verteiler` →
  „HTTP 200 12345“; `senden … --verteiler` → „HTTP 200“ mit Antworttext; `reakt-test.mjs … --verteiler` → 200 mit `aufgabe_id`.
  Befund 11.12.: V-WA (`FaY2rJzzDTRrw67q`) und V-R (`qx1OlqpQLObURTfE`) neu, mit neuem Code und allen Einstellungen;
  `verify --verteiler` → „HTTP 200 12345“/403, `senden … --verteiler` → „HTTP 200 EVENT_RECEIVED“. Bei R-PG fehlt „Do not save“ noch.
- [x] **σ3** Karsten-Brücke über den Verteiler: `node team/server/reakt-test.mjs Testlead "Test GmbH" reakt_2026-12_s1 TEST_R3 --verteiler`
  → „HTTP 200“ mit `aufgabe_id`, im Portal eine Aufgabe für „Karsten (Test)“; `node team/server/reakt-test.mjs falsch --verteiler` → „HTTP 401“.
  Befund 11.12.: 200 und 401 (Antworttext siehe σ2a). Nach σ2a: 200 {"ok":true,"uebersprungen":"doppelt"} (Lead war schon angelegt),
  der Antworttext kommt also durch. R-PG „Do not save“ nachgezogen.
- [x] **σ4** Weichen in den Varianten: `node team/server/wa-test.mjs verify` (direkt an wa-eingang-pg) → 200. [Data tables] →
  `Portal_Einstellungen` → `wert` auf `supabase` → `node team/server/wa-test.mjs verify` (direkt) → **409**;
  `node team/server/wa-test.mjs verify --verteiler` → geht jetzt an A-SB (Supabase gesperrt: Fehler, kein 200; in n8n läuft A-SB).
  Befund 11.12.: 200, 409, über den Verteiler 500. Lauf 212363 von A-SB: Weiche ließ durch, „Verify-Token prüfen“ scheitert an
  der Supabase-Sperre (402); V-WA gibt den 500 weiter und meldet den Fehler (Lauf 212362) – wie erwartet.
- [x] **σ5** Wahl ungültig: `wert` auf `xyz` → `node team/server/wa-test.mjs verify --verteiler` → **503**, in n8n Fehler in V-WA
  „Wahl fehlt: Fehler auslösen“, danach läuft „⚠️ Überwacher – Fehler-Benachrichtigung“.
- [x] **σ6** Zurücksetzen: `npm run team:datenbank-wahl` → postgre; `node team/server/wa-test.mjs verify --verteiler` → 200 12345. Befund 11.12.: 200, Text fehlte (σ2a).

## τ. Karsten-Brücke: Secret über Portal_Einstellungen wählen (GoHighLevel)

R-PG („VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe (PostgreSQL)“, `odvLIVFqw94fcCMu`) enthält jetzt alle Secrets aus
`team/server/reakt-test.hide.json` mit ihrem Namen: **secret** = TEST-Secret, **secret1** = echtes Secret aus GoHighLevel.
Welches gilt, steht in der n8n-Datentabelle `Portal_Einstellungen`, Zeile **GHL_SECRET** (`wert` = Name). Fehlt die Zeile oder ist
der Name unbekannt: HTTP 503, danach „Secret-Wahl fehlt: Fehler auslösen“ (Fehler-Workflow). Neu: Knoten „Secret-Wahl lesen“
(hinter der Weiche), „Secret-Wahl fehlt?“ und „Secret-Wahl fehlt: Fehler auslösen“. R-SB bleibt unverändert (Live-Fassung, echtes Secret).

**Achtung:** Bei `DATENBANK` = postgre und `GHL_SECRET` = secret1 legen echte Aufrufe aus GoHighLevel Aufgaben in der
PostgreSQL-Variante an (portal_dev, für „Karsten (Test)“). Nach τ3 deshalb wieder auf secret stellen (τ5), bis Timo umschaltet.

Einspielen:
1. [Data tables] → `Portal_Einstellungen` → neue Zeile: `schluessel` = `GHL_SECRET`, `wert` = `secret`.
2. `team/n8n/out/reaktivierung-antwort.postgre.workflow.json` importieren (ersetzt R-PG, 17 Knoten). [Settings]: Error Workflow
   „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“, Timezone „Europe/Berlin“, Save successful production executions „Do not save“
   → [Save] → Publish. Zugang „Postgres account“ prüfen.

- [x] **τ1** Aufbau (prüft Claude per n8n-API): R-PG veröffentlicht, 17 Knoten, Secrets secret und secret1 eingebaut, Einstellungen.
  Befund 11.12.: veröffentlicht, 17 Knoten + eigener Notizzettel, beide Secrets gleich reakt-test.hide.json, Einstellungen vollständig.
- [x] **τ2** Wahl secret: `node team/server/reakt-test.mjs Testlead "Test GmbH" reakt_2026-12_s1 TEST_T1 --verteiler` → 200 mit
  `aufgabe_id`; `node team/server/reakt-test.mjs Testlead "Test GmbH" reakt_2026-12_s1 TEST_T2 --verteiler --secret secret1` → 401.
- [x] **τ3** `wert` auf `secret1`: `… TEST_T3 --verteiler --secret secret1` → 200 mit `aufgabe_id` (Aufgabe für „Karsten (Test)“);
  `… TEST_T4 --verteiler` (TEST-Secret) → 401.
- [x] **τ4** `wert` auf `xyz`: `… TEST_T5 --verteiler` → 503 „Die Secret-Wahl fehlt oder ist ungültig …“, in n8n Fehlerlauf von R-PG
  („Secret-Wahl fehlt: Fehler auslösen“), danach meldet „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“.
  Befund 11.12.: 503; R-PG Lauf 212695 „Secret-Wahl: „xyz“ ist kein eingebautes Secret.“ Der Verteiler V-R meldet den 503 als
  5xx ebenfalls (Lauf 212694, Überwacher): zwei Meldungen für einen Fehler, so gebaut (Gruppe D).
- [x] **τ5** Zurück: `wert` auf `secret`; `… TEST_T6 --verteiler` → 200.

## υ. Lokaler Betrieb mit der echten Datenbank `portal` (ab 14.12.2026)

Stand: Credential „Postgres account“ zeigt auf **`portal`** (echte Daten aus dem Supabase-Dump vom 09.12.), Wahl `DATENBANK` = postgre,
`GHL_SECRET` = secret (echte GoHighLevel-Aufrufe → 401), „KOM: WhatsApp Eingang (Workflow A, PostgreSQL)“ **unveröffentlicht**
(echte WhatsApps von Kunden → 404, Meta stellt später erneut zu). Nur Kurt arbeitet damit über den TesterProxy; das öffentliche Portal
und die Kursseiten rufen weiter die Supabase-Workflows auf (Supabase gesperrt).

**Regeln:** Es sind echte Daten der Kollegen. Lesen ist frei. Schreiben nur mit eigenen Test-Einträgen, die mit **„TEST υ“** beginnen und
am Ende wieder gelöscht werden; dabei niemanden außer dir als Bearbeiter, Empfänger oder Chat-Mitglied eintragen (die Kollegen sehen es
sonst nach dem Umstieg). **Nichts** an Kunden senden (WhatsApp-Inbox und Vorlagen nur ansehen). Bei einem Fehler: Uhrzeit, Register,
Meldung notieren – die Ausführung lese ich per n8n-API.

**Erwartet und kein Fehler:** Dateien, die noch in Supabase-Storage liegen (ältere Chat-Anhänge, Social-Medien), laden nicht – der Umzug
der Dateien steht noch aus. „KI Office“ hängt weiter an Supabase.

Vorher:
- [x] **υ0a** `npm run team:datenbank-wahl -- zeigen` → „n8n: postgre   konfig.js: postgre“.
- [x] **υ0b** Portal über den TesterProxy mit Strg+F5 neu laden (konfig.js: `datenbank: 'portal'`); oben keine Fehlermeldung.

Lesen (Daten vollständig umgezogen?):
- [x] **υ1** Anmeldung: Name, Rolle und Bild stimmen; Menü oben rechts → „Meine Daten“ zeigt deine echten Angaben.  
  Befund 14.12.: E-Mail und WhatsApp-Nummer stimmen; **kein Bild** (Thema für später, nicht vordringlich).
- [x] **υ2** [Übersicht] und [Übersicht] → [Dashboard]: Zahlen plausibel (offene Aufgaben, Arbeitszeit), keine Meldung, auch nicht nach 2 Minuten.
- [x] **υ3** [Aufgaben]: die Liste entspricht dem Stand, den du kennst (auch erledigte und die anderer Kollegen); eine ältere Aufgabe
  öffnen → Beschreibung, Bearbeiter, Fälligkeit und Kommentare vollständig, Umlaute richtig.
- [x] **υ4** [Projekte] und [Notizen]: vorhandene Einträge da, Inhalte vollständig.
- [x] **υ5** [Arbeitszeit]: deine Einträge der letzten Monate da, Summen plausibel; Admin-Sicht der anderen (falls du Admin bist).
- [x] **υ6** [Team]: alle Mitglieder mit Rolle; Nachrichten-Posteingang: ältere Nachrichten da, ungelesen/gelesen stimmt.
- [x] **υ7** [Chat]: deine Chats mit Verlauf; Namen, @-Markierungen und Reaktionen richtig. Ältere Anhänge: Laden schlägt fehl (erwartet,
  siehe oben) – die Seite darf dabei aber nicht hängen oder eine Fehlermeldung oben zeigen.  
  Befund 14.12.: ok. Markieren allein schwer prüfbar: Wer sich im Chat selbst markiert, bekommt keine Nachricht (so gebaut,
  `team_chat.sql`: Absender ausgenommen); wer sich in einer Notiz selbst markiert, bekommt eine. Uneinheitlich, aber wie in Supabase.
- [x] **υ8** [Social Media]: Kalender mit den Beiträgen, Ideen, Kommentaren; Bilder aus Supabase fehlen (erwartet).
- [x] **υ9** [WhatsApp] (nur ansehen!): echte Gespräche mit Verlauf bis 09.12.; **nichts senden**, keine Vorlage auswählen.
- [x] **υ10** [Diktat] → „Letzte Diktate“, [Vertrieb], [Kurs & Teilnehmer], [Übersicht] → [Dashboard] → [Webseiten],
  [ChatGPT-Werbung]: laden ohne Fehler („Mitglied prüfen“ läuft jetzt gegen `portal`).  
  Befund 14.12.: ok. „Letzte Diktate“ war leer, ein neues Diktat erscheint dort. [ChatGPT-Werbung] gibt es nur für die Rolle
  „admin“ (`ADS_ROLLEN` in index.html) – als Kurt (Dozent/Technik) richtig ausgeblendet; mit einem Admin-Zugang nachholen.

Schreiben (nur Test-Einträge, danach löschen):
- [x] **υ11** Aufgabe „TEST υ Aufgabe“ anlegen, **dich selbst** als Bearbeiter; ändern, kommentieren, erledigt, löschen.
- [x] **υ12** Notiz „TEST υ Notiz“ anlegen, löschen, aus dem Papierkorb wiederherstellen, wieder löschen (bleibt 30 Tage im
  Papierkorb und verschwindet dann von selbst; einen Knopf „endgültig löschen“ gibt es nicht).
- [x] **υ13** Arbeitszeit: Eintrag „TEST υ“ für heute erfassen, ändern, löschen (Summe danach wie vorher).
- [x] **υ14** Chat: Gruppe „TEST υ“ **nur mit dir** anlegen; Nachricht mit Umlauten, ein Bild und ein PDF anhängen (S3), Vorschau und
  Herunterladen prüfen, Datei entfernen; danach die Gruppe verlassen/löschen. Falls ein Chat nur mit dir nicht geht: überspringen.  
  Befund 14.12.: ok. Beim Anlegen verlangt der Dialog ein weiteres Mitglied → Timo mit angelegt und gleich wieder entfernt.
- [x] **υ15** Social Media (S3): [Social Media] → Kasten „🌐 Öffentliche Medien für Beiträge“ → [+ Medium hochladen] → Bild
  „TEST υ“ hochladen, dessen Adresse kopieren. Dann [+ Beitrag] „TEST υ“ (Status „Idee“, **nicht** „Geplant“) → Adresse ins Feld
  „Medien“ einfügen → die Vorschau erscheint direkt unter dem Feld. Speichern, wieder öffnen, Beitrag und Medium löschen.  
  (14.12.: erste Fassung dieses Schritts war unklar – im Beitrag gibt es kein Hochladen, nur das Feld für öffentliche Adressen.)  
  Befund 14.12.: ok.
- [x] **υ16** Diktat: kurze Aufnahme („Test υ“), Text erscheint unter „Letzte Diktate“, Eintrag löschen (OpenAI, kleine Kosten).
- [ ] **υ17** Portal-Assistent: Frage zu echten Daten, z. B. „Welche Aufgaben habe ich offen?“ → Antwort passt zu υ3 (OpenAI, kleine Kosten).  
  **Nicht bestanden (14.12.):** „Der Assistent konnte gerade nicht antworten.“ Lauf 216721: Daten aus `portal` richtig geladen, aber
  OpenAI antwortet „The model `gpt-5-mini` has been deprecated … model_not_found“ – OpenAI hat gpt-5-mini am **11.12.2026 abgeschaltet**
  (empfohlener Nachfolger `gpt-6.1-terra`). Kein Datenbank-Fehler; betrifft alle Workflows mit gpt-5-mini (auch die Supabase-Fassungen).

Danach (prüft Claude per n8n-API):
- [x] **υ18** Alle Läufe der PostgreSQL-Workflows seit der Umstellung grün; keine Meldung von „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“.  
  ✔ 15.12. (Stand 11:40): grün bis auf die zwei absichtlich gesperrten Social-Läufe („VORLÄUFIG gesperrt“): Veröffentlicher Instagram
  (alle 15 Minuten) und Freigabe-Erinnerung (08:31). Nur diese beiden haben die Fehlermeldung ausgelöst. Eine E-Mail geht bei gleichem
  Fehler höchstens alle 6 Stunden hinaus (`C_FehlerMeldung.js`).
- [x] **υ19** Am 15.12.: „TEAM: Anhänge (Portal, PostgreSQL, S3)“ läuft um 03:40 gegen `portal` grün.  
  ✔ 15.12.: grün (Lauf 217497); nichts fällig, das Löschen in S3 wurde dabei also nicht durchlaufen.
- [ ] **υ20** Keine „TEST υ“-Einträge mehr übrig (Kurt per psql; die Abfrage liest nur und durchsucht alle Tabellen).
  Erwartet bleiben `team_papierkorb` (30 Tage) und evtl. `team_notiz_versionen`, `team_social_medien` (Status „geloescht“).

  ```bash
  psql "host=127.0.0.1 dbname=portal user=portal_test" <<'SQL'
  select * from (
    select table_name, (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) as n from %I zz where zz::text ilike %L', table_name, '%TEST υ%'), false, true, '')))[1]::text::int as zeilen
    from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
  ) x where zeilen > 0 order by 1;
  SQL
  ```

  Befund 15.12.: 2 Chats „TEST υ“ (ohne Mitglieder), 1 Posteingangs-Nachricht (Kurt an Kurt), 6 Einträge im Papierkorb (erwartet).
  „Chat verlassen“ löscht den Chat nicht, und für Nachrichten gibt es im Portal kein Löschen – daher per SQL, in zwei Schritten:
  - [x] **υ20a** (15.12., erledigt) Chat chat_6b5c9d8e… und Nachricht msg_504f1b25… löschen; die 2 Dateien in chat_d4661cc3… auf „vor 31 Tagen
    entfernt“ setzen, damit der Lauf am 16.12. um 03:40 sie aus S3 löscht (prüft zugleich das bei υ19 nicht durchlaufene Löschen).
  - [ ] **υ20b** (16.12.) Lauf 03:40 grün, beide Dateien „geloescht“ (Claude per n8n-API); danach chat_d4661cc3… löschen und die Abfrage oben
    wiederholen: nur noch `team_papierkorb`.

Nicht in υ (bewusst): WhatsApp senden (Inbox, Vorlagen, an Team, Nachfassen), Meta-Eingang, GoHighLevel, Instagram-Veröffentlichung,
Zeitplan-Workflows mit Nachrichten an Menschen. Diese kommen vor dem Push in einem eigenen Abschnitt.

## φ. Neues OpenAI-Modell `gpt-6.1-terra` (Ersatz für das abgeschaltete `gpt-5-mini`)

OpenAI hat `gpt-5-mini` am 11.12.2026 abgeschaltet (Befund υ17). Im Repo steht jetzt überall `gpt-6.1-terra` (laut OpenAI der Nachfolger);
alle Workflows sind neu gebaut. Ob das Modell unsere Aufrufe so annimmt (`reasoning_effort: 'low'`, `max_completion_tokens`,
`response_format: json_object`), zeigen erst diese Tests. Die Spracherkennung `gpt-4o-mini-transcribe` bleibt (läuft bis 26.02.2027).

Einspielen (PostgreSQL-Varianten, je den **bestehenden** Workflow ersetzen; danach „…“ → [Settings]: Timezone „Europe/Berlin“,
Error Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ → [Save]; Zugänge „Postgres account“ und „OpenAI account“ prüfen;
bei veröffentlichten Workflows [Unpublish] → [Publish]):
1. `team/n8n/out/portal-assistent.postgre.workflow.json` → „TEAM: Portal-Assistent (Fragen zu Firma und Portal, PostgreSQL)“
2. `team/n8n/out/chat-helfer.postgre.workflow.json` → „TEAM: Chat-Helfer (Portal, PostgreSQL)“
3. `team/n8n/out/diktat.postgre.workflow.json` → „TEAM: Diktat (PostgreSQL)“
4. `team/n8n/out/wa-antwort.postgre.workflow.json` → „KOM: WhatsApp Antwort (Workflow B, PostgreSQL)“
5. `team/n8n/out/kurs-setup-assistent.postgre.workflow.json` → „KURS: Setup-Assistent (Chat mit Screenshots, PostgreSQL)“

- [x] **φ1** υ17 wiederholen: Portal-Assistent „Welche Aufgaben habe ich offen?“ → Antwort passt zu deinen Aufgaben.
  ✔ 14.12.: ok (Lauf 216784).
- [x] **φ2** Chat-Helfer: in der Gruppe „TEST υ“ (nur du) Haken „KI korrigieren“, „ich glaube das ich morgen komme“ senden →
  korrigierte Fassung steht im Feld.
  ✔ 14.12.: ok, „Ich glaube, dass ich morgen komme“ (Lauf 216799).
- [x] **φ3** Diktat: kurze Aufnahme → bereinigter Text und Zusammenfassung erscheinen. (υ16 lief zwar ohne Meldung, die Bereinigung
  mit gpt-5-mini kann dabei aber schon nicht mehr gegriffen haben – ich prüfe beide Läufe in φ6.)
  ✔ 14.12.: bereinigt und zusammengefasst (Lauf 216894).
  **Befund υ16:** Lauf 216319 bekam von OpenAI „model_not_found“ und fiel still auf das Rohtranskript zurück (Portal meldet
  „Rohtranskript, die KI-Bereinigung war nicht verfügbar“, so gewollt). Die Aktivitätszeile behauptete trotzdem „KI-bereinigt“ –
  behoben in `C_Diktat.aktivitaetBauen` (Zusatz nur noch bei `bereinigt`); wirkt nach dem nächsten Import von `diktat.*.workflow.json`.
- [x] **φ4** Kurs-Setup-Assistent (PostgreSQL): über den TesterProxy eine Kursseite öffnen, im Chat unten rechts eine Frage stellen → Antwort.
  ✔ 14.12.: ok (u. a. Lauf 216967).
- [ ] **φ5** WhatsApp-Bot (Workflow B, PostgreSQL): **nur simuliert** wie in P (`wa-test.mjs`) – geht erst, wenn Workflow A wieder
  veröffentlicht ist und mit dem TEST-Secret arbeitet; bis dahin zurückgestellt.
- [x] **φ6** (prüft Claude per n8n-API) Läufe von φ1–φ4 grün, Modell in der OpenAI-Antwort `gpt-6.1-terra`.
  ✔ 14.12.: alle grün, OpenAI meldet `gpt-6.1-terra`; `reasoning_effort`, `max_completion_tokens` und `json_object` werden angenommen.

Die Supabase-Fassungen kommen mit der Weiche in Abschnitt χ. Das KI Office („TEAM: Office-API“, `office/n8n/office-api.workflow.json`,
und die Office-Ausführer `office/n8n/ausfuehrer-*.workflow.js`) läuft zurzeit in keiner Fassung und kommt erst nach χ dran.
Im KI Office zählt `gpt-6.1-terra` vorläufig als „günstig“ wie vorher gpt-5-mini – Preis noch nicht geprüft.

## χ. Supabase-Fassungen mit Weiche einspielen (vor dem Push)

Ziel: Beide Datenbanken laufen über dieselbe Weiche. Stehen n8n (`Portal_Einstellungen` → `DATENBANK`) und `docs/team/konfig.js`
gleich, arbeitet die passende Fassung; weichen sie ab, antwortet die aufgerufene Fassung mit 409 („falsche Variante“), Zeitplan-Läufe
enden still, der Kurs-Chat schweigt. Bei Übereinstimmung ändert die Weiche nichts am Verhalten.

Die Dateien `team/n8n/out/*.supabase.workflow.json` bringen den ganzen Branch-Stand mit (nicht nur Weiche und Modell). Solange n8n auf
`postgre` steht, bekommt das Live-Portal (GitHub Pages, Stand `main`, ruft nur die Supabase-Adressen) nach dem Einspielen 409. Das ist
gewollt und stört nicht, solange Supabase gesperrt ist. Testen lassen sich die Supabase-Fassungen erst, wenn Supabase wieder erreichbar ist.

**Stand 14.12.2026 (geprüft von Claude per n8n-API und Sicherung `n8n-sicherung/` vom 09.12.):** Von 32 Supabase-Fassungen sind 2 mit
Weiche eingespielt (KOM: WhatsApp Eingang (Workflow A) und VERTRIEB: Reaktivierung Antwort, 11.12., Abschnitt σ). Die übrigen 30 laufen
ohne Weiche im Stand von `main`. Alle 30 behalten beim Ersetzen ihre ID; die Querverweise in den Dateien stimmen (Doku-Wissen einlesen
→ „einen Teil einlesen“ dTB9K0199tCS0KgR, Workflow A → Workflow B DVGX3cltu2qbqLJE, Workflow B nimmt nur Aufrufe von A ogODRRnEHNP5yg4B an).
„TEAM: Diktat“ hat seit 14.12. 17:28 einen nicht veröffentlichten Entwurf (Inhalt wie bisher, noch gpt-5-mini) – wird durch den Import ersetzt.

Einspielen: je Workflow den **bestehenden** ersetzen (gleiche ID). Der Import verliert die Settings, deshalb danach „…“ → [Settings]:
**Error Workflow** „⚠️ Überwacher – Fehler-Benachrichtigung“, **Timezone** „Europe/Berlin“, dazu die Werte der Spalte „Settings“
(„nicht speichern“ = Save successful production executions → „Do not save“) → [Save]. Danach den Veröffentlichungsstand **wie bisher**
(Spalte „jetzt“): veröffentlichte [Unpublish] → [Publish], nicht veröffentlichte bleiben aus. Zugang überall „Supabase account“ bzw. wie bisher.

| # | Datei (`team/n8n/out/…supabase.workflow.json`) | n8n-Workflow | ID | jetzt | Settings |
|---|---|---|---|---|---|
| 1 | portal-assistent | TEAM: Portal-Assistent (Fragen zu Firma und Portal) | TJ5E1KT5MvzxvoD9 | pub | – |
| 2 | chat-helfer | TEAM: Chat-Helfer (Portal) | Udi7cuPyYwWUlWGT | pub | – |
| 3 | diktat | TEAM: Diktat | Zvn018lfOXFuzenF | pub | nicht speichern, Timeout 300 s |
| 4 | wa-antwort | KOM: WhatsApp Antwort (Workflow B) | DVGX3cltu2qbqLJE | pub | nicht speichern, Timeout 240 s, „This workflow can be called by“: nur ogODRRnEHNP5yg4B |
| 5 | kurs-setup-assistent | KURS: Setup-Assistent (Chat mit Screenshots) | YTwDOUFSkeNnZ7DW | pub | nicht speichern |
| 6 | chat | TEAM: Chat (Portal) | EjzNbDUU28ngwKQi | pub | – |
| 7 | nachrichten | TEAM: Nachrichten (Portal) | 0tUWBdqqBPtnlfAj | pub | – |
| 8 | chat-anhaenge | TEAM: Anhänge (Portal) | 26mU82EnBPDha4Fg | pub | – |
| 9 | portal-api | TEAM: Portal-API v2 (Supabase, Agenten) | kMuDaDmT9rCN5Vs2 | pub | nicht speichern |
| 10 | social | TEAM: Social-Upload | ZfStqgtH3IZugnv5 | pub | – |
| 11 | social-kommentare | TEAM: Social-Kommentare (Portal) | 5ycEJzTTwsxgtLYN | aus | – |
| 12 | vertrieb | TEAM: Vertrieb-Pipeline (Twenty) | cWDiokGOeQT5uFsY | pub | – |
| 13 | wa-inbox | TEAM: WhatsApp-Inbox (Portal) | PUrXB6zVrUjUpbGh | pub | nicht speichern |
| 14 | wa-vorlage | TEAM: WhatsApp-Vorlage senden (App) | OsLyyXUA3G4WyETH | pub | – |
| 15 | wa-wissen | KOM: Bot-Wissen laden (manuell) | e40CBoDLw002S4yB | aus | – |
| 16 | klassenbuch | TEAM: Klassenbuch (Notion → Portal) | nej6aYHT2S7Ztip2 | pub | – |
| 17 | kurs-anfrage | KURS: Anfragen von der Kursseite (Zugang + Angebot) | Hlmy8QVmG3qoztMW | pub | nicht speichern |
| 18 | kurs-community | KURS: Community (Fragen, Antworten, Nachricht an Dozent) | Ada8rALcoZZDCEKp | pub | nicht speichern |
| 19 | kurs-wissen-teil | KURS: Doku-Wissen – einen Teil einlesen | dTB9K0199tCS0KgR | pub | nicht speichern, Timeout 1800 s |
| 20 | kurs-wissen-einlesen | KURS: Doku-Wissen für den Assistenten einlesen | Fell1fHY9lAF4G7j | pub | nicht speichern, Timeout 3600 s |
| 21 | web-statistik | TEAM: Webseiten-Statistik (Portal) | mkgTfndZQnmnpsdW | pub | – |
| 22 | werbung | TEAM: ChatGPT-Werbung (Portal) | 0zGdfWautIznsbFU | pub | – |
| 23 | wochenstand | TEAM: Wochenstand für den Portal-Assistenten | f0AG5NxtwzSyDr2c | pub | – |
| 24 | stoerungswaechter | KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe) | aZgKgrnuzjmG9Mjr | pub | nicht speichern |
| 25 | zeiten-freigabe | TEAM: Arbeitszeiten – Freitag Bitte um Freigabe | QwVgLNfbjDtUOPqD | pub | – |
| 26 | monatsabschluss | TEAM: Monatsabschluss Arbeitszeit | gV6jrDNtJhgKbqpp | pub | – |
| 27 | wa-team | KOM: WhatsApp an Team bei neuer Aufgabe | QG7TlVF1CzjlmnDf | aus | nicht speichern |
| 28 | wa-nachfassen | TEAM: WhatsApp-Nachfassen (automatisch) | 4cUBIoGJ8PtlwRK4 | pub | – |
| 29 | ig-momentaufnahme | SOCIAL: Instagram Momentaufnahme täglich (Momentum) | AocTzMhjKY7hClg3 | pub | – |
| 30 | klassenbuch-wochenlauf | Klassenbuch – Wochenlauf (Produktiv) | 9YrBs3HL74iKWUpB | pub | – |

Nicht in χ: die Social-Hintergrundläufe (Veröffentlicher, Freigabe-Erinnerung, Plan & Änderungen) – davon gibt es nur PostgreSQL-Fassungen,
die Supabase-Originale bleiben wie sie sind (siehe „Social-Hintergrund offen“). Das KI Office kommt nach χ.

- [ ] **χ0** (Claude, sobald Supabase erreichbar ist) Schema in Supabase gegen den Branch prüfen. Seit `main` neu: `supabase/team_social_uploads_teilen.sql`
  und danach `supabase/team_social_medien.sql` (beide „kann gefahrlos mehrfach laufen“); falls sie fehlen, im Supabase-SQL-Editor ausführen.
- [x] **χ1** Kurt: die 30 Workflows einspielen wie oben (Reihenfolge beliebig, die IDs bleiben gleich). Davor `npm run team:datenbank-wahl -- zeigen`
  → „n8n: postgre   konfig.js: postgre“.
  ✔ 15.12.: alle 30 eingespielt. **Befund:** Bei 8 (Nr. 1, 2, 3, 6, 7, 12, 13, 14) hießen Knoten nach dem ersten Import „…1“ (z. B.
  „Chat-API1“), vermutlich weil die alten Knoten noch auf der Fläche lagen. Der Code sucht die alten Namen und wäre bei `supabase`
  abgebrochen. Neu importiert, jetzt ok. Darum vor jedem Import die Fläche leeren: [Strg+A], [Entf], dann „Import from File…“.
- [x] **χ2** (Claude per n8n-API) alle 30: Weiche vorhanden („Datenbank-Wahl lesen“), `gpt-5-mini` kommt nicht mehr vor, Settings wie in der Tabelle,
  Veröffentlichungsstand wie bisher, IDs unverändert.
  ✔ 15.12.: alle 30 ok, Knoten, Code und Zugänge wie in den gebauten Dateien. Ohne eigene Weiche, so gebaut: Nr. 4 (Workflow B, wird nur von
  Workflow A aufgerufen, der die Weiche hat) und Nr. 15 (Bot-Wissen, nur Handstart; schreibt unabhängig von der Wahl nach Supabase).
  Nr. 2, 6, 7, 8, 22 und 25 stehen auf „nicht speichern“ (wie vorher, die Tabelle zeigt dort „–“). Nr. 5: n8n verwirft beim Import die
  Optionen für Datei-Upload und `reasoningEffort` (PostgreSQL-Fassung ebenso). Screenshot im Kurs-Chat geht trotzdem: 15.12. mit der
  PostgreSQL-Fassung getestet (Lauf 218889), Bild richtig beschrieben.
  **Befund:** Bei Nachrichten mit Bild kommt `metadata` als Text statt als Objekt an. In Kurs_Chatfragen bleiben dann teilnehmer_id,
  name, kurs und schritt leer, der Assistent kennt den Kurs nicht, und „Meine Kursdaten löschen“ (sucht nach teilnehmer_id) findet die Zeile
  nicht. Betrifft beide Fassungen; die Ausdrücke standen schon in der Sicherung vom 09.12. so.
  Korrigiert mit dem neuen Knoten „Teilnehmer-Angaben lesen“ (`npm run test:team:kurs-wissen` grün); wirkt nach dem Import:
- [x] **χ2b** Kurt: `kurs-setup-assistent.supabase` (YTwDOUFSkeNnZ7DW) und `…postgre` (Dwsv77kpwgloqaqR) neu importieren, im Kurs-Chat eine Frage
  ohne und eine mit Bild stellen; in Kurs_Chatfragen die Zeilen 14 und 65 löschen. Claude prüft: beide neuen Zeilen mit teilnehmer_id, name, kurs, schritt.
  ✔ 15.12.: beide Fassungen richtig eingespielt; PostgreSQL-Fassung mit Bild (Lauf 219068) und ohne Bild (219070) grün, beide Zeilen vollständig.
  Die Supabase-Fassung wird in χ3 mitgetestet (Kurs-Chat auch mit Bild).
- [ ] **χ3** Auf Supabase umstellen (erst wenn Supabase erreichbar ist): in `docs/team/konfig.js` `DATENBANK = 'supabase'`, dann
  `npm run team:datenbank-wahl` → „n8n: postgre → supabase“. Portal lokal neu laden, Kurztest je Bereich: Anmelden, Aufgaben, Chat (Nachricht +
  Anhang), Notiz, Social Media, Vertrieb, Kurs, Webseiten, Diktat, Portal-Assistent, „KI korrigieren“, Kurs-Chat über den TesterProxy.
- [ ] **χ4** Abweichung: nur `konfig.js` zurück auf `'postgre'` (ohne `npm run team:datenbank-wahl`), Portal neu laden → das Portal meldet einen
  Fehler (409 „falsche Variante“) statt Daten. Gegenprobe Zeitplan: n8n steht noch auf `supabase`, also endet ein PostgreSQL-Zeitplan-Lauf still
  (z. B. „KURS: Störungswächter (…, PostgreSQL)“ → [Execute workflow] → hinter „Gewählte Variante?“ geht nichts weiter).
- [ ] **χ5** Zurück: `npm run team:datenbank-wahl` mit `konfig.js` = `'postgre'` → „n8n: supabase → postgre“; `npm run team:datenbank-wahl -- zeigen`
  → „n8n: postgre   konfig.js: postgre“.

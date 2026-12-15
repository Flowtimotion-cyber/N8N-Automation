# Arbeitsliste: Veröffentlichung des Team-Portals mit PostgreSQL (Stand 15.12.2026)

Zum Abhaken, in dieser Reihenfolge. In Klammern steht, wer den Schritt macht.
Kommt unterwegs etwas dazu, wird es als Unterpunkt ergänzt (z. B. **1.4a**), damit die Nummern bleiben.

**Ausgangslage:** HermetikMarketing wechselt auf PostgreSQL (Datenbank `portal`, Daten aus dem Supabase-Dump vom 09.12.2026).
Auf Team-App und KI Office wird vorübergehend verzichtet. Timo hat den Merge von PR #107 freigegeben (laut Kurt, 15.12.).
Supabase ist voraussichtlich ab Donnerstag, 17.12., wieder erreichbar.

**Regel:** Bevor etwas eingeschaltet wird, das an echte Kunden, Kollegen oder Instagram sendet, zuerst den Rückstau ansehen (Schritte 4 bis 6).

## 0. n8n aufräumen

- [x] **0.1** (Kurt) Unpublish:
  - [x] SOCIAL: Veröffentlicher Instagram (Momentum, PostgreSQL) – gesperrt, alle 15 Minuten ein Fehlerlauf
  - [x] SOCIAL: Freigabe-Erinnerung täglich (Momentum, PostgreSQL) – gesperrt, täglich ein Fehlerlauf
  - [x] SOCIAL: Plan & Änderungen (intern, Claude, PostgreSQL) – gesperrt
  - [x] TEST: Portal-API v2 (Supabase, Agenten) (Repo) – alte Testkopie ohne Weiche
  ✔ 15.12.: alle vier nicht mehr veröffentlicht (geprüft über die n8n-API, 103 → 99 veröffentlichte Workflows).
- [ ] **0.2** (Kurt, Timo fragen) Werden diese noch gebraucht? Sonst ebenfalls Unpublish:
  - [ ] TEAM: Office-Ausführer Text (KI)
  - [ ] TEAM: Office-Ausführer verwaltung-status
  - [ ] PORTAL: Portal-API (Pilot) [dev]
  - [ ] PORTAL: Fehler-Workflow (Pilot) [dev]
- [ ] **0.3** (Claude) Stand in n8n prüfen.

## 1. Merge nach `main`

- [x] **1.1** (Claude) `docs/team/konfig.js`: `DATENBANK = 'postgre'`, `POSTGRE.datenbank = 'portal'`; Versionsnummer `konfig.js?v=` in allen 7 Seiten erhöhen.
  ✔ 15.12.: 16 → 17.
- [x] **1.2** (Claude) Alle Testreihen laufen lassen, Ergebnis hier eintragen.
  ✔ 15.12.: Logik und SQL 363 von 363, Office 95 von 95. Browser: Chat, Nachrichten und WhatsApp-Vorlagen nach 1.2a und 1.2b grün.
  Rot bleiben drei Diktat-Tests, schon im PR als Umgebungsfehler genannt (Office-API lokal per CORS gesperrt, Download im Test abgebrochen).
  Diktat- und Werbungstests beenden sich mit dem Ersatz für „playwright“ nicht von selbst (Aufräumen nach dem letzten Test), ihr Inhalt ist geprüft.
  - [x] **1.2a** Fehler im Portal gefunden und behoben: Im Chat fehlte die Spaltenaufteilung (Liste und Verlauf untereinander), am Handy blieb
    die Liste über dem offenen Chat stehen. Ursache: CSS-Regel seit cf8aae7 nur noch für WhatsApp (`#wa`), jetzt `div.wa` für beide.
  - [x] **1.2b** Zwei Tests an den gewollten Link angepasst (Markierungen zeigen lokal auf den lokalen Server, seit 59cbc00).
- [x] **1.3** (Kurt) Kurztest im Portal über `TesterProxy-Start.bat` (nicht `…-Testkopien-Start.bat`), mit [Strg+F5] neu laden: anmelden, Aufgaben, Chat (Liste links, Verlauf rechts; siehe 1.2a), Social Media.
  15.12.: breites Fenster in Ordnung.
  - [x] **1.3a** Befund Kurt: Im schmalen Fenster ist die Chat-Liste „unauffindbar“. Dort zeigt das Portal absichtlich entweder die Liste oder den
    offenen Chat (bis 820 Pixel), aber der Rückweg „‹ Chats“ sah aus wie Text. Jetzt ein richtiger Knopf „‹ Zur Chat-Liste“ in eigener Zeile.
  - [x] **1.3b** (Kurt) Im schmalen Fenster nachprüfen. ✔ 15.12.: Wechsel zwischen Liste und Chat in Ordnung.
  - [x] **1.3c** Befund Kurt (vier Bildschirmfotos, verschiedene Breiten): Bei weniger Breite rutschten „↻“ und „+ Neuer Chat“ unter die Überschrift und
    klebten am Chat, das Eingabefeld lag unter dem Fensterrand. Jetzt stehen die Knöpfe neben der Überschrift, und die Höhe richtet sich nach dem
    Platz darunter (Chat und WhatsApp). Neuer Test für sechs Breiten in `chat/test/chat.browser.test.mjs`.
    Graue Felder statt Bildern in älteren Nachrichten: Dateien liegen noch bei Supabase, kommt mit Schritt 3.
  - [x] **1.3d** (Kurt) Mit [Strg+F5] neu laden, Chat und WhatsApp in verschiedenen Breiten ansehen. ✔ 15.12.
- [ ] **1.4** (Kurt, Befehl von Claude) Sicherung der Datenbank `portal` auf dem Server ziehen und eine tägliche Sicherung einrichten.
  Mit dem Merge ist `portal` der führende Datenbestand. Skript: `team/server/portal-sichern.sh`.
  - **Starten** (Server, als root): `bash /usr/local/bin/portal-sichern.sh`; andere Datenbank: Name anhängen, z. B. `… portal-sichern.sh portal_dev`.
    Nach Änderungen am Skript die Datei wieder nach `/usr/local/bin/` kopieren.
  - **Ablage** (Server): `/var/backups/portal/portal-<JJJJ-MM-TT_hhmm>.dump`, nur für root lesbar. Dateien älter als 14 Tage löscht das Skript.
    Nicht enthalten: die Zeilen von `kurs_wissen` (wird sonntags neu eingelesen).
  - **Täglich um 02:30 Uhr (Serverzeit)**, einmal als root einrichten; Protokoll in `/var/log/portal-sichern.log`:
    `echo '30 2 * * * root bash /usr/local/bin/portal-sichern.sh >> /var/log/portal-sichern.log 2>&1' > /etc/cron.d/portal-sichern`
  - [x] Skript auf dem Server, erste Sicherung von Hand. ✔ 15.12.: `portal-2026-12-15_1637.dump` (828K)
  - [ ] Tägliche Sicherung eingerichtet; am nächsten Tag steht eine neue Zeile „ok: …“ im Protokoll.
  - [ ] **1.4a** (Kurt) Sicherungen regelmäßig auch vom Server herunterkopieren (sonst gehen sie mit dem Server verloren).
- [x] **1.5** (Claude) n8n-Sicherung auffrischen: `npm run team:n8n-sichern`.
  ✔ 15.12.: 255 Workflows vollständig nach `D:\My\HM\n8n-Sicherung\`, 145 geschwärzt ins Repo.
  - [x] **1.5a** Zwei Tests (WhatsApp-Eingang, Karsten-Brücke) und ein Generator lasen die Ausgangsfassung aus der Sicherung, die sich jetzt geändert hat.
    Die Fassungen vor der Weiche liegen nun fest in `team/n8n/*.live.vorlage.json`; Tests wieder alle grün.
  - [x] **1.5b** Das Repo ist öffentlich: Dateien und alle noch nicht gemergten Commits nach Geheimnissen durchsucht, nichts gefunden.
- [x] **1.6** (Claude, nach Freigabe durch Kurt; erteilt 15.12.) Lokal committen, Beschreibung von PR #107 auf den neuen Stand bringen, pushen.
- [ ] **1.7** (Kurt) Kollegen ankündigen: Umstieg auf die neue Datenbank, Seite neu laden. Noch nicht verfügbar: ältere Chat-Anhänge und
  Social-Medien (bis Schritt 3), WhatsApp-Eingang und WhatsApp-Hinweise bei neuen Aufgaben (bis Schritt 4), Team-App, KI Office.
- [ ] **1.8** (Claude, nach Freigabe durch Kurt) PR #107 mergen.
- [ ] **1.9** (Kurt, Claude) Kontrolle im öffentlichen Portal und auf einer Kursseite: anmelden, Aufgabe ändern, Chat-Nachricht mit Anhang,
  Kurs-Chat. Claude prüft in n8n, dass die PostgreSQL-Workflows laufen und keine neuen Fehler entstehen.

**Rückweg:** Es gibt keinen schnellen Weg zurück zu Supabase (Supabase-Fassungen noch „VORLÄUFIG gesperrt“). Fehler werden mit PostgreSQL
behoben, oder der Merge wird zurückgenommen und das Portal steht bis zur Korrektur still.

## 2. GoHighLevel (Karsten-Brücke)

- [ ] **2.1** (Kurt) n8n [Data tables] → `Portal_Einstellungen` → Zeile `GHL_SECRET`: `wert` = `secret1`.
- [ ] **2.2** (Claude) `node team/server/reakt-test.mjs falsch --verteiler` → 401 (legt nichts an).
- [ ] **2.3** (Claude) Ersten echten Aufruf aus GoHighLevel prüfen: Aufgabe für Karsten steht im Portal.

## 3. Medien aus Supabase holen (ab Donnerstag, 17.12.)

- [ ] **3.1** (Claude, vorab) Skript vorbereiten. Bereiche: `team-anhaenge`, `medien-roh` (privat), `social-ideen`, `social-medien` (öffentlich).
  Es listet zuerst nur Anzahl und Größe, kopiert dann, vergleicht je Datei die Größe und lässt sich nach einem Abbruch fortsetzen.
- [ ] **3.2** (Claude, vorab) Abfragen vorbereiten: Welche Spalten in `portal` enthalten Supabase-Adressen?
- [ ] **3.3** (Claude) Ist Supabase wieder erreichbar? Gesamtgröße mit dem Egress-Kontingent vergleichen.
- [ ] **3.4** (Kurt, Claude) Neue Daten seit dem Dump vom 09.12.? Zeilen je Tabelle vergleichen, Fehlendes nachtragen.
- [ ] **3.5** (Kurt) Kopieren, zuerst ein Probelauf mit wenigen Dateien.
- [ ] **3.6** (Kurt) Sicherung von `portal`, dann die Adressen in der Datenbank umstellen.
- [ ] **3.7** (Kurt, Claude) Stichprobe im Portal: alter Chat-Anhang, Ideen-Bild, Social-Bild, Rohvideo.

## 4. WhatsApp

- [ ] **4.1** (Kurt, Abfrage von Claude) Stehen in `portal`, Tabelle `kom_einstellungen`, das echte App-Secret und der echte Verify-Token?
  (Die Abfrage vergleicht nur mit den Testwerten und zeigt keine Geheimnisse an.)
- [ ] **4.2** (Claude, Kurt) Bot nur simuliert testen (φ5 in `TESTLISTE-POSTGRE.md`).
- [ ] **4.3** (Kurt, Abfrage von Claude) Rückstau ansehen: Warteschlange der Hinweise an Kollegen, fällige Nachfass-Gespräche. Altes als erledigt markieren.
- [ ] **4.4** (Kurt, Timo) Entscheiden: Soll der Bot auf Nachrichten antworten, die Meta verspätet nachliefert?
- [ ] **4.5** (Kurt) Publish: KOM: WhatsApp Eingang (Workflow A, PostgreSQL).
- [ ] **4.6** (Kurt, Claude) Echte Nachricht vom eigenen Handy: Antwort kommt an, Gespräch steht in der WhatsApp-Inbox.
- [ ] **4.7** (Kurt) Publish: KOM: WhatsApp an Team bei neuer Aufgabe (PostgreSQL). Test mit einer Aufgabe an sich selbst.
- [ ] **4.8** (Kurt) Publish: TEAM: WhatsApp-Nachfassen (automatisch, PostgreSQL). Läuft montags bis freitags um 10:30.

## 5. Instagram (erst nach Schritt 3)

- [ ] **5.1** (Claude) Zugang „Instagram  Momentum“ prüfen: Token gültig, Ablaufdatum, Erneuerung geregelt?
- [ ] **5.2** (Kurt, Timo) Wird „Instagram  Flowtimotion“ fürs Portal gebraucht? Zurzeit benutzt ihn kein PostgreSQL-Workflow des Portals.
- [ ] **5.3** (Kurt) Publish: SOCIAL: Instagram Momentaufnahme täglich (Momentum, PostgreSQL). Liest nur.
- [ ] **5.4** (Claude) Plan & Änderungen und Freigabe-Erinnerung entsperren und neu bauen; (Kurt) importieren, testen, Publish.
- [ ] **5.5** (Kurt, Timo) Überfällige und freigegebene Beiträge durchsehen, alte Termine ändern oder herausnehmen.
- [ ] **5.6** (Claude) Veröffentlicher entsperren und neu bauen; (Kurt) importieren.
- [ ] **5.7** (Kurt, Claude) Ein einzelner echter Beitrag unter Beobachtung, danach Publish.

## 6. Übrige Zeitplan-Läufe

Vor jedem Publish: Zeitzone Europe/Berlin und Error Workflow prüfen (Claude), ersten Lauf ansehen.

- [ ] **6.1** KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe, PostgreSQL)
- [ ] **6.2** TEAM: Wochenstand für den Portal-Assistenten (PostgreSQL)
- [ ] **6.3** TEAM: Arbeitszeiten – Freitag Bitte um Freigabe (PostgreSQL)
- [ ] **6.4** TEAM: Monatsabschluss Arbeitszeit (PostgreSQL)
- [ ] **6.5** Klassenbuch – Wochenlauf (Produktiv, PostgreSQL)
- [ ] **6.6** (Kurt) „TEST: Klassenbuch – Wochenlauf (Produktiv, PostgreSQL)“ archivieren, falls nicht mehr gebraucht.

## 7. Installationsanleitung für Kundensysteme

- [ ] **7.1** (Claude) Feste Werte zusammenstellen, die je Kunde verschieden sind (n8n-Adresse, Speicher-Adressen, Telegram-Chat,
  WhatsApp-Nummer, IDs der Zugänge, Workflows und Datentabellen, Namen).
- [ ] **7.2** (Claude) Diese Werte einstellbar machen.
- [ ] **7.3** Supabase-Fassungen testen und entsperren (χ0, χ3 bis χ5 in `TESTLISTE-POSTGRE.md`), nötig für Kunden mit Supabase.
- [ ] **7.4** (Claude) Anleitung schreiben: Server, n8n, Datenbank, Medienspeicher, Workflows, Portal, Sicherung.
- [ ] **7.5** (Kurt) Anleitung auf einem leeren System durchspielen.

## Nebenbei offen

- [ ] **N1** (Kurt, Claude; 16.12. nach 03:40) υ20b aus `TESTLISTE-POSTGRE.md`: Anhänge-Lauf prüfen, letzten Test-Chat löschen.
- [ ] **N2** Später: KI Office und Team-App auf PostgreSQL umstellen.

# Posting-Kalender mit Zahlen und Strategie (Team-Portal, Register „Social Media“)

Stand 30.11.2026. Wunsch von Timo: übersichtlich sehen, was wann gepostet wurde und was als Nächstes kommt, mit Reichweite, Likes, Kommentaren und der Strategie dazu.

## Was man im Portal sieht

Neue Standard-Ansicht **„📅 Kalender & Zahlen“** (die alte Liste bleibt unter „📋 Liste“):

1. **Kopfzahlen:** Wie viele Beiträge sind geplant (rot, wenn keiner geplant ist), wie viele warten auf Freigabe, Follower mit Zuwachs in 7 Tagen, Beiträge, Reichweite und Kommentare + Saves + Shares der letzten 30 Tage, Ø Reichweite Reel / Feed.
2. **Kalender:** letzte Woche und die nächsten 3 Wochen (Mo–So), mit ‹ › blättern. Farbe = Status (grün geplant, orange zur Freigabe, grau Idee, violett veröffentlicht), Symbol = Format. Ein Tag mit mehr als einem Beitrag ist rot umrandet, weil der Veröffentlicher höchstens 1 pro Tag postet. Veröffentlichte Beiträge zeigen ihre Reichweite. Auf Instagram gepostete Beiträge ohne Portal-Eintrag (z. B. Team-Videos von Hand) erscheinen auch. Klick öffnet den Beitrag.
3. **Strategie dieser Woche:** Lernpunkte und Regeln aus der Montags-Auswertung.
4. **Was wurde wann gepostet:** Tabelle aller veröffentlichten Beiträge mit Format, Hook, Säule, Bedenken (B1–B6), Gesicht, Reichweite, Aufrufen, Likes, Kommentaren, Saves, Shares und Ø Wiedergabe (Reels).
5. **Was funktioniert:** Ø Reichweite und Mitnehm-Quote nach Format, mit/ohne Gesicht und nach Säule.

Am Handy wird der Kalender zur Liste der Tage mit Beiträgen; die Tabelle scrollt seitlich.

## Woher die Daten kommen

| Daten | Tabelle | Wer schreibt |
|---|---|---|
| Geplante und veröffentlichte Beiträge | `team_social` | Portal, tägliche Content-Aufgabe, Veröffentlicher (wie bisher) |
| Zahlen je Instagram-Beitrag (neuester Stand) | `team_social_kennzahlen` | Instagram-Momentaufnahme 23:40 (n8n `AocTzMhjKY7hClg3`), neu |
| Follower und Tageswerte | `team_social_konto_tag` | dieselbe Momentaufnahme, neu |
| Lernpunkte und Regeln der Woche | `team_social_auswertung` | Wochenauswertung (montags), neu |

Zahlen und Beiträge werden über den Permalink verbunden. **Säule, Bedenken, Gesicht** liest `team/n8n/social-kalender.js` (merkmale) aus dem Feld „Inspiration / Quelle“ (`Säule=…`, `Bedenken=…`, `Gesicht <Name>`), sonst aus Stichwörtern in Thema und Hook. Für Beiträge ohne Portal-Eintrag kann man `saeule`, `gesicht`, `bedenken` direkt in `team_social_kennzahlen` setzen; die Momentaufnahme überschreibt diese Spalten nicht.

## Einspielen (Reihenfolge)

**Stand 30.11.2026, abends: Schritte 1–4 erledigt.** SQL von Timo ausgeführt, beide Workflows per MCP geändert und veröffentlicht, Testlauf der Momentaufnahme (Ausführung 175472) hat beide Portal-Tabellen geschrieben (HTTP 201). Offen: Schritt 6.

Hinweis (Stand 02.12.2026, nach dem Zusammenführen mit dem Branch Mediendatenbasis): Die Gesamtfassung von „TEAM: Social-Upload“ baut jetzt `team/n8n/bauen-social.mjs` (`npm run team:bauen-social`), einschließlich Kalender. Sie stimmt mit dem Live-Stand vom 30.11. überein (Knoten, Parameter, Verbindungen) und kann über `team/n8n/out/social.supabase.workflow.json` eingespielt werden. Der Patch in Schritt 2 ist eingespielt und wird nicht mehr erzeugt.

1. **SQL:** `supabase/team_social_kennzahlen.sql` im Supabase-SQL-Editor ausführen. Legt die drei Tabellen an (nur service_role) und füllt sie mit der Momentaufnahme vom 29.11.2026 und der Wochenauswertung vom 30.11. Mehrfach ausführbar, überschreibt keine neueren Zahlen.
2. **Social-API:** `team/n8n/social-upload-kalender.patch.json` per n8n-MCP `update_workflow` auf „TEAM: Social-Upload“ (`ZfStqgtH3IZugnv5`) anwenden, dann `publish_workflow`. Fügt 4 Lese-Knoten vor „Laden bauen“ ein und hängt danach den Knoten „Kalender anhängen“ an (Logik `team/n8n/social-kalender.js`); „Laden bauen“ bleibt unverändert. Vorher prüfen, dass der Live-Workflow die Knoten „Uploads laden“ und „Laden bauen“ hat (Stand des Repos). Die Gesamtfassung steht in `team/n8n/social.workflow.gen.js`.
3. **Momentaufnahme:** `team/n8n/social-momentaufnahme-portal.patch.json` per `update_workflow` auf `AocTzMhjKY7hClg3`, dann `publish_workflow`. Hängt 3 Knoten hinten an (Zeilen bauen, Kennzahlen speichern, Konto speichern). Schreibfehler brechen die Momentaufnahme nicht ab. Zeilen mit Insights-Fehler werden ausgelassen, damit gute Werte nicht mit leeren überschrieben werden.
4. **PR mergen** (Portal auf GitHub Pages).
5. **Prüfen:** Portal → Social Media → „Kalender & Zahlen“. Ohne Schritt 1–2 zeigt das Portal einen Hinweis statt Zahlen, der Kalender funktioniert trotzdem.
6. **Wochenauswertung** (geplante Montags-Aufgabe) ergänzen: am Ende Lernpunkte und Regeln als Zeile in `team_social_auswertung` schreiben (`woche` = Montag, `lernpunkte`/`regeln` als JSON-Liste kurzer Sätze). Bis dahin pflegt man die Zeile im SQL-Editor.

Für neue Beiträge hilft es, wenn die tägliche Content-Aufgabe `Säule=<Name>` ins Feld „quelle“ schreibt; dann ist die Zuordnung eindeutig.

## Tests

- `node --test team/test/social-kalender.test.mjs` (Logik in `team/n8n/social-kalender.js`) – Verbinden über Permalink, Merkmale, Vergleich, Zeilen der Momentaufnahme.
- `NODE_PATH=<npm root -g> node --test team/test/social-kalender.browser.test.mjs` – Kalender, Zahlen, Strategie, Handy-Breite, Hinweis ohne Tabellen.
- SQL: gegen PGlite zweimal ausgeführt (Tabellen, Startdaten, Handpflege bleibt beim Upsert erhalten).

## 14-Tage-Plan, Freigabe im Kalender, Erinnerung (30.11.2026, abends)

Wunsch Timo: Es sind immer die nächsten 2 Wochen geplant und eingetragen. Er gibt im Kalender frei, und man sieht dort auf einen Blick, was freigegeben ist. Ist ein Beitrag 3 Tage vor dem Termin noch nicht freigegeben, kommt eine Nachricht im Portal und per WhatsApp.

| Teil | Wo | Was |
|---|---|---|
| SQL | `supabase/team_social_freigabe.sql` | Spalte `team_social.freigabe_erinnert`, Funktionen `social_plan_luecken(14, 2)` und `social_freigabe_erinnern(3)` |
| Plan-Lücken | n8n `rV6mADVJkLNhdFh1` „SOCIAL: Plan-Lücken lesen (intern, Claude)“, inaktiv, nur MCP | freie Plätze der nächsten 14 Tage im Takt „jeden 2. Tag“, Format etwa 2 Reels : 1 Feed. Quelle `team/n8n/social-plan-luecken.workflow.js` |
| Erinnerung | n8n `gV3KGEK2oQwO32x2` „SOCIAL: Freigabe-Erinnerung täglich (Momentum)“, 08:31 | Beiträge „Zur Freigabe“ mit Termin in ≤ 3 Tagen → Portal-Aufgabe „Social Media freigeben: N Beiträge bis …“ (Prio 1) an die Admins. Die WhatsApp kommt über den bestehenden Weg (Aufgabe → `kom_benachrichtigungen` → Vorlage „neue_aufgabe“). Zweite Erinnerung am Tag vor dem Termin. Die Aufgabe schließt sich selbst, sobald alles freigegeben ist. Quelle `team/n8n/social-freigabe-erinnerung.workflow.js` |
| Tägliche Content-Aufgabe | Trigger „Momentum: Social-Plan 14 Tage füllen“ (`trig_01UEA664UtHwFGThDYn4nGZz`, 10:04) | liest die Lücken, baut höchstens 2 Beiträge pro Lauf mit festem Datum, legt sie „Zur Freigabe“ an |
| Portal | `docs/team/index.html` (Kalender) | Status sichtbar am Beitrag: „✓ freigegeben“, „⏳ Freigabe nötig“, rot „⚠ jetzt freigeben“ (≤ 3 Tage); Knopf „✓ Freigeben“ für Admins (zweimal tippen); gestrichelte freie Plätze (Klick legt einen Beitrag mit Datum/Uhrzeit an); Banner oben; Kopfzahl „Plätze in 14 Tagen belegt“ |

Einspielen: (1) `supabase/team_social_freigabe.sql` im SQL-Editor ausführen (die letzte Zeile zeigt die freien Plätze). (2) `gV3KGEK2oQwO32x2` veröffentlichen (`publish_workflow`), einmal manuell testen. (3) PR mergen.

Hinweis: Die Takt-Regel steht doppelt (SQL `social_plan_luecken` und `planLuecken` im Portal). Wer den Takt ändert, ändert beide (`PLAN_ABSTAND`, `PLAN_TAGE`, `FREIGABE_TAGE` im Portal).

## Kommentieren, Änderung wünschen, Verschieben (30.11.2026, spät)

Wunsch Timo: direkt im Kalender kommentieren, wenn er etwas anders haben möchte, und Beiträge verschieben können (z. B. zwei an einem Tag).

| Teil | Wo | Was |
|---|---|---|
| SQL | `supabase/team_social_kommentare.sql` | Tabelle `team_social_kommentare`, Funktionen `social_kommentar_speichern`, `social_kommentare_liste`, `social_aenderungen_offen`, `social_aenderung_umsetzen` |
| Portal-API | n8n `5ycEJzTTwsxgtLYN` „TEAM: Social-Kommentare (Portal)“, Webhook `team-social-kommentare`; PostgreSQL-Variante „TEAM: Social-Kommentare (Portal, PostgreSQL)“, Webhook `team-social-kommentare-pg` (Wahl in `docs/team/konfig.js`, DATENBANK) | Aktionen `liste`, `speichern` (nur Menschen). Logik `team/n8n/C_SocialKommentare.js`, Quelle `team/n8n/bauen-social-kommentare.mjs` |
| Intern (Claude) | n8n `rV6mADVJkLNhdFh1` „SOCIAL: Plan & Änderungen (intern, Claude)“ | `{aktion:"luecken"}`, `{aktion:"aenderungen"}` (offene Wünsche mit Beitrag), `{aktion:"umsetzen", post_id, felder, antwort}` → Status „Zur Freigabe“, nie „Geplant“ |
| Portal | `docs/team/index.html` | Beitrag antippen oder „✎“: Dialog mit „📅 Verschieben“ (Datum/Uhrzeit), Kommentar-Verlauf, „Nur kommentieren“ und „✎ Änderung wünschen“. Ziehen & Ablegen auf einen anderen Tag verschiebt ebenfalls (nicht in die Vergangenheit, Rückfrage bei schon belegtem Tag). Abzeichen „✎ Änderung gewünscht“ und „💬 n“ |

Ablauf: „Änderung wünschen“ setzt den Beitrag auf „In Arbeit“ und nimmt eine Freigabe zurück. Die tägliche Content-Aufgabe liest die offenen Wünsche, baut den Beitrag neu und stellt ihn wieder „Zur Freigabe“, mit einer Antwort im Verlauf. Verschieben behält den Status.

Einspielen: (1) `supabase/team_social_kommentare.sql` im SQL-Editor ausführen. (2) `5ycEJzTTwsxgtLYN` veröffentlichen. (3) PR mergen.

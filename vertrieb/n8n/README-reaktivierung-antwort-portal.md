# Vertrieb: Reaktivierung Antwort → Portal-Aufgabe für Karsten („Karsten-Brücke“)

Antwortet ein alter Tempakademie-Lead auf eine Reaktivierungs-Mail in GoHighLevel, legt diese Brücke im Team-Portal eine Aufgabe für Karsten an. Die WhatsApp an Karsten kommt dann automatisch vom bestehenden Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“ (über den Supabase-Trigger `kom_aufgabe_zugewiesen`). Hier wird nichts Eigenes verschickt.

> **Seit 07.12.2026:** Die Logik steht in `team/n8n/C_ReaktivierungAntwort.js`; der Generator `team/n8n/bauen-reaktivierung-antwort.mjs`
> baut den Workflow für Supabase und für PostgreSQL (`npm run team:bauen-reaktivierung-antwort`, Test `npm run test:team:reaktivierung-antwort`).
> Die Dateien hier bleiben als Fassung vom 01.12.2026 (Referenz für den Gleichheitstest); live läuft sie bis zur Umstellung weiter.
> PostgreSQL-Variante: Webhook `vertrieb-reaktivierung-antwort-pg`, Portal-API `team-api-v2-pg`, TEST-Secret in `team/server/reakt-test.hide.json`
> (Testaufrufe: `node team/server/reakt-test.mjs`), Testliste R in `team/server/TESTLISTE-POSTGRE.md`.

## Dateien

| Datei | Was |
|---|---|
| `reaktivierung-antwort-portal.json` | Importdatei für n8n (Knoten und Verbindungen, Secret als Platzhalter) |
| `reaktivierung-antwort-portal.workflow.js` | Dieselbe Fassung als n8n-SDK-Code (für `create_workflow_from_code`) |

Live auf `n8n.hm-storage.de`: Workflow `sJO0sRp9EZLpKtSV`, Webhook `POST /webhook/vertrieb-reaktivierung-antwort`. Angelegt am 01.12.2026 (Claude Code) auf Timos Freigabe.

## Ablauf

1. **Webhook** `Reaktivierung-Antwort`: GoHighLevel-Workflow „Reaktivierung: Antwort → Karsten“ schickt JSON mit dem Header `x-reakt-secret`.
2. **Eingang prüfen** (Code): Secret vergleichen, Felder lesen (direkt oder unter `customData`), Mailadressen und Telefonnummern aus Vorname/Betrieb entfernen, Pipeline aus den Tags ableiten (`_s1`/`_a_qcg` → QCG, `_s2a`/`_a_fbw` → FBW), Link zum GoHighLevel-Kontakt bauen. Tag `reakt_2026-12_gesperrt` → nichts tun. Dieselbe Kontakt-ID innerhalb von 12 Stunden → nichts tun (Workflow-Speicher).
3. **Agenten-Token holen**: liest den Token von `agent-claude` aus `team_mitglieder` (Zugangsdaten „Supabase account“). So steht kein Token im Workflow.
4. **Aufgabe anlegen (Portal-API v2)**: `aufgabe_speichern` mit Titel „Reaktivierung: {Vorname}, {Betrieb} hat geantwortet (QCG/FBW) – anrufen“, Projekt „Vertrieb“, Bearbeiter `m_karsten`, Prio 2 (Skala 10), Status Offen, fällig heute (Europe/Berlin), Beschreibung nur mit Tag und Link.
5. **Antwort senden**: `{ ok, aufgabe_id }`, bei Fehlern `401` (Secret), `502` (Portal-API).

## Eingabe (Beispiel)

```json
{
  "vorname": "Anna",
  "betrieb": "Muster GmbH",
  "pipeline": "",
  "tags": "reakt_2026-12_s1",
  "kontakt_id": "<GoHighLevel-Kontakt-ID>",
  "link": ""
}
```

Felder dürfen auch unter `customData` liegen (so schickt GoHighLevel die eigenen Felder). Alles andere im Body (E-Mail, Telefon) wird ignoriert und nicht gespeichert: erfolgreiche Läufe werden nicht gespeichert, nur Fehlerläufe.

## Datenschutz

Ins Portal gehen nur Vorname, Betrieb, Pipeline-Kürzel, Tag und der Link zum GoHighLevel-Kontakt. Keine E-Mail, keine Telefonnummer, kein Mailtext.

## Einrichten

1. Importieren (JSON) oder per n8n-MCP aus der SDK-Datei anlegen.
2. Im Knoten „Eingang prüfen“ den Platzhalter `__REAKT_WEBHOOK_SECRET__` durch ein langes zufälliges Secret ersetzen (dasselbe Secret trägt der GoHighLevel-Workflow im Header `x-reakt-secret`). Das Secret liegt nur in n8n und in GoHighLevel, nie im Repo.
3. Zugangsdaten „Supabase account“ am Knoten „Agenten-Token holen“ wählen.
4. Einstellungen: Fehler-Workflow `pka7MaqDJwuhjHpY`, erfolgreiche Läufe nicht speichern, Zeitzone Europe/Berlin. Veröffentlichen.

## Voraussetzungen für die WhatsApp an Karsten

- `m_karsten` in `team_mitglieder`: `typ = mensch`, `status = aktiv`, Telefon hinterlegt, **`whatsapp_ok = true`** (setzt Karsten selbst im Portal unter seinem Profil). Stand 01.12.2026: Telefon da, Einwilligung fehlt, die Warteschlange meldet „kein Empfänger mit WhatsApp-Einwilligung“.
- Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“ (`QG7TlVF1CzjlmnDf`) aktiv, Vorlage `neue_aufgabe` bei Meta freigegeben.

## Test

```
curl -X POST https://n8n.hm-storage.de/webhook/vertrieb-reaktivierung-antwort \
  -H "Content-Type: application/json" -H "x-reakt-secret: <Secret>" \
  -d '{"customData":{"vorname":"Testlead","betrieb":"Testbetrieb","tags":"reakt_2026-12_s1","kontakt_id":"TEST_001"}}'
```

Erwartet: `{"ok":true,"aufgabe_id":"a_…","zustaendig":"m_karsten"}`. Zweiter Aufruf mit derselben Kontakt-ID: `{"ok":true,"uebersprungen":"doppelt"}`. Falsches Secret: HTTP 401.

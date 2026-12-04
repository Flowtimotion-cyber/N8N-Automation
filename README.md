# N8N-Automation – Kursmodule

Interaktive Lerneinheiten zum Thema **Automationen bauen mit n8n und Claude Code**. Jede Einheit ist eine einzige, offline lauffähige HTML-Datei mit Erklärvideos (Avatar + Animationen), Interaktionen, XP, Abschluss-Check und Merkblatt.

## Inhalt

| Ordner | Inhalt |
|---|---|
| `course/dist/` | **Fertige Lerneinheit** Modul 1.1 „Automationen verstehen und planen“ – per Doppelklick im Browser öffnen |
| `curriculum/` | Curriculum (Inhalt, Skripte, Interaktionen, Quellen) – Grundlage für die Produktion |
| `course/` | `data.py` (alle Lerntexte, Quiz, Interaktionen), `template.html` (Player/SPA), `build.py` (bettet Medien ein), `test_course.py` (Browser-Test) |
| `levels/` | Erklär-Animationen je Level als HyperFrames-Kompositionen (HTML/GSAP), beat-synchron zur Stimme |
| `lib/` | Gemeinsame Bausteine: Wort-Timing-Abgleich, Avatar-Kreis, Untertitel, n8n-Oberflächen-Nachbau |
| `media/` | Wort-Zeitstempel der Avatar-Spuren, Illustrationen |
| `projects/level2/` | Probestück, Schriften, GSAP, Icon-Daten |

## Pipeline

1. **Curriculum** schreiben und freigeben (kostet nichts)
2. **Avatar-Spuren** in HeyGen rendern (Avatar „Timo Merz“ mit eigener Stimme)
3. **Wort-Zeitstempel** per ElevenLabs Scribe → `media/words.json`
4. **Animationen** bauen: `cd levels && python3 l2.py` → `npx hyperframes render ../projects/m11_L2`
5. **Lerneinheit** bauen: `python3 course/build.py` → `course/dist/*.html`
6. **Testen**: `python3 course/test_course.py`

Nicht im Repository (zu groß bzw. Rohmaterial): `node_modules/`, Avatar-Rohvideos, Renders, Trailer-Clips. Setup: `npm install --ignore-scripts`.

## Team-Portal und KI Office

Neben den Kursmodulen enthält das Repo das interne **Team-Portal** der Momentum KI Akademie (`docs/team/index.html`, GitHub Pages unter `/team/`) und das **KI Office** (`docs/office/`, unter `/office/`): eine gemeinsame Übersicht über Projekte, Aufgaben, Agenten und ihre tatsächlich ausgeführte Arbeit, mit Agenten-Register, Run-Zeitleisten, Freigaben für externe Aktionen und einem virtuellen Büro.

| Was | Wo |
|---|---|
| Oberfläche KI Office | `docs/office/index.html`, `docs/office/js/` |
| Gemeinsame Logik (Zustandsmaschine, Rechte, Freigaben, Signatur, Idempotenz) | `office/lib/` – läuft wortgleich im n8n-Code-Knoten, im Testserver und in den Tests |
| Backend-Vertrag als n8n-Workflow „TEAM: Office-API“ | `office/n8n/office-api.workflow.json` (Import), `office/n8n/office-api.workflow.js` (SDK), `node office/n8n/bauen.mjs` |
| Datenbank | `supabase/team_office.sql` (idempotent) |
| Agenten-Registry und Claude-Code-Subagenten | `office/agenten.json`, `.claude/agents/` |
| Lokaler Testserver (TESTADAPTER, synthetische Daten) | `node office/dev/server.mjs` |
| Tests | `npm run test:office` |
| Dokumentation (Architektur, Setup, Tests, Sicherheit, Datenschutz/AI Act, Lizenzen, Skills, Betrieb, Bedienung, Löschkonzept, Restpunkte) | `docs/office/*.md` |
| Anleitung für Agenten am Portal | `agenten/ANLEITUNG.md`, `agenten/team.py` |
| Diktat im Vertrieb (Spracherkennung → Gesprächsnotiz in Twenty) | `team/n8n/C_Diktat.js`, `team/n8n/bauen-diktat.mjs`, `npm run test:team:diktat`, `npm run test:vertrieb` (Browser) |
| Vertriebs-Pipeline (Portal ↔ Twenty CRM) | `team/n8n/C_Vertrieb.js`, `team/n8n/bauen-vertrieb.mjs`, `npm run test:team:vertrieb` |
| WhatsApp-Inbox im Portal (Gespräche, Antworten, Bot an/aus) | `team/n8n/C_WhatsAppInbox.js`, `team/n8n/bauen-wa-inbox.mjs`, `npm run test:team:wa-inbox` |
| WhatsApp ans Team bei neuer Aufgabe / Erwähnung im Chat (jede Minute) | `team/n8n/C_WhatsAppTeam.js`, `team/n8n/bauen-wa-team.mjs`, `npm run test:team:wa-team` |
| WhatsApp-Vorlage senden (24-Stunden-Fenster zu; Portal und Handy-App) | `team/n8n/C_WhatsAppVorlage.js`, `team/n8n/bauen-wa-vorlage.mjs`, `npm run test:team:wa-vorlage` |
| WhatsApp-Eingang (Workflow A: Webhook von Meta, Signatur, Speichern, Status) | `team/n8n/C_WhatsAppEingang.js`, `team/n8n/bauen-wa-eingang.mjs`, `npm run test:team:wa-eingang` |
| WhatsApp-Antwort (Workflow B: Kunden-Bot, Team-Assistent, Übergabe, Twenty) | `kommunikation/lib/antwort.js`, `kommunikation/lib/crm.js`, `team/n8n/bauen-wa-antwort.mjs`, `npm run test:team:wa-antwort` |

Regeln: keine Zugangsdaten im Repo; n8n-Workflows werden nicht direkt verändert, sondern als importierbare Dateien geliefert; „Erledigt“ und Freigaben setzen nur Menschen.

## Stand

- [x] Modul 1.1 – Automationen verstehen und planen
- [ ] Modul 1.2 – Automationen bauen lassen (Schulungs-Instanz, Claude Code, Live-Build)
- [ ] Modul 1.3 – Dein eigener Server (Hetzner, n8n installieren, Umzug)

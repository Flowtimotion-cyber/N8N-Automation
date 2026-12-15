// =====================================================================================================
// Team-Portal: Konfiguration
// =====================================================================================================
//
// Diese Datei liegt neben docs/team/index.html und wird dort vor dem eigentlichen Programm geladen:
//	<script src="konfig.js?v=1"></script>
// index.html ruft teamPortalKonfig() einmal auf und erhält ein Objekt mit allen Anbindungen und
// Einstellungen, die man gezielt ändern können soll, ohne in die große index.html zu gehen.
//
// Die Kommentare „→ index.html: …“ nennen die Konstante, die dort mit dem jeweiligen Wert belegt wird.
// Fehlt diese Datei oder lädt sie nicht, zeigt das Portal eine Fehlermeldung statt zu starten.
// Auch der TesterProxy (TesterProxy/proxy.mjs) liest diese Datei, um die Adresse der n8n-Instanz zu kennen.
//
// -----------------------------------------------------------------------------------------------------
// Rahmenbedingungen des Systems
// -----------------------------------------------------------------------------------------------------
// Portal (Browser):
//	- Eine einzelne Seite: HTML5 (<!doctype html>), reines JavaScript ohne Build-Schritt, ohne Framework,
//	  ohne Module (klassische <script>-Tags). Diese Datei darf deshalb kein import/export enthalten.
//	- Sprachstand: ES2020 (u. a. ??, async/await, Pfeilfunktionen). Benötigte Browser-Funktionen:
//	  <dialog>, fetch, crypto.subtle (Tresor), navigator.clipboard, MediaRecorder (Diktat).
//	  → aktuelle Chrome/Edge/Firefox/Safari. crypto.subtle und clipboard gibt es nur in einem
//	  „sicheren Kontext“, also über https oder http://127.0.0.1 / http://localhost (TesterProxy).
//	- Ausgeliefert über GitHub Pages aus dem Ordner docs/ (öffentlich lesbar!). Darum hier nur
//	  Adressen und Einstellungen, NIEMALS Schlüssel, Tokens oder Passwörter (die liegen nur in n8n).
//	- GitHub Pages hält Dateien bis ca. 10 Minuten im Zwischenspeicher: Nach einer Änderung an dieser
//	  Datei die Versionsnummer im <script src="konfig.js?v=…"> der index.html erhöhen.
//
// Node.js (nur für Werkzeuge im Repo, NICHT für das Portal selbst):
//	- TesterProxy, Tests (node --test mit Glob-Mustern) und Bau-Skripte der n8n-Workflows.
//	- Node.js 22 LTS oder neuer (node --test mit Glob-Mustern braucht mindestens 21); getestet mit 24.14.1.
//
// Server-Seite:
//	- n8n (Adresse siehe N8N_INSTANZ unten): Jede Funktion des Portals ist ein eigener Webhook-Workflow.
//	  Das Portal schickt nur den persönlichen Mitglieds-Token mit; n8n prüft Token und Rolle.
//	- Datenbank hinter n8n: Supabase oder eigenes PostgreSQL (Wahl: DATENBANK unten). Das Portal spricht
//	  die Datenbank NIE direkt an (kein Schlüssel im Browser); die Supabase-Angaben unten dienen nur der Orientierung.
//
// -----------------------------------------------------------------------------------------------------
// Konventionen
// -----------------------------------------------------------------------------------------------------
//	- Adressen ohne abschließenden Schrägstrich, außer wo es ausdrücklich dabeisteht (Ordner-Adressen).
//	- Webhook-Pfade: Kleinbuchstaben mit Bindestrich (team-…), identisch mit dem „Path“ im Webhook-Knoten
//	  des jeweiligen n8n-Workflows. Ein Pfad muss in n8n veröffentlicht (aktiv) sein, sonst antwortet
//	  n8n mit 404 („webhook not registered“).
//	- Die Adresse der n8n-Instanz steht nur ein einziges Mal im Code: in N8N_INSTANZ unten, in einfachen
//	  Anführungszeichen und ohne Schrägstrich am Ende. Alle Webhook-Adressen werden daraus gebildet.
//	  Der TesterProxy ersetzt beim Ausliefern genau dieses Literal (mit Anführungszeichen) durch
//	  location.origin, sodass alle Aufrufe über den Proxy laufen. Die Schreibweise also nicht ändern.
//	- Zeiten in Millisekunden (Suffix _ms bzw. …Ms), Längen in Zeichen.
// =====================================================================================================

function teamPortalKonfig() {
	'use strict';

	// Adresse der n8n-Instanz: das einzige Vorkommen im Code (siehe Konvention zum TesterProxy oben)
	const N8N_INSTANZ = 'https://n8n.hm-storage.de';
	// Gemeinsame Basis aller Portal-Webhooks
	const N8N_WEBHOOK_BASIS = N8N_INSTANZ + '/webhook/';

	// Datenbank hinter der Portal-API und den schon umgestellten Bereichen (Social): 'supabase' oder 'postgre'.
	// Für jede Variante gibt es einen eigenen n8n-Workflow (gebaut von team/n8n/bauen.mjs bzw. bauen-social.mjs); das Portal spricht nur
	// den hier gewählten an. Zur Variante 'postgre' gehört beim Social-Bereich der eigene Medienspeicher (S3) statt Supabase-Storage.
	// Ist dessen Workflow in n8n nicht eingerichtet, zeigt das Portal eine Fehlermeldung und stoppt.
//	const DATENBANK = 'supabase'; // using Supabase
	const DATENBANK = 'postgre';	// using PostgreSQL
	// Eigene PostgreSQL-Datenbank (Variante 'postgre'). Alle Postgres-Knoten aller Workflows benutzen EIN n8n-Credential (zugang);
	// die Generatoren (team/n8n/bauen.mjs, bauen-social.mjs, C_DataBaseKnoten.mjs) tragen es ein.
	// Umschalten auf eine andere Datenbank: in n8n im Credential „Postgres account“ das Feld Database ändern (gilt sofort für alle
	// Workflows, ohne Neubau) und hier „datenbank“ nachziehen (nur Anzeige im Portal und in den Knoten-Notizen).
	// Die Verbindung selbst (Host, Benutzer, Passwort) steht nur im Credential, nie hier (diese Datei ist öffentlich).
	//   portal_test  Testdatenbank vom 23.11.2026 (Pilot-Schema, Musterfirma)
	//   portal_dev   Testdatenbank mit dem ganzen Team-Schema (team/server/PG-DATENBANK-EINRICHTEN.md)
	//   portal       Echtbetrieb (nach dem Umzug der Daten aus Supabase)
	// Sollen später zwei Datenbanken gleichzeitig laufen (Echtbetrieb und Test), braucht es ein zweites Credential und eigene Testkopien
	// der Workflows; dann hier „zugang“ je Bau angeben.
	const POSTGRE = { datenbank: 'portal', zugang: 'Postgres account' };
	const PORTAL_API = {
		supabase: { name: 'Supabase',   url: N8N_WEBHOOK_BASIS + 'team-api-v2',    workflow: 'TEAM: Portal-API v2 (Supabase, Agenten)',   id: 'kMuDaDmT9rCN5Vs2' },
		postgre:  { name: 'PostgreSQL (' + POSTGRE.datenbank + ')', url: N8N_WEBHOOK_BASIS + 'team-api-v2-pg', workflow: 'TEAM: Portal-API v2 (PostgreSQL, Agenten)', id: '' }
	};
	// Nachrichtendienst (Posteingang, @-Markierungen) je Variante (team/n8n/bauen-nachrichten.mjs)
	const NACHRICHTEN_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-msgs',    workflow: 'TEAM: Nachrichten (Portal)',             id: '0tUWBdqqBPtnlfAj' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-msgs-pg', workflow: 'TEAM: Nachrichten (Portal, PostgreSQL)', id: '' }
	};
	// Team-Chat je Variante (team/n8n/bauen-chat.mjs)
	const CHAT_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-chat',    workflow: 'TEAM: Chat (Portal)',             id: 'EjzNbDUU28ngwKQi' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-chat-pg', workflow: 'TEAM: Chat (Portal, PostgreSQL)', id: '' }
	};
	// Chat-Helfer (Sprachnachricht → Text, „KI korrigieren“) je Variante (team/n8n/bauen-chat-helfer.mjs)
	const CHAT_HELFER_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-chat-helfer',    workflow: 'TEAM: Chat-Helfer (Portal)',             id: 'Udi7cuPyYwWUlWGT' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-chat-helfer-pg', workflow: 'TEAM: Chat-Helfer (Portal, PostgreSQL)', id: '' }
	};
	// Diktat (Transkription, Ablage „Letzte Diktate“) je Variante (team/n8n/bauen-diktat.mjs)
	const DIKTAT_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-diktat',    workflow: 'TEAM: Diktat',              id: 'Zvn018lfOXFuzenF' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-diktat-pg', workflow: 'TEAM: Diktat (PostgreSQL)', id: '' }
	};
	// WhatsApp-Inbox je Variante (team/n8n/bauen-wa-inbox.mjs)
	const WA_INBOX_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-inbox',    workflow: 'TEAM: WhatsApp-Inbox (Portal)',             id: 'PUrXB6zVrUjUpbGh' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-inbox-pg', workflow: 'TEAM: WhatsApp-Inbox (Portal, PostgreSQL)', id: '' }
	};
	// WhatsApp-Vorlage senden (24-Stunden-Fenster zu) je Variante (team/n8n/bauen-wa-vorlage.mjs); die Handy-App nutzt weiter team-inbox-vorlage
	// Portal-Assistent (Knopf unten rechts; auch Team-Weg des WhatsApp-Bots, Workflow B) je Variante (team/n8n/bauen-portal-assistent.mjs)
	const ASSISTENT_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-assistent',    workflow: 'TEAM: Portal-Assistent (Fragen zu Firma und Portal)',             id: 'TJ5E1KT5MvzxvoD9' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-assistent-pg', workflow: 'TEAM: Portal-Assistent (Fragen zu Firma und Portal, PostgreSQL)', id: '' }
	};
	// Webseiten-Statistik (Übersicht → Unterreiter „Webseiten“; Zahlen aus der n8n-Data-Table Web_Statistik, die Datenbank nur für „Mitglied prüfen“)
	// je Variante (team/n8n/bauen-web-statistik.mjs)
	const WEB_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-web',    workflow: 'TEAM: Webseiten-Statistik (Portal)',             id: 'mkgTfndZQnmnpsdW' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-web-pg', workflow: 'TEAM: Webseiten-Statistik (Portal, PostgreSQL)', id: '' }
	};
	// Klassenbuch des TEMP-Kurses ([Kurs & Teilnehmer] und [Übersicht] → [Dashboard] → [Kurse & Teilnehmer]; Daten aus Notion, die Datenbank nur
	// für „Mitglied prüfen“) je Variante (team/n8n/bauen-klassenbuch.mjs)
	const KB_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-klassenbuch',    workflow: 'TEAM: Klassenbuch (Notion → Portal)',             id: 'nej6aYHT2S7Ztip2' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-klassenbuch-pg', workflow: 'TEAM: Klassenbuch (Notion → Portal, PostgreSQL)', id: '' }
	};
	// Kurs-Community (öffentlich, KEIN Teil des Portals: aufgerufen von den Kursseiten docs/community/, docs/index.html, Modul-Seiten und
	// Unternehmer-Modul, die diese Datei dafür mitladen) je Variante (team/n8n/bauen-kurs-community.mjs)
	const KURS_COMMUNITY_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'kurs-community',    workflow: 'KURS: Community (Fragen, Antworten, Nachricht an Dozent)',             id: 'Ada8rALcoZZDCEKp' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'kurs-community-pg', workflow: 'KURS: Community (Fragen, Antworten, Nachricht an Dozent, PostgreSQL)', id: '' }
	};
	// Zugangs- und Angebotsanfragen der Kursseiten Modul 1.2 und 1.3 (öffentlich, kein Teil des Portals; legt eine Portal-Aufgabe für Timo an)
	// je Variante (team/n8n/bauen-kurs-anfrage.mjs)
	const KURS_ANFRAGE_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'kurs-anfrage',    workflow: 'KURS: Anfragen von der Kursseite (Zugang + Angebot)',             id: 'Hlmy8QVmG3qoztMW' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'kurs-anfrage-pg', workflow: 'KURS: Anfragen von der Kursseite (Zugang + Angebot, PostgreSQL)', id: '' }
	};
	// Setup-Assistent der Kursseiten (Chat unten rechts; öffentlich, kein Teil des Portals) je Variante (team/n8n/bauen-kurs-wissen.mjs)
	const KURS_CHAT_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + '55498f00-289d-43ca-899e-f23fbf4c0d69/chat', workflow: 'KURS: Setup-Assistent (Chat mit Screenshots)',             id: 'YTwDOUFSkeNnZ7DW' },
		postgre:  { url: N8N_WEBHOOK_BASIS + '08ab5663-4f88-41dc-856a-1a7c2337c520/chat', workflow: 'KURS: Setup-Assistent (Chat mit Screenshots, PostgreSQL)', id: 'Dwsv77kpwgloqaqR' }
	};
	// ChatGPT-Werbung (Register „ChatGPT-Werbung“, nur Admins) je Variante (team/n8n/bauen-werbung.mjs)
	const WERBUNG_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-ads',    workflow: 'TEAM: ChatGPT-Werbung (Portal)',             id: '0zGdfWautIznsbFU' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-ads-pg', workflow: 'TEAM: ChatGPT-Werbung (Portal, PostgreSQL)', id: '' }
	};
	const WA_VORLAGE_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-inbox-vorlage',    workflow: 'TEAM: WhatsApp-Vorlage senden (App)',             id: 'OsLyyXUA3G4WyETH' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-inbox-vorlage-pg', workflow: 'TEAM: WhatsApp-Vorlage senden (App, PostgreSQL)', id: '' }
	};
	// Vertriebs-Pipeline (Daten in Twenty CRM; die Datenbank nur für „Mitglied prüfen“) je Variante (team/n8n/bauen-vertrieb.mjs)
	const VERTRIEB_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-vertrieb',    workflow: 'TEAM: Vertrieb-Pipeline (Twenty)',             id: 'cWDiokGOeQT5uFsY' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-vertrieb-pg', workflow: 'TEAM: Vertrieb-Pipeline (Twenty, PostgreSQL)', id: '' }
	};
	// Dateien im Team-Chat je Variante (team/n8n/bauen-chat-anhaenge.mjs); zur Variante 'postgre' gehört der eigene Medienspeicher (S3)
	const ANHANG_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-anhang',    workflow: 'TEAM: Anhänge (Portal)',                  id: '26mU82EnBPDha4Fg' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-anhang-pg', workflow: 'TEAM: Anhänge (Portal, PostgreSQL, S3)', id: '' }
	};
	// Register „Social Media“ (Uploads und Ideen) je Variante (team/n8n/bauen-social.mjs)
	const SOCIAL_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-social',    workflow: 'TEAM: Social-Upload',                   id: 'ZfStqgtH3IZugnv5' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-social-pg', workflow: 'TEAM: Social-Upload (PostgreSQL, S3)', id: '' }
	};
	// Kommentare und Änderungswünsche im Social-Kalender je Variante (team/n8n/bauen-social-kommentare.mjs)
	const SKOMMENTAR_API = {
		supabase: { url: N8N_WEBHOOK_BASIS + 'team-social-kommentare',    workflow: 'TEAM: Social-Kommentare (Portal)',             id: '5ycEJzTTwsxgtLYN' },
		postgre:  { url: N8N_WEBHOOK_BASIS + 'team-social-kommentare-pg', workflow: 'TEAM: Social-Kommentare (Portal, PostgreSQL)', id: '' }
	};

	const n8n = {
		instanz:       N8N_INSTANZ,
		webhookBasis:  N8N_WEBHOOK_BASIS,
		// Gewählte Datenbank-Variante und alle bekannten Varianten (für die Fehlermeldung im Portal)
		datenbank:     DATENBANK,
		// Eigene PostgreSQL-Datenbank und n8n-Credential dazu (siehe POSTGRE oben)
		postgre:       POSTGRE,
		portalApis:    PORTAL_API,
		// Portal-Assistent je Variante (Generatoren: bauen-portal-assistent.mjs, bauen-wa-antwort.mjs)
		assistentApis: ASSISTENT_API,
		// Fehler-Workflow, den alle TEAM-Workflows in ihren Einstellungen eingetragen haben („⚠️ Überwacher – Fehler-Benachrichtigung“)
		fehlerWorkflowId: 'pka7MaqDJwuhjHpY',

		// Endpunkte des Portals. Je Eintrag: url, Workflow-Name in n8n, Workflow-ID, Konstante in index.html.
		webhooks: {
			// Hauptschnittstelle: Anmeldung, Aufgaben, Projekte, Notizen, Arbeitszeit, Team …
			// Workflow je nach DATENBANK (oben); null bei unbekannter Variante. → index.html: API
			portal:      Object.prototype.hasOwnProperty.call(PORTAL_API, DATENBANK) ? PORTAL_API[DATENBANK] : null,
			// Chat-Assistent (Knopf unten rechts); Workflow je nach DATENBANK (oben). → index.html: KI_API
			assistent:   Object.prototype.hasOwnProperty.call(ASSISTENT_API, DATENBANK) ? ASSISTENT_API[DATENBANK] : ASSISTENT_API.supabase,
			// Workflow je nach DATENBANK (oben). → index.html: MSGS_API
			nachrichten: Object.prototype.hasOwnProperty.call(NACHRICHTEN_API, DATENBANK) ? NACHRICHTEN_API[DATENBANK] : NACHRICHTEN_API.supabase,
			// Register „WhatsApp“. → index.html: WA_API
			whatsapp:    Object.prototype.hasOwnProperty.call(WA_INBOX_API, DATENBANK) ? WA_INBOX_API[DATENBANK] : WA_INBOX_API.supabase,
			// WhatsApp-Vorlage senden, wenn das 24-Stunden-Fenster zu ist; Workflow je nach DATENBANK (oben). → index.html: WA_VORLAGE_API
			waVorlage:   Object.prototype.hasOwnProperty.call(WA_VORLAGE_API, DATENBANK) ? WA_VORLAGE_API[DATENBANK] : WA_VORLAGE_API.supabase,
			// Workflow je nach DATENBANK (oben). → index.html: CHAT_API
			chat:        Object.prototype.hasOwnProperty.call(CHAT_API, DATENBANK) ? CHAT_API[DATENBANK] : CHAT_API.supabase,
			// Team-Chat: Sprachnachricht und „KI korrigieren“. → index.html: HELFER_API
			// Workflow je nach DATENBANK (oben). → index.html: HELFER_API
			chatHelfer:  Object.prototype.hasOwnProperty.call(CHAT_HELFER_API, DATENBANK) ? CHAT_HELFER_API[DATENBANK] : CHAT_HELFER_API.supabase,
			// Team-Chat: Dateianhänge. → index.html: ANHANG_API
			// Workflow je nach DATENBANK (oben). → index.html: ANHANG_API
			anhang:      Object.prototype.hasOwnProperty.call(ANHANG_API, DATENBANK) ? ANHANG_API[DATENBANK] : ANHANG_API.supabase,
			// Register „Vertrieb“ (Twenty CRM), Workflow je nach DATENBANK (oben). → index.html: VERTRIEB_API
			vertrieb:    Object.prototype.hasOwnProperty.call(VERTRIEB_API, DATENBANK) ? VERTRIEB_API[DATENBANK] : VERTRIEB_API.supabase,
			// Register „Diktat“ (Transkription). → index.html: DIKTAT_API
			// Workflow je nach DATENBANK (oben). → index.html: DIKTAT_API
			diktat:      Object.prototype.hasOwnProperty.call(DIKTAT_API, DATENBANK) ? DIKTAT_API[DATENBANK] : DIKTAT_API.supabase,
			// Übersicht → Unterreiter „Webseiten“ (Statistik), Workflow je nach DATENBANK (oben). → index.html: WEB_API
			webseite:    Object.prototype.hasOwnProperty.call(WEB_API, DATENBANK) ? WEB_API[DATENBANK] : WEB_API.supabase,
			// Register „ChatGPT-Werbung“ (nur Admins); Workflow je nach DATENBANK (oben). → index.html: ADS_API
			werbung:     Object.prototype.hasOwnProperty.call(WERBUNG_API, DATENBANK) ? WERBUNG_API[DATENBANK] : WERBUNG_API.supabase,
			// [Kurs & Teilnehmer] (Klassenbuch aus Notion), Workflow je nach DATENBANK (oben). → index.html: KB_API
			klassenbuch: Object.prototype.hasOwnProperty.call(KB_API, DATENBANK) ? KB_API[DATENBANK] : KB_API.supabase,
			// Kurs-Community der Kursseiten (nicht im Portal selbst), Workflow je nach DATENBANK (oben). → Kursseiten: API bzw. VERB_HOOK
			kursCommunity: Object.prototype.hasOwnProperty.call(KURS_COMMUNITY_API, DATENBANK) ? KURS_COMMUNITY_API[DATENBANK] : KURS_COMMUNITY_API.supabase,
			// Zugangs- und Angebotsanfragen der Kursseiten Modul 1.2 und 1.3, Workflow je nach DATENBANK (oben). → Kursseiten: ANFRAGE_HOOK
			kursAnfrage:   Object.prototype.hasOwnProperty.call(KURS_ANFRAGE_API, DATENBANK) ? KURS_ANFRAGE_API[DATENBANK] : KURS_ANFRAGE_API.supabase,
			// Setup-Assistent (Chat) der Kursseiten Modul 1.1–1.3 und Unternehmer-Modul, Workflow je nach DATENBANK (oben). → Kursseiten: KURS_CHAT_HOOK
			kursChat:      Object.prototype.hasOwnProperty.call(KURS_CHAT_API, DATENBANK) ? KURS_CHAT_API[DATENBANK] : KURS_CHAT_API.supabase,
			// Register „Social Media“ (Uploads und Ideen). → index.html: SOCIAL_API
			// Workflow je nach DATENBANK (oben). → index.html: SOCIAL_API
			social:      Object.prototype.hasOwnProperty.call(SOCIAL_API, DATENBANK) ? SOCIAL_API[DATENBANK] : SOCIAL_API.supabase,
			// Register „Social Media“ (Kommentare und Änderungswünsche im Kalender). → index.html: SKOMMENTAR_API
			// Workflow je nach DATENBANK (oben). → index.html: SKOMMENTAR_API
			skommentare: Object.prototype.hasOwnProperty.call(SKOMMENTAR_API, DATENBANK) ? SKOMMENTAR_API[DATENBANK] : SKOMMENTAR_API.supabase,
			// Register „KI Office“. → index.html: OFFICE_API
			office:      { url: N8N_WEBHOOK_BASIS + 'office-api',       workflow: 'TEAM: Office-API',                                    id: 'NuK6m10yIGKMRWxC' }
		}
	};

	// Nur zur Orientierung: Das Portal greift nicht direkt auf Supabase zu, sondern immer über n8n.
	// Hier NIEMALS den anon- oder service_role-Schlüssel eintragen (diese Datei ist öffentlich).
	const supabase = {
		projekt:         'llhwmzhvhluamxwemaqx',
		url:             'https://llhwmzhvhluamxwemaqx.supabase.co',
		region:          'AWS eu-west-1',
		dashboard:       'https://supabase.com/dashboard/project/llhwmzhvhluamxwemaqx',
		// Name der Zugangsdaten in n8n, über die alle TEAM-Workflows auf die Datenbank zugreifen
		n8nZugangsdaten: 'Supabase account',
		// Tabellen und Funktionen: SQL-Dateien im Repo-Ordner supabase/ (Grundschema: team_schema.sql)
		sqlOrdner:       'supabase/'
	};

	// Weitere Anbindungen und Adressen, die bisher fest in index.html stehen
	const adressen = {
		// Öffentliche Adresse des Portals (für „Link kopieren“ und persönliche Anmelde-Links). → index.html: PORTAL
		portal:       'https://flowtimotion-cyber.github.io/N8N-Automation/team/',
		// KI Office, relativ zum Team-Portal (Ordner-Adresse, mit Schrägstrich). → index.html: OFFICE
		office:       '../office/',
		// Twenty CRM (Vertrieb). → index.html: TWENTY
		twenty:       'https://twenty.hm-storage.de',
		// Medienspeicher (S3-Variante, rclone auf dem Hetzner-Server, siehe team/server/). Der Browser lädt dorthin
		// nur über Adressen, die n8n signiert hat; den Schlüssel kennt nur n8n.
		speicher:     'https://speicher.hm-storage.de',
		// Öffentliche Medien: feste Adresse des öffentlichen Bereichs (Ordner-Adresse, mit Schrägstrich).
		// Liegt bei All-Inkl im Webspace von hm-storage.de, Ordner TeamPortalDB.
		medienOeffentlich: 'https://hm-storage.de/TeamPortalDB/',
		// Repo-Ansicht für Verweise auf Dateien (Ordner-Adresse, mit Schrägstrich). → index.html: REPO
		repo:         'https://github.com/Flowtimotion-cyber/N8N-Automation/blob/main/',
		// PDF-Erzeugung (wird erst bei Bedarf nachgeladen)
		jspdf:        'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
	};

	// Einstellungen einzelner Bereiche
	const einstellungen = {
		nachrichten: {
			abrufTaktMs: 60000,	// → index.html: MSGS_TAKT_MS (wie oft auf neue Nachrichten geprüft wird)
			textMax:     20000	// → index.html: MSGS_TEXT_MAX (muss zur Grenze in der Supabase-Funktion passen)
		},
		whatsapp: {
			autoAktiv:   true	// → index.html: WA_AUTO_AKTIV (seit 23.11.2026 an, Vorlage neue_aufgabe freigegeben)
		},
		// Anleitungsvideo auf der Übersicht (Loom). → index.html: ANLEITUNG_VIDEO
		anleitungVideo: { id: 'd8374b76435f44bba6bae75895ded4bf', titel: 'So funktioniert das Portal', dauer: '9½ Minuten' }
	};

	return { n8n, supabase, adressen, einstellungen };
}

// Baut die n8n-SDK-Dateien für „TEAM: Nachrichten (Portal)“, eine je Datenbank-Variante:
//   supabase:  Webhook team-msgs     → team/n8n/nachrichten.workflow.gen.js
//   postgre:   Webhook team-msgs-pg  → team/n8n/nachrichten.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js, POSTGRE.zugang)
// Start: node team/n8n/bauen-nachrichten.mjs   (schreibt zusätzlich team/n8n/out/nachrichten.<variante>.workflow.json zum Import)
//
// Ablauf (gemeinsamer Bau team/n8n/bauen-rpc.mjs): Browser (Team-Portal, Klassen C_MsgsList_Global/C_MsgsList_User) schickt { token, aktion, daten }
//   → Mitglied prüfen → Anfrage prüfen (C_Nachrichten.anfrage, Absender = angemeldetes Mitglied)
//   → Datenbank (SQL-Funktion team_msgs_*, supabase/team_nachrichten.sql) → Antwort bauen (C_Nachrichten.antwort) → JSON ans Portal.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 23.11.2026.
// Getestet: team/test/nachrichten.test.mjs (Logik), team/test/nachrichten.workflow.test.mjs (Simulator, PostgreSQL gegen PGlite).
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { rpcLib, rpcSdk, rpcSchreiben } from './bauen-rpc.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const BEREICH = {
	klasse: 'C_Nachrichten',
	api: 'Nachrichten-API',
	generator: 'team/n8n/bauen-nachrichten.mjs',
	beschreibung: [
		'Aufgerufen vom Team-Portal (Klassen C_MsgsList_Global, C_MsgsList_User).',
		'Eingabe: { token, aktion: laden | senden | oeffnen | ungelesen | gesendet | bearbeiten, daten }. Zugriff: jedes nicht gesperrte Mitglied, nur auf die eigene Liste.',
		'SQL-Funktionen team_msgs_* (supabase/team_nachrichten.sql, team_bearbeiten.sql).'
	]
};

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Nachrichten (Portal)', webhook: 'team-msgs', gen: 'nachrichten.workflow.gen.js', json: 'nachrichten.supabase.workflow.json', webhookId: null },
	postgre:  { db: 'postgre',  name: 'TEAM: Nachrichten (Portal, PostgreSQL)', webhook: 'team-msgs-pg', gen: 'nachrichten.postgre.workflow.gen.js', json: 'nachrichten.postgre.workflow.json', webhookId: '3b8e5c1d-7a24-4f60-9d13-2c6e8f0a4b71' }
};

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-nachrichten: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, optionen) => rpcLib(BEREICH, variante(kennung), optionen);
export const sdkBauen = (kennung, optionen) => rpcSdk(BEREICH, kennung, variante(kennung), optionen);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await rpcSchreiben(BEREICH, VARIANTEN, hier);

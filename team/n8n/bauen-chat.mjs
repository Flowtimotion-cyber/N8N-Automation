// Baut die n8n-SDK-Dateien für „TEAM: Chat (Portal)“, eine je Datenbank-Variante:
//   supabase:  Webhook team-chat     → team/n8n/chat.workflow.gen.js
//   postgre:   Webhook team-chat-pg  → team/n8n/chat.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js, POSTGRE.zugang)
// Start: node team/n8n/bauen-chat.mjs   (schreibt zusätzlich team/n8n/out/chat.<variante>.workflow.json zum Import)
//
// Ablauf (gemeinsamer Bau team/n8n/bauen-rpc.mjs): Browser (Team-Portal, Register „Chat“) schickt { token, aktion, daten }
//   → Mitglied prüfen → Anfrage prüfen (C_Chat.anfrage, Absender = angemeldetes Mitglied, keine Agenten)
//   → Datenbank (SQL-Funktion team_chat_*, supabase/team_chat.sql, team_bearbeiten.sql, team_chat_reaktionen.sql) → Antwort bauen → JSON.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 24.11.2026
// (gebaut vom früheren chat/n8n/bauen-chat.mjs).
// Getestet: team/test/chat.test.mjs (Logik), team/test/chat.workflow.test.mjs (Simulator, PostgreSQL gegen PGlite).
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { rpcLib, rpcSdk, rpcSchreiben } from './bauen-rpc.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const BEREICH = {
	klasse: 'C_Chat',
	api: 'Chat-API',
	generator: 'team/n8n/bauen-chat.mjs',
	beschreibung: [
		'Aufgerufen vom Team-Portal (Register „Chat“).',
		'Eingabe: { token, aktion: liste | verlauf | senden | anlegen | aendern | bearbeiten | reagieren, daten }. Zugriff: nicht gesperrte Menschen, nur auf Chats, in denen sie Mitglied sind.',
		'SQL-Funktionen team_chat_* (supabase/team_chat.sql, team_bearbeiten.sql, team_chat_reaktionen.sql).'
	]
};

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Chat (Portal)', webhook: 'team-chat', gen: 'chat.workflow.gen.js', json: 'chat.supabase.workflow.json', webhookId: null },
	postgre:  { db: 'postgre',  name: 'TEAM: Chat (Portal, PostgreSQL)', webhook: 'team-chat-pg', gen: 'chat.postgre.workflow.gen.js', json: 'chat.postgre.workflow.json', webhookId: '9a4c2e71-5b3d-4f08-8e6a-1d7c0b3f2e95' }
};

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-chat: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, optionen) => rpcLib(BEREICH, variante(kennung), optionen);
export const sdkBauen = (kennung, optionen) => rpcSdk(BEREICH, kennung, variante(kennung), optionen);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await rpcSchreiben(BEREICH, VARIANTEN, hier);

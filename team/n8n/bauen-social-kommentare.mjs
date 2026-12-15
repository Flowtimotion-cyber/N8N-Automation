// Baut die n8n-SDK-Dateien für „TEAM: Social-Kommentare (Portal)“, eine je Datenbank-Variante:
//   supabase:  Webhook team-social-kommentare     → team/n8n/social-kommentare.workflow.gen.js
//   postgre:   Webhook team-social-kommentare-pg  → team/n8n/social-kommentare.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js, POSTGRE.zugang)
// Start: node team/n8n/bauen-social-kommentare.mjs   (schreibt zusätzlich team/n8n/out/social-kommentare.<variante>.workflow.json zum Import)
//
// Ablauf (gemeinsamer Bau team/n8n/bauen-rpc.mjs): Browser (Team-Portal, Social Media → Kalender) schickt { token, aktion, daten }
//   → Mitglied prüfen → Anfrage prüfen (C_SocialKommentare.anfrage) → Datenbank (social_kommentare_liste / social_kommentar_speichern,
//   supabase/team_social_kommentare.sql) → Antwort bauen → JSON.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 30.11.2026
// (n8n 5ycEJzTTwsxgtLYN, gebaut vom früheren bauen-social-kommentare.mjs mit team/n8n/social-kommentare.js).
// Getestet: team/test/social-kommentare.test.mjs (Logik), team/test/social-kommentare.workflow.test.mjs (Simulator, PostgreSQL gegen PGlite).
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { rpcLib, rpcSdk, rpcSchreiben } from './bauen-rpc.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const BEREICH = {
	klasse: 'C_SocialKommentare',
	api: 'Kommentar-API',
	generator: 'team/n8n/bauen-social-kommentare.mjs',
	beschreibung: [
		'Aufgerufen vom Team-Portal (Social Media → Kalender).',
		'Eingabe: { token, aktion: liste | speichern, daten }. Lesen: alle nicht gesperrten Mitglieder; speichern: nur Menschen',
		'(mit aenderung=true geht der Beitrag auf „In Arbeit“). SQL-Funktionen: supabase/team_social_kommentare.sql.'
	]
};

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Social-Kommentare (Portal)', webhook: 'team-social-kommentare', gen: 'social-kommentare.workflow.gen.js', json: 'social-kommentare.supabase.workflow.json', webhookId: null },
	postgre:  { db: 'postgre',  name: 'TEAM: Social-Kommentare (Portal, PostgreSQL)', webhook: 'team-social-kommentare-pg', gen: 'social-kommentare.postgre.workflow.gen.js', json: 'social-kommentare.postgre.workflow.json', webhookId: 'c3e81f27-6a4d-4b19-9f52-0e7d2a8b4c61' }
};

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-social-kommentare: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, optionen) => rpcLib(BEREICH, variante(kennung), optionen);
export const sdkBauen = (kennung, optionen) => rpcSdk(BEREICH, kennung, variante(kennung), optionen);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await rpcSchreiben(BEREICH, VARIANTEN, hier);

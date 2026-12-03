// Gesamtschema des Team-Portals für ein eigenes PostgreSQL: Vorspann (team/server/pg-vorspann.sql) + alle SQL-Dateien aus
// supabase/ in der Reihenfolge, in der sie in Supabase eingespielt wurden (Datum der ersten Fassung im Repo).
// Die Reihenfolge zählt: Spätere Dateien ersetzen Funktionen früherer (z. B. team_laden in 5 Dateien).
//   node team/server/pg-schema.mjs   →   team/n8n/out/pg-schema.sql   (zum Einspielen mit psql -f)
// Geprüft von team/test/pg-schema.test.mjs (PGlite). Neue SQL-Datei in supabase/: hinten an REIHENFOLGE anhängen,
// sonst schlägt der Test fehl.
//
// Hinweis: Für den Umzug der echten Daten ist das Schema aus pg_dump maßgeblich (es enthält auch, was in Supabase von Hand
// angelegt wurde). Dieses Schema dient für Test-Datenbanken und eine Neueinrichtung.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url));
export const REPO = join(hier, '..', '..');

export const REIHENFOLGE = [
	'team_schema.sql',                  // 14.10.2026
	'kurs_community.sql',
	'team_zeitkonto.sql',
	'team_vorschlaege.sql',
	'team_projekt_links.sql',
	'team_office.sql',
	'team_office_produktiv.sql',
	'team_papierkorb.sql',
	'team_teilnehmer.sql',
	'kommunikation.sql',
	'kommunikation_team.sql',
	'team_social_veroeffentlichen.sql',
	'team_social_ideen_upload.sql',
	'kommunikation_crm.sql',
	'team_nachrichten.sql',
	'team_vorschlaege_kurt_1.sql',
	'team_vorschlaege_kurt_2_prio.sql',
	'team_chat.sql',
	'team_bearbeiten.sql',
	'team_chat_reaktionen.sql',
	'team_diktate.sql',
	'team_chat_anhaenge.sql',
	'team_social_uploads_teilen.sql',
	'team_wa_nur_dringend.sql',
	'team_social_kennzahlen.sql',
	'team_social_freigabe.sql',
	'team_social_kommentare.sql',         // 30.11.2026
	'team_social_medien.sql'              // 03.12.2026
];

const lies = p => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

// Teile in Reihenfolge: [{ name, sql }]
export function schemaTeile() {
	return [{ name: 'team/server/pg-vorspann.sql', sql: lies(join(hier, 'pg-vorspann.sql')) }]
		.concat(REIHENFOLGE.map(f => ({ name: 'supabase/' + f, sql: lies(join(REPO, 'supabase', f)) })));
}

export function schemaText() {
	return '-- GENERIERT von team/server/pg-schema.mjs – nicht von Hand ändern.\n' +
		schemaTeile().map(t => '\n-- ==================== ' + t.name + ' ====================\n' + t.sql.trim() + '\n').join('');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const ziel = join(REPO, 'team', 'n8n', 'out', 'pg-schema.sql');
	mkdirSync(dirname(ziel), { recursive: true });
	writeFileSync(ziel, schemaText());
	console.log('geschrieben: team/n8n/out/pg-schema.sql (' + (REIHENFOLGE.length + 1) + ' Teile)');
}

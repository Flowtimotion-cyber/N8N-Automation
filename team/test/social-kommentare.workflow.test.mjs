// Workflow-Tests für „TEAM: Social-Kommentare (Portal)“ in beiden Varianten (team/n8n/bauen-social-kommentare.mjs), im Simulator.
//   - Supabase: Testbau ohne die Sperre „VORLÄUFIG“; geprüft werden die Anfragen an PostgREST (gleiche Adressen und Inhalte wie
//     in der Fassung vom 30.11.2026) und die Antworten ans Portal. Die echte Datei ist gesperrt (eigener Test).
//   - PostgreSQL: die Aufträge laufen gegen ein echtes PostgreSQL (PGlite, ganzes Team-Schema aus team/server/pg-schema.mjs).
// Start: npm run test:team:social
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-social-kommentare.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const N8N = new URL('../n8n/', import.meta.url);
const SUPA = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
const TMP = mkdtempSync(join(tmpdir(), 'skommentare-test-'));
writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
const WF_SB = workflowLaden(join(TMP, 'sb.gen.js'));
const WF_SB_ECHT = workflowLaden(fileURLToPath(new URL(VARIANTEN.supabase.gen, N8N)));
const WF_PG = workflowLaden(fileURLToPath(new URL(VARIANTEN.postgre.gen, N8N)));

const TOK = { timo: 'a'.repeat(32), kurt: 'b'.repeat(32), agent: 'd'.repeat(32) };
const MITGLIED = {
	[TOK.timo]:  { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.kurt]:  { mitglied_id: 'm_kurt', name: 'Kurt', rolle: 'dozent', status: 'aktiv', typ: 'mensch' },
	[TOK.agent]: { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'agent', status: 'aktiv', typ: 'agent' }
};

// ===== Supabase (Testbau ohne Sperre) =====
const mitgliedAntwort = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
const laufSb = (wer, aktion, daten, datenbank) => ausfuehren(WF_SB, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	antworten: { 'Mitglied prüfen': mitgliedAntwort, 'Datenbank': datenbank || (() => [[]]) }
});

test('Supabase: Anfragen wie in der Fassung vom 30.11. (Mitglied, rpc/social_*), Antworten ans Portal', async () => {
	const k = { kommentar_id: 1, post_id: 'p_abc123', art: 'kommentar', text: 'Gut', von: 'm_kurt', status: 'erledigt', erstellt: 'x', erledigt_am: null };
	let r = await laufSb('agent', 'liste', {}, () => [[k]]);
	assert.deepEqual(r.anfragen.map(a => [a.knoten, a.methode, a.url, a.body]), [
		['Mitglied prüfen', 'GET', SUPA + 'team_mitglieder?select=mitglied_id,rolle,status,typ&token=eq.' + TOK.agent, '{}'],
		['Datenbank', 'POST', SUPA + 'rpc/social_kommentare_liste', '{}']
	]);
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, kommentare: [k] }], 'Agent darf lesen');
	r = await laufSb('timo', 'speichern', { post_id: 'p_abc123', text: 'Bitte ändern', aenderung: true }, () => [{ ok: true, kommentar_id: 2, status: 'In Arbeit' }]);
	assert.deepEqual(JSON.parse(r.anfragen[1].body), { p_post: 'p_abc123', p_text: 'Bitte ändern', p_aenderung: true, p_von: 'm_timo' });
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, kommentar_id: 2, status: 'In Arbeit' }]);
	r = await laufSb('timo', 'speichern', { post_id: 'p_abc123', text: 'Hallo' }, () => [{ statusCode: 400, code: 'P0001', message: 'Beitrag nicht gefunden.' }]);
	assert.deepEqual([r.code, r.antwort.fehler], [400, 'Beitrag nicht gefunden.']);
	assert.equal((await laufSb('agent', 'speichern', { post_id: 'p_abc123', text: 'Hallo' })).code, 403);
	assert.equal((await laufSb('kaputt', 'liste')).code, 401);
});

test('Supabase (echte Datei): solange ungetestet, antwortet sie mit „VORLÄUFIG gesperrt“', async () => {
	const r = await ausfuehren(WF_SB_ECHT, { body: { token: TOK.timo, aktion: 'liste', daten: {} }, antworten: { 'Mitglied prüfen': mitgliedAntwort } });
	assert.equal(r.code, 500);
	assert.match(r.antwort.fehler, /^VORLÄUFIG gesperrt: C_DataBase_Supabase\.ergebnis/);
});

// ===== PostgreSQL (PGlite mit dem ganzen Team-Schema) =====
let pg = null, grund = '';
before(async () => {
	let PGlite, pgcrypto;
	try {
		({ PGlite } = await import('@electric-sql/pglite'));
		({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto'));
	} catch (e) { grund = e.message; return; }
	pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	for (const [t, m] of Object.entries(MITGLIED)) {
		await pg.query('insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ($1, $2, $3, $4, $5, $6) ' +
			'on conflict (mitglied_id) do update set name = excluded.name, rolle = excluded.rolle, status = excluded.status, typ = excluded.typ, token = excluded.token',
			[m.mitglied_id, m.name, m.rolle, m.status, m.typ, t]);
	}
	const heute = new Date().toISOString().slice(0, 10);
	await pg.query("insert into team_social (post_id, datum, kanal, thema, status) values ('p_test01', $1, 'Instagram', 'Test', 'Zur Freigabe'), ('p_test02', $1, 'Instagram', 'Alt', 'Veröffentlicht')", [heute]);
});
const laufPg = (wer, aktion, daten) => ausfuehren(WF_PG, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	datenbank: async (sql, params) => (await pg.query(sql, params)).rows
});

test('PostgreSQL: Kommentar, Änderungswunsch (Beitrag → In Arbeit), Liste, Fehler aus SQL', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	let r = await laufPg('timo', 'liste');
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, kommentare: [] }]);
	r = await laufPg('kurt', 'speichern', { post_id: 'p_test01', text: 'Schönes Bild, „passt“' });
	assert.deepEqual([r.code, r.antwort.status], [200, 'Zur Freigabe'], JSON.stringify(r.antwort));
	r = await laufPg('timo', 'speichern', { post_id: 'p_test01', text: 'Bitte Karsten statt Kurt', aenderung: true });
	assert.deepEqual([r.code, r.antwort.status], [200, 'In Arbeit'], JSON.stringify(r.antwort));
	assert.equal((await pg.query("select status from team_social where post_id = 'p_test01'")).rows[0].status, 'In Arbeit');
	r = await laufPg('agent', 'liste');
	assert.equal(r.code, 200);
	assert.deepEqual(r.antwort.kommentare.map(k => [k.art, k.von, k.status, k.text]), [
		['kommentar', 'm_kurt', 'erledigt', 'Schönes Bild, „passt“'],
		['aenderung', 'm_timo', 'offen', 'Bitte Karsten statt Kurt']
	]);
	r = await laufPg('timo', 'speichern', { post_id: 'p_test02', text: 'Noch ändern', aenderung: true });
	assert.deepEqual([r.code, r.antwort.fehler], [400, 'Der Beitrag ist schon veröffentlicht. Bitte als neuen Beitrag anlegen.']);
	r = await laufPg('timo', 'speichern', { post_id: 'p_gibtsnicht', text: 'Hallo' });
	assert.deepEqual([r.code, r.antwort.fehler], [400, 'Beitrag nicht gefunden.']);
	assert.equal((await laufPg('agent', 'speichern', { post_id: 'p_test01', text: 'Hallo' })).code, 403);
	assert.equal((await laufPg('kaputt', 'liste')).code, 401);
	// Anfrage ohne Objekt (z. B. nur „null“): Zugang ungültig statt Absturz im Eingang (am 03.12. im echten n8n gesehen)
	for (const body of ['null', '[1]', 'kaputt']) assert.equal((await ausfuehren(WF_PG, { body, datenbank: async (sql, params) => (await pg.query(sql, params)).rows })).code, 401, body);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'social-kommentare-weiche' });
});

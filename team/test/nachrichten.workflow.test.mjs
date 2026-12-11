// Workflow-Tests für „TEAM: Nachrichten (Portal)“ in beiden Varianten (team/n8n/bauen-nachrichten.mjs), im Simulator (n8n-simulator.mjs).
//   - Supabase: Testbau ohne die Sperre „VORLÄUFIG“; geprüft werden die Anfragen an PostgREST (gleiche Adressen und Inhalte wie die
//     Fassung vor der Umstellung auf C_DataBase) und die Antworten ans Portal. Die echte Datei ist gesperrt (eigener Test).
//   - PostgreSQL: die Aufträge laufen gegen ein echtes PostgreSQL (PGlite, ganzes Team-Schema aus team/server/pg-schema.mjs).
// Start: npm run test:team:nachrichten
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-nachrichten.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const N8N = new URL('../n8n/', import.meta.url);
const SUPA = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
const TMP = mkdtempSync(join(tmpdir(), 'nachrichten-test-'));
writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
const WF_SB = workflowLaden(join(TMP, 'sb.gen.js'));
const WF_SB_ECHT = workflowLaden(fileURLToPath(new URL(VARIANTEN.supabase.gen, N8N)));
const WF_PG = workflowLaden(fileURLToPath(new URL(VARIANTEN.postgre.gen, N8N)));

const TOK = { kurt: 'a'.repeat(32), timo: 'b'.repeat(32), gesperrt: 'c'.repeat(32) };
const MITGLIED = {
	[TOK.kurt]: { mitglied_id: 'm_kurt', name: 'Kurt', rolle: 'dozent', status: 'aktiv', typ: 'mensch' },
	[TOK.timo]: { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.gesperrt]: { mitglied_id: 'm_gesperrt', name: 'Gesperrt', rolle: 'team', status: 'gesperrt', typ: 'mensch' }
};

// ===== Supabase (Testbau ohne Sperre) =====
const mitgliedAntwort = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
const laufSb = (wer, aktion, daten, datenbank) => ausfuehren(WF_SB, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	antworten: { 'Mitglied prüfen': mitgliedAntwort, 'Datenbank': datenbank || (() => [{ liste: [], nachrichten: [] }]) }
});

test('Supabase: Anfragen wie vor der Umstellung (Mitglied, rpc/team_msgs_*), Antworten ans Portal', async () => {
	let r = await laufSb('kurt', 'laden');
	assert.deepEqual(r.anfragen.map(a => [a.knoten, a.methode, a.url, a.body]), [
		['Mitglied prüfen', 'GET', SUPA + 'team_mitglieder?select=mitglied_id,rolle,status,typ&token=eq.' + TOK.kurt, '{}'],
		['Datenbank', 'POST', SUPA + 'rpc/team_msgs_laden', '{"p_mitglied":"m_kurt","p_max":300}']
	]);
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, vorhanden: true, liste: [], nachrichten: [] }]);
	r = await laufSb('kurt', 'senden', { empfaenger: ['m_timo', 'm_kurt', 'm_timo'], text: 'Hallo' }, () => [{ nachricht: { msg_id: 'msg_1' } }]);
	assert.deepEqual(JSON.parse(r.anfragen[1].body), { p_absender: 'm_kurt', p_empfaenger: ['m_timo', 'm_kurt'], p_text: 'Hallo' }, 'Liste als JSON-Array (PostgREST)');
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, nachricht: { msg_id: 'msg_1' } }]);
	// Fehler aus SQL (raise exception) unverändert, fehlende Funktion → „nicht eingerichtet“
	r = await laufSb('kurt', 'senden', { empfaenger: ['m_x'], text: 'x' }, () => [{ statusCode: 400, code: 'P0001', message: 'Unbekannte oder gesperrte Empfänger: m_x' }]);
	assert.deepEqual([r.code, r.antwort.fehler], [400, 'Unbekannte oder gesperrte Empfänger: m_x']);
	r = await laufSb('kurt', 'laden', {}, () => [{ statusCode: 404, code: 'PGRST202', message: 'Could not find the function' }]);
	assert.deepEqual([r.code, r.antwort.vorhanden], [200, false]);
	// Supabase gesperrt (402): verständliche Meldung statt „Zugang ungültig“
	r = await ausfuehren(WF_SB, { body: { token: TOK.kurt, aktion: 'laden', daten: {} }, antworten: { 'Mitglied prüfen': () => [{ statusCode: 402, message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.' }] } });
	assert.equal(r.code, 503);
	assert.equal(r.antwort.grund, 'datenbank_gesperrt');
	assert.equal((await laufSb('kaputt', 'laden')).code, 401);
	assert.equal((await laufSb('gesperrt', 'laden')).code, 401);
});

test('Supabase (echte Datei): solange ungetestet, antwortet sie mit „VORLÄUFIG gesperrt“', async () => {
	const r = await ausfuehren(WF_SB_ECHT, { body: { token: TOK.kurt, aktion: 'laden', daten: {} }, antworten: { 'Mitglied prüfen': mitgliedAntwort } });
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
});
const laufPg = (wer, aktion, daten) => ausfuehren(WF_PG, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	datenbank: async (sql, params) => (await pg.query(sql, params)).rows
});

test('PostgreSQL: senden, laden, öffnen, ungelesen, gesendet, bearbeiten – gegen die echten SQL-Funktionen', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	let r = await laufPg('kurt', 'laden');
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, vorhanden: true, liste: [], nachrichten: [] }]);
	assert.ok(r.anfragen.every(a => a.sql), 'nur Postgres-Knoten');
	r = await laufPg('kurt', 'senden', { empfaenger: ['m_timo', 'm_kurt'], text: 'Hallo „Team“, 1, 2' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const id = r.antwort.nachricht.msg_id;
	assert.deepEqual(r.anfragen[1].params.slice(1), ['{"m_timo","m_kurt"}', 'Hallo „Team“, 1, 2'], 'Empfänger als text[]-Literal');
	r = await laufPg('timo', 'laden');
	assert.deepEqual(r.antwort.liste, [{ msg_id: id, gelesen: false }]);
	assert.equal(r.antwort.nachrichten[0].text, 'Hallo „Team“, 1, 2');
	r = await laufPg('timo', 'oeffnen', { msg_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual((await laufPg('timo', 'laden')).antwort.liste, [{ msg_id: id, gelesen: true }]);
	assert.equal((await laufPg('timo', 'ungelesen', { msg_id: id })).code, 200);
	assert.deepEqual((await laufPg('timo', 'laden')).antwort.liste, [{ msg_id: id, gelesen: false }]);
	assert.deepEqual((await laufPg('kurt', 'gesendet')).antwort.nachrichten.map(m => m.msg_id), [id]);
	r = await laufPg('kurt', 'bearbeiten', { msg_id: id, text: 'Hallo Team (korrigiert)' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.equal((await laufPg('timo', 'laden')).antwort.nachrichten[0].text, 'Hallo Team (korrigiert)');
});

test('PostgreSQL: Fehler aus SQL-Funktionen gehen verständlich ans Portal, Zugang wird geprüft', async t => {
	if (!pg) return t.skip(grund);
	let r = await laufPg('kurt', 'senden', { empfaenger: ['m_gibtsnicht'], text: 'x' });
	assert.equal(r.code, 400);
	assert.match(r.antwort.fehler, /m_gibtsnicht/);
	const id = (await laufPg('kurt', 'senden', { empfaenger: ['m_timo'], text: 'von Kurt' })).antwort.nachricht.msg_id;
	r = await laufPg('timo', 'bearbeiten', { msg_id: id, text: 'gefälscht' });
	assert.equal(r.code, 400);
	assert.match(r.antwort.fehler, /geschrieben hat/);
	r = await laufPg('timo', 'oeffnen', { msg_id: 'msg_gibtsnicht' });
	assert.equal(r.code, 400);
	assert.equal((await laufPg('kaputt', 'laden')).code, 401);
	assert.equal((await laufPg('gesperrt', 'laden')).code, 401);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'nachrichten-weiche' });
});

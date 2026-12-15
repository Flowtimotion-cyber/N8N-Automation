// Workflow-Tests für „TEAM: Chat (Portal)“ in beiden Varianten (team/n8n/bauen-chat.mjs), im Simulator (n8n-simulator.mjs).
//   - Supabase: Testbau ohne die Sperre „VORLÄUFIG“; geprüft werden die Anfragen an PostgREST (gleiche Adressen und Inhalte wie
//     vor der Umstellung auf C_DataBase) und die Antworten ans Portal. Die echte Datei ist gesperrt (eigener Test).
//   - PostgreSQL: die Aufträge laufen gegen ein echtes PostgreSQL (PGlite, ganzes Team-Schema aus team/server/pg-schema.mjs).
// Start: npm run test:team:chat
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-chat.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const N8N = new URL('../n8n/', import.meta.url);
const SUPA = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
const TMP = mkdtempSync(join(tmpdir(), 'chat-test-'));
writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
const WF_SB = workflowLaden(join(TMP, 'sb.gen.js'));
const WF_SB_ECHT = workflowLaden(fileURLToPath(new URL(VARIANTEN.supabase.gen, N8N)));
const WF_PG = workflowLaden(fileURLToPath(new URL(VARIANTEN.postgre.gen, N8N)));

const TOK = { timo: 'a'.repeat(32), kurt: 'b'.repeat(32), lilli: 'c'.repeat(32), agent: 'd'.repeat(32) };
const MITGLIED = {
	[TOK.timo]:  { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.kurt]:  { mitglied_id: 'm_kurt', name: 'Kurt', rolle: 'dozent', status: 'aktiv', typ: 'mensch' },
	[TOK.lilli]: { mitglied_id: 'm_lillien', name: 'Lillien', rolle: 'team', status: 'aktiv', typ: 'mensch' },
	[TOK.agent]: { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'agent', status: 'aktiv', typ: 'agent' }
};
const CHAT = 'chat_' + 'a'.repeat(32);

// ===== Supabase (Testbau ohne Sperre) =====
const mitgliedAntwort = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
const laufSb = (wer, aktion, daten, datenbank) => ausfuehren(WF_SB, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	antworten: { 'Mitglied prüfen': mitgliedAntwort, 'Datenbank': datenbank || (() => [{ chats: [] }]) }
});

test('Supabase: Anfragen wie vor der Umstellung (Mitglied, rpc/team_chat_*), Antworten ans Portal', async () => {
	let r = await laufSb('timo', 'liste');
	assert.deepEqual(r.anfragen.map(a => [a.knoten, a.methode, a.url, a.body]), [
		['Mitglied prüfen', 'GET', SUPA + 'team_mitglieder?select=mitglied_id,rolle,status,typ&token=eq.' + TOK.timo, '{}'],
		['Datenbank', 'POST', SUPA + 'rpc/team_chat_liste', '{"p_mitglied":"m_timo"}']
	]);
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, vorhanden: true, chats: [] }]);
	r = await laufSb('timo', 'senden', { chat_id: CHAT, text: 'Hallo @Kurt', erwaehnt: ['m_kurt'], whatsapp: ['m_kurt'] }, () => [{ nachricht: { nachricht_id: 1 } }]);
	assert.deepEqual(JSON.parse(r.anfragen[1].body), { p_mitglied: 'm_timo', p_chat: CHAT, p_text: 'Hallo @Kurt', p_erwaehnt: ['m_kurt'], p_whatsapp: ['m_kurt'] }, 'Listen als JSON-Arrays (PostgREST)');
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, nachricht: { nachricht_id: 1 } }]);
	r = await laufSb('timo', 'aendern', { chat_id: CHAT, hinzu: ['m_kurt'] }, () => [{ chat: { chat_id: CHAT } }]);
	assert.deepEqual(JSON.parse(r.anfragen[1].body).p_aenderung, { hinzu: ['m_kurt'] }, 'Änderung bleibt ein JSON-Objekt (jsonb)');
	// Fehler aus SQL unverändert; fehlende Funktion „reagieren“ → Hinweis auf team_chat_reaktionen.sql
	r = await laufSb('timo', 'verlauf', { chat_id: CHAT }, () => [{ statusCode: 400, code: 'P0001', message: 'Diesen Chat gibt es nicht oder du bist nicht dabei.' }]);
	assert.deepEqual([r.code, r.antwort.fehler], [400, 'Diesen Chat gibt es nicht oder du bist nicht dabei.']);
	r = await laufSb('timo', 'reagieren', { chat_id: CHAT, nachricht_id: 1, emoji: '👍' }, () => [{ statusCode: 404, code: 'PGRST202', message: 'Could not find the function' }]);
	assert.equal(r.code, 503);
	assert.match(r.antwort.fehler, /team_chat_reaktionen\.sql/);
	assert.equal((await laufSb('agent', 'liste')).code, 403);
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
});
const laufPg = (wer, aktion, daten) => ausfuehren(WF_PG, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	datenbank: async (sql, params) => (await pg.query(sql, params)).rows
});

test('PostgreSQL: Chat anlegen, senden mit Markierung, Verlauf, antworten, reagieren, bearbeiten, Person hinzufügen', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	let r = await laufPg('timo', 'liste');
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, vorhanden: true, chats: [] }]);
	r = await laufPg('timo', 'anlegen', { art: 'gruppe', titel: 'Kurs, Planung „Q1“', mitglieder: ['m_kurt'] });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const id = r.antwort.chat && r.antwort.chat.chat_id;
	assert.match(String(id), /^chat_[a-f0-9]{8,40}$/);
	assert.deepEqual((await laufPg('kurt', 'liste')).antwort.chats.map(c => c.chat_id), [id], 'Kurt ist dabei');
	assert.deepEqual((await laufPg('lilli', 'liste')).antwort.chats, [], 'Lillien nicht');

	r = await laufPg('timo', 'senden', { chat_id: id, text: 'Hallo @Kurt, 1, 2', erwaehnt: ['m_kurt'], whatsapp: ['m_kurt'] });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const frage = r.antwort.nachricht;
	assert.deepEqual(r.anfragen[1].params.slice(3), ['{"m_kurt"}', '{"m_kurt"}'], 'Markierte als text[]-Literal');
	r = await laufPg('kurt', 'verlauf', { chat_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.ok(r.antwort.nachrichten.some(n => n.text === 'Hallo @Kurt, 1, 2'));

	r = await laufPg('kurt', 'senden', { chat_id: id, text: 'Ja', antwort_auf: frage.nachricht_id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	r = await laufPg('kurt', 'reagieren', { chat_id: id, nachricht_id: frage.nachricht_id, emoji: '👍' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual(r.antwort.nachricht.reaktionen, { '👍': ['m_kurt'] });
	r = await laufPg('timo', 'bearbeiten', { chat_id: id, nachricht_id: frage.nachricht_id, text: 'Hallo @Kurt (korrigiert)', erwaehnt: ['m_kurt'] });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	r = await laufPg('timo', 'aendern', { chat_id: id, hinzu: ['m_lillien'] });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual((await laufPg('lilli', 'liste')).antwort.chats.map(c => c.chat_id), [id], 'Lillien jetzt dabei');
});

test('PostgreSQL: Fehler aus SQL-Funktionen gehen verständlich ans Portal; Agenten und ungültige Codes abgewiesen', async t => {
	if (!pg) return t.skip(grund);
	let r = await laufPg('lilli', 'verlauf', { chat_id: CHAT });
	assert.equal(r.code, 400, JSON.stringify(r.antwort));
	assert.ok(r.antwort.fehler && r.antwort.fehler.length > 5);
	r = await laufPg('timo', 'anlegen', { art: 'gruppe', titel: 'Test', mitglieder: ['m_gibtsnicht'] });
	assert.equal(r.code, 400, JSON.stringify(r.antwort));
	assert.equal((await laufPg('agent', 'liste')).code, 403);
	assert.equal((await laufPg('kaputt', 'liste')).code, 401);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'chat-weiche' });
});

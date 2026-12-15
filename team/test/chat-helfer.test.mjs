// Tests für team/n8n/C_ChatHelfer.js (bis 02.12.2026 chat/lib/helfer.js: Sprachnachricht → Text, KI korrigieren), die Nachbildung
// chat/dev/helfer-mock.mjs und den Workflow in beiden Varianten (team/n8n/bauen-chat-helfer.mjs). Start: npm run test:team:chat
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_ChatHelfer } from '../n8n/C_ChatHelfer.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-chat-helfer.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);
import { helferAntwortMock, multipartLesen, MOCK_TRANSKRIPT } from '../../chat/dev/helfer-mock.mjs';

// Kurzformen (Namen wie vor dem Umzug nach team/n8n, 02.12.2026)
const helferAnfrage = (ich, felder, datei) => C_ChatHelfer.anfrage(ich, felder, datei);
const transkriptAntwort = (http, dauer) => C_ChatHelfer.transkriptAntwort(http, dauer);
const korrekturAntwort = (original, http) => C_ChatHelfer.korrekturAntwort(original, http);
const markierungenIn = t => C_ChatHelfer.markierungenIn(t);
const HELFER_TEXT_MAX = C_ChatHelfer.TEXT_MAX;

const kurt = { mitglied_id: 'm_kurt', rolle: 'team', status: 'aktiv', typ: 'mensch' };
const llm = text => ({ statusCode: 200, body: { choices: [{ message: { content: JSON.stringify({ text }) } }] } });

test('Zugang: alle Menschen im Team, keine Agenten, keine Gesperrten', () => {
	assert.equal(helferAnfrage(null, { aktion: 'korrigieren', text: 'x' }).code, 401);
	assert.equal(helferAnfrage({ ...kurt, status: 'gesperrt' }, { aktion: 'korrigieren', text: 'x' }).code, 401);
	assert.equal(helferAnfrage({ ...kurt, typ: 'agent', rolle: 'agent' }, { aktion: 'korrigieren', text: 'x' }).code, 403);
	assert.equal(helferAnfrage(kurt, { aktion: 'loeschen' }).code, 400);
	for (const rolle of ['team', 'dozent', 'vertrieb', 'admin']) assert.equal(helferAnfrage({ ...kurt, rolle }, { aktion: 'korrigieren', text: 'hallo' }).aktion, 'korrigieren', rolle);
});

test('Korrigieren: Text prüfen, Prompt schützt Inhalt und @-Markierungen', () => {
	assert.equal(helferAnfrage(kurt, { aktion: 'korrigieren', text: '   ' }).code, 400);
	assert.equal(helferAnfrage(kurt, { aktion: 'korrigieren', text: 'x'.repeat(HELFER_TEXT_MAX + 1) }).code, 400);
	const a = helferAnfrage(kurt, { aktion: 'korrigieren', text: 'hallo @kurt\r\nwie gehts' });
	assert.equal(a.original, 'hallo @kurt\nwie gehts'); assert.equal(a.user, a.original); assert.equal(a.modell, 'gpt-6.1-terra');
	assert.match(a.system, /ausschließlich Rechtschreibung/); assert.match(a.system, /@-Markierungen/); assert.match(a.system, /Nichts hinzufügen/);
});

test('Transkribieren: Aufnahme nötig, Größe, Typ, höchstens 5 Minuten', () => {
	assert.equal(helferAnfrage(kurt, { aktion: 'transkribieren' }, null).code, 400);
	assert.equal(helferAnfrage(kurt, { aktion: 'transkribieren' }, { mimeType: 'audio/webm', fileSize: 26 * 1024 * 1024 }).code, 413);
	assert.equal(helferAnfrage(kurt, { aktion: 'transkribieren' }, { mimeType: 'image/png', fileSize: 1000 }).code, 415);
	assert.equal(helferAnfrage(kurt, { aktion: 'transkribieren', dauer_sek: 301 }, { mimeType: 'audio/webm', fileSize: 1000 }).code, 413);
	const a = helferAnfrage(kurt, { aktion: 'transkribieren', dauer_sek: '12' }, { mimeType: 'audio/webm;codecs=opus', fileSize: 5000 });
	assert.equal(a.aktion, 'transkribieren'); assert.equal(a.dauer_sek, 12); assert.match(a.prompt, /Team-Chat/);
});

test('Transkript auswerten: Text, leer, Fehler von OpenAI', () => {
	const ok = transkriptAntwort({ statusCode: 200, body: { text: '  Hallo Team  ' } }, 60);
	assert.equal(ok.code, 200); assert.equal(ok.antwort.text, 'Hallo Team'); assert.equal(ok.antwort.kosten.usd, 0.003);
	assert.equal(transkriptAntwort({ statusCode: 200, body: { text: '  ' } }, 3).code, 422);
	const f = transkriptAntwort({ statusCode: 401, body: { error: { message: 'Incorrect API key' } } }, 3);
	assert.equal(f.code, 502); assert.match(f.antwort.fehler, /Incorrect API key/);
	assert.equal(transkriptAntwort({ statusCode: 200, body: JSON.stringify({ text: 'aus Text' }) }, 3).antwort.text, 'aus Text');
});

test('Korrektur auswerten: geändert, unverändert, Sicherheitsnetz', () => {
	assert.deepEqual(korrekturAntwort('ich glaube das ich morgen komme', llm('Ich glaube, dass ich morgen komme.')).antwort, { ok: true, text: 'Ich glaube, dass ich morgen komme.', geaendert: true });
	assert.equal(korrekturAntwort('Alles gut.', llm('Alles gut.')).antwort.geaendert, false);
	assert.equal(korrekturAntwort('Alles gut. ', llm('Alles gut.')).antwort.text, 'Alles gut. ', 'nur Leerzeichen: Original bleibt');
	// Codezaun um das JSON
	assert.equal(korrekturAntwort('hallo', { statusCode: 200, body: { choices: [{ message: { content: '```json\n{"text":"Hallo."}\n```' } }] } }).antwort.text, 'Hallo.');
	// Kein Ergebnis, kaputtes JSON, OpenAI-Fehler → Original mit Hinweis
	for (const http of [{ statusCode: 500, body: {} }, { statusCode: 200, body: { choices: [{ message: { content: 'kein json' } }] } }, null]) {
		const r = korrekturAntwort('mein text', http).antwort;
		assert.equal(r.text, 'mein text'); assert.equal(r.geaendert, false); assert.ok(r.hinweis);
	}
	// Zu viel verändert (Länge) → Original
	assert.match(korrekturAntwort('Treffen morgen um zehn im Büro mit allen', llm('Treffen.')).antwort.hinweis, /zu viel verändert/);
	// @-Markierung verloren oder erfunden → Original
	assert.match(korrekturAntwort('hallo @kurt kommst du', llm('Hallo Kurt, kommst du?')).antwort.hinweis, /@-Markierungen/);
	assert.match(korrekturAntwort('hallo kommst du', llm('Hallo @kurt, kommst du?')).antwort.hinweis, /@-Markierungen/);
	assert.equal(korrekturAntwort('hallo @Anna_Müller kommst du', llm('Hallo @Anna_Müller, kommst du?')).antwort.geaendert, true);
	assert.deepEqual(markierungenIn('@kurt. mail@kurt.de und (@Lillien)'), ['@kurt', '@lillien']);
});

test('Nachbildung: multipart lesen, transkribieren und korrigieren ohne OpenAI', () => {
	const M = [{ ...kurt, token: 'b'.repeat(32) }];
	const g = 'xyz';
	const roh = Buffer.from(`--${g}\r\nContent-Disposition: form-data; name="token"\r\n\r\n${'b'.repeat(32)}\r\n--${g}\r\nContent-Disposition: form-data; name="aktion"\r\n\r\nkorrigieren\r\n--${g}\r\nContent-Disposition: form-data; name="text"\r\n\r\nich glaube das ich komme\r\n--${g}--\r\n`, 'utf8');
	const teile = multipartLesen(roh, 'multipart/form-data; boundary=' + g);
	assert.equal(teile.felder.aktion, 'korrigieren'); assert.equal(teile.datei, null);
	const [c, a] = helferAntwortMock(teile, M);
	assert.equal(c, 200); assert.equal(a.text, 'Ich glaube dass ich komme.'); assert.equal(a.geaendert, true);
	const [c2, a2] = helferAntwortMock({ felder: { token: 'b'.repeat(32), aktion: 'transkribieren', dauer_sek: 4 }, datei: { mimeType: 'audio/webm', fileSize: 4000 } }, M);
	assert.equal(c2, 200); assert.equal(a2.text, MOCK_TRANSKRIPT);
	assert.equal(helferAntwortMock({ felder: { token: 'b'.repeat(32), aktion: 'korrigieren', text: 'x' } }, M, { eingerichtet: false })[0], 404);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_ChatHelfer.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp });
	vm.runInContext(lib + '\nthis.H = C_ChatHelfer;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(kiste.H.anfrage(kurt, { aktion: 'korrigieren', text: 'hi' }).aktion, 'korrigieren');
	assert.equal(kiste.H.korrekturAntwort('hi', llm('Hi.')).antwort.text, 'Hi.');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-chat');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_ChatHelfer eingebettet');
		assert.match(gen, new RegExp("path: '" + v.webhook + "'")); assert.match(gen, /newCredential\('OpenAI account'\)/);
		assert.doesNotMatch(gen, /sk-[A-Za-z0-9]{10,}|service_role|eyJ[\w-]{20,}/, 'kein Schlüssel in der Datei');
	}
	assert.ok(!/require\(|crypto/.test(lib));
});

// ===== Workflow im Simulator: „Mitglied prüfen“ über C_DataBase, Korrektur mit gespielter OpenAI-Antwort =====
const TOK = { kurt: 'b'.repeat(32), agent: 'c'.repeat(32) };
const MITGLIED = { [TOK.kurt]: { mitglied_id: 'm_kurt', rolle: 'team', status: 'aktiv', typ: 'mensch' }, [TOK.agent]: { mitglied_id: 'agent-claude', rolle: 'agent', status: 'aktiv', typ: 'agent' } };
const TMP = mkdtempSync(join(tmpdir(), 'helfer-test-'));
writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
// Inhalt der OpenAI-Antwort (der Simulator macht daraus { statusCode: 200, body }, wie der HTTP-Knoten mit fullResponse)
const korrekturOpenAI = () => [{ choices: [{ message: { content: JSON.stringify({ text: 'Ich glaube, dass ich komme.' }) } }] }];

test('Workflow Supabase: Mitglied prüfen wie vorher, korrigieren, Agent abgewiesen, gesperrte Datenbank verständlich', async () => {
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const lauf = (wer, extra = {}) => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', aktion: 'korrigieren', text: 'ich glaube das ich komme' },
		antworten: { 'Mitglied prüfen': r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; }, 'Korrigieren (OpenAI)': korrekturOpenAI, ...extra } });
	let r = await lauf('kurt');
	assert.equal(r.anfragen[0].url, 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_mitglieder?select=mitglied_id,rolle,status,typ&token=eq.' + TOK.kurt);
	assert.deepEqual([r.code, r.antwort.text, r.antwort.geaendert], [200, 'Ich glaube, dass ich komme.', true]);
	assert.equal((await lauf('agent')).code, 403);
	assert.equal((await lauf('kaputt')).code, 401);
	r = await lauf('kurt', { 'Mitglied prüfen': () => [{ statusCode: 402, message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.' }] });
	assert.equal(r.code, 503); assert.equal(r.antwort.grund, 'datenbank_gesperrt');
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(new URL('../n8n/' + VARIANTEN.supabase.gen, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
	r = await ausfuehren(echt, { body: { token: TOK.kurt, aktion: 'korrigieren', text: 'x' }, antworten: { 'Mitglied prüfen': () => [MITGLIED[TOK.kurt]] } });
	assert.equal(r.code, 500); assert.match(r.antwort.fehler, /^VORLÄUFIG gesperrt/);
});

test('Workflow PostgreSQL: Mitglied aus der Datenbank (PGlite), korrigieren', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.query("insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ('m_kurt', 'Kurt', 'team', 'aktiv', 'mensch', $1) on conflict (mitglied_id) do update set token = excluded.token", [TOK.kurt]);
	const wf = workflowLaden(new URL('../n8n/' + VARIANTEN.postgre.gen, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
	const lauf = wer => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', aktion: 'korrigieren', text: 'ich glaube das ich komme' },
		antworten: { 'Korrigieren (OpenAI)': korrekturOpenAI }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const r = await lauf('kurt');
	assert.match(r.anfragen[0].sql, /FROM "team_mitglieder" WHERE "token" = \$1/);
	assert.deepEqual([r.code, r.antwort.text], [200, 'Ich glaube, dass ich komme.']);
	assert.equal((await lauf('kaputt')).code, 401);
});

test('Portal: Adresse und Meldung passen zum Workflow', () => {
	const html = readFileSync(new URL('../../docs/team/index.html', import.meta.url), 'utf8');
	// Adressen stehen zentral in docs/team/konfig.js; index.html liest sie dort
	assert.match(html, /const HELFER_API = WH\.chatHelfer\.url;/);
	const mit = db => vm.runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8').replace(/^\tconst DATENBANK = '[a-z]+';/m, "\tconst DATENBANK = '" + db + "';") + '\n;teamPortalKonfig()');
	assert.equal(mit('supabase').n8n.webhooks.chatHelfer.url, 'https://n8n.hm-storage.de/webhook/team-chat-helfer');
	assert.equal(mit('postgre').n8n.webhooks.chatHelfer.url, 'https://n8n.hm-storage.de/webhook/team-chat-helfer-pg');
	assert.match(html, /id="ch_kik"/); assert.match(html, /id="ch_mic"/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'chat-helfer-weiche' });
});

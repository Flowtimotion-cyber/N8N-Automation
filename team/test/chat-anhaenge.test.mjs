// Tests für team/n8n/C_ChatAnhaenge.js (Dateien im Team-Chat, bis 02.12.2026 chat/lib/anhaenge.js) und den Workflow
// „TEAM: Anhänge (Portal)“ in beiden Varianten (team/n8n/bauen-chat-anhaenge.mjs), im Simulator (n8n-simulator.mjs):
//   - Supabase: Testbau ohne die Sperre „VORLÄUFIG“; geprüft werden die Anfragen an PostgREST und Storage und die Antworten.
//   - PostgreSQL + S3: die Aufträge laufen gegen ein echtes PostgreSQL (PGlite, ganzes Team-Schema), signiert wird mit C_MedienSpeicher_S3.
//   - Täglicher Aufräumlauf (03:40) in beiden Varianten.
// Start: npm run test:team:chat
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { C_ChatAnhaenge as A } from '../n8n/C_ChatAnhaenge.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-chat-anhaenge.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const N8N = join(REPO, 'team', 'n8n');
const SUPA = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
const STORAGE = 'https://llhwmzhvhluamxwemaqx.supabase.co/storage/v1/';
const ICH = { mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' };
const CHAT = 'chat_0123456789abcdef';
const AN = 'an_' + 'a'.repeat(32), AN2 = 'an_' + 'b'.repeat(32);

// ===== Logik =====

test('Typ kommt aus der Endung; HTML, SVG, Programme und Videos gehen nicht', () => {
	assert.equal(A.typ('Foto.JPG'), 'image/jpeg');
	assert.equal(A.typ('IMG_0001.heic'), 'image/heic');
	assert.equal(A.typ('liste.csv'), 'text/csv');
	assert.equal(A.typ('Notizen.MD'), 'text/plain', 'Markdown als Text');
	assert.equal(A.typ('Angebot.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
	for (const n of ['seite.html', 'bild.svg', 'setup.exe', 'skript.js', 'film.mp4', 'ohne-endung', 'x.pdf.exe']) assert.equal(A.typ(n), null, n);
});

test('Gleiche Typenliste in SQL, Bucket und Portal', () => {
	const sql = readFileSync(join(REPO, 'supabase', 'team_chat_anhaenge.sql'), 'utf8');
	const portal = readFileSync(join(REPO, 'docs', 'team', 'index.html'), 'utf8');
	for (const t of [...new Set(Object.values(A.TYPEN))]) assert.ok(sql.split("'" + t + "'").length >= 3, 'SQL (Bucket und Prüfung) kennt ' + t);
	for (const e of Object.keys(A.TYPEN)) assert.match(portal, new RegExp('\\b' + e + ": '" + A.TYPEN[e].replace(/[.+]/g, '\\$&') + "'"), 'Portal kennt .' + e);
	assert.ok(portal.includes(A.NICHT_EINGERICHTET), 'gleicher Hinweistext im Portal');
});

test('Zugang: ohne Token, gesperrt und Agenten werden abgewiesen', () => {
	assert.equal(A.anfrage(null, 'links', { chat_id: CHAT }).code, 401);
	assert.equal(A.anfrage({ ...ICH, status: 'gesperrt' }, 'links', { chat_id: CHAT }).code, 401);
	assert.equal(A.anfrage({ mitglied_id: 'agent-claude', typ: 'agent', status: 'aktiv' }, 'links', { chat_id: CHAT }).code, 403);
	assert.equal(A.anfrage(ICH, 'loeschen_alles', { chat_id: CHAT }).code, 400);
	assert.equal(A.anfrage(ICH, 'links', { chat_id: 'chat_x;drop' }).code, 400);
});

test('vorbereiten und senden: Name, Typ, Größe, Listen; Absender kommt aus dem Token', () => {
	const a = A.anfrage(ICH, 'vorbereiten', { chat_id: CHAT, name: 'C:\\fake\\Plan.pdf', groesse: 1200, breite: 0, p_mitglied: 'm_kurt' });
	assert.equal(a.fn, 'team_anhang_vorbereiten');
	assert.deepEqual(a.body, { p_mitglied: 'm_timo', p_chat: CHAT, p_name: 'C:_fake_Plan.pdf', p_mime: 'application/pdf', p_groesse: 1200, p_breite: null, p_hoehe: null });
	assert.equal(A.anfrage(ICH, 'vorbereiten', { chat_id: CHAT, name: 'x.mp4', groesse: 10 }).code, 400);
	assert.match(A.anfrage(ICH, 'vorbereiten', { chat_id: CHAT, name: 'x.pdf', groesse: 25 * 1024 * 1024 + 1 }).antwort.fehler, /zu groß/);
	assert.match(A.anfrage(ICH, 'vorbereiten', { chat_id: CHAT, name: 'x.pdf', groesse: 0 }).antwort.fehler, /leer/);
	const s = A.anfrage(ICH, 'senden', { chat_id: CHAT, text: '', anhaenge: [AN, AN, 'quatsch', AN2], erwaehnt: ['m_kurt'], whatsapp: ['m_kurt', 'm_lillien'], antwort_auf: 7 });
	assert.deepEqual(s.body, { p_mitglied: 'm_timo', p_chat: CHAT, p_text: '', p_anhaenge: [AN, AN2], p_erwaehnt: ['m_kurt'], p_whatsapp: ['m_kurt'], p_antwort_auf: 7 });
	const elf = Array.from({ length: 11 }, (_, i) => 'an_' + String(i).padStart(32, '0'));
	assert.match(A.anfrage(ICH, 'senden', { chat_id: CHAT, anhaenge: elf }).antwort.fehler, /Höchstens 10/);
	assert.deepEqual(A.anfrage(ICH, 'links', { chat_id: CHAT, anhaenge: [] }).antwort, { ok: true, links: [], gueltig_sek: 3600 });
	assert.equal(A.anfrage(ICH, 'wiederherstellen', { chat_id: CHAT, anhang_id: AN }).body.p_zurueck, true);
});

test('nachDb: Fehler (nicht eingerichtet, aus SQL, sonst), Upload- und Link-Aufträge', () => {
	const ms = { uploadAdresseHolen: (b, p) => ({ b, p }), leseAdresseHolen: (b, p, s, n) => ({ b, p, s, n }) };
	const a = A.anfrage(ICH, 'entfernen', { chat_id: CHAT, anhang_id: AN });
	assert.deepEqual(A.nachDb(a, { ok: false, fehler: 'Could not find the function', status: 404, code: 'PGRST202' }, ms).antwort, { ok: false, fehler: A.NICHT_EINGERICHTET });
	assert.deepEqual(A.nachDb(a, { ok: false, fehler: 'function team_anhang_entfernen(…) does not exist', status: 0, code: '42883' }, ms).antwort, { ok: false, fehler: A.NICHT_EINGERICHTET }, 'auch PostgreSQL');
	assert.deepEqual(A.nachDb(a, { ok: false, fehler: 'Nur wer die Datei geschickt hat, kann sie entfernen.', status: 400, code: 'P0001' }, ms), { aktion: 'antwort', code: 400, antwort: { ok: false, fehler: 'Nur wer die Datei geschickt hat, kann sie entfernen.' } });
	assert.equal(A.nachDb(a, { ok: false, fehler: 'kaputt', status: 500, code: null }, ms).code, 502);
	assert.deepEqual(A.nachDb(a, { ok: true, wert: { nachricht: { nachricht_id: 3 } } }, ms).antwort, { ok: true, nachricht: { nachricht_id: 3 } });
	const v = A.nachDb(A.anfrage(ICH, 'vorbereiten', { chat_id: CHAT, name: 'a.pdf', groesse: 1 }), { ok: true, wert: { anhang_id: AN, pfad: 'chat/x/a.pdf', mime: 'application/pdf' } }, ms);
	assert.deepEqual(v, { aktion: 'upload', db: { anhang_id: AN, mime: 'application/pdf' }, speicher: { b: 'team-anhaenge', p: 'chat/x/a.pdf' } });
	assert.equal(JSON.stringify(A.uploadAntwort(v, { ok: true, url: 'https://s/x' }, { uploadKopf: () => ({}) })).includes('chat/x/a.pdf'), false, 'Pfad geht nicht ans Portal');
	const l = A.nachDb(A.anfrage(ICH, 'links', { chat_id: CHAT, anhaenge: [AN] }), { ok: true, wert: { anhaenge: [{ anhang_id: AN, pfad: 'p/a.pdf', name: 'Plan März.pdf', mime: 'application/pdf' }, { anhang_id: 'x', pfad: 'y' }] } }, ms);
	assert.deepEqual(l.liste, [{ anhang_id: AN, name: 'Plan März.pdf', mime: 'application/pdf', pfad: 'p/a.pdf' }]);
	assert.deepEqual(A.linkAuftraege(l.liste, ms, true)[0].speicher, { b: 'team-anhaenge', p: 'p/a.pdf', s: 3600, n: 'Plan März.pdf' });
	assert.deepEqual(A.linksAntwort(l.liste, [{ ok: true, url: 'U' }], [{ ok: false }]).antwort.links, [{ anhang_id: AN, name: 'Plan März.pdf', mime: 'application/pdf', url: 'U', download: 'U' }], 'ohne Download-Adresse: Lese-Adresse');
	assert.deepEqual(A.linksAntwort(l.liste, [{ ok: false }], [{ ok: true, url: 'D' }]).antwort.links, [], 'ohne Lese-Adresse fehlt die Datei');
});

test('Aufräumen: Aufträge nur für gültige Einträge; nicht gefunden zählt als erledigt', () => {
	const ms = { loeschen: (b, p) => { if (p.includes('..')) throw new Error('ungültig'); return { p }; } };
	const L = A.aufraeumenAuftraege([{ anhang_id: AN, pfad: 'chat/c/a.pdf' }, { anhang_id: AN2, pfad: '../x' }, { anhang_id: 'x', pfad: 'y' }, null], ms);
	assert.deepEqual(L, [{ anhang_id: AN, speicher: { p: 'chat/c/a.pdf' } }]);
	assert.deepEqual(A.aufraeumenErledigt([{ anhang_id: AN }, { anhang_id: AN2 }, { anhang_id: 'an_c' }], [{ ok: true }, { ok: false, status: 404 }, { ok: false, status: 500, fehler: 'Server' }]),
		{ ids: [AN, AN2], offen: [{ anhang_id: 'an_c', fehler: 'Server' }] });
});

test('Eingebetteter Code läuft ohne URL und require; n8n-Dateien aktuell', () => {
	const lib = readFileSync(join(N8N, 'C_ChatAnhaenge.js'), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp });
	vm.runInContext(lib + '\nthis.A = C_ChatAnhaenge;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(kiste.A.anfrage(ICH, 'links', { chat_id: CHAT, anhaenge: [AN] }).fn, 'team_anhang_links');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(join(N8N, v.gen), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-chat-anhaenge');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_ChatAnhaenge eingebettet');
		// „service_role“ steht als Wort in einem Kommentar; geprüft wird auf einen echten Schlüssel (JWT)
		assert.doesNotMatch(gen, /eyJ[\w-]{20,}\.[\w-]{10,}/, 'kein Schlüssel (JWT) in der Datei');
	}
});

// ===== Workflow: Supabase (Testbau ohne Sperre) =====
const TOK = { timo: 'a'.repeat(32), kurt: 'b'.repeat(32), agent: 'c'.repeat(32) };
const MITGLIED = {
	[TOK.timo]: { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.kurt]: { mitglied_id: 'm_kurt', name: 'Kurt', rolle: 'dozent', status: 'aktiv', typ: 'mensch' },
	[TOK.agent]: { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'agent', status: 'aktiv', typ: 'agent' }
};
const TMP = mkdtempSync(join(tmpdir(), 'anhaenge-test-'));
writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
const WF_SB = workflowLaden(join(TMP, 'sb.gen.js'));
const mitgliedAntwort = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
const PFAD1 = 'chat/' + CHAT + '/' + AN + '/Plan.pdf', PFAD2 = 'chat/' + CHAT + '/' + AN2 + '/Foto 1.png';

test('Workflow Supabase: vorbereiten → Upload-Adresse; links → je Datei ansehen und herunterladen', async () => {
	let r = await ausfuehren(WF_SB, { body: { token: TOK.timo, aktion: 'vorbereiten', daten: { chat_id: CHAT, name: 'Plan.pdf', groesse: 100 } }, antworten: {
		'Mitglied prüfen': mitgliedAntwort, 'Datenbank': () => [{ anhang_id: AN, pfad: PFAD1, mime: 'application/pdf' }],
		'Upload-Adresse signieren': () => [{ url: '/object/upload/sign/team-anhaenge/' + PFAD1 + '?token=t' }] } });
	assert.deepEqual(r.anfragen.slice(1).map(a => [a.knoten, a.methode, a.url]), [
		['Datenbank', 'POST', SUPA + 'rpc/team_anhang_vorbereiten'],
		['Upload-Adresse signieren', 'POST', STORAGE + 'object/upload/sign/team-anhaenge/' + PFAD1]
	]);
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, anhang_id: AN, mime: 'application/pdf', url: STORAGE + 'object/upload/sign/team-anhaenge/' + PFAD1 + '?token=t', kopf: { 'x-upsert': 'false' }, gueltig_sek: 7200 }]);

	r = await ausfuehren(WF_SB, { body: { token: TOK.timo, aktion: 'links', daten: { chat_id: CHAT, anhaenge: [AN, AN2] } }, antworten: {
		'Mitglied prüfen': mitgliedAntwort,
		'Datenbank': () => [{ anhaenge: [{ anhang_id: AN, pfad: PFAD1, name: 'Plan März.pdf', mime: 'application/pdf' }, { anhang_id: AN2, pfad: PFAD2, name: 'Foto 1.png', mime: 'image/png' }] }],
		'Links signieren': q => /Foto/.test(q.url) ? [{ statusCode: 400, message: 'Object not found' }] : [{ signedURL: '/object/sign/team-anhaenge/a?token=t1' }],
		'Download-Links signieren': () => [{ signedURL: '/object/sign/team-anhaenge/a?token=t2' }] } });
	assert.deepEqual(JSON.parse(r.anfragen[1].body), { p_mitglied: 'm_timo', p_chat: CHAT, p_ids: [AN, AN2] }, 'IDs als JSON-Liste (PostgREST)');
	assert.deepEqual(r.anfragen.filter(a => a.knoten === 'Links signieren').map(a => [a.methode, a.url, a.body]), [
		['POST', STORAGE + 'object/sign/team-anhaenge/' + PFAD1, '{"expiresIn":3600}'],
		['POST', STORAGE + 'object/sign/team-anhaenge/chat/' + CHAT + '/' + AN2 + '/Foto%201.png', '{"expiresIn":3600}']
	], 'je Datei eine Lese-Adresse');
	assert.deepEqual(r.antwort, { ok: true, links: [{ anhang_id: AN, name: 'Plan März.pdf', mime: 'application/pdf', url: STORAGE + 'object/sign/team-anhaenge/a?token=t1',
		download: STORAGE + 'object/sign/team-anhaenge/a?token=t2&download=Plan%20M%C3%A4rz.pdf' }], gueltig_sek: 3600 }, 'nicht gefundene Datei fehlt, Download wie bisher mit download=');
	assert.equal((await ausfuehren(WF_SB, { body: { token: TOK.agent, aktion: 'links', daten: { chat_id: CHAT } }, antworten: { 'Mitglied prüfen': mitgliedAntwort } })).code, 403);
});

// Datenbank-Wahl für die Weiche des Aufräumlaufs (C_DataBaseKnoten.weiche)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });
const ohneWahl = L => L.filter(a => a.knoten !== 'Datenbank-Wahl lesen');

test('Workflow Supabase: täglicher Aufräumlauf löscht je Datei und vermerkt das Gelöschte', async () => {
	const r = await ausfuehren(WF_SB, { start: 'Täglich 03:40', antworten: { ...WAHL('supabase'),
		'Aufräumen: fällige holen': () => [{ anhaenge: [{ anhang_id: AN, pfad: PFAD1 }, { anhang_id: AN2, pfad: PFAD2 }] }],
		'Dateien löschen': q => /Foto/.test(q.url) ? [{ statusCode: 404, message: 'not found' }] : [{ message: 'Successfully deleted' }],
		'Als gelöscht vermerken': () => [{ geloescht: 2 }] } });
	assert.deepEqual(ohneWahl(r.anfragen).map(a => [a.knoten, a.methode, a.url]), [
		['Aufräumen: fällige holen', 'POST', SUPA + 'rpc/team_anhang_aufraeumen_liste'],
		['Dateien löschen', 'DELETE', STORAGE + 'object/team-anhaenge/' + PFAD1],
		['Dateien löschen', 'DELETE', STORAGE + 'object/team-anhaenge/chat/' + CHAT + '/' + AN2 + '/Foto%201.png'],
		['Als gelöscht vermerken', 'POST', SUPA + 'rpc/team_anhang_aufraeumen_fertig']
	]);
	assert.deepEqual(JSON.parse(ohneWahl(r.anfragen)[3].body), { p_ids: [AN, AN2] }, 'nicht gefunden zählt als erledigt');
	assert.deepEqual(r.ausgaben['Aufräumen fertig'][0].json, { geloescht: 2, vermerkt: 2 });
	const leer = await ausfuehren(WF_SB, { start: 'Täglich 03:40', antworten: { ...WAHL('supabase'), 'Aufräumen: fällige holen': () => [{ anhaenge: [] }] } });
	assert.equal(ohneWahl(leer.anfragen).length, 1, 'nichts fällig: nichts gelöscht');
});

test('Weiche im Aufräumlauf: nur die gewählte Variante räumt auf, fehlende Wahl bricht ab', async () => {
	for (const [wf, eigene, andere] of [[WF_SB, 'supabase', 'postgre'], [workflowLaden(join(N8N, VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const still = await ausfuehrenOhneWahl(wf, { start: 'Täglich 03:40', antworten: WAHL(andere) });
		assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ' bei Wahl ' + andere);
		await assert.rejects(ausfuehrenOhneWahl(wf, { start: 'Täglich 03:40', antworten: { 'Datenbank-Wahl lesen': () => [] } }), /Datenbank-Wahl fehlt/);
	}
});

test('Workflow Supabase (echte Datei): solange ungetestet, „VORLÄUFIG gesperrt“', async () => {
	const r = await ausfuehren(workflowLaden(join(N8N, VARIANTEN.supabase.gen)), { body: { token: TOK.timo, aktion: 'links', daten: { chat_id: CHAT, anhaenge: [AN] } }, antworten: { 'Mitglied prüfen': mitgliedAntwort } });
	assert.equal(r.code, 500);
	assert.match(r.antwort.fehler, /^VORLÄUFIG gesperrt/);
});

// ===== Workflow: PostgreSQL + S3 (PGlite mit dem ganzen Team-Schema) =====
const S3 = vm.runInNewContext(['C_MedienSpeicher.js', 'C_MedienSpeicher_S3.js'].map(d => readFileSync(join(N8N, d), 'utf8')).join('\n') + '\nC_MedienSpeicher_S3', { encodeURIComponent });
const WF_PG = workflowLaden(join(N8N, VARIANTEN.postgre.gen));
let pg = null, grund = '';
before(async () => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { grund = e.message; return; }
	pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	for (const [t, m] of Object.entries(MITGLIED)) {
		await pg.query('insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ($1, $2, $3, $4, $5, $6) ' +
			'on conflict (mitglied_id) do update set name = excluded.name, rolle = excluded.rolle, status = excluded.status, typ = excluded.typ, token = excluded.token',
			[m.mitglied_id, m.name, m.rolle, m.status, m.typ, t]);
	}
});
const s3 = { klasse: S3, zugang: { intern: 'http://127.0.0.1:8333', region: 'us-east-1', zugang: 'testzugang', geheim: 'testgeheim' }, jetzt: new Date('2026-12-02T10:00:00Z') };
const laufPg = (wer, aktion, daten, antworten = {}) => ausfuehren(WF_PG, { body: { token: TOK[wer] || 'kaputt', aktion, daten }, antworten, s3,
	datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

test('Workflow PostgreSQL+S3: Chat, Datei vorbereiten, senden, Links (ansehen + herunterladen), entfernen, aufräumen', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	const chat = await ausfuehren(workflowLaden(join(N8N, 'chat.postgre.workflow.gen.js')), { body: { token: TOK.timo, aktion: 'anlegen', daten: { art: 'gruppe', titel: 'Dateien', mitglieder: ['m_kurt'] } },
		datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const cid = chat.antwort.chat.chat_id;
	assert.ok(storageOhneObjects, 'storage.objects darf es nicht geben (sonst scheitert senden)');

	let r = await laufPg('timo', 'vorbereiten', { chat_id: cid, name: 'Plan März.pdf', groesse: 1234 });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const id = r.antwort.anhang_id;
	assert.match(r.antwort.url, new RegExp('^https://speicher\\.hm-storage\\.de/privat/team-anhaenge/chat/' + cid + '/' + id + '/[^?]+\\?X-Amz-'));
	assert.deepEqual(r.antwort.kopf, {}, 'S3: keine Supabase-Kopfzeile');
	assert.equal(r.anfragen.at(-1).signieren.methode, 'PUT');

	r = await laufPg('timo', 'senden', { chat_id: cid, text: 'Hier der Plan', anhaenge: [id], erwaehnt: ['m_kurt'] });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.equal(r.antwort.nachricht.anhaenge[0].anhang_id, id);

	r = await laufPg('kurt', 'links', { chat_id: cid, anhaenge: [id] });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const [l] = r.antwort.links;
	assert.equal(l.name, 'Plan März.pdf');
	assert.match(l.url, /^https:\/\/speicher\.hm-storage\.de\/privat\/team-anhaenge\/.*X-Amz-Expires=3600&/);
	assert.match(l.url, /&response-content-disposition=inline%3B%20filename%3D%22Plan%20M_rz\.pdf%22%3B%20filename%2A%3DUTF-8%27%27Plan%2520M%25C3%25A4rz\.pdf&X-Amz-Signature=/, 'Ansehen: Originalname für „Speichern“ im Viewer');
	assert.match(l.download, /&response-content-disposition=attachment%3B%20filename%3D%22Plan%20M_rz\.pdf%22%3B%20filename%2A%3DUTF-8%27%27Plan%2520M%25C3%25A4rz\.pdf&X-Amz-Signature=/, 'Herunterladen: Dateiname mitsigniert');

	assert.equal((await laufPg('kurt', 'entfernen', { chat_id: cid, anhang_id: id })).code, 400, 'nur wer die Datei geschickt hat');
	r = await laufPg('timo', 'entfernen', { chat_id: cid, anhang_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));

	// Aufräumen: entfernt seit über 30 Tagen
	await pg.query("update team_anhaenge set entfernt_am = now() - interval '31 days' where anhang_id = $1", [id]);
	r = await ausfuehren(WF_PG, { start: 'Täglich 03:40', s3, antworten: { ...WAHL('postgre'), 'Dateien löschen: abrufen': () => [{ statusCode: 204 }] }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const del = r.anfragen.find(a => a.knoten === 'Dateien löschen: abrufen');
	assert.equal(del.methode, 'DELETE');
	assert.match(del.url, new RegExp('^http://127\\.0\\.0\\.1:8333/privat/team-anhaenge/chat/' + cid + '/' + id + '/'));
	assert.deepEqual(r.ausgaben['Aufräumen fertig'][0].json, { geloescht: 1, vermerkt: 1 });
	assert.equal((await pg.query('select status from team_anhaenge where anhang_id = $1', [id])).rows[0].status, 'geloescht');
});
let storageOhneObjects = true;
before(async () => { if (pg) storageOhneObjects = (await pg.query("select to_regclass('storage.objects') as t")).rows[0].t === null; });

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'anhang-weiche', zusatz: ' (API)' });
});

// Tests für team/n8n/C_Verteiler.js und die Verteiler-Workflows (team/n8n/bauen-verteiler.mjs), Gruppe D (11.12.2026):
// feste Adresse (wa-eingang, vertrieb-reaktivierung-antwort) → <pfad>-sb bzw. <pfad>-pg je nach Datenbank-Wahl, Antwort unverändert zurück.
// Start: npm run test:team:verteiler
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { C_DatenbankWahl } from '../n8n/C_DatenbankWahl.js';
import { VERTEILER, BASIS, sdkBauen } from '../n8n/bauen-verteiler.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';
import { WAHL } from './weiche-hilfen.mjs';

globalThis.C_DatenbankWahl = C_DatenbankWahl;	// wie im Code-Knoten: C_Verteiler steht hinter C_DatenbankWahl
const { C_Verteiler } = await import('../n8n/C_Verteiler.js');
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const Z = w => [{ id: 1, schluessel: 'DATENBANK', wert: w }];

// ===== Logik =====
test('Ziel je Wahl, Abfrage und nur die genannten Kopfzeilen gehen weiter', () => {
	const e = { headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=ab', cookie: 'geheim', host: 'x' }, query: { 'hub.mode': 'subscribe', 'hub.challenge': '1 2&3' } };
	const pg = C_Verteiler.auftrag(Z('postgre'), 'https://n8n.example/webhook/', 'wa-eingang', e, ['content-type', 'x-hub-signature-256']);
	assert.deepEqual(pg, { weiter: true, gewaehlt: 'postgre', url: 'https://n8n.example/webhook/wa-eingang-pg?hub.mode=subscribe&hub.challenge=1%202%263', kopf: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=ab' } });
	const sb = C_Verteiler.auftrag(Z('supabase'), 'https://n8n.example/webhook', 'wa-eingang', { headers: {} }, ['x-hub-signature-256']);
	assert.deepEqual([sb.url, sb.kopf], ['https://n8n.example/webhook/wa-eingang-sb', {}]);
	for (const zeilen of [[], Z('xyz'), Z('')]) {
		const f = C_Verteiler.auftrag(zeilen, BASIS, 'wa-eingang', e, []);
		assert.equal(f.weiter, false);
		assert.equal(f.code, 503);
		assert.deepEqual(JSON.parse(f.text), { ok: false, fehler: C_Verteiler.TEXT_WAHL_FEHLT });
		assert.match(f.intern, /Datenbank-Wahl fehlt oder ist ungültig.*\(Verteiler wa-eingang\)/);
	}
});

test('Antwort der Variante: Status, Typ und Text unverändert; nicht erreichbar → 502, 5xx → Fehler', () => {
	assert.deepEqual(C_Verteiler.antwort({ statusCode: 200, data: 12345, headers: { 'content-type': 'text/html; charset=utf-8' } }), { code: 200, typ: 'text/html; charset=utf-8', text: '12345', fehler: '' });
	assert.deepEqual(C_Verteiler.antwort({ statusCode: 401, data: 'invalid signature', headers: {} }), { code: 401, typ: 'text/plain; charset=utf-8', text: 'invalid signature', fehler: '' });
	assert.equal(C_Verteiler.antwort({ statusCode: 409, data: { ok: false } }).text, '{"ok":false}');
	assert.equal(C_Verteiler.antwort({ statusCode: 200, body: 'alt' }).text, 'alt', 'ohne data: body');
	const f = C_Verteiler.antwort({ error: { message: 'ECONNREFUSED' } });
	assert.deepEqual([f.code, f.text], [502, 'bad gateway']);
	assert.match(f.fehler, /nicht erreichbar \(ECONNREFUSED\)/);
	assert.match(C_Verteiler.antwort({ statusCode: 500, data: '' }).fehler, /HTTP 500/);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	for (const [schluessel, v] of Object.entries(VERTEILER)) {
		const gen = readFileSync(pfad('../n8n/' + v.gen), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(schluessel), v.gen + ' neu bauen: npm run team:bauen-verteiler');
		assert.doesNotMatch(gen, /\bnew URL\(|require\(/);
		assert.equal((gen.match(new RegExp("path: '" + v.pfad + "'", 'g')) || []).length, v.ausloeser.length, 'nur die feste Adresse');
	}
	const kiste = vm.createContext({ JSON, String, Number, Object, encodeURIComponent });
	vm.runInContext(readFileSync(pfad('../n8n/C_DatenbankWahl.js'), 'utf8').replace(/^export /gm, '') + '\n' + readFileSync(pfad('../n8n/C_Verteiler.js'), 'utf8').replace(/^export /gm, '') + '\nthis.V = C_Verteiler;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(vm.runInContext("V.auftrag([{ schluessel: 'DATENBANK', wert: 'postgre' }], 'https://x/webhook/', 'p', {}, []).url", kiste), 'https://x/webhook/p-pg');
});

// ===== Workflows im Simulator =====
const WA = workflowLaden(pfad('../n8n/' + VERTEILER['wa-eingang'].gen));
const RK = workflowLaden(pfad('../n8n/' + VERTEILER['vertrieb-reaktivierung-antwort'].gen));
const ROH = '{"object":"whatsapp_business_account","entry":[{"id":"1","changes":[]}]}';
const BIN = { data: { mimeType: 'application/json', data: Buffer.from(ROH).toString('base64') } };
const KOPF = { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + 'a'.repeat(64), 'user-agent': 'facebookexternalua' };
const post = (wf, wahl, antwort, start = 'WA Eingang (POST)', headers = KOPF) => ausfuehren(wf, { start, headers, binaer: BIN, body: JSON.parse(ROH), antworten: { ...(wahl === null ? { 'Datenbank-Wahl lesen': () => [] } : WAHL(wahl)), 'Weiterleiten (POST)': antwort } });

test('WhatsApp POST: Body byte-genau und Signatur an die gewählte Variante, Antwort unverändert zurück', async () => {
	for (const [wahl, endung] of [['postgre', '-pg'], ['supabase', '-sb']]) {
		const r = await post(WA, wahl, () => [{ statusCode: 200, $roh: 'EVENT_RECEIVED', $kopf: { 'content-type': 'text/html; charset=utf-8' } }]);
		const w = r.anfragen.find(a => a.knoten === 'Weiterleiten (POST)');
		assert.deepEqual([w.methode, w.url], ['POST', BASIS + 'wa-eingang' + endung]);
		assert.deepEqual(w.kopf, { 'content-type': 'application/json', 'x-hub-signature-256': KOPF['x-hub-signature-256'] }, 'nur Typ und Signatur');
		assert.equal(Buffer.from(w.binaer.data, 'base64').toString('utf8'), ROH, 'Body byte-genau');
		assert.deepEqual([r.code, r.antwort, r.kopf], [200, 'EVENT_RECEIVED', { 'Content-Type': 'text/html; charset=utf-8' }]);
		assert.equal(r.anfragen.filter(a => a.knoten === 'Weiterleiten (GET)').length, 0);
	}
	// Ablehnung der Variante (401 Signatur, 409 Weiche) geht unverändert zurück, ohne Fehler im Verteiler
	const r = await post(WA, 'postgre', () => [{ statusCode: 401, $roh: 'invalid signature' }]);
	assert.deepEqual([r.code, r.antwort], [401, 'invalid signature']);
});

test('WhatsApp GET (Verifizierung): Abfrage an die gewählte Variante, Challenge zurück', async () => {
	const query = { 'hub.mode': 'subscribe', 'hub.verify_token': 'tok', 'hub.challenge': '98765' };
	const r = await ausfuehren(WA, { start: 'WA Verifizierung (GET)', query, headers: {}, antworten: { ...WAHL('supabase'), 'Weiterleiten (GET)': () => [{ statusCode: 200, $roh: '98765', $kopf: { 'content-type': 'text/plain; charset=utf-8' } }] } });
	const w = r.anfragen.find(a => a.knoten === 'Weiterleiten (GET)');
	assert.deepEqual([w.methode, w.url], ['GET', BASIS + 'wa-eingang-sb?hub.mode=subscribe&hub.verify_token=tok&hub.challenge=98765']);
	assert.deepEqual([r.code, r.antwort], [200, '98765']);
	assert.equal(r.anfragen.filter(a => a.knoten === 'Weiterleiten (POST)').length, 0);
});

test('Wahl fehlt: 503 an den Aufrufer, nichts weitergeleitet, Abbruch (Fehler-Workflow)', async () => {
	await assert.rejects(post(WA, null, () => { throw new Error('darf nicht weiterleiten'); }), e => {
		assert.match(e.message, /Datenbank-Wahl fehlt oder ist ungültig/);
		assert.equal(e.code, 503);
		assert.deepEqual(JSON.parse(e.antwort), { ok: false, fehler: C_Verteiler.TEXT_WAHL_FEHLT });
		return true;
	});
});

test('Variante nicht erreichbar → 502 und Abbruch; Variante 5xx → Antwort zurück und Abbruch', async () => {
	await assert.rejects(post(WA, 'postgre', () => [{ $fehler: 'connect ECONNREFUSED' }]), e => {
		assert.match(e.message, /nicht erreichbar \(connect ECONNREFUSED\)/);
		assert.deepEqual([e.code, e.antwort], [502, 'bad gateway']);
		return true;
	});
	await assert.rejects(post(WA, 'postgre', () => [{ statusCode: 500, $roh: '{"message":"Error in workflow"}', $kopf: { 'content-type': 'application/json' } }]), e => {
		assert.match(e.message, /HTTP 500/);
		assert.deepEqual([e.code, e.antwort], [500, '{"message":"Error in workflow"}']);
		return true;
	});
});

test('Karsten-Brücke: POST mit Secret an die gewählte Variante, JSON-Antwort unverändert zurück', async () => {
	const kopf = { 'content-type': 'application/json', 'x-reakt-secret': 'geheim', 'x-forwarded-for': '1.2.3.4' };
	const r = await post(RK, 'postgre', () => [{ statusCode: 200, $roh: '{"ok":true,"aufgabe_id":"a_1"}', $kopf: { 'content-type': 'application/json; charset=utf-8' } }], 'Reaktivierung-Antwort', kopf);
	const w = r.anfragen.find(a => a.knoten === 'Weiterleiten (POST)');
	assert.deepEqual([w.url, w.kopf], [BASIS + 'vertrieb-reaktivierung-antwort-pg', { 'content-type': 'application/json', 'x-reakt-secret': 'geheim' }]);
	assert.deepEqual([r.code, JSON.parse(r.antwort), r.kopf['Content-Type']], [200, { ok: true, aufgabe_id: 'a_1' }, 'application/json; charset=utf-8']);
	assert.ok(![...RK.knoten.keys()].includes('GET oder POST?'), 'nur POST');
});

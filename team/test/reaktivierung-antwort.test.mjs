// Tests für team/n8n/C_ReaktivierungAntwort.js und die Karsten-Brücke „VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe“ in beiden
// Varianten (team/n8n/bauen-reaktivierung-antwort.mjs). Start: npm run test:team:reaktivierung-antwort
//   1. Gleichheit mit der bisherigen Fassung (vertrieb/n8n/reaktivierung-antwort-portal.workflow.js, live seit 01.12.2026 bis auf das Secret
//      gleich): „Eingang prüfen“ und „Ergebnis auswerten“ laufen in vm mit denselben zufälligen Eingaben wie C_ReaktivierungAntwort.
//   2. Workflow im Simulator: PostgreSQL (PGlite: Token des Agenten aus der Datenbank) und Supabase; die Portal-API wird gespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_ReaktivierungAntwort } from '../n8n/C_ReaktivierungAntwort.js';
import { sdkBauen, VARIANTEN, PLATZHALTER, AUSLOESER, supabaseAusLive } from '../n8n/bauen-reaktivierung-antwort.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, simulierbar, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen, WAHL } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const R = C_ReaktivierungAntwort;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ALT_WF = workflowLaden(pfad('../../vertrieb/n8n/reaktivierung-antwort-portal.workflow.js'));
const alt = name => ALT_WF.knoten.get(name).config.parameters.jsCode;
const SECRET = 'test-geheim-123';
const SECRET1 = 'zweites-geheim-456';
const ALT_PLATZHALTER = '__REAKT_WEBHOOK_SECRET__';	// Platzhalter der bisherigen Fassung (ein Secret)
// Antwort von Portal_Einstellungen für die Secret-Wahl (Zeile GHL_SECRET)
const SWAHL = (name = 'secret') => ({ 'Secret-Wahl lesen': () => name === null ? [] : [{ id: 2, schluessel: 'GHL_SECRET', wert: name }] });
// Secrets in den SDK-Text einsetzen (der Code steht dort in einem JSON-String, daher escapen)
// Anfragen des eigentlichen Ablaufs (ohne das Lesen der Secret-Wahl)
const ablauf = r => r.anfragen.filter(a => a.knoten !== 'Secret-Wahl lesen');
const MIT_SECRETS = js => js.replace("'" + PLATZHALTER + "'", JSON.stringify(JSON.stringify({ secret: SECRET, secret1: SECRET1 })).slice(1, -1));
const kopie = x => JSON.parse(JSON.stringify(x));

// Alter Code in vm; Date.now und new Date() liefern die feste Zeit jetzt
const altLaufen = (name, { jetzt = 0, knoten = {}, eingabe = [], speicher = {} } = {}) => {
	const $ = n => ({ first: () => knoten[n][0], all: () => knoten[n] });
	const FesteZeit = class extends Date {
		constructor(...a) { if (a.length) super(...a); else super(jetzt); }
		static now() { return jetzt; }
	};
	const code = name === 'Eingang prüfen' ? alt(name).replace("'" + ALT_PLATZHALTER + "'", "'" + SECRET + "'") : alt(name);
	const ctx = vm.createContext({ $, $input: { first: () => eingabe[0], all: () => eingabe }, $getWorkflowStaticData: () => speicher, Date: FesteZeit, JSON, String, Number, Object, Array, RegExp, Math });
	return kopie(vm.runInContext('(function(){\n' + code + '\n})()', ctx));
};

test('Gleichheit mit der bisherigen Fassung: Eingang prüfen (3000 Zufallsaufrufe, mit Dopplungssperre)', () => {
	assert.ok(alt('Eingang prüfen').includes("'" + ALT_PLATZHALTER + "'"), 'alte Fassung hat den Platzhalter');
	let s = 7122026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const w = L => L[Math.floor(r() * L.length)];
	const text = () => w(['Anna', '', null, 'anna@test.de', 'Ruf an: +49 170 1234567', '  Bernd   Brot ', 'A'.repeat(90), 'Müller GmbH & Co. KG', 'x 0171/123 45 67 y']);
	const tags = () => w(['', null, 'reakt_2026-12_s1', 'REAKT_2026-12_S2A, foo', ['reakt_2026-12_a_fbw', 'x'], 'reakt_2026-12_gesperrt,reakt_2026-12_s1', 'reakt_2026-12_a_qcg', 'andere']);
	let jetzt = Date.parse('2026-12-07T09:00:00.000Z');
	const spAlt = {}, spNeu = {};
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		jetzt += Math.floor(r() * 3 * 3600000);
		const felder = { vorname: text(), first_name: text(), betrieb: text(), company_name: text(), pipeline: w(['', 'qcg', ' FBW ', 'xyz', null]), tags: tags(),
			kontakt_id: w(['', 'K1', 'K2', 'K3', 'K/4!', 'K' + n]), link: w(['', 'https://ki.crm-assistent.com/v2/x', 'https://boese.de/x', 'https://ki.crm-assistent.com/' + 'y'.repeat(400)]) };
		const body = w([felder, { customData: felder }, { customData: 'kein Objekt', ...felder }, JSON.stringify(felder), 'kaputt{', null]);
		const webhook = { headers: w([{ 'x-reakt-secret': SECRET }, { 'x-reakt-secret': SECRET }, { 'x-reakt-secret': SECRET }, {}, { 'x-reakt-secret': 'falsch' }, undefined]), body };
		const a = altLaufen('Eingang prüfen', { jetzt, knoten: { 'Reaktivierung-Antwort': [{ json: webhook }] }, speicher: spAlt });
		const neu = [{ json: kopie(R.eingang(kopie(webhook), SECRET, jetzt, spNeu)) }];
		assert.deepEqual(neu, a, 'Fall ' + n);
		assert.deepEqual(kopie(spNeu), kopie(spAlt), 'Speicher, Fall ' + n);
		const k = a[0].json.aktion + ':' + a[0].json.code + ':' + (a[0].json.antwort && a[0].json.antwort.uebersprungen || '');
		arten[k] = (arten[k] || 0) + 1;
	}
	for (const k of ['anlegen:undefined:', 'fehler:401:', 'fehler:200:gesperrt', 'fehler:200:doppelt']) assert.ok(arten[k] > 50, 'genug Fälle für ' + k + ' (' + arten[k] + ')');
	// Platzhalter oder leeres Secret: immer 401
	assert.equal(R.eingang({ headers: { 'x-reakt-secret': PLATZHALTER } }, PLATZHALTER, 0, {}).code, 401);
	assert.equal(R.eingang({ headers: { 'x-reakt-secret': '' } }, '', 0, {}).code, 401);
});

test('Gleichheit mit der bisherigen Fassung: Ergebnis auswerten', () => {
	const faelle = [{ statusCode: 200, body: { ok: true, id: 'a_1' } }, { statusCode: 200, body: '{"ok":true}' }, { statusCode: 200, body: { ok: false, fehler: 'Kein Zugang' } },
		{ statusCode: 500, body: 'kaputt' }, {}, { statusCode: '201', body: { ok: true, id: 'a_2' } }, { statusCode: 403, body: { fehler: 'Agent darf das nicht' } }];
	for (const f of faelle) assert.deepEqual([{ json: kopie(R.ergebnis(f)) }], altLaufen('Ergebnis auswerten', { eingabe: [{ json: f }] }), JSON.stringify(f));
	assert.equal(R.token([{ mitglied_id: 'agent-claude', token: 'abc' }]), 'abc');
	assert.equal(R.token([]), '');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Secret darin', () => {
	const lib = readFileSync(new URL('../n8n/C_ReaktivierungAntwort.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.R = C_ReaktivierungAntwort;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-reaktivierung-antwort');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_ReaktivierungAntwort eingebettet');
		assert.ok(gen.includes("const SECRETS = '" + PLATZHALTER + "'"), kennung + ': nur der Platzhalter als Secrets');
		assert.doesNotMatch(gen, /test-[0-9a-f]{20,}|[0-9a-f]{40,}|service_role|eyJ[\w-]{20,}/, 'kein Secret, kein Schlüssel in der Datei');
		assert.ok(gen.includes("path: '" + v.webhook + "'") && gen.includes("url: '" + v.portalApi + "'"));
	}
	assert.equal(VARIANTEN.postgre.portalApi, 'https://n8n.hm-storage.de/webhook/team-api-v2-pg');
	assert.equal(VARIANTEN.supabase.portalApi, 'https://n8n.hm-storage.de/webhook/team-api-v2');
});

// ===== Workflow im Simulator =====
const MIT_SECRET = kennung => {
	const TMP = mkdtempSync(join(tmpdir(), 'reakt-test-'));
	writeFileSync(join(TMP, 'wf.gen.js'), MIT_SECRETS(sdkBauen(kennung, { ungetestetErlauben: true })));
	return workflowLaden(join(TMP, 'wf.gen.js'));
};
// Gespielte Portal-API: legt die Aufgabe an, wenn das Token stimmt
const portalApi = token => a => {
	const b = JSON.parse(a.body);
	return b.token === token && b.aktion === 'aufgabe_speichern' ? [{ statusCode: 200, ok: true, id: 'a_test1' }] : [{ statusCode: 403, ok: false, fehler: 'Kein Zugang.' }];
};
const ANRUF = { customData: { vorname: 'Testlead', betrieb: 'Test GmbH', tags: 'reakt_2026-12_s1', kontakt_id: 'TEST_R1', email: 'lead@test.de' } };

test('Workflow PostgreSQL (PGlite): Token aus der Datenbank, Aufgabe für Karsten, Secret, gesperrt, doppelt', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec("update team_mitglieder set token = 'tok-agent' where mitglied_id = 'agent-claude'");
	const wf = MIT_SECRET('postgre');
	const speicher = {};
	const lauf = (body, headers = { 'x-reakt-secret': SECRET }) => ausfuehren(wf, { body, headers, kontext: { $getWorkflowStaticData: () => speicher },
		antworten: { ...SWAHL(), 'Aufgabe anlegen (Portal-API v2)': portalApi('tok-agent') }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const r = await lauf(ANRUF);
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, aufgabe_id: 'a_test1', zustaendig: 'm_karsten' }]);
	const api = r.anfragen.find(a => a.knoten === 'Aufgabe anlegen (Portal-API v2)');
	assert.equal(api.url, 'https://n8n.hm-storage.de/webhook/team-api-v2-pg');
	const b = JSON.parse(api.body);
	assert.equal(b.token, 'tok-agent');
	assert.deepEqual([b.daten.titel, b.daten.bearbeiter, b.daten.projekt, b.daten.prio, b.daten.skala], ['Reaktivierung: Testlead, Test GmbH hat geantwortet (QCG) – anrufen', ['m_karsten'], 'Vertrieb', 2, 10]);
	assert.doesNotMatch(api.body, /lead@test\.de/, 'keine E-Mail ins Portal');

	// Dieselbe Kontakt-ID gleich noch einmal: nichts anlegen
	const r2 = await lauf(ANRUF);
	assert.deepEqual([r2.code, r2.antwort], [200, { ok: true, uebersprungen: 'doppelt' }]);
	assert.equal(ablauf(r2).length, 0);
	// Gesperrt
	const r3 = await lauf({ customData: { ...ANRUF.customData, kontakt_id: 'TEST_R2', tags: 'reakt_2026-12_gesperrt' } });
	assert.deepEqual([r3.code, r3.antwort], [200, { ok: true, uebersprungen: 'gesperrt' }]);
	// Falsches Secret: 401, keine Datenbank, keine Portal-API
	const r4 = await lauf({ customData: { ...ANRUF.customData, kontakt_id: 'TEST_R3' } }, { 'x-reakt-secret': 'falsch' });
	assert.deepEqual([r4.code, r4.antwort.ok], [401, false]);
	assert.equal(ablauf(r4).length, 0);
	// Agent ohne Code: Portal-API lehnt ab → 502 mit deren Meldung
	await pg.exec("update team_mitglieder set token = null where mitglied_id = 'agent-claude'");
	const r5 = await lauf({ customData: { ...ANRUF.customData, kontakt_id: 'TEST_R4' } });
	assert.deepEqual([r5.code, r5.antwort], [502, { ok: false, fehler: 'Portal-API: Kein Zugang.' }]);
	// Datenbank nicht da: Lauf bricht ab
	await pg.exec('alter table team_mitglieder rename to team_mitglieder_weg');
	await assert.rejects(lauf({ customData: { ...ANRUF.customData, kontakt_id: 'TEST_R5' } }), /Agenten-Token holen: .*team_mitglieder/);
});

test('Workflow Supabase: Aufrufe wie vorher, echte Datei gesperrt', async () => {
	const wf = MIT_SECRET('supabase');
	const r = await ausfuehren(wf, { body: ANRUF, headers: { 'x-reakt-secret': SECRET }, kontext: { $getWorkflowStaticData: () => ({}) },
		antworten: { ...SWAHL(), 'Agenten-Token holen': () => [{ mitglied_id: 'agent-claude', token: 'tok-sb' }], 'Aufgabe anlegen (Portal-API v2)': portalApi('tok-sb') } });
	assert.deepEqual([r.code, r.antwort.ok], [200, true]);
	const holen = r.anfragen.find(a => a.knoten === 'Agenten-Token holen');
	assert.deepEqual([holen.methode, holen.url], ['GET', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_mitglieder?select=mitglied_id,token&mitglied_id=eq.agent-claude']);
	assert.equal(r.anfragen.find(a => a.knoten === 'Aufgabe anlegen (Portal-API v2)').url, 'https://n8n.hm-storage.de/webhook/team-api-v2');
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	await assert.rejects(ausfuehren(echt, { body: ANRUF, headers: { 'x-reakt-secret': PLATZHALTER }, kontext: { $getWorkflowStaticData: () => ({}) }, antworten: SWAHL() }),
		e => e.code === 503 && /kein eingebautes Secret/.test(e.message), 'Platzhalter: keine Secrets eingebaut → 503 und Abbruch');
	// echte Datei mit eingesetztem Secret: Der Lauf bricht an der Sperre ab
	const TMP = mkdtempSync(join(tmpdir(), 'reakt-echt-'));
	writeFileSync(join(TMP, 'echt.gen.js'), MIT_SECRETS(readFileSync(pfad('../n8n/' + VARIANTEN.supabase.gen), 'utf8')));
	const echtMit = workflowLaden(join(TMP, 'echt.gen.js'));
	await assert.rejects(ausfuehren(echtMit, { body: ANRUF, headers: { 'x-reakt-secret': SECRET }, kontext: { $getWorkflowStaticData: () => ({}) },
		antworten: { ...SWAHL(), 'Agenten-Token holen': () => [{ mitglied_id: 'agent-claude', token: 'tok-sb' }] } }), /VORLÄUFIG gesperrt/);
});

// ===== Gruppe D (11.12.2026): Weiche, Supabase-Fassung aus dem Live-Workflow unter …-sb =====
test('Weiche: nicht gewählte Variante 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen((kennung, o) => MIT_SECRETS(sdkBauen(kennung, o)), { body: ANRUF, headers: { 'x-reakt-secret': 'falsch' }, kontext: { $getWorkflowStaticData: () => ({}) }, antworten: SWAHL() }, { name: 'reakt-weiche' });
});

test('Supabase-Fassung zum Import: Live-Workflow mit Adresse …-sb und Weiche, sonst unverändert (geprüft an der geschwärzten Sicherung)', async () => {
	const live = JSON.parse(readFileSync(pfad('../n8n/reaktivierung-antwort.live.vorlage.json'), 'utf8'));
	const wf = supabaseAusLive(live);
	assert.equal(wf.name, live.name);
	assert.equal(wf.nodes.length, live.nodes.length + 6);
	assert.equal(wf.settings.errorWorkflow, live.settings.errorWorkflow);
	const t = wf.nodes.find(n => n.name === AUSLOESER);
	assert.deepEqual([t.parameters.path, t.webhookId], ['vertrieb-reaktivierung-antwort-sb', VARIANTEN.supabase.webhookId]);
	assert.deepEqual(wf.connections['Richtige Variante?'].main[2], live.connections[AUSLOESER].main[0]);
	for (const n of live.nodes.filter(x => x.name !== AUSLOESER)) assert.deepEqual({ ...wf.nodes.find(x => x.name === n.name), position: 0 }, { ...n, position: 0 }, n.name);
	const sim = simulierbar(wf);
	const r = await ausfuehrenOhneWahl(sim, { body: ANRUF, headers: { 'x-reakt-secret': 'x' }, antworten: WAHL('postgre') });
	assert.deepEqual([r.code, r.antwort.datenbank], [409, { gewaehlt: 'postgre', variante: 'supabase' }]);
});

// ===== Secret-Wahl (11.12.2026): welches eingebaute Secret gilt, steht in Portal_Einstellungen, Zeile GHL_SECRET =====
test('secretWahl: Name aus der Datentabelle, fehlend, unbekannt, Platzhalter', () => {
	const S = { secret: 'a', secret1: 'b' };
	const zeile = wert => [{ id: 2, schluessel: 'GHL_SECRET', wert }];
	assert.deepEqual(R.secretWahl(zeile('secret1'), S), { name: 'secret1', secret: 'b' });
	assert.deepEqual(R.secretWahl(zeile(' secret '), S), { name: 'secret', secret: 'a' });
	assert.match(R.secretWahl([], S).fehler, /Secret-Wahl fehlt/);
	assert.match(R.secretWahl([{}], S).fehler, /Secret-Wahl fehlt/, 'leere Zeile (alwaysOutputData)');
	assert.match(R.secretWahl(zeile(''), S).fehler, /Secret-Wahl fehlt/);
	assert.match(R.secretWahl([{ schluessel: 'DATENBANK', wert: 'secret' }], S).fehler, /Secret-Wahl fehlt/, 'nur die Zeile GHL_SECRET zählt');
	assert.match(R.secretWahl(zeile('secret2'), S).fehler, /kein eingebautes Secret/);
	assert.match(R.secretWahl(zeile('toString'), S).fehler, /kein eingebautes Secret/, 'keine geerbten Eigenschaften');
	assert.match(R.secretWahl(zeile('secret'), PLATZHALTER).fehler, /kein eingebautes Secret/);
	assert.match(R.secretWahl(zeile('secret'), { secret: '__X__' }).fehler, /kein eingebautes Secret/);
});

test('Workflow: Umschalten des Secrets über Portal_Einstellungen, fehlende Wahl → 503 und Abbruch', async () => {
	const wf = MIT_SECRET('postgre');
	let n = 0;
	const lauf = (name, secret) => ausfuehren(wf, { body: { customData: { ...ANRUF.customData, kontakt_id: 'W' + (n++) } }, headers: { 'x-reakt-secret': secret },
		kontext: { $getWorkflowStaticData: () => ({}) }, antworten: { ...SWAHL(name), 'Agenten-Token holen': () => [{ mitglied_id: 'agent-claude', token: 't' }], 'Aufgabe anlegen (Portal-API v2)': portalApi('t') },
		datenbank: async () => [{ mitglied_id: 'agent-claude', token: 't' }] });
	assert.equal((await lauf('secret', SECRET)).code, 200);
	assert.equal((await lauf('secret', SECRET1)).code, 401);
	assert.equal((await lauf('secret1', SECRET1)).code, 200);
	assert.equal((await lauf('secret1', SECRET)).code, 401);
	for (const name of [null, 'secret9']) {
		await assert.rejects(lauf(name, SECRET), e => {
			assert.equal(e.code, 503);
			assert.deepEqual(e.antwort, { ok: false, fehler: 'Die Secret-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.' });
			assert.match(e.message, /Secret-Wahl/);
			return true;
		});
	}
});

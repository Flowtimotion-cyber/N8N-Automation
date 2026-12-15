// Tests für team/n8n/C_WebStatistik.js und den Workflow „TEAM: Webseiten-Statistik (Portal)“ in beiden Varianten
// (team/n8n/bauen-web-statistik.mjs). Start: npm run test:team:web-statistik
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/web-statistik.supabase.vorlage.json): „Eingang“, „Zugang prüfen“ und
//      „Antwort bauen“ laufen in vm mit denselben zufälligen Eingaben, Mitgliedern und Tabellenzeilen wie C_WebStatistik.
//   2. Workflow im Simulator: PostgreSQL (PGlite: Mitglied aus team_mitglieder) und Supabase (Aufrufe); die Data Table wird gespielt.
//   3. Weiche: Aufruf der nicht gewählten Variante → HTTP 409, fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_WebStatistik } from '../n8n/C_WebStatistik.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-web-statistik.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';
import { WAHL, webhookWeichePruefen } from './weiche-hilfen.mjs';

const W = C_WebStatistik;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/web-statistik.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

// Alter Code in vm: knoten = { Name: [json, …] }, modus = $execution.mode
const altLaufen = (name, knoten, modus = 'webhook') => lauf(() => vm.runInNewContext('(function(){\n' + ALT[name] + '\n})()', {
	$: n => ({ first: () => ({ json: knoten[n][0] }), all: () => knoten[n].map(json => ({ json })) }), $execution: { mode: modus }, JSON, String, RegExp
})[0].json);

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Eingang, Zugang, Antwort (3000 zufällige Fälle)', () => {
	assert.equal(VORLAGE.nodes.find(n => n.name === 'Statistik lesen').parameters.dataTableId.value, W.DATENTABELLE);
	let s = 8122026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const eins = l => l[Math.floor(r() * l.length)];
	const zahl = () => eins([0, 3, 17, 250, null, undefined, '12', -1, 4.5]);
	const datum = () => eins(['2026-11-0', '2026-11-1', '2026-10-3', '2026-12-0']) + Math.floor(r() * 10);
	const zeile = () => {
		const art = eins(['tag', 'tag', 'gsc_tag', 'gsc_tag', 'listen', 'gsc_listen', 'anders', undefined]);
		const z = { seite: eins(['momentum', 'hermetik', 'momentum', undefined]), art, stand: eins(['2026-12-07T06:00:00Z', '2026-12-08T06:00:00Z', '', undefined, '2026-11-30']) };
		if (r() < 0.9) z.schluessel = (z.seite || '') + ':' + (art || '') + ':' + Math.floor(r() * 1e6);
		if (r() < 0.95) z.datum = datum(); else z.datum = eins([null, 5]);
		Object.assign(z, { besucher: zahl(), aufrufe: zahl(), klicks: zahl(), impressionen: zahl(), position: eins([1.5, 12.3, null, undefined, 0]) });
		if (art === 'listen' || art === 'gsc_listen' || r() < 0.1) z.daten = eins([JSON.stringify({ besucher: 120, aufrufe: 300, absprung: 41, dauer_s: 75, quellen: [['google', 50]] }), JSON.stringify({ zeitraum: '28 Tage', suchanfragen: [['ki kurs', 3, 40, 8.2]] }), '{kaputt', '', null]);
		return z;
	};
	const ich = () => eins([undefined, {}, { mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv' }, { mitglied_id: 'm_x', rolle: 'vertrieb', status: 'gesperrt' },
		{ mitglied_id: 'm_y', rolle: 'vertrieb', status: 'eingeladen' }, { mitglied_id: 'test', rolle: 'admin', status: 'aktiv' }, { code: 'PGRST301', message: 'kaputt' }]);
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		const body = eins([{ token: 'ab'.repeat(16) }, { token: 'ab'.repeat(16), daten: { _test: true } }, { token: 'x', daten: { _test: true } }, JSON.stringify({ token: 'AB'.repeat(16), daten: 5 }), '{kaputt', null, undefined, { token: 'a'.repeat(20), daten: [] }]);
		const e = altLaufen('Eingang', { 'Web-API': [{ body }] });
		assert.deepEqual(lauf(() => W.eingang(body)), e, 'Eingang ' + n);
		const modus = eins(['webhook', 'test']);
		const mitglieder = Array.from({ length: Math.floor(r() * 3) }, ich);
		const a = altLaufen('Zugang prüfen', { 'Eingang': [e], 'Mitglied prüfen': mitglieder.map(m => m === undefined ? {} : m) }, modus);
		const meinIch = mitglieder.find(m => m && m.mitglied_id) || null;
		assert.deepEqual(lauf(() => W.zugang(meinIch, e, modus === 'test')), a, 'Zugang ' + n);
		const zeilen = Array.from({ length: Math.floor(r() * 12) }, zeile).concat(r() < 0.2 ? [{}] : []);
		const b = altLaufen('Antwort bauen', { 'Statistik lesen': zeilen });
		assert.deepEqual(lauf(() => W.antwort(zeilen)), b, 'Antwort ' + n);
		const art = 'zugang' + a.weiter + '/' + (b.fehler ? 'fehler' : Object.keys(b.antwort.seiten).length + ' Seiten');
		arten[art] = (arten[art] || 0) + 1;
	}
	for (const k of ['zugang0', 'zugang1', 'fehler', ' Seiten']) assert.ok(Object.keys(arten).some(a => a.includes(k)), 'genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel', () => {
	const lib = readFileSync(new URL('../n8n/C_WebStatistik.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp });
	vm.runInContext(lib + '\nthis.W = C_WebStatistik;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-web-statistik');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WebStatistik eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}/i, 'kein Schlüssel in der Datei');
	}
	assert.deepEqual([VARIANTEN.supabase.webhook, VARIANTEN.postgre.webhook], ['team-web', 'team-web-pg']);
});

// ===== Workflow im Simulator =====
const ANNA = 'ab'.repeat(16), DAN = 'cd'.repeat(16), GESPERRT = 'ef'.repeat(16);
const ZEILEN = [
	{ schluessel: 'momentum:tag:2026-12-07', seite: 'momentum', art: 'tag', datum: '2026-12-07', besucher: 40, aufrufe: 90, stand: '2026-12-08T06:00:00Z' },
	{ schluessel: 'momentum:tag:2026-12-06', seite: 'momentum', art: 'tag', datum: '2026-12-06', besucher: 31, aufrufe: 70, stand: '2026-12-08T06:00:00Z' },
	{ schluessel: 'momentum:listen', seite: 'momentum', art: 'listen', daten: JSON.stringify({ besucher: 71, aufrufe: 160, absprung: 40, dauer_s: 80, quellen: [['google', 30]], seiten: [['/', 100]] }), stand: '2026-12-08T06:00:00Z' },
	{ schluessel: 'hermetik:gsc_tag:2026-12-05', seite: 'hermetik', art: 'gsc_tag', datum: '2026-12-05', klicks: 2, impressionen: 55, position: 9.4, stand: '2026-12-07T06:00:00Z' }
];
const tabelle = (merk = []) => ({ ...WAHL(WAHL_JETZT), 'Statistik lesen': a => { merk.push(a); return ZEILEN; } });
let WAHL_JETZT = 'postgre';

test('Workflow PostgreSQL (PGlite): Mitglied aus der Datenbank, Zugang, Statistik aus der Data Table, Datenbankfehler', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, rolle, typ, status, token) values ('mf-anna', 'Anna', 'admin', 'mensch', 'aktiv', '${ANNA}'), ('mf-dan', 'Dan', 'vertrieb', 'mensch', 'aktiv', '${DAN}'), ('mf-weg', 'Weg', 'vertrieb', 'mensch', 'gesperrt', '${GESPERRT}')`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const fragen = (body, antworten = tabelle(), modus = 'webhook') => ausfuehren(wf, { body, antworten, kontext: { $execution: { mode: modus } }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const gelesen = [];
	const r = await fragen({ token: ANNA }, tabelle(gelesen));
	assert.equal(r.code, 200);
	assert.deepEqual(r.antwort, W.antwort(ZEILEN).antwort);
	assert.deepEqual(r.antwort.seiten.momentum.tage.map(x => x.datum), ['2026-12-06', '2026-12-07']);
	assert.equal(r.antwort.stand, '2026-12-08T06:00:00Z');
	assert.deepEqual(gelesen, [{ tabelle: W.DATENTABELLE }]);
	// jedes nicht gesperrte Mitglied darf lesen (keine Rollenprüfung, wie live)
	assert.equal((await fragen({ token: DAN })).code, 200);
	// gesperrt, unbekannt, kaputt: 401, die Tabelle wird nicht gelesen
	const codes = [];
	for (const b of [{ token: GESPERRT }, { token: '12'.repeat(16) }, { token: 'kein-hex' }, '{kaputt']) codes.push((await fragen(b, tabelle(gelesen))).code);
	assert.deepEqual([codes, gelesen.length], [[401, 401, 401, 401], 1]);
	// Test-Zugang aus dem Editor (wie live): nur im Modus test und nur mit daten._test
	assert.deepEqual([(await fragen({ token: 'x', daten: { _test: true } }, tabelle(), 'test')).code, (await fragen({ token: 'x', daten: { _test: true } })).code], [200, 401]);
	// leere Tabelle: ein leeres Item (alwaysOutputData) → keine Seiten
	const leer = await fragen({ token: ANNA }, { ...WAHL('postgre'), 'Statistik lesen': () => [] });
	assert.deepEqual([leer.code, leer.antwort], [200, { ok: true, seiten: {}, stand: '' }]);
	// Datenbank nicht da: verständliche Meldung statt „Zugang ungültig“, Tabelle nicht gelesen
	await pg.exec('alter table team_mitglieder rename to team_mitglieder_weg');
	const r4 = await fragen({ token: ANNA }, tabelle(gelesen));
	assert.equal(r4.antwort.ok, false);
	assert.notEqual(r4.code, 200);
	assert.notEqual(r4.antwort.fehler, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
	assert.equal(gelesen.length, 1);
});

test('Workflow Supabase: Aufrufe wie vorher (team_mitglieder per token), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'web-statistik-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	WAHL_JETZT = 'supabase';
	const antworten = { 'Mitglied prüfen': () => [{ mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv' }], ...tabelle() };
	WAHL_JETZT = 'postgre';
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { body: { token: ANNA }, antworten, kontext: { $execution: { mode: 'webhook' } } });
	const m = r.anfragen.find(a => a.knoten === 'Mitglied prüfen');
	assert.deepEqual([m.methode, m.url], ['GET', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_mitglieder?select=mitglied_id,rolle,status&token=eq.' + ANNA]);
	assert.deepEqual([r.code, r.antwort], [200, W.antwort(ZEILEN).antwort]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { body: { token: ANNA }, antworten, kontext: { $execution: { mode: 'webhook' } } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl bricht ab', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: ANNA }, antworten: { 'Mitglied prüfen': () => [{ mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv' }], 'Statistik lesen': () => ZEILEN }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'web-statistik-weiche' });
});

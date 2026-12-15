// Tests für team/n8n/C_Klassenbuch.js und den Workflow „TEAM: Klassenbuch (Notion → Portal)“ in beiden Varianten
// (team/n8n/bauen-klassenbuch.mjs). Start: npm run test:team:klassenbuch
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/klassenbuch.supabase.vorlage.json): „Eingang“, „Zugang prüfen“ und
//      „Antwort bauen“ laufen in vm mit denselben zufälligen Eingaben, Mitgliedern und Notion-Seiten wie C_Klassenbuch.
//   2. Workflow im Simulator: PostgreSQL (PGlite: Mitglied aus team_mitglieder) und Supabase (Aufrufe); Notion wird gespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_Klassenbuch } from '../n8n/C_Klassenbuch.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-klassenbuch.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const K = C_Klassenbuch;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/klassenbuch.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

// Alter Code in vm: knoten = { Name: [json, …] }, modus = $execution.mode, jetzt = feste Zeit für new Date()
const altLaufen = (name, knoten, modus = 'webhook', jetzt = 0) => {
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };
	return lauf(() => vm.runInNewContext('(function(){\n' + ALT[name] + '\n})()', {
		$: n => ({ first: () => ({ json: knoten[n][0] }), all: () => knoten[n].map(json => ({ json })) }), $execution: { mode: modus }, JSON, String, Number, RegExp, Date: FesteZeit
	})[0].json);
};

// ===== Zufällige Notion-Seiten =====
const zufall = saat => {
	let s = saat >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	return { r, eins: l => l[Math.floor(r() * l.length)] };
};
const NAMEN = ['Anna Muster', 'Ben Beispiel', 'Cem Çelik', 'Dora (Gast)', 'Émile Zola', 'anna muster', 'Zoe', ''];
const kurstagSeite = ({ r, eins }) => {
	const o = {};
	if (r() < 0.95) o.id = 'kt-' + Math.floor(r() * 1e6);
	if (r() < 0.5) o.name = eins(['Kurstag 1', 'KT', '']);
	const datum = '2026-' + eins(['10', '11', '12']) + '-' + String(1 + Math.floor(r() * 28)).padStart(2, '0');
	const zeile = () => eins([
		eins(NAMEN) + ' (' + eins(['9–16', '', 'halb']) + '): ' + eins(['09:02', '10:00']) + '–' + eins(['15:55', '12:30']) + ' · ' + Math.floor(r() * 500) + ' Min · ' + Math.floor(r() * 101) + '% · ' + eins(['✅ erfüllt', '⚠️ Rücksprache', 'erfüllt (spät)']),
		'Meeting-Ende: ' + eins(['16:02', '15:58']), 'Unbekannt: ' + eins(['iPhone von X', 'Gast 1, Gast 2']), '  ' + eins(NAMEN) + ' (9–16): 9–16 · x Min · 5% · erfüllt', 'Kopfzeile', ''
	]);
	const props = {
		datum: () => eins([{ start: datum, end: null }, datum, datum + 'T09:00:00.000+01:00', '', null, { start: null }]),
		anwesenheit_auto: () => eins([Array.from({ length: Math.floor(r() * 6) }, zeile).join(eins(['\n', '\n', '\r\n'])), '', null, 42]),
		kurstag: () => eins(['Tag 12', '', null]), kw: () => eins([45, '46', 'x', 0, null]), status: () => eins(['Entwurf', 'freigegeben', 'PDF erstellt', '', null]),
		anwesend: () => eins([12, '11', null, 'viele']), tn_gesamt: () => eins([14, '14', null]),
		abwesend: () => eins(['Ben Beispiel, Zoe', '—', '', ' , Cem Çelik ,', null]), 'rücksprache': () => eins(['Dora (Gast)', '—', '', null]),
		thema: () => eins(['Prompting', '', null, 7]), zusammenfassung: () => eins(['kurz', 'x'.repeat(4100), '', null])
	};
	for (const [k, f] of Object.entries(props)) if (r() < 0.85) o['property_' + k] = f();
	return o;
};
const teilnehmerSeite = ({ r, eins }) => {
	const o = {};
	if (r() < 0.95) o.id = 'tn-' + Math.floor(r() * 1e6);
	if (r() < 0.3) o.name = eins(NAMEN);
	const props = {
		name: () => eins([...NAMEN, '  Anna Muster  ', null]), rolle: () => eins(['Teilnehmer', 'Teilnehmer', 'Dozent', '', null]), aktiv: () => eins([true, false, 'true', '__YES__', '__NO__', null]),
		soll_zeit: () => eins(['9–16', '', null]), dabei_ab: () => eins([{ start: '2026-10-06' }, '2026-10-20', '', null]), email: () => 'geheim@example.org'
	};
	for (const [k, f] of Object.entries(props)) if (r() < 0.9) o['property_' + k] = f();
	return o;
};

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Eingang, Zugang, Antwort (3000 zufällige Fälle)', () => {
	const notionKnoten = VORLAGE.nodes.filter(n => n.type === 'n8n-nodes-base.notion').map(n => n.parameters.dataSourceId.value);
	assert.deepEqual(notionKnoten, [K.KLASSENBUCH, K.TEILNEHMER]);
	const z = zufall(8122026), { r, eins } = z;
	const ich = () => eins([undefined, {}, { mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv' }, { mitglied_id: 'm_doz', rolle: 'dozent', status: 'aktiv' }, { mitglied_id: 'm_doz', rolle: 'dozent', status: 'gesperrt' },
		{ mitglied_id: 'm_v', rolle: 'vertrieb', status: 'aktiv' }, { mitglied_id: 'm_t', rolle: 'team', status: 'eingeladen' }, { mitglied_id: 'test', rolle: 'agent', status: 'aktiv' }, { code: 'PGRST301' }]);
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		const body = eins([{ token: 'ab'.repeat(16), aktion: 'liste' }, { token: 'ab'.repeat(16), daten: { _test: true } }, { token: 'x', aktion: 5, daten: { _test: true } }, JSON.stringify({ token: 'AB'.repeat(16), daten: 5 }), '{kaputt', null, undefined, { token: 'a'.repeat(20), daten: [] }]);
		const e = altLaufen('Eingang', { 'Klassenbuch-API': [{ body }] });
		assert.deepEqual(lauf(() => K.eingang(body)), e, 'Eingang ' + n);
		const modus = eins(['webhook', 'test']);
		const mitglieder = Array.from({ length: Math.floor(r() * 3) }, ich);
		const a = altLaufen('Zugang prüfen', { 'Eingang': [e], 'Mitglied prüfen': mitglieder.map(m => m === undefined ? {} : m) }, modus);
		assert.deepEqual(lauf(() => K.zugang(mitglieder.find(m => m && m.mitglied_id) || null, e, modus === 'test')), a, 'Zugang ' + n);
		const jetzt = Date.parse('2026-12-08T10:00:00Z') + Math.floor(r() * 1e6);
		const kt = Array.from({ length: Math.floor(r() * 8) }, () => kurstagSeite(z)).concat(r() < 0.2 ? [{}] : []);
		const tn = Array.from({ length: Math.floor(r() * 8) }, () => teilnehmerSeite(z)).concat(r() < 0.2 ? [{}] : []);
		const b = altLaufen('Antwort bauen', { 'Klassenbuch lesen': kt, 'Teilnehmer lesen': tn }, 'webhook', jetzt);
		assert.deepEqual(lauf(() => K.antwort(kt, tn, new Date(jetzt).toISOString())), b, 'Antwort ' + n);
		const art = 'zugang' + a.weiter + '/' + a.code + '/' + (b.fehler ? 'fehler' : (b.antwort.tage.length ? 'tage' : 'leer') + (b.antwort.tage.some(t => t.personen.length) ? '+personen' : '') + (b.antwort.teilnehmer.length ? '+tn' : ''));
		arten[art] = (arten[art] || 0) + 1;
	}
	for (const k of ['zugang0/401', 'zugang0/403', 'zugang1', '+personen', '+tn', 'leer']) assert.ok(Object.keys(arten).some(a => a.includes(k)), k + ': genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel, keine E-Mail in der Antwort', () => {
	const lib = readFileSync(new URL('../n8n/C_Klassenbuch.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp });
	vm.runInContext(lib + '\nthis.K = C_Klassenbuch;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-klassenbuch');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_Klassenbuch eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}|ntn_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
	}
	assert.deepEqual([VARIANTEN.supabase.webhook, VARIANTEN.postgre.webhook], ['team-klassenbuch', 'team-klassenbuch-pg']);
	const z = zufall(1);
	const a = K.antwort([], Array.from({ length: 50 }, () => teilnehmerSeite(z)), 'x');
	assert.doesNotMatch(JSON.stringify(a), /@/);
});

// ===== Workflow im Simulator =====
const ANNA = 'ab'.repeat(16), DOZ = '12'.repeat(16), DAN = 'cd'.repeat(16), GESPERRT = 'ef'.repeat(16);
const KURSTAGE = [
	{ id: 'kt1', property_datum: { start: '2026-11-03' }, property_kurstag: 'Tag 1', property_kw: 45, property_status: 'freigegeben', property_anwesend: 2, property_tn_gesamt: 3, property_abwesend: 'Cem Çelik',
		property_anwesenheit_auto: 'Anna Muster (9–16): 09:02–15:55 · 413 Min · 98% · ✅ erfüllt\nBen Beispiel (9–16): 10:30–15:55 · 325 Min · 77% · ⚠️ Rücksprache\nMeeting-Ende: 16:02', property_thema: 'Prompting' },
	{ id: 'kt2', property_datum: { start: '2026-11-10' }, property_kurstag: 'Tag 2', property_anwesend: 3, property_tn_gesamt: 3, property_abwesend: '—' },
	{ id: 'kt-ohne-datum', property_kurstag: 'Entwurf' }
];
const TEILNEHMER = [
	{ id: 'tn1', property_name: 'Ben Beispiel', property_rolle: 'Teilnehmer', property_aktiv: true, property_email: 'ben@example.org' },
	{ id: 'tn2', property_name: 'Anna Muster', property_rolle: 'Teilnehmer', property_aktiv: '__YES__', property_dabei_ab: { start: '2026-10-06' } },
	{ id: 'tn3', property_name: 'Doz Ent', property_rolle: 'Dozent' }
];
const notion = (merk = []) => ({
	'Klassenbuch lesen': a => { merk.push(a); return KURSTAGE; },
	'Teilnehmer lesen': a => { merk.push(a); return TEILNEHMER; }
});

test('Workflow PostgreSQL (PGlite): Mitglied aus der Datenbank, Rollen, Klassenbuch aus Notion, Datenbankfehler', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, rolle, typ, status, token) values
		('mf-anna', 'Anna', 'admin', 'mensch', 'aktiv', '${ANNA}'), ('mf-doz', 'Doz', 'dozent', 'mensch', 'aktiv', '${DOZ}'),
		('mf-dan', 'Dan', 'vertrieb', 'mensch', 'aktiv', '${DAN}'), ('mf-weg', 'Weg', 'dozent', 'mensch', 'gesperrt', '${GESPERRT}')`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const fragen = (body, antworten = notion(), modus = 'webhook') => ausfuehren(wf, { body, antworten, kontext: { $execution: { mode: modus } }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const gelesen = [];
	const r = await fragen({ token: ANNA, aktion: 'liste' }, notion(gelesen));
	assert.equal(r.code, 200);
	const erwartet = K.antwort(KURSTAGE, TEILNEHMER, r.antwort.stand).antwort;
	assert.deepEqual(r.antwort, erwartet);
	assert.ok(Math.abs(Date.parse(r.antwort.stand) - Date.now()) < 60e3, 'stand = jetzt');
	assert.deepEqual(r.antwort.tage.map(x => x.datum), ['2026-11-10', '2026-11-03']);
	assert.deepEqual(r.antwort.tage[1].personen.map(p => [p.name, p.status]), [['Anna Muster', 'erfüllt'], ['Ben Beispiel', 'rücksprache']]);
	assert.deepEqual(r.antwort.teilnehmer.map(p => p.name), ['Anna Muster', 'Ben Beispiel']);
	assert.doesNotMatch(JSON.stringify(r.antwort), /@/);
	assert.deepEqual(gelesen, [{ quelle: K.KLASSENBUCH }, { quelle: K.TEILNEHMER }]);
	// Dozent darf, Vertrieb nicht (403); gesperrt, unbekannt, kaputt: 401; Notion wird dabei nicht gelesen
	assert.equal((await fragen({ token: DOZ })).code, 200);
	const codes = [];
	for (const b of [{ token: DAN }, { token: GESPERRT }, { token: '34'.repeat(16) }, { token: 'kein-hex' }, '{kaputt']) codes.push((await fragen(b, notion(gelesen))).code);
	assert.deepEqual([codes, gelesen.length], [[403, 401, 401, 401, 401], 2]);
	assert.equal((await fragen({ token: DAN })).antwort.fehler, 'Das Klassenbuch sehen nur die Kursleitung und die Dozenten.');
	// Test-Zugang aus dem Editor (wie live): nur im Modus test und nur mit daten._test
	assert.deepEqual([(await fragen({ token: 'x', daten: { _test: true } }, notion(), 'test')).code, (await fragen({ token: 'x', daten: { _test: true } })).code], [200, 401]);
	// Notion leer: je ein leeres Item (alwaysOutputData) → keine Tage, keine Teilnehmer
	const leer = await fragen({ token: ANNA }, { 'Klassenbuch lesen': () => [], 'Teilnehmer lesen': () => [] });
	assert.deepEqual([leer.code, leer.antwort.tage, leer.antwort.teilnehmer], [200, [], []]);
	// Datenbank nicht da: verständliche Meldung statt „Zugang ungültig“, Notion nicht gelesen
	await pg.exec('alter table team_mitglieder rename to team_mitglieder_weg');
	const r4 = await fragen({ token: ANNA }, notion(gelesen));
	assert.equal(r4.antwort.ok, false);
	assert.notEqual(r4.code, 200);
	assert.notEqual(r4.antwort.fehler, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
	assert.equal(gelesen.length, 2);
});

test('Workflow Supabase: Aufrufe wie vorher (team_mitglieder per token), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'klassenbuch-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const antworten = { 'Mitglied prüfen': () => [{ mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' }], ...notion() };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { body: { token: ANNA, aktion: 'liste' }, antworten, kontext: { $execution: { mode: 'webhook' } } });
	const m = r.anfragen.find(a => a.knoten === 'Mitglied prüfen');
	assert.deepEqual([m.methode, m.url], ['GET', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_mitglieder?select=mitglied_id,name,rolle,status,typ&token=eq.' + ANNA]);
	assert.deepEqual([r.code, r.antwort], [200, K.antwort(KURSTAGE, TEILNEHMER, r.antwort.stand).antwort]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { body: { token: ANNA }, antworten, kontext: { $execution: { mode: 'webhook' } } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'klassenbuch-weiche' });
});

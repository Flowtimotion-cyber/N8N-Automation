// Tests für team/n8n/C_KursCommunity.js und den Workflow „KURS: Community (Fragen, Antworten, Nachricht an Dozent)“ in beiden Varianten
// (team/n8n/bauen-kurs-community.mjs). Start: npm run test:team:kurs-community
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/kurs-community.supabase.vorlage.json): „Anfrage prüfen“ läuft in vm
//      mit denselben zufälligen Anfragen, Einträgen, derselben Zeit und denselben Zufallszahlen wie C_KursCommunity.pruefen.
//   2. Workflow im Simulator: PostgreSQL (PGlite: kurs_community, team_vorschlaege) und Supabase (Aufrufe); Telegram wird mitgeschrieben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_KursCommunity } from '../n8n/C_KursCommunity.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-kurs-community.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const K = C_KursCommunity;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/kurs-community.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

const zufall = saat => {
	let s = saat >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	return { r, eins: l => l[Math.floor(r() * l.length)] };
};

// Alter Code in vm: body, zeilen = Items von „Community laden“, jetzt = feste Zeit, saat = Zufallszahlen für die IDs
const altLaufen = (body, zeilen, jetzt, saat) => {
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };
	const M = Object.create(Math); M.random = zufall(saat).r;
	const knoten = { 'Community-API': [{ body }], 'Community laden': zeilen };
	return lauf(() => vm.runInNewContext('(function(){\n' + ALT['Anfrage prüfen'] + '\n})()', {
		$: n => ({ first: () => ({ json: knoten[n][0] }), all: () => knoten[n].map(json => ({ json })) }), JSON, String, Number, Object, RegExp, Math: M, Date: FesteZeit
	})[0].json);
};

// ===== Zufällige Einträge und Anfragen =====
const TIDS = ['t_' + 'a1'.repeat(12), 't_' + 'b2'.repeat(12), 't_' + 'c3'.repeat(12)];
const eintrag = ({ r, eins }, jetzt, ids) => {
	const o = {};
	if (r() < 0.95) o.eintrag_id = eins(ids);
	o.art = eins(['frage', 'frage', 'antwort', 'nachricht', 'antwort', 'x', undefined]);
	if (r() < 0.6) o.frage_id = eins(ids.concat(['', null]));
	if (r() < 0.8) o.modul = eins(['Allgemein', 'Modul 1.1', 'Modul 1.3', '', null]);
	o.teilnehmer_id = eins(TIDS.concat(['t_fremd', null]));
	if (r() < 0.9) o.name = eins(['Anna Muster', ' ben  beispiel', '', null, 'Dr. Ö', 'x'.repeat(80)]);
	o.autor_typ = eins(['teilnehmer', 'teilnehmer', 'dozent', undefined]);
	o.text = eins(['Hallo zusammen', 'x'.repeat(200), '', null, 'Wie geht das mit dem Trigger?']);
	o.status = eins(['sichtbar', 'sichtbar', 'versteckt', 'privat', undefined]);
	if (r() < 0.7) o.erledigt = eins([true, false, 'true', null]);
	o.erstellt = eins([new Date(jetzt - Math.floor(r() * 3 * 864e5)).toISOString(), new Date(jetzt - Math.floor(r() * 864e5)).toISOString().replace('Z', '+00:00'), '', null, 'kaputt']);
	return o;
};
const anfrage = ({ r, eins }, ids) => {
	const b = {};
	if (r() < 0.95) b.teilnehmer_id = eins(TIDS.concat(['t_kurz', 'T_' + 'a1'.repeat(12), '', 5]));
	if (r() < 0.9) b.aktion = eins(['liste', 'liste', 'frage', 'antwort', 'nachricht', 'verbesserung', 'loeschen', '']);
	if (r() < 0.95) b.kurscode = eins(['MOMENTUM26', 'momentum 26', ' MOMENTUM26 ', 'FALSCH', '', null]);
	if (r() < 0.9) b.name = eins(['Anna Muster', 'A', '  Ben  ', '', 'Zoë\u0007 Test']);
	if (r() < 0.9) b.text = eins(['Hallo', 'kurz', 'Wie richte ich den Webhook ein?\nDanke', '   ', 'y'.repeat(4100), 'Steuer\u0001zeichen drin']);
	if (r() < 0.6) b.modul = eins(['Modul 1.1', 'Modul 1.2', 'Modul 9', 'Allgemein', 7]);
	if (r() < 0.5) b.frage_id = eins(ids.concat(['gibt-es-nicht']));
	if (r() < 0.4) b.art = eins(['fehler', 'idee', '']);
	if (r() < 0.4) b.schritt = eins(['Level 3', '', 'z'.repeat(100)]);
	if (r() < 0.4) b.seite = eins(['modul-1-1', '', 's'.repeat(130)]);
	return eins([b, b, b, JSON.stringify(b), '{kaputt', null, undefined]);
};

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Anfrage prüfen (3000 zufällige Fälle)', () => {
	const z = zufall(8122026), { r, eins } = z;
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		const jetzt = Date.parse('2026-12-08T10:00:00Z') + Math.floor(r() * 1e9);
		const ids = Array.from({ length: 4 }, (x, i) => 'c_' + i + Math.floor(r() * 100));
		const zeilen = Array.from({ length: Math.floor(r() * 25) }, () => eintrag(z, jetzt, ids)).concat(r() < 0.2 ? [{}] : []);
		// viele Beiträge einer Person heute (Grenze 15)
		if (r() < 0.1) for (let i = 0; i < 15; i++) zeilen.push({ eintrag_id: 'h' + i, teilnehmer_id: TIDS[0], erstellt: new Date(jetzt - 1000).toISOString() });
		const body = anfrage(z, ids);
		const saat = Math.floor(r() * 1e9);
		const alt = altLaufen(body, zeilen, jetzt, saat);
		const neu = lauf(() => K.pruefen(body, zeilen, jetzt, zufall(saat).r));
		assert.deepEqual(neu, alt, 'Fall ' + n);
		const art = alt.weiter + '/' + (alt.code || '') + '/' + (alt.tabelle || '') + (alt.antwort && alt.antwort.fragen && alt.antwort.fragen.some(f => f.antworten.length) ? '+antworten' : '') + (alt.antwort && alt.antwort.nachrichten && alt.antwort.nachrichten.length ? '+nachrichten' : '');
		arten[art] = (arten[art] || 0) + 1;
	}
	for (const k of ['0/400', '0/403', '0/404', '0/429', '1/', '+antworten', '+nachrichten', '2//kurs_community', '2//team_vorschlaege'])
		assert.ok(Object.keys(arten).some(a => a.includes(k)), k + ': genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel, Webhooks wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_KursCommunity.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.K = C_KursCommunity;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-kurs-community');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_KursCommunity eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
	}
	assert.deepEqual([VARIANTEN.supabase.webhook, VARIANTEN.postgre.webhook], ['kurs-community', 'kurs-community-pg']);
	const live = n => VORLAGE.nodes.find(x => x.name === n);
	assert.equal(live('Community-API').parameters.path, VARIANTEN.supabase.webhook);
	assert.equal(live('Community laden').parameters.url, 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/kurs_community?select=*&order=erstellt.asc&limit=' + K.LIMIT);
});

// ===== Workflow im Simulator =====
const ANNA = TIDS[0], BEN = TIDS[1];
const JETZT = Date.now();

test('Workflow PostgreSQL (PGlite): Liste, Frage, Antwort, Nachricht, Verbesserung, Grenzen, Datenbankfehler', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into kurs_community (eintrag_id, art, frage_id, modul, teilnehmer_id, kurscode, name, autor_typ, text, status, erstellt) values
		('c_f1', 'frage', null, 'Modul 1.1', '${BEN}', 'MOMENTUM26', 'Ben', 'teilnehmer', 'Wie geht der Trigger?', 'sichtbar', now() - interval '2 days'),
		('c_a1', 'antwort', 'c_f1', 'Modul 1.1', null, null, 'Timo', 'dozent', 'So geht das.', 'sichtbar', now() - interval '1 day'),
		('c_f2', 'frage', null, 'Allgemein', '${BEN}', 'MOMENTUM26', 'Ben', 'teilnehmer', 'Versteckt', 'versteckt', now()),
		('c_n1', 'nachricht', null, 'Allgemein', '${ANNA}', 'MOMENTUM26', 'Anna', 'teilnehmer', 'Privat an Dozent', 'privat', now() - interval '3 hours'),
		('c_n2', 'nachricht', null, 'Allgemein', '${BEN}', 'MOMENTUM26', 'Ben', 'teilnehmer', 'Ben privat', 'privat', now())`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const fragen = async body => {
		const r = await ausfuehren(wf, { body, antworten: {}, kontext: { $execution: { mode: 'webhook' } }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
		return { code: r.code || 200, antwort: r.antwort, telegram: r.anfragen.filter(a => a.knoten === 'Telegram an Timo') };
	};
	const basis = { teilnehmer_id: ANNA, kurscode: 'MOMENTUM26', name: 'Anna Muster' };

	// Liste: wie der alte Code mit denselben Zeilen (sichtbare Fragen mit Antworten, nur die eigenen Nachrichten)
	const l = await fragen({ ...basis, aktion: 'liste' });
	const zeilen = (await pg.query('select * from kurs_community order by erstellt')).rows.map(z => JSON.parse(JSON.stringify(z)));
	assert.deepEqual(l, { code: 200, antwort: K.pruefen({ ...basis, aktion: 'liste' }, zeilen).antwort, telegram: [] });
	assert.deepEqual(l.antwort.fragen.map(f => [f.id, f.antworten.map(a => [a.id, a.name, a.dozent])]), [['c_f1', [['c_a1', 'Timo', true]]]]);
	assert.deepEqual(l.antwort.nachrichten.map(x => x.id), ['c_n1']);

	// Frage: gespeichert, Telegram mit dem Text, Antwort mit der neuen ID
	const f = await fragen({ ...basis, aktion: 'frage', modul: 'Modul 1.2', text: 'Wo finde ich die Production URL?' });
	assert.equal(f.code, 200);
	assert.match(f.antwort.id, /^c_[0-9a-z]+[0-9a-f]{6}$/);
	const neu = (await pg.query('select * from kurs_community where eintrag_id = $1', [f.antwort.id])).rows[0];
	assert.deepEqual([neu.art, neu.status, neu.modul, neu.name, neu.teilnehmer_id, neu.kurscode, neu.autor_typ, neu.erledigt], ['frage', 'sichtbar', 'Modul 1.2', 'Anna', ANNA, 'MOMENTUM26', 'teilnehmer', false]);
	assert.ok(Math.abs(new Date(neu.erstellt) - JETZT) < 60e3, 'erstellt = jetzt (Vorgabe der Tabelle)');
	assert.equal(f.telegram.length, 1);
	assert.equal(f.telegram[0].chatId, '1535402553');
	assert.match(f.telegram[0].text, /^💬 Neue Frage in der Kurs-Community \(Modul 1\.2\) von Anna:\n\nWo finde ich die Production URL\?\n\nBeantworten im Team-Portal: https:/);
	// Antwort auf eine sichtbare Frage übernimmt deren Modul; auf eine versteckte gibt es 404
	const a = await fragen({ ...basis, aktion: 'antwort', frage_id: 'c_f1', text: 'Danke, hat geklappt!' });
	assert.equal((await pg.query('select frage_id, modul, art from kurs_community where eintrag_id = $1', [a.antwort.id])).rows[0].modul, 'Modul 1.1');
	const weg = await fragen({ ...basis, aktion: 'antwort', frage_id: 'c_f2', text: 'Danke, hat geklappt!' });
	assert.deepEqual([weg.code, weg.antwort, weg.telegram], [404, { ok: false, fehler: 'Diese Frage gibt es nicht mehr.' }, []]);
	// Nachricht an den Dozenten ist privat
	const n = await fragen({ ...basis, aktion: 'nachricht', text: 'Ich komme morgen später.' });
	assert.equal((await pg.query('select status from kurs_community where eintrag_id = $1', [n.antwort.id])).rows[0].status, 'privat');
	// Verbesserung → team_vorschlaege (stimmen als leere Liste)
	const v = await fragen({ ...basis, aktion: 'verbesserung', art: 'fehler', modul: 'Modul 1.1', schritt: 'Level 3', seite: 'modul-1-1', text: 'Der Weiter-Knopf geht nicht.' });
	assert.match(v.antwort.id, /^v_/);
	const vs = (await pg.query('select * from team_vorschlaege where vorschlag_id = $1', [v.antwort.id])).rows[0];
	assert.deepEqual([vs.titel, vs.bereich, vs.status, vs.autor, vs.stimmen], ['🐞 Fehler im Kurs: Der Weiter-Knopf geht nicht.', 'Kurs & Teilnehmer', 'neu', 'kurs:Anna', []]);
	assert.match(vs.text, /\*\*Stelle:\*\* Modul 1\.1 · Level 3\n\*\*Seite:\*\* modul-1-1/);
	assert.match(v.telegram[0].text, /^🐞 Fehler im Kurs gemeldet von Anna \(Modul 1\.1 · Level 3\)/);
	// Prüfungen: falscher Kurscode, ohne Teilnehmer-ID, zu kurz, unbekannte Aktion → nichts gespeichert, kein Telegram
	const vorher = (await pg.query('select count(*)::int as n from kurs_community')).rows[0].n;
	const codes = [];
	for (const b of [{ ...basis, kurscode: 'FALSCH' }, { kurscode: 'MOMENTUM26' }, { ...basis, aktion: 'frage', text: 'kurz' }, { ...basis, aktion: 'frage', name: 'A', text: 'lang genug hier' }, { ...basis, aktion: 'loeschen', text: 'lang genug hier' }, '{kaputt']) {
		const r = await fragen(b);
		assert.deepEqual(r.telegram, []);
		codes.push(r.code);
	}
	assert.deepEqual(codes, [403, 400, 400, 400, 400, 400]);
	assert.equal((await pg.query('select count(*)::int as n from kurs_community')).rows[0].n, vorher);
	// Höchstens 15 Beiträge je Tag und Person (Ben hat schon 2 von heute bzw. gestern; 13 weitere → beim 16. 429)
	await pg.exec(`insert into kurs_community (eintrag_id, art, teilnehmer_id, name, text, status) select 'c_viel' || i, 'frage', '${BEN}', 'Ben', 'viel', 'sichtbar' from generate_series(1, 13) i`);
	assert.equal((await fragen({ ...basis, teilnehmer_id: BEN, aktion: 'frage', text: 'noch eine Frage' })).code, 429);

	// Speichern scheitert (Tabelle fehlt): verständliche Meldung, kein Telegram
	await pg.exec('alter table team_vorschlaege rename to team_vorschlaege_weg');
	const s = await fragen({ ...basis, aktion: 'verbesserung', text: 'Idee für den Kurs' });
	assert.equal(s.antwort.ok, false);
	assert.ok(s.code >= 400, 'Fehlercode ' + s.code);
	assert.ok(s.antwort.fehler, 'Fehlertext');
	assert.deepEqual(s.telegram, []);
	// Laden scheitert: verständliche Meldung statt Abbruch
	await pg.exec('alter table kurs_community rename to kurs_community_weg');
	const x = await fragen({ ...basis, aktion: 'liste' });
	assert.equal(x.antwort.ok, false);
	assert.ok(x.code >= 400 && x.antwort.fehler, 'Fehler beim Laden: ' + JSON.stringify(x));
});

test('Workflow Supabase: Aufrufe wie vorher (GET kurs_community, POST in die Tabelle), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'kurs-community-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const ZEILEN = [{ eintrag_id: 'c_f1', art: 'frage', modul: 'Allgemein', teilnehmer_id: BEN, name: 'Ben', autor_typ: 'teilnehmer', text: 'Frage?', status: 'sichtbar', erstellt: '2026-12-01T10:00:00+00:00' }];
	const antworten = { 'Community laden': () => ZEILEN, 'Beitrag speichern': () => [{ statusCode: 201, body: '' }] };
	const basis = { teilnehmer_id: ANNA, kurscode: 'MOMENTUM26', name: 'Anna Muster' };
	const l = await ausfuehren(wf, { body: { ...basis, aktion: 'liste' }, antworten, kontext: { $execution: { mode: 'webhook' } } });
	const g = l.anfragen.find(a => a.knoten === 'Community laden');
	assert.equal(g.methode, 'GET');
	assert.match(g.url, /^https:\/\/llhwmzhvhluamxwemaqx\.supabase\.co\/rest\/v1\/kurs_community\?/);
	assert.match(g.url, /order=erstellt\.asc/);
	assert.match(g.url, /limit=2000/);
	assert.deepEqual(l.antwort, K.pruefen({ ...basis, aktion: 'liste' }, ZEILEN).antwort);
	const f = await ausfuehren(wf, { body: { ...basis, aktion: 'antwort', frage_id: 'c_f1', text: 'Meine Antwort dazu' }, antworten, kontext: { $execution: { mode: 'webhook' } } });
	const p = f.anfragen.find(a => a.knoten === 'Beitrag speichern');
	assert.deepEqual([p.methode, p.url.replace(/\?.*$/, '')], ['POST', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/kurs_community']);
	const pb = typeof p.body === 'string' ? JSON.parse(p.body) : p.body;
	assert.deepEqual([pb.art, pb.frage_id, pb.eintrag_id, p.prefer], ['antwort', 'c_f1', f.antwort.id, 'return=minimal']);
	assert.equal(f.anfragen.filter(a => a.knoten === 'Telegram an Timo').length, 1);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { body: { ...basis, aktion: 'liste' }, antworten, kontext: { $execution: { mode: 'webhook' } } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'kurs-community-weiche' });
});

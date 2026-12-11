// Tests für team/n8n/C_KursAnfrage.js und den Workflow „KURS: Anfragen von der Kursseite (Zugang + Angebot)“ in beiden Varianten
// (team/n8n/bauen-kurs-anfrage.mjs). Start: npm run test:team:kurs-anfrage
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/kurs-anfrage.supabase.vorlage.json): „Kurscode prüfen und aufbereiten“
//      läuft in vm mit denselben zufälligen Anfragen und derselben Zeit wie C_KursAnfrage.pruefen.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_aufgaben, team_aufgaben_verlauf) und Supabase (Aufrufe); Data Table und Telegram
//      werden mitgeschrieben.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_KursAnfrage } from '../n8n/C_KursAnfrage.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-kurs-anfrage.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const K = C_KursAnfrage;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/kurs-anfrage.supabase.vorlage.json', import.meta.url), 'utf8'));
const live = n => VORLAGE.nodes.find(x => x.name === n);
const ALT = live('Kurscode prüfen und aufbereiten').parameters.jsCode;
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

const altLaufen = (items, jetzt) => {
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };
	return lauf(() => vm.runInNewContext('(function(){\n' + ALT + '\n})()', {
		$input: { all: () => items.map(json => ({ json })) }, JSON, String, Number, Object, RegExp, Math, Date: FesteZeit
	}).map(i => i.json));
};

const zufall = saat => {
	let s = saat >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	return { r, eins: l => l[Math.floor(r() * l.length)] };
};
const anfrage = ({ r, eins }) => {
	const b = {};
	const feld = (k, werte, p = 0.8) => { if (r() < p) b[k] = eins(werte); };
	feld('kurscode', ['MOMENTUM26', 'momentum26', ' MOMENTUM26 ', 'MOMENTUM 26', 'FALSCH', '', null], 0.95);
	feld('typ', ['zugang', 'angebot', 'zugang', 'sonst', ''], 0.95);
	feld('einwilligung', [true, true, 'true', false, 1], 0.95);
	feld('email', ['Anna@Example.ORG ', 'ben@example.org', 'kein-at', 'a@b.c', '<x>@example.org', 'x'.repeat(210) + '@example.org'], 0.95);
	feld('kurs', ['Modul 1.2', 'Modul 1.3', '', '<b>Modul</b>', 'k'.repeat(70)]);
	feld('name', ['Anna Muster', '', 'n'.repeat(120), '<script>']);
	for (const k of ['firma', 'telefon', 'mitarbeitende', 'server', 'lokale_ki', 'betreuung', 'zeitrahmen', 'nachricht', 'teilnehmer_id'])
		feld(k, ['', 'Wert ' + k, ' <i>x</i> ', 'z'.repeat(1600), 42, null], 0.5);
	return eins([{ body: b }, { body: b }, { body: b }, b, { body: null, ...b }, {}]);
};

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Kurscode prüfen und aufbereiten (3000 zufällige Fälle)', () => {
	const z = zufall(8122026), { r } = z;
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		const jetzt = Date.parse('2026-12-08T10:00:00Z') + Math.floor(r() * 1e9);
		const items = Array.from({ length: 1 + Math.floor(r() * 3) }, () => anfrage(z));
		const alt = altLaufen(items, jetzt);
		assert.deepEqual(lauf(() => K.pruefen(items, jetzt)), alt, 'Fall ' + n);
		const art = alt.length ? alt.map(a => a.typ).join('+') : 'keine';
		arten[art] = (arten[art] || 0) + 1;
	}
	for (const k of ['keine', 'zugang', 'angebot', '+']) assert.ok(Object.keys(arten).some(a => a.includes(k)), k + ': genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel, Knoten wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_KursAnfrage.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.K = C_KursAnfrage;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-kurs-anfrage');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_KursAnfrage eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
	}
	assert.deepEqual([VARIANTEN.supabase.webhook, VARIANTEN.postgre.webhook], ['kurs-anfrage', 'kurs-anfrage-pg']);
	assert.equal(live('Anfrage von der Kursseite').parameters.path, VARIANTEN.supabase.webhook);
	const t = live('In Anfragen-Tabelle speichern').parameters;
	assert.equal(t.dataTableId.value, K.ANFRAGEN);
	assert.deepEqual(Object.keys(t.columns.value), K.SPALTEN);
	assert.deepEqual(Object.values(t.columns.value), K.SPALTEN.map(s => '={{ $json.' + s + ' }}'));
});

// ===== Workflow im Simulator =====
const START = 'Anfrage von der Kursseite';
const GUELTIG = { kurscode: 'MOMENTUM26', typ: 'zugang', einwilligung: true, email: 'Anna@Example.org', name: 'Anna Muster', kurs: 'Modul 1.2', firma: 'Muster GmbH', teilnehmer_id: 't_abc', nachricht: 'Bitte freischalten' };

test('Workflow PostgreSQL (PGlite): Data Table, Telegram, Portal-Aufgabe und Verlauf; ungültig: nichts; Datenbankfehler: Abbruch', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const senden = body => ausfuehren(wf, { body, start: START, antworten: {}, kontext: { $execution: { mode: 'webhook' } }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const r = await senden(GUELTIG);
	const zeilen = r.anfragen.filter(a => a.knoten === 'In Anfragen-Tabelle speichern');
	assert.equal(zeilen.length, 1);
	assert.equal(zeilen[0].tabelle, K.ANFRAGEN);
	const [erwartet] = K.pruefen([{ body: GUELTIG }], Date.parse(zeilen[0].zeile.eingegangen));
	assert.deepEqual(zeilen[0].zeile, Object.fromEntries(K.SPALTEN.map(s => [s, erwartet[s]])));
	assert.equal(zeilen[0].zeile.email, 'anna@example.org');
	const tg = r.anfragen.filter(a => a.knoten === 'Kursleitung per Telegram informieren');
	assert.deepEqual(tg.map(x => [x.chatId, x.text]), [['1535402553', erwartet.telegram_text]]);
	const A = (await pg.query('select * from team_aufgaben')).rows;
	assert.equal(A.length, 1);
	assert.deepEqual([A[0].aufgabe_id, A[0].titel, A[0].status, A[0].prio, A[0].verantwortlich, A[0].erstellt_von, A[0].label, A[0].projekt, A[0].agent_geeignet],
		[erwartet.aufgabe.aufgabe_id, 'Kurs-Zugang freischalten: anna@example.org', 'Offen', 1, 'm_timo', 'agent-claude', 'Kurs', 'Kurs Modul 1', false]);
	assert.match(A[0].beschreibung, /- \*\*Firma:\*\* Muster GmbH/);
	const V = (await pg.query('select * from team_aufgaben_verlauf')).rows;
	assert.deepEqual(V.map(v => [v.aufgabe_id, v.autor, v.art, v.text]), [[A[0].aufgabe_id, 'agent-claude', 'kommentar', '@Timo neue Zugangsanfrage aus dem Kurs von anna@example.org.']]);

	// Angebot: anderer Titel und Text
	await senden({ ...GUELTIG, typ: 'angebot', email: 'ben@example.org', server: 'Hetzner' });
	assert.deepEqual((await pg.query("select titel from team_aufgaben where titel like 'Kurs-Angebot%'")).rows.map(x => x.titel), ['Kurs-Angebotsanfrage: ben@example.org']);

	// Ungültig (ohne Einwilligung, falscher Kurscode, kaputte E-Mail): nichts gespeichert, kein Telegram
	for (const b of [{ ...GUELTIG, einwilligung: false }, { ...GUELTIG, kurscode: 'FALSCH' }, { ...GUELTIG, email: 'kaputt' }, { ...GUELTIG, typ: 'sonst' }]) {
		const u = await senden(b);
		assert.deepEqual(u.anfragen.map(a => a.knoten), [], JSON.stringify(b));
	}
	assert.equal((await pg.query('select count(*)::int as n from team_aufgaben')).rows[0].n, 2);

	// Verlauf scheitert: Abbruch mit Meldung (Fehler-Workflow meldet), Aufgabe ist da
	await pg.exec('alter table team_aufgaben_verlauf rename to team_aufgaben_verlauf_weg');
	await assert.rejects(senden({ ...GUELTIG, email: 'cem@example.org' }), /Portal-Verlauf \(cem@example\.org\) konnte nicht angelegt werden/);
	assert.equal((await pg.query("select count(*)::int as n from team_aufgaben where titel like '%cem@%'")).rows[0].n, 1);
	// Aufgabe scheitert: Abbruch, Verlauf wird gar nicht erst versucht
	await pg.exec('alter table team_aufgaben rename to team_aufgaben_weg');
	let gelaufen = null;
	await assert.rejects(ausfuehren(wf, { body: { ...GUELTIG, email: 'dora@example.org' }, start: START, antworten: {}, kontext: { $execution: { mode: 'webhook' } },
		datenbank: async (sql, params) => { gelaufen = sql; return (await pg.query(sql, params)).rows; } }), /Portal-Aufgabe \(dora@example\.org\) konnte nicht angelegt werden/);
	assert.match(gelaufen, /team_aufgaben\b/);
	assert.doesNotMatch(gelaufen, /team_aufgaben_verlauf/);
});

test('Workflow Supabase: POST team_aufgaben und team_aufgaben_verlauf wie vorher, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'kurs-anfrage-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const antworten = { 'Portal-Aufgabe anlegen': () => [{ statusCode: 201, body: '' }], 'Portal-Verlauf anlegen': () => [{ statusCode: 201, body: '' }] };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { body: GUELTIG, start: START, antworten, kontext: { $execution: { mode: 'webhook' } } });
	const post = r.anfragen.filter(a => a.methode).map(a => [a.knoten, a.methode, a.url, a.prefer, JSON.parse(a.body)]);
	const [e] = K.pruefen([{ body: GUELTIG }], Date.parse(post[0][4].erstellt));
	assert.deepEqual(post, [
		['Portal-Aufgabe anlegen', 'POST', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_aufgaben', 'return=minimal', e.aufgabe],
		['Portal-Verlauf anlegen', 'POST', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_aufgaben_verlauf', 'return=minimal', e.verlauf]
	]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { body: GUELTIG, start: START, antworten, kontext: { $execution: { mode: 'webhook' } } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch; sonst sofort { ok: true }', async () => {
	await webhookWeichePruefen(sdkBauen, { body: GUELTIG, kontext: { $execution: { mode: 'webhook' } } }, { name: 'kurs-anfrage-weiche' });
	// gewählte Variante: die Kursseite bekommt wie bisher sofort { ok: true } (vor Tabelle, Telegram und Portal-Aufgabe)
	const TMP = mkdtempSync(join(tmpdir(), 'kurs-anfrage-ok-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { body: { kaputt: true }, kontext: { $execution: { mode: 'webhook' } } });
	assert.deepEqual([r.code, r.antwort], [200, { ok: true }]);
});

// Tests für team/n8n/C_StoerungsWaechter.js und den Workflow „KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe)“ in beiden
// Varianten (team/n8n/bauen-stoerungswaechter.mjs). Start: npm run test:team:stoerungswaechter
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/stoerungswaechter.supabase.vorlage.json): „Störungen erkennen“ läuft
//      in vm mit denselben zufälligen Chatfragen, demselben Stand, derselben Zeit und demselben Zufall wie C_StoerungsWaechter.pruefen.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_aufgaben, team_aufgaben_verlauf, team_vorschlaege) und Supabase (Aufrufe);
//      zeitgesteuert (Stand in den statischen Daten) und von Hand gestartet (letzte TEST_STUNDEN Stunden).
//   3. Weiche: nur die gewählte Variante läuft (die andere liest, meldet und schreibt nichts, Stand bleibt), fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_StoerungsWaechter } from '../n8n/C_StoerungsWaechter.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-stoerungswaechter.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const S = C_StoerungsWaechter;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/stoerungswaechter.supabase.vorlage.json', import.meta.url), 'utf8'));
const live = n => VORLAGE.nodes.find(x => x.name === n);
const ALT = live('Störungen erkennen').parameters.jsCode;
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

const zufallsquelle = saat => {
	let s = saat >>> 0;
	return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};

// Alter Code: Zeilen kommen aus $('Chatfragen lesen'), Stand aus $getWorkflowStaticData, Zeit aus Date, Zufall aus Math.random
const altLaufen = (zeilen, letzteId, jetzt, saat) => {
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };
	const st = letzteId === undefined ? {} : { letzteId };
	const M = Object.create(Math); M.random = zufallsquelle(saat);
	const items = lauf(() => vm.runInNewContext('(function(){\n' + ALT + '\n})()', {
		$: name => { assert.equal(name, 'Chatfragen lesen'); return { all: () => zeilen.map(json => ({ json })) }; },
		$getWorkflowStaticData: () => st, JSON, String, Number, Object, RegExp, Set, Math: M, Date: FesteZeit
	}));
	return items && items.fehler ? items : { letzteId: st.letzteId, meldungen: items.map(i => i.json) };
};

const chatzeilen = r => {
	const eins = l => l[Math.floor(r() * l.length)];
	const FRAGEN = ['Wie geht es weiter?', 'Der Button geht nicht', 'Login funktioniert nicht mehr', 'ich kann nicht speichern', 'Seite lädt nicht',
		'Fehler 404 beim Öffnen', 'Danke, alles klar', 'Ein Vorschlag: größere Schrift', 'Tippfehler in Schritt 3', 'Das ist unklar formuliert',
		'Es wäre schön, wenn es Videos gäbe', 'Feedback: super Kurs', 'nichts passiert beim Klick, besser wäre ein Hinweis', '  viel   Leerraum \n hier ',
		'x'.repeat(900) + ' kaputt', '', null, 42];
	const n = Math.floor(r() * 8);
	const basis = Date.parse('2026-12-01T00:00:00Z');
	return Array.from({ length: n }, (_, i) => {
		const z = {};
		const feld = (k, werte, p = 0.8) => { if (r() < p) z[k] = eins(werte); };
		feld('id', [i + 1, i + 1, i + 3, String(i + 2), null, 'x'], 0.95);
		feld('frage', FRAGEN, 0.95);
		feld('antwort', ['Versuch es nochmal.', '', 'a'.repeat(500), null]);
		feld('teilnehmer_id', ['t_1', 't_2', '', null], 0.6);
		feld('session_id', ['s_1', 's_2'], 0.4);
		feld('name', ['Anna Muster', 'Ben', '  ', '', null]);
		feld('kurs', ['Modul 1.2', 'Modul 1.3', '']);
		feld('schritt', ['Level 1 · Zugang', 'Level 3', '']);
		feld('zeitpunkt', [new Date(basis + Math.floor(r() * 6e8)).toISOString(), '', 'kaputt', null]);
		return z;
	}).concat(r() < 0.1 ? [{}] : []);
};

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Störungen erkennen (3000 zufällige Fälle)', () => {
	const r = zufallsquelle(8122026);
	const arten = { start: 0, leer: 0, stoerung: 0, idee: 0 };
	for (let n = 0; n < 3000; n++) {
		const zeilen = chatzeilen(r);
		const letzteId = r() < 0.1 ? undefined : Math.floor(r() * 4);
		const jetzt = Date.parse('2026-12-08T07:00:00Z') + Math.floor(r() * 1e9);
		const saat = Math.floor(r() * 1e9);
		const alt = altLaufen(zeilen, letzteId, jetzt, saat);
		assert.deepEqual(lauf(() => S.pruefen(zeilen, letzteId, jetzt, zufallsquelle(saat))), alt, 'Fall ' + n);
		if (letzteId === undefined) arten.start++;
		else if (!alt.meldungen.length) arten.leer++;
		for (const m of alt.meldungen || []) arten[m.ops[0].pfad === 'team_vorschlaege' ? 'idee' : 'stoerung']++;
	}
	for (const [k, v] of Object.entries(arten)) assert.ok(v > 50, k + ': genug Fälle (' + JSON.stringify(arten) + ')');
});

test('testStand: größte id unter den Zeilen, die älter als TEST_STUNDEN sind', () => {
	const jetzt = Date.parse('2026-12-08T10:00:00Z');
	const vor = h => new Date(jetzt - h * 3600e3).toISOString();
	assert.equal(S.testStand([{ id: 1, zeitpunkt: vor(5) }, { id: 4, zeitpunkt: vor(3) }, { id: 5, zeitpunkt: vor(1) }, { id: 6, zeitpunkt: vor(0.1) }], jetzt), 4);
	assert.equal(S.testStand([{ id: 7, zeitpunkt: vor(1) }], jetzt), 0);
	assert.equal(S.testStand([{ id: 3, zeitpunkt: 'kaputt' }, { id: 2 }, {}], jetzt), 3, 'ohne gültige Zeit gilt eine Zeile als alt');
	assert.equal(S.testStand([], jetzt), 0);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel, Knoten wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_StoerungsWaechter.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, Set });
	vm.runInContext(lib + '\nthis.S = C_StoerungsWaechter;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-stoerungswaechter');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_StoerungsWaechter eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
	}
	assert.equal(live('Chatfragen lesen').parameters.dataTableId.value, S.CHATFRAGEN);
	assert.deepEqual(live('Täglich 8 Uhr').parameters.rule, { interval: [{ field: 'days', triggerAtHour: 8 }] });
	assert.ok(ALT.includes(S.STOERUNG.toString()) && ALT.includes(S.IDEE.toString()), 'Muster wie live');
});

// ===== Workflow im Simulator =====
const START = 'Täglich 8 Uhr';
const JETZT = Date.now();
const vorStd = h => new Date(JETZT - h * 3600e3).toISOString();
const CHAT = [
	{ id: 10, frage: 'Hallo', name: 'Alt', kurs: 'Modul 1.2', zeitpunkt: vorStd(30) },
	{ id: 11, frage: 'Der Login geht nicht', antwort: 'Versuch es nochmal.', teilnehmer_id: 't_anna', name: 'Anna Muster', kurs: 'Modul 1.2', schritt: 'Level 1', zeitpunkt: vorStd(1) },
	{ id: 12, frage: 'Danke', teilnehmer_id: 't_anna', name: 'Anna Muster', kurs: 'Modul 1.2', schritt: 'Level 1', zeitpunkt: vorStd(0.9) },
	{ id: 13, frage: 'Ein Vorschlag: größere Schrift', antwort: 'Gute Idee!', teilnehmer_id: 't_ben', name: 'Ben Beispiel', kurs: 'Modul 1.3', schritt: 'Level 2', zeitpunkt: vorStd(0.5) }
];

// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weiche); Standard: die Variante des Workflows (w)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });
const ohneWahl = L => L.filter(a => a.knoten !== 'Datenbank-Wahl lesen');
const simulieren = (wf, { zeilen, statisch, modus = 'production', datenbank, antworten = {}, w = datenbank ? 'postgre' : 'supabase' }) => ausfuehren(wf, {
	start: START, datenbank,
	antworten: { ...WAHL(w), 'Chatfragen lesen': () => zeilen, ...antworten },
	kontext: { $getWorkflowStaticData: () => statisch, $execution: { mode: modus } }
});

test('Workflow PostgreSQL (PGlite): erster Lauf nur Startpunkt, dann Aufgabe + Verlauf + Vorschlag, nichts doppelt; Handstart; Fehler', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	const datenbank = async (sql, params) => (await pg.query(sql, params)).rows;
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const zaehlen = async tab => (await pg.query('select count(*)::int as n from ' + tab)).rows[0].n;

	// Erster Lauf: nur Startpunkt
	const statisch = {};
	let r = await simulieren(wf, { zeilen: CHAT.slice(0, 1), statisch, datenbank });
	assert.deepEqual(statisch, { letzteId: 10 });
	assert.deepEqual(ohneWahl(r.anfragen).filter(a => a.knoten !== 'Chatfragen lesen'), []);

	// Zweiter Lauf: Störung von Anna, Idee von Ben
	r = await simulieren(wf, { zeilen: CHAT, statisch, datenbank });
	assert.deepEqual(statisch, { letzteId: 13 });
	const tg = r.anfragen.filter(a => a.knoten === 'Telegram an Timo');
	assert.deepEqual(tg.map(x => x.chatId), ['1535402553', '1535402553']);
	assert.match(tg[0].text, /^⚠️ Mögliche Störung im Kurs\nAnna Muster · Modul 1\.2 · Schritt: Level 1\n\n• .*Der Login geht nicht  ⚠️\n• .*Danke\n\nAntwort des Assistenten:\n• Assistent: Versuch es nochmal\./);
	assert.match(tg[1].text, /^💡 Verbesserungsidee aus dem Kurs-Chat\nBen · Modul 1\.3 · Level 2\n\nEin Vorschlag: größere Schrift/);
	const A = (await pg.query('select * from team_aufgaben')).rows;
	assert.deepEqual(A.map(a => [a.titel, a.status, a.prio, a.label, a.projekt, a.verantwortlich, a.agent_geeignet]),
		[['Störung im Kurs: Der Login geht nicht (Anna Muster)', 'Offen', 1, '🔥 Hohe Prio', 'Kurs Modul 1', 'agent-claude', true]]);
	const V = (await pg.query('select * from team_aufgaben_verlauf')).rows;
	assert.deepEqual(V.map(v => [v.aufgabe_id, v.autor, v.art, v.text]), [[A[0].aufgabe_id, 'agent-claude', 'status', 'Automatisch angelegt aus dem Kurs-Chat (Störungswächter)']]);
	const VS = (await pg.query('select * from team_vorschlaege')).rows;
	assert.deepEqual(VS.map(v => [v.titel, v.bereich, v.status, v.autor, v.stimmen]), [['💡 Kurs-Idee (Chat): Ein Vorschlag: größere Schrift', 'Kurs & Teilnehmer', 'neu', 'kurs:Ben', []]]);
	assert.equal(r.ausgaben['Schreiben prüfen'][0].json.geschrieben, 3);

	// Dritter Lauf ohne neue Zeilen: nichts
	r = await simulieren(wf, { zeilen: CHAT, statisch, datenbank });
	assert.deepEqual(ohneWahl(r.anfragen).map(a => a.knoten), ['Chatfragen lesen']);
	// Leere Tabelle (alwaysOutputData → ein leeres Item): nichts, Stand bleibt
	r = await simulieren(wf, { zeilen: [], statisch, datenbank });
	assert.deepEqual([ohneWahl(r.anfragen).map(a => a.knoten), statisch], [['Chatfragen lesen'], { letzteId: 13 }]);

	// Handstart: Fragen der letzten 2 Stunden, Stand bleibt unberührt
	const hand = { letzteId: 13 };
	r = await simulieren(wf, { zeilen: CHAT, statisch: hand, modus: 'test', datenbank });
	assert.deepEqual(hand, { letzteId: 13 });
	assert.equal(r.anfragen.filter(a => a.knoten === 'Telegram an Timo').length, 2);
	assert.deepEqual([await zaehlen('team_aufgaben'), await zaehlen('team_aufgaben_verlauf'), await zaehlen('team_vorschlaege')], [2, 2, 2]);

	// Datenbankfehler: Abbruch mit Meldung (Fehler-Workflow meldet)
	await pg.exec('alter table team_vorschlaege rename to team_vorschlaege_weg');
	await assert.rejects(simulieren(wf, { zeilen: CHAT, statisch: { letzteId: 12 }, datenbank }), /Im Portal anlegen \(team_vorschlaege\): /);
});

test('Workflow Supabase: POST je Op wie vorher, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'stoerungswaechter-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const antworten = { 'Aufgabe im Portal anlegen': () => [{ statusCode: 201, body: '' }] };
	const r = await simulieren(workflowLaden(join(TMP, 'sb.gen.js')), { zeilen: CHAT, statisch: { letzteId: 10 }, antworten });
	const post = r.anfragen.filter(a => a.methode).map(a => [a.methode, a.url, a.prefer, JSON.parse(a.body)]);
	const aufgabe = post[0][3];
	const e = S.pruefen(CHAT, 10, Date.parse(aufgabe.erstellt), () => 0);
	const ops = e.meldungen.flatMap(m => m.ops);
	const ohneIds = b => { const c = { ...b }; delete c.aufgabe_id; delete c.vorschlag_id; return c; };
	assert.deepEqual(post.map(([m, u, p, b]) => [m, u, p, ohneIds(b)]), ops.map(o => ['POST', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/' + o.pfad, 'return=minimal', ohneIds(o.body)]));
	assert.equal(post[1][3].aufgabe_id, aufgabe.aufgabe_id, 'Verlauf gehört zur Aufgabe');
	await assert.rejects(simulieren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { zeilen: CHAT, statisch: { letzteId: 10 }, antworten }), /VORLÄUFIG gesperrt/);
});

test('Weiche: nur die gewählte Variante liest, meldet und schreibt; Stand bleibt; fehlende Wahl bricht ab', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'stoerungswaechter-weiche-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	const antworten = { 'Aufgabe im Portal anlegen': () => [{ statusCode: 201, body: '' }] };
	for (const [wf, eigene, andere] of [[workflowLaden(join(TMP, 'sb.gen.js')), 'supabase', 'postgre'], [workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const statisch = { letzteId: 10 };
		const still = await simulieren(wf, { zeilen: CHAT, statisch, datenbank: nieDatenbank, antworten, w: andere });
		assert.deepEqual([still.anfragen.map(a => a.knoten), statisch], [['Datenbank-Wahl lesen'], { letzteId: 10 }], eigene + ' bei Wahl ' + andere);
		await assert.rejects(simulieren(wf, { zeilen: CHAT, statisch, datenbank: nieDatenbank, antworten: { ...antworten, 'Datenbank-Wahl lesen': () => [] } }), /Datenbank-Wahl fehlt/);
	}
	const statisch = { letzteId: 13 };
	const weiter = await simulieren(workflowLaden(join(TMP, 'sb.gen.js')), { zeilen: CHAT, statisch, antworten, w: 'supabase' });
	assert.deepEqual(weiter.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen', 'Chatfragen lesen']);
});

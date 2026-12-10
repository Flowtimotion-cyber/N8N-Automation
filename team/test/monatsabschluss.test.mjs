// Tests für team/n8n/C_Monatsabschluss.js und den Workflow „TEAM: Monatsabschluss Arbeitszeit“ in beiden Varianten
// (team/n8n/bauen-monatsabschluss.mjs). Start: npm run test:team:monatsabschluss
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/monatsabschluss.supabase.vorlage.json): „Monat prüfen“ läuft in vm mit
//      denselben zufälligen Portaldaten und Zeiten (Tag 1–12, auch im Januar und um Mitternacht) wie C_Monatsabschluss.pruefen.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_laden, team_abrechnung) und Supabase (Aufrufe); WhatsApp bleibt aus.
//   3. Weiche: nur die gewählte Variante läuft (die andere liest, speichert und sendet nichts), fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_Monatsabschluss } from '../n8n/C_Monatsabschluss.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-monatsabschluss.mjs';
import { TELEGRAM_CHAT } from '../n8n/bauen-wochenstand.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const M = C_Monatsabschluss;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/monatsabschluss.supabase.vorlage.json', import.meta.url), 'utf8'));
const live = n => VORLAGE.nodes.find(x => x.name === n);
const ALT = live('Monat prüfen').parameters.jsCode;
const kopie = x => x === undefined || x === null ? x : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };
const festeZeit = jetzt => class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };

const altLaufen = (D, jetzt) => {
	const r = lauf(() => vm.runInNewContext('(function(){\n' + ALT + '\n})()', {
		$: name => { assert.equal(name, 'Team-Daten laden'); return { first: () => ({ json: D }) }; }, JSON, String, Number, Object, Math, RegExp, Date: festeZeit(jetzt)
	}));
	return r && r.fehler ? r : (r.length ? r[0].json : null);
};

const zufallsquelle = saat => {
	let s = saat >>> 0;
	return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};
const portaldaten = (r, vm) => {
	const eins = l => l[Math.floor(r() * l.length)];
	const ids = ['m_timo', 'm_anna', 'm_ben', 'm_clara'];
	const mitglieder = ids.map((id, i) => ({
		mitglied_id: id, name: ['Timo', 'Anna Muster', 'Ben', 'Clara'][i], rolle: i === 0 ? 'admin' : eins(['team', 'admin']),
		telefon: eins(['+491701234567', '', null]), typ: eins(['mensch', 'mensch', 'agent']), status: eins(['aktiv', 'aktiv', 'gesperrt']),
		vertrag_std: eins([20, 30.5, '15', 0, null]), abrechnung_ab: eins(['2026-10-05', '2026-11-01', '', 'kaputt', null, '2025-12-15']),
		startguthaben_min: eins([0, 120, -60, null])
	})).filter(() => r() < 0.9);
	const monate = [vm, vm, vm, '2026-10', '2026-11', '2025-12', '2026-01', '2026-09'];
	const zeiten = Array.from({ length: Math.floor(r() * 12) }, (_, i) => r() < 0.04 ? null : {
		zeit_id: r() < 0.95 ? 'z' + i : '', mitglied_id: eins(ids),
		datum: r() < 0.95 ? eins(monate) + '-' + String(1 + Math.floor(r() * 28)).padStart(2, '0') : eins(['', null, '2026-1-1']),
		minuten: eins([60, 90, 125, 0, '45', null, 480, 600]), status: eins(['freigegeben', 'freigegeben', 'freigegeben', 'eingereicht', 'offen'])
	});
	const abrechnung = ids.filter(() => r() < 0.2).map(id => ({ mitglied_id: id, monat: eins([vm, '2026-10', '2026-11']), soll_min: eins([1200, 0]), ausgezahlt_min: eins([1200, 600]), konto_nachher_min: eins([0, 300, -60]) }));
	return eins([{ mitglieder, zeiten, abrechnung }, { mitglieder, zeiten, abrechnung }, { mitglieder, zeiten }, { mitglieder: mitglieder.concat([null]), zeiten }, {}, null]);
};

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Monat prüfen (3000 zufällige Fälle)', () => {
	const r = zufallsquelle(8122026);
	let abschluss = 0, nurHinweis = 0, nichts = 0;
	for (let n = 0; n < 3000; n++) {
		const [jj, mm] = [r() < 0.3 ? 2027 : 2026, r() < 0.3 ? 1 : 1 + Math.floor(r() * 12)];
		const tag = 1 + Math.floor(r() * 12);
		const jetzt = Date.UTC(jj, mm - 1, tag, Math.floor(r() * 24), Math.floor(r() * 60));
		const vmon = mm === 1 ? (jj - 1) + '-12' : jj + '-' + String(mm - 1).padStart(2, '0');
		const D = portaldaten(r, vmon);
		const alt = altLaufen(D, jetzt);
		assert.deepEqual(lauf(() => M.pruefen(D, jetzt)), alt, 'Fall ' + n);
		if (alt && alt.anzahl) abschluss++; else if (alt && alt.fehlt) nurHinweis++; else nichts++;
	}
	assert.ok(abschluss > 300 && nurHinweis > 100 && nichts > 300, JSON.stringify({ abschluss, nurHinweis, nichts }));
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel, Knoten wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_Monatsabschluss.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.M = C_Monatsabschluss;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-monatsabschluss');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_Monatsabschluss eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
		const json = JSON.parse(readFileSync(new URL('../n8n/out/' + v.json, import.meta.url), 'utf8'));
		for (const name of ['Täglich 8 Uhr (Tag 1–10)', 'Monate abzuschließen?', 'Telegram an Timo (bis WhatsApp läuft)', 'WhatsApp an Timo']) {
			const k = json.nodes.find(x => x.name === name), l = live(name);
			assert.deepEqual([k.parameters, k.onError, k.disabled, k.executeOnce], [l.parameters, l.onError, l.disabled, l.executeOnce], kennung + ': ' + name);
		}
	}
	assert.ok(ALT.includes("'" + M.PORTAL + "' + vm"));
});

// ===== Workflow im Simulator =====
const START = 'Täglich 8 Uhr (Tag 1–10)';
const AM_8_12 = Date.parse('2026-12-08T07:00:00Z');
// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weiche)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });

test('Workflow PostgreSQL (PGlite): Abschluss speichern, Hinweis bei offenen Zeiten, nichts doppelt, nach Tag 10 nichts, Fehler: Abbruch', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, rolle, typ, status, telefon, vertrag_std, abrechnung_ab, startguthaben_min) values
			('m_timo', 'Timo', 'admin', 'mensch', 'aktiv', '+491701234567', null, null, 0),
			('m_anna', 'Anna Muster', 'team', 'mensch', 'aktiv', null, 20, '2026-10-05', 0),
			('m_ben', 'Ben Beispiel', 'team', 'mensch', 'aktiv', null, 10, '2026-10-05', 0);
		insert into team_zeiten (zeit_id, mitglied_id, datum, minuten, kw, status) values
			('z1', 'm_anna', '2026-10-10', 600, '2026-W41', 'freigegeben'), ('z2', 'm_anna', '2026-11-03', 900, '2026-W45', 'freigegeben'),
			('z3', 'm_anna', '2026-11-20', 600, '2026-W47', 'freigegeben'), ('z4', 'm_ben', '2026-11-12', 120, '2026-W46', 'eingereicht'),
			('z5', 'm_ben', '2026-12-01', 60, '2026-W49', 'offen');`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (jetzt = AM_8_12) => ausfuehren(wf, { start: START, antworten: WAHL('postgre'), kontext: { Date: festeZeit(jetzt) }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const telegramm = r => r.anfragen.filter(a => a.knoten === 'Telegram an Timo (bis WhatsApp läuft)');
	const abrechnung = async () => (await pg.query('select abrechnung_id, soll_min, gearbeitet_min, ausgezahlt_min, konto_vorher_min, konto_nachher_min, eintraege, erstellt_von from team_abrechnung order by 1')).rows;
	const PORTAL = M.PORTAL + '2026-11';

	// Anna: abschließen (Oktober 600 von 1200 ausgezahlt, November 1500 gearbeitet, 1200 ausgezahlt, +300 aufs Konto); Ben: Hinweis
	let r = await lauf();
	assert.deepEqual(telegramm(r).map(x => [x.chatId, x.text]), [[TELEGRAM_CHAT, 'Monatsabschluss November 2026\n\n' +
		'Bitte noch freigeben, sonst kann der Monatsnachweis nicht erstellt werden:\n• Ben Beispiel: 1 Einträge (2 Std) noch nicht freigegeben\n\n' +
		'Abgeschlossen, Monatsnachweis als PDF bereit:\n• Anna Muster: 25 Std gearbeitet, 20 Std ausgezahlt, Überstundenkonto +5 Std\n\nIm Team-Portal öffnen:\n' + PORTAL]]);
	assert.deepEqual(await abrechnung(), [{ abrechnung_id: 'm_anna_2026-11', soll_min: 1200, gearbeitet_min: 1500, ausgezahlt_min: 1200, konto_vorher_min: 0, konto_nachher_min: 300, eintraege: 2, erstellt_von: 'automatik' }]);
	assert.equal(r.ausgaben['Speichern prüfen'][0].json.gespeichert, 1);
	assert.equal(r.ende, 'WhatsApp an Timo');

	// Nächster Morgen: Anna ist abgeschlossen, Ben fehlt noch → nur Hinweis (Nein-Zweig), nichts gespeichert
	r = await lauf(AM_8_12 + 864e5);
	assert.equal(r.ausgaben['Speichern prüfen'], undefined);
	assert.match(telegramm(r)[0].text, /^Monatsabschluss November 2026\n\nBitte noch freigeben[\s\S]*Ben Beispiel[^\n]*\n\nIm Team-Portal öffnen:/);
	assert.equal((await abrechnung()).length, 1);

	// Nach Tag 10: nichts
	r = await lauf(Date.parse('2026-12-11T07:00:00Z'));
	assert.deepEqual([telegramm(r), r.ende], [[], 'Monat prüfen']);

	// Ben freigegeben → Ben abgeschlossen (Soll 600, nur 120 gearbeitet: alles ausgezahlt, Konto 0); danach nichts mehr zu tun
	await pg.exec(`update team_zeiten set status = 'freigegeben' where zeit_id = 'z4'`);
	r = await lauf();
	assert.match(telegramm(r)[0].text, /Abgeschlossen, Monatsnachweis als PDF bereit:\n• Ben Beispiel: 2 Std gearbeitet, 2 Std ausgezahlt, Überstundenkonto 0 Std\n/);
	assert.deepEqual((await abrechnung()).map(a => [a.abrechnung_id, a.ausgezahlt_min, a.konto_nachher_min]), [['m_anna_2026-11', 1200, 300], ['m_ben_2026-11', 120, 0]]);
	r = await lauf();
	assert.deepEqual(telegramm(r), []);

	// Speichern scheitert: Abbruch mit Grund, kein Telegram „Abgeschlossen“
	await pg.exec(`delete from team_abrechnung where abrechnung_id = 'm_ben_2026-11'; alter table team_abrechnung add constraint test_kaputt check (gearbeitet_min < 0) not valid`);
	let gesendet = 0;
	await assert.rejects(ausfuehren(wf, { start: START, antworten: { ...WAHL('postgre'), 'Telegram an Timo (bis WhatsApp läuft)': () => [{ ok: !!++gesendet }] }, kontext: { Date: festeZeit(AM_8_12) },
		datenbank: async (sql, params) => (await pg.query(sql, params)).rows }), /Abschlüsse speichern \(m_ben_2026-11\): .*test_kaputt/);
	assert.equal(gesendet, 0);
});

test('Workflow Supabase: rpc/team_laden und POST team_abrechnung je Abschluss, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'monatsabschluss-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const D = {
		mitglieder: [{ mitglied_id: 'm_a', name: 'A', vertrag_std: 10 }, { mitglied_id: 'm_b', name: 'B', vertrag_std: 5 }],
		zeiten: [{ zeit_id: 'z1', mitglied_id: 'm_a', datum: '2026-11-02', minuten: 700, status: 'freigegeben' }, { zeit_id: 'z2', mitglied_id: 'm_b', datum: '2026-11-03', minuten: 60, status: 'freigegeben' }]
	};
	const antworten = { ...WAHL('supabase'), 'Team-Daten laden': () => [D], 'Abschlüsse speichern': () => [{ statusCode: 201, body: '' }] };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: START, antworten, kontext: { Date: festeZeit(AM_8_12) } });
	const e = M.pruefen(D, AM_8_12);
	assert.deepEqual(r.anfragen.filter(a => a.methode).map(a => [a.knoten, a.methode, a.url.replace(/^.*\/rest\/v1\//, ''), a.methode === 'POST' && a.prefer, a.body && JSON.parse(a.body)]), [
		['Team-Daten laden', 'POST', 'rpc/team_laden', 'return=minimal', {}],
		['Abschlüsse speichern', 'POST', 'team_abrechnung', 'return=minimal', e.abschluesse[0]],
		['Abschlüsse speichern', 'POST', 'team_abrechnung', 'return=minimal', e.abschluesse[1]]
	]);
	assert.deepEqual(r.anfragen.filter(a => a.chatId).map(a => a.text), [e.text]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { start: START, antworten, kontext: { Date: festeZeit(AM_8_12) } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: nur die gewählte Variante liest, speichert und sendet, fehlende Wahl bricht ab', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'monatsabschluss-weiche-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	const D = { mitglieder: [{ mitglied_id: 'm_a', name: 'A', vertrag_std: 10 }], zeiten: [{ zeit_id: 'z1', mitglied_id: 'm_a', datum: '2026-11-02', minuten: 700, status: 'freigegeben' }] };
	const daten = { 'Team-Daten laden': () => [D], 'Abschlüsse speichern': () => [{ statusCode: 201, body: '' }] };
	const kontext = { Date: festeZeit(AM_8_12) };
	for (const [wf, eigene, andere] of [[workflowLaden(join(TMP, 'sb.gen.js')), 'supabase', 'postgre'], [workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const still = await ausfuehren(wf, { start: START, antworten: { ...WAHL(andere), ...daten }, kontext, datenbank: nieDatenbank });
		assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ' bei Wahl ' + andere);
		await assert.rejects(ausfuehren(wf, { start: START, antworten: { 'Datenbank-Wahl lesen': () => [], ...daten }, kontext, datenbank: nieDatenbank }), /Datenbank-Wahl fehlt/);
	}
	const weiter = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: START, antworten: { ...WAHL('supabase'), ...daten }, kontext });
	assert.deepEqual(weiter.anfragen.slice(0, 2).map(a => a.knoten), ['Datenbank-Wahl lesen', 'Team-Daten laden']);
});

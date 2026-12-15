// Tests für team/n8n/C_ZeitenFreigabe.js und den Workflow „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe“ in beiden Varianten
// (team/n8n/bauen-zeiten-freigabe.mjs). Start: npm run test:team:zeiten-freigabe
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/zeiten-freigabe.supabase.vorlage.json): „Übersicht bauen“ läuft in vm
//      mit denselben zufälligen Portaldaten und Zeiten (auch um Mitternacht und zum Jahreswechsel) wie C_ZeitenFreigabe.uebersicht.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_laden) und Supabase (Aufruf rpc/team_laden wie live); WhatsApp bleibt aus.
//   3. Weiche: nur die gewählte Variante läuft (die andere liest nichts und sendet nichts), fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_ZeitenFreigabe } from '../n8n/C_ZeitenFreigabe.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-zeiten-freigabe.mjs';
import { TELEGRAM_CHAT } from '../n8n/bauen-wochenstand.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const Z = C_ZeitenFreigabe;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/zeiten-freigabe.supabase.vorlage.json', import.meta.url), 'utf8'));
const live = n => VORLAGE.nodes.find(x => x.name === n);
const ALT = live('Übersicht bauen').parameters.jsCode;
const kopie = x => x === undefined || x === null ? x : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

const altLaufen = (D, jetzt) => {
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };
	const r = lauf(() => vm.runInNewContext('(function(){\n' + ALT + '\n})()', {
		$: name => { assert.equal(name, 'Team-Daten laden'); return { first: () => ({ json: D }) }; }, JSON, String, Number, Object, Math, Date: FesteZeit
	}));
	return r && r.fehler ? r : (r.length ? r[0].json : null);
};

const zufallsquelle = saat => {
	let s = saat >>> 0;
	return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};
const portaldaten = r => {
	const eins = l => l[Math.floor(r() * l.length)];
	const mitglieder = [
		{ mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', telefon: eins(['+491701234567', '', null]) },
		{ mitglied_id: 'm_anna', name: 'Anna Muster', rolle: eins(['admin', 'team']), telefon: eins(['+491709999', null]) },
		{ mitglied_id: 'm_ben', name: 'Ben', rolle: 'team' }, null, { name: 'ohne id' }
	].filter(() => r() < 0.9);
	const kws = ['2025-W52', '2026-W01', '2026-W48', '2026-W49', '2026-W50', '2026-W51', '2026-W53', '', null];
	const zeiten = Array.from({ length: Math.floor(r() * 9) }, (_, i) => r() < 0.05 ? null : {
		zeit_id: r() < 0.95 ? 'z' + i : '',
		mitglied_id: eins(['m_timo', 'm_anna', 'm_ben', 'm_weg']),
		kw: eins(kws), minuten: eins([60, 90, 125, 0, '45', null, 'x', 480]),
		status: eins(['offen', 'eingereicht', 'eingereicht', 'abgelehnt', 'freigegeben', undefined])
	});
	return eins([{ mitglieder, zeiten }, { mitglieder, zeiten }, { mitglieder, zeiten }, { zeiten }, {}, null]);
};

test('Gleichheit mit dem Live-Workflow vom 31.10.2026: Übersicht bauen (3000 zufällige Fälle)', () => {
	const r = zufallsquelle(12082026);
	const zeitpunkte = ['2026-12-11T15:00:00Z', '2026-12-31T23:30:00Z', '2027-01-01T00:30:00Z', '2026-01-02T15:00:00Z', '2026-12-27T22:59:00Z', '2026-12-27T23:01:00Z'].map(Date.parse);
	let mitText = 0, ohne = 0, timoNr = 0;
	for (let n = 0; n < 3000; n++) {
		const D = portaldaten(r);
		const jetzt = r() < 0.5 ? zeitpunkte[Math.floor(r() * zeitpunkte.length)] : Date.parse('2025-12-20T00:00:00Z') + Math.floor(r() * 4e9);
		const alt = altLaufen(D, jetzt);
		assert.deepEqual(lauf(() => Z.uebersicht(D, jetzt)), alt, 'Fall ' + n);
		if (alt && alt.text) { mitText++; if (alt.an) timoNr++; } else ohne++;
	}
	assert.ok(mitText > 300 && ohne > 300 && timoNr > 100, JSON.stringify({ mitText, ohne, timoNr }));
});

test('isoWoche: Jahreswechsel', () => {
	assert.deepEqual(['2026-12-31', '2027-01-03', '2027-01-04', '2020-12-31', '2021-01-03', '2025-12-29'].map(Z.isoWoche),
		['2026-W53', '2026-W53', '2027-W01', '2020-W53', '2020-W53', '2026-W01']);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel, Knoten wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_ZeitenFreigabe.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, Date });
	vm.runInContext(lib + '\nthis.Z = C_ZeitenFreigabe;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-zeiten-freigabe');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_ZeitenFreigabe eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
		// Trigger, Telegram und WhatsApp wie live
		const json = JSON.parse(readFileSync(new URL('../n8n/out/' + v.json, import.meta.url), 'utf8'));
		for (const name of ['Freitags 16 Uhr', 'Telegram an Timo (bis WhatsApp läuft)', 'WhatsApp an Timo']) {
			const n = json.nodes.find(x => x.name === name), l = live(name);
			assert.deepEqual([n.parameters, n.onError, n.disabled], [l.parameters, l.onError, l.disabled], kennung + ': ' + name);
		}
	}
	assert.ok(ALT.includes("'" + Z.PORTAL + "'"));
});

// ===== Workflow im Simulator =====
const START = 'Freitags 16 Uhr';
// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weiche)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });
const ohneWahl = L => L.filter(a => a.knoten !== 'Datenbank-Wahl lesen');

test('Workflow PostgreSQL (PGlite): Übersicht aus team_laden an Timo, nichts offen: keine Nachricht, Datenbankfehler: Abbruch', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	const kw = Z.isoWoche(new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }));
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, rolle, telefon, status) values ('m_timo', 'Timo', 'admin', '+491701234567', 'aktiv'), ('m_anna', 'Anna Muster', 'team', null, 'aktiv');
		insert into team_zeiten (zeit_id, mitglied_id, datum, minuten, kw, status) values
			('z1', 'm_anna', '2026-11-30', 90, '2026-W49', 'eingereicht'), ('z2', 'm_anna', '2026-12-01', 45, '2026-W49', 'offen'),
			('z3', 'm_timo', '2026-12-02', 480, '2026-W49', 'freigegeben'), ('z4', 'm_timo', '2026-12-03', 120, '2026-W49', 'eingereicht'),
			('z5', 'm_anna', '2099-01-01', 60, '2099-W01', 'offen');`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = () => ausfuehren(wf, { start: START, antworten: WAHL('postgre'), datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const r = await lauf();
	const tg = r.anfragen.filter(a => a.knoten === 'Telegram an Timo (bis WhatsApp läuft)');
	assert.equal(tg.length, 1);
	assert.equal(tg[0].chatId, TELEGRAM_CHAT);
	assert.equal(tg[0].text, 'Arbeitszeiten zur Freigabe (KW ' + kw.slice(-2) + ')\n\n• Anna Muster (KW 49): 2,3 Std – noch nicht eingereicht\n• Timo (KW 49): 2 Std – eingereicht\n\n' +
		'Bitte im Team-Portal unter „Arbeitszeit“ prüfen und freigeben:\n' + Z.PORTAL);
	assert.equal(r.ausgaben['Übersicht bauen'][0].json.an, '491701234567');
	assert.equal(r.ende, 'WhatsApp an Timo', 'WhatsApp-Knoten ausgeschaltet durchlaufen');

	// Alles freigegeben: keine Nachricht
	await pg.exec(`update team_zeiten set status = 'freigegeben' where kw <> '2099-W01'`);
	const leer = await lauf();
	assert.deepEqual(ohneWahl(leer.anfragen).map(a => a.knoten), ['Team-Daten laden']);
	assert.equal(leer.ende, 'Übersicht bauen');

	// Datenbankfehler: Abbruch mit Meldung
	await pg.exec('alter table team_zeiten rename to team_zeiten_weg');
	await assert.rejects(lauf(), /Team-Daten laden: .*team_zeiten/);
});

test('Workflow Supabase: Aufruf rpc/team_laden wie live, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'zeiten-freigabe-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const D = { mitglieder: [{ mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', telefon: '+4917' }], zeiten: [{ zeit_id: 'z1', mitglied_id: 'm_timo', kw: '2026-W01', minuten: 60, status: 'eingereicht' }] };
	const antworten = { ...WAHL('supabase'), 'Team-Daten laden': () => [D] };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: START, antworten });
	assert.deepEqual(r.anfragen.filter(a => a.methode).map(a => [a.knoten, a.methode, a.url.replace(/^.*\/rest\/v1\//, '')]), [['Team-Daten laden', 'POST', 'rpc/team_laden']]);
	assert.deepEqual(r.anfragen.filter(a => a.chatId).map(a => a.text), [Z.uebersicht(D).text]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { start: START, antworten }), /VORLÄUFIG gesperrt/);
});

test('Weiche: nur die gewählte Variante liest und sendet, fehlende Wahl bricht ab', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'zeiten-freigabe-weiche-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	const D = { mitglieder: [{ mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', telefon: '+4917' }], zeiten: [{ zeit_id: 'z1', mitglied_id: 'm_timo', kw: '2026-W01', minuten: 60, status: 'eingereicht' }] };
	const daten = { 'Team-Daten laden': () => [D] };
	for (const [wf, eigene, andere] of [[workflowLaden(join(TMP, 'sb.gen.js')), 'supabase', 'postgre'], [workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const still = await ausfuehren(wf, { start: START, antworten: { ...WAHL(andere), ...daten }, datenbank: nieDatenbank });
		assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ' bei Wahl ' + andere);
		await assert.rejects(ausfuehren(wf, { start: START, antworten: { 'Datenbank-Wahl lesen': () => [], ...daten }, datenbank: nieDatenbank }), /Datenbank-Wahl fehlt/);
	}
	const weiter = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: START, antworten: { ...WAHL('supabase'), ...daten } });
	assert.deepEqual(weiter.anfragen.slice(0, 2).map(a => a.knoten), ['Datenbank-Wahl lesen', 'Team-Daten laden']);
});

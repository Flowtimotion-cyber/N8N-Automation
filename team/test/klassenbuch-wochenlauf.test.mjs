// Tests für team/n8n/C_KlassenbuchTeam.js und team/n8n/bauen-klassenbuch-wochenlauf.mjs (PostgreSQL-Fassung von
// „Klassenbuch – Wochenlauf (Produktiv)“). Start: npm run test:team:klassenbuch-wochenlauf
//   1. Datenbankteil im Simulator mit PGlite: dieselben Zeilen und dieselbe Fehlerform ({ error }) wie vorher die Supabase-Abfragen.
//   2. Umbau: nur die zwei Supabase-Leseknoten werden ersetzt, alles andere bleibt; Testfassung ohne Zeitplan und ohne Notion-Schreiben.
//   3. Weiche hinter den Auslösern in allen Fassungen (auch Supabase = Live plus Weiche); im Simulator endet die nicht gewählte Variante still.
//   Liegt der Live-Workflow lokal vor (team/n8n/out/klassenbuch-wochenlauf.live.json, nicht im Repo), laufen zusätzlich
//   „Kursgruppen & Dozent“ (Code wie live) mit den PostgreSQL-Zeilen und der Umbau des echten Workflows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { C_KlassenbuchTeam } from '../n8n/C_KlassenbuchTeam.js';
import { sdkBauen, umbauen, mitWeiche, TEIL, LIVE, ERSETZT, NOTION_SCHREIBEN } from '../n8n/bauen-klassenbuch-wochenlauf.mjs';
import { C_DataBaseKnoten } from '../n8n/C_DataBaseKnoten.mjs';
import { sdkNachJson } from '../n8n/bauen-testkopien.mjs';
import { FEHLER_WORKFLOW_PG } from '../n8n/bauen-social-hintergrund.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren, simulierbar } from './n8n-simulator.mjs';

const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const GEN = pfad('../n8n/' + TEIL.gen);
const LIVE_DA = existsSync(LIVE);
const live = () => JSON.parse(readFileSync(LIVE, 'utf8'));

test('Eingebetteter Code läuft ohne URL und require, Datei ist aktuell, kein Schlüssel', () => {
	const lib = readFileSync(new URL('../n8n/C_KlassenbuchTeam.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Object });
	vm.runInContext(lib + '\nthis.KB = C_KlassenbuchTeam;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	const gen = readFileSync(GEN, 'utf8').replace(/\r\n/g, '\n');
	assert.equal(gen, sdkBauen(), TEIL.gen + ' neu bauen: npm run team:bauen-klassenbuch-wochenlauf');
	assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), 'C_KlassenbuchTeam eingebettet');
	assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}/i, 'kein Schlüssel in der Datei');
	// Nichts aus dem Live-Workflow (Zoom-Konto, E-Mail, Meeting, Notion-Datenbanken) im Repo – geprüft, wenn er lokal vorliegt
	if (LIVE_DA) {
		const L = live();
		const geheim = L.nodes.find(x => x.name === 'Konfiguration').parameters.assignments.assignments.map(a => String(a.value)).filter(v => !v.startsWith('='))
			.concat(L.nodes.filter(x => x.parameters.dataSourceId).map(x => x.parameters.dataSourceId.value));
		assert.ok(geheim.length >= 5);
		for (const datei of [GEN, pfad('../n8n/C_KlassenbuchTeam.js'), pfad('../n8n/bauen-klassenbuch-wochenlauf.mjs'), pfad('./klassenbuch-wochenlauf.test.mjs')]) {
			const t = readFileSync(datei, 'utf8');
			for (const g of geheim) assert.ok(!t.includes(g), datei + ' enthält einen Wert aus dem Live-Workflow');
		}
	}
});

// Team-Daten für PGlite: Ben ist Dozent, Clara nicht; Zeiten innerhalb und außerhalb der Woche
const DATEN = `insert into team_mitglieder (mitglied_id, name, rolle, typ, status) values
		('m_ben', 'Ben Beispiel', 'dozent', 'mensch', 'aktiv'), ('m_clara', 'Clara Probe', 'team', 'mensch', 'aktiv');
	insert into team_zeiten (zeit_id, mitglied_id, datum, minuten, taetigkeit, status) values
		('z1', 'm_ben', '2026-12-02', 240, 'Dozent: Kurs Modul 1', 'offen'), ('z2', 'm_ben', '2026-12-03', 60, 'Vorbereitung', 'offen'),
		('z3', 'm_clara', '2026-12-02', 120, 'Dozentin vertreten', 'offen'), ('z4', 'm_ben', '2026-11-20', 240, 'Dozent', 'offen'),
		('z5', 'm_ben', '2026-12-09', 240, 'Dozent', 'offen');`;
const WOCHE = { von: '2026-12-01', bis: '2026-12-08' };

const mitPGlite = async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { t.skip('PGlite fehlt: ' + e.message); return null; }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(DATEN);
	return pg;
};
const teilLaufen = (pg, woche = WOCHE) => ausfuehren(workflowLaden(GEN), { start: 'Konfiguration', items: [woche], antworten: {}, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
const json = (r, name) => r.ausgaben[name].map(i => i.json);

test('Datenbankteil (PGlite): Zeilen wie vorher die Supabase-Abfragen, Fehler als { error }', async t => {
	const pg = await mitPGlite(t); if (!pg) return;
	const r = await teilLaufen(pg);
	// wie team_zeiten?select=mitglied_id,datum,taetigkeit&datum=gte.von&datum=lte.bis
	const erwartet = (await pg.query(`select mitglied_id, datum, taetigkeit from team_zeiten where datum >= $1 and datum <= $2`, [WOCHE.von, WOCHE.bis])).rows;
	assert.deepEqual(json(r, 'Team-Zeiten lesen').sort((a, b) => a.datum.localeCompare(b.datum) || a.mitglied_id.localeCompare(b.mitglied_id)),
		erwartet.sort((a, b) => a.datum.localeCompare(b.datum) || a.mitglied_id.localeCompare(b.mitglied_id)));
	assert.deepEqual(json(r, 'Team-Zeiten lesen').map(z => Object.keys(z).sort()), erwartet.map(() => ['datum', 'mitglied_id', 'taetigkeit']));
	assert.equal(json(r, 'Team-Zeiten lesen').length, 3);
	const m = json(r, 'Team-Mitglieder lesen');
	assert.ok(m.some(x => x.mitglied_id === 'm_ben' && x.name === 'Ben Beispiel' && x.rolle === 'dozent'));
	assert.ok(m.every(x => Object.keys(x).sort().join() === 'mitglied_id,name,rolle'));
	// Keine Zeiten in der Woche: ein leeres Item (alwaysOutputData), kein Fehler
	const leer = await teilLaufen(pg, { von: '2030-01-01', bis: '2030-01-07' });
	assert.deepEqual(json(leer, 'Team-Zeiten lesen'), [{}]);
	// Datenbankfehler: Lauf geht weiter, Item mit error (wie vorher onError bei Supabase)
	await pg.exec('alter table team_zeiten rename to team_zeiten_weg');
	const f = await teilLaufen(pg);
	assert.ok(json(f, 'Team-Zeiten lesen')[0].error, 'Fehler-Item');
	assert.ok(json(f, 'Team-Mitglieder lesen').length > 0 && !json(f, 'Team-Mitglieder lesen')[0].error);
});

// Kleiner Ersatz-Workflow mit denselben Knotennamen wie live (ohne echte Daten)
const ERSATZ = {
	name: 'Klassenbuch – Wochenlauf (Produktiv)', settings: { executionOrder: 'v1', timezone: 'Europe/Berlin', errorWorkflow: 'alt' },
	nodes: [
		{ name: 'Freitag 16:30', type: 'n8n-nodes-base.scheduleTrigger', position: [0, 200], parameters: {} },
		{ name: 'Manuell testen', type: 'n8n-nodes-base.manualTrigger', position: [0, 0], parameters: {} },
		{ name: 'Konfiguration', type: 'n8n-nodes-base.set', position: [200, 100], parameters: { x: 1 } },
		{ name: 'Andere Quelle', type: 'n8n-nodes-base.notion', position: [400, 0], parameters: { y: 2 } },
		{ name: 'Team-Zeiten lesen', type: 'n8n-nodes-base.httpRequest', position: [400, 300], parameters: { url: 'https://x.supabase.co/rest/v1/team_zeiten' } },
		{ name: 'Team-Mitglieder lesen', type: 'n8n-nodes-base.httpRequest', position: [400, 400], parameters: { url: 'https://x.supabase.co/rest/v1/team_mitglieder' } },
		{ name: 'Zusammenführen', type: 'n8n-nodes-base.merge', position: [600, 100], parameters: { numberInputs: 3 } },
		{ name: 'Kursgruppen & Dozent', type: 'n8n-nodes-base.code', position: [800, 100], parameters: {} },
		...NOTION_SCHREIBEN.map((n, i) => ({ name: n, type: 'n8n-nodes-base.notion', position: [1000, i * 100], parameters: {} }))
	],
	connections: {
		'Freitag 16:30': { main: [[{ node: 'Konfiguration', type: 'main', index: 0 }]] },
		'Manuell testen': { main: [[{ node: 'Konfiguration', type: 'main', index: 0 }]] },
		'Konfiguration': { main: [[{ node: 'Andere Quelle', type: 'main', index: 0 }, { node: 'Team-Zeiten lesen', type: 'main', index: 0 }, { node: 'Team-Mitglieder lesen', type: 'main', index: 0 }]] },
		'Andere Quelle': { main: [[{ node: 'Zusammenführen', type: 'main', index: 0 }]] },
		'Team-Zeiten lesen': { main: [[{ node: 'Zusammenführen', type: 'main', index: 1 }]] },
		'Team-Mitglieder lesen': { main: [[{ node: 'Zusammenführen', type: 'main', index: 2 }]] },
		'Zusammenführen': { main: [[{ node: 'Kursgruppen & Dozent', type: 'main', index: 0 }]] }
	}
};

// Weiche: alle Auslöser → Datenbank-Wahl lesen → Gewählte Variante? (Code für kennung) → bisheriges Ziel der Auslöser; alles rechts der
// Auslöser um zwei Spalten verschoben
const L_ = C_DataBaseKnoten.WEICHE_LESEN, P_ = C_DataBaseKnoten.WEICHE_PRUEFEN;
const istAusloeser = x => /\.(scheduleTrigger|manualTrigger)$/.test(x.type);
const weichePruefen = (alt, neu, kennung) => {
	const name = n => neu.nodes.find(x => x.name === n);
	const ausloeser = neu.nodes.filter(istAusloeser);
	assert.ok(ausloeser.length > 0);
	for (const t of ausloeser) assert.deepEqual(neu.connections[t.name], { main: [[{ node: L_, type: 'main', index: 0 }]] }, t.name + ' → Weiche');
	assert.deepEqual(neu.connections[L_], { main: [[{ node: P_, type: 'main', index: 0 }]] });
	assert.deepEqual(neu.connections[P_], alt.connections[alt.nodes.find(istAusloeser).name], 'Weiche → bisheriges Ziel');
	assert.equal(name(P_).parameters.jsCode, C_DataBaseKnoten.weicheJs(kennung, ausloeser.map(t => t.name)));
	const xMax = Math.max(...alt.nodes.filter(istAusloeser).map(t => t.position[0]));
	for (const k of alt.nodes) {
		const n = name(k.name);
		if (n && !ERSETZT.includes(k.name)) assert.deepEqual(n.position, k.position[0] > xMax ? [k.position[0] + 448, k.position[1]] : k.position, k.name + ': Lage');
	}
};
const ohneLage = x => { const c = JSON.parse(JSON.stringify(x)); delete c.disabled; delete c.webhookId; delete c.position; return c; };

const umbauPruefen = (alt, neu, test) => {
	const name = n => neu.nodes.find(x => x.name === n);
	weichePruefen(alt, neu, 'postgre');
	// Unverändert: alle anderen Knoten (bis auf ausgeschaltete Notion-Schreibknoten im Test) und ihre Verbindungen
	for (const k of alt.nodes.filter(x => !ERSETZT.includes(x.name))) {
		if (test && k.type === 'n8n-nodes-base.scheduleTrigger') { assert.equal(name(k.name), undefined, 'Test ohne Zeitplan'); continue; }
		const n = name(k.name);
		assert.deepEqual(ohneLage(n), ohneLage(k), k.name + ' unverändert');
		assert.equal(!!n.disabled, test && NOTION_SCHREIBEN.includes(k.name) ? true : !!k.disabled, k.name + ': ausgeschaltet?');
		if (k.name !== 'Konfiguration' && !istAusloeser(k) && alt.connections[k.name]) assert.deepEqual(neu.connections[k.name], alt.connections[k.name], k.name + ': Verbindungen');
	}
	// Neu: Konfiguration → Team-Auftrag → beide Leseknoten (Postgres) → Zusammenführen an denselben Eingängen
	const konf = neu.connections['Konfiguration'].main[0].map(c => c.node);
	assert.deepEqual(konf, alt.connections['Konfiguration'].main[0].map(c => c.node).filter(n => !ERSETZT.includes(n)).concat('Team-Auftrag'));
	assert.deepEqual(neu.connections['Team-Auftrag'].main[0].map(c => c.node), ERSETZT);
	for (const n of ERSETZT) {
		assert.equal(name(n).type, 'n8n-nodes-base.postgres');
		assert.deepEqual([name(n).onError, name(n).alwaysOutputData], ['continueRegularOutput', true]);
		assert.deepEqual(neu.connections[n], alt.connections[n], n + ' → Zusammenführen am selben Eingang');
	}
	assert.equal(name('Team-Auftrag').type, 'n8n-nodes-base.code');
	assert.doesNotMatch(JSON.stringify(neu), /supabase\.co|supabaseApi/);
	assert.equal(neu.settings.errorWorkflow, FEHLER_WORKFLOW_PG);
	assert.equal(neu.nodes.length, alt.nodes.length + 3 - (test ? alt.nodes.filter(x => x.type === 'n8n-nodes-base.scheduleTrigger').length : 0));
	assert.equal(neu.name, (test ? 'TEST: ' : '') + alt.name.replace(/\)$/, ', PostgreSQL)'));
};

test('Umbau: nur die zwei Supabase-Leseknoten ersetzt; Testfassung ohne Zeitplan und ohne Notion-Schreiben', () => {
	const teil = sdkNachJson(GEN, {});
	umbauPruefen(ERSATZ, umbauen(ERSATZ, teil), false);
	umbauPruefen(ERSATZ, umbauen(ERSATZ, teil, { test: true }), true);
	// Sieht der Live-Workflow anders aus als angenommen: kein stiller Umbau
	const anders = JSON.parse(JSON.stringify(ERSATZ));
	anders.nodes.find(x => x.name === 'Team-Zeiten lesen').type = 'n8n-nodes-base.postgres';
	assert.throws(() => umbauen(anders, teil), /nicht mehr der Supabase-Leseknoten/);
	anders.nodes = anders.nodes.filter(x => x.name !== 'Kursgruppen anlegen' && x.name !== 'Klassenbuch anlegen');
	assert.throws(() => umbauen(anders, teil), /Knoten fehlen im Live-Workflow: Klassenbuch anlegen/);
});

// Supabase-Fassung: Live plus Weiche, sonst nichts
const supabasePruefen = (alt, neu) => {
	weichePruefen(alt, neu, 'supabase');
	assert.equal(neu.nodes.length, alt.nodes.length + 2);
	for (const k of alt.nodes) assert.deepEqual(ohneLage(neu.nodes.find(x => x.name === k.name)), ohneLage(k), k.name + ' unverändert');
	for (const [von, aus] of Object.entries(alt.connections)) if (!istAusloeser(alt.nodes.find(x => x.name === von))) assert.deepEqual(neu.connections[von], aus, von);
	assert.deepEqual([neu.name, neu.settings], [alt.name, alt.settings]);
};

test('Supabase-Fassung: Live plus Weiche; Weiche im Simulator', async () => {
	supabasePruefen(ERSATZ, mitWeiche(ERSATZ));
	// Simulator: nicht gewählte Variante endet still nach der Weiche (Zeitplan und Handstart), fehlende Wahl bricht ab
	const teil = sdkNachJson(GEN, {});
	const WAHL = w => ({ [L_]: () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });
	for (const [wf, andere] of [[simulierbar(mitWeiche(ERSATZ)), 'postgre'], [simulierbar(umbauen(ERSATZ, teil)), 'supabase']]) {
		for (const start of ['Freitag 16:30', 'Manuell testen']) {
			const still = await ausfuehren(wf, { start, antworten: WAHL(andere), datenbank: async () => { throw new Error('Datenbank darf nicht gefragt werden'); } });
			assert.deepEqual(still.anfragen.map(a => a.knoten), [L_], start + ' bei Wahl ' + andere);
			assert.equal(still.ende, P_);
		}
		await assert.rejects(ausfuehren(wf, { start: 'Freitag 16:30', antworten: { [L_]: () => [] } }), /Datenbank-Wahl fehlt/);
	}
});

test('Live-Workflow (nur lokal): Supabase-Fassung = Live plus Weiche', { skip: !LIVE_DA && 'team/n8n/out/klassenbuch-wochenlauf.live.json fehlt' }, () => {
	supabasePruefen(live(), mitWeiche(live()));
});

test('Live-Workflow (nur lokal): Umbau des echten Workflows', { skip: !LIVE_DA && 'team/n8n/out/klassenbuch-wochenlauf.live.json fehlt' }, () => {
	const teil = sdkNachJson(GEN, {});
	const L = live();
	umbauPruefen(L, umbauen(L, teil), false);
	umbauPruefen(L, umbauen(L, teil, { test: true }), true);
});

test('Live-Workflow (nur lokal): „Kursgruppen & Dozent“ (Code wie live) mit den PostgreSQL-Zeilen', { skip: !LIVE_DA && 'team/n8n/out/klassenbuch-wochenlauf.live.json fehlt' }, async t => {
	const pg = await mitPGlite(t); if (!pg) return;
	const code = live().nodes.find(x => x.name === 'Kursgruppen & Dozent').parameters.jsCode;
	const dozentFuer = async () => {
		const r = await teilLaufen(pg);
		const quelle = { 'Team-Zeiten lesen': json(r, 'Team-Zeiten lesen'), 'Team-Mitglieder lesen': json(r, 'Team-Mitglieder lesen'), 'Teilnehmer-Liste lesen': [], 'Klassenbuch lesen': [] };
		const $ = n => ({ isExecuted: true, all: () => quelle[n].map(j => ({ json: j })) });
		const tage = ['2026-12-02', '2026-12-03'].map(datum => ({ json: { datum, vorhanden: 'nein' } }));
		return Array.from(vm.runInNewContext('(function(){\n' + code + '\n})()', { $, $input: { all: () => tage }, String, Object, Array, Set }).map(i => i.json.dozent));
	};
	assert.deepEqual(await dozentFuer(), ['Ben Beispiel', 'Timo'], 'Dozent am 2.12. (Zeiteintrag „Dozent“, Rolle dozent), am 3.12. niemand → Timo');
	await pg.exec('alter table team_zeiten rename to team_zeiten_weg');
	assert.deepEqual(await dozentFuer(), ['', ''], 'Team-Portal nicht lesbar → Dozent bleibt leer (wie live)');
});

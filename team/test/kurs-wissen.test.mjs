// Tests für team/n8n/bauen-kurs-wissen.mjs: Doku-Wissen einlesen (Haupt- und Unter-Workflow) und Setup-Assistent, je Supabase / PostgreSQL.
// Start: npm run test:team:kurs-wissen
//   1. Aufbau: Verbindungen zeigen auf vorhandene Knoten, jeder Auslöser läuft über die Weiche zum bisherigen Ziel
//   2. Supabase-Variante = Live-Fassung (Vorlage) plus Weiche, sonst unverändert (IDs, Chat-Adresse)
//   3. PostgreSQL-Variante: kein Supabase-Knoten mehr, pgvector-Knoten auf kurs_wissen, eigene Chat-Adresse, Fehler-Workflow
//   4. Weiche: läuft nur bei passender Wahl weiter, gibt die Items des gelaufenen Auslösers weiter, bricht ohne Wahl ab
//   5. konfig.js und Kursseiten: Chat-Adresse je Variante
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { bauen, vorlage, WORKFLOWS, VARIANTEN, TABELLE, CHAT_WEBHOOK_PG, TEIL_PG_ID } from '../n8n/bauen-kurs-wissen.mjs';
import { C_DataBaseKnoten } from '../n8n/C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW_PG } from '../n8n/bauen-social-hintergrund.mjs';

const LESEN = C_DataBaseKnoten.WEICHE_LESEN, PRUEFEN = C_DataBaseKnoten.WEICHE_PRUEFEN;
const TRIGGER = /\.(manualTrigger|scheduleTrigger|executeWorkflowTrigger|chatTrigger|webhook)$/;
const knoten = (wf, name) => wf.nodes.find(n => n.name === name);
const ziele = (wf, name) => ((wf.connections[name] || {}).main || [[]])[0].map(v => v.node);
const repo = rel => readFileSync(new URL('../../' + rel, import.meta.url), 'utf8');

for (const werk of Object.keys(WORKFLOWS)) for (const kennung of VARIANTEN) {
	test(`${werk}/${kennung}: Verbindungen und Weiche`, () => {
		const wf = bauen(werk, kennung);
		const namen = wf.nodes.map(n => n.name);
		assert.equal(new Set(namen).size, namen.length, 'Knotennamen eindeutig');
		for (const [von, aus] of Object.entries(wf.connections)) {
			assert.ok(namen.includes(von), 'Verbindung von unbekanntem Knoten ' + von);
			for (const art of Object.values(aus)) for (const liste of art) for (const v of liste || []) assert.ok(namen.includes(v.node), von + ' → unbekannt ' + v.node);
		}
		const v = vorlage(werk);
		const trigger = v.nodes.filter(n => TRIGGER.test(n.type));
		const altesZiel = ziele(v, trigger[0].name)[0];
		const neuesZiel = kennung === 'postgre' && werk === 'einlesen' ? 'Alte Einträge löschen' : altesZiel;
		for (const t of trigger) assert.deepEqual(ziele(wf, t.name), [LESEN], t.name + ' → Weiche');
		assert.deepEqual(ziele(wf, LESEN), [PRUEFEN]);
		assert.deepEqual(ziele(wf, PRUEFEN), [neuesZiel]);
		assert.match(knoten(wf, PRUEFEN).parameters.jsCode, new RegExp('pruefen\\([^;]*"' + kennung + '"\\)'));
		// Weiche links vom bisherigen Ziel
		assert.ok(knoten(wf, LESEN).position[0] < knoten(wf, PRUEFEN).position[0]);
		assert.ok(knoten(wf, PRUEFEN).position[0] < knoten(wf, neuesZiel).position[0]);
	});
}

test('Supabase-Varianten: Vorlage plus Weiche und Zeitzone, sonst unverändert', () => {
	for (const werk of Object.keys(WORKFLOWS)) {
		const v = vorlage(werk), wf = bauen(werk, 'supabase');
		assert.equal(wf.name, v.name);
		assert.deepEqual(wf.settings, { ...v.settings, timezone: 'Europe/Berlin' });
		const ohneWeiche = wf.nodes.filter(n => n.name !== LESEN && n.name !== PRUEFEN);
		assert.equal(ohneWeiche.length, v.nodes.length);
		for (const n of v.nodes) {
			const m = knoten(wf, n.name);
			const { position: p1, ...rest1 } = n, { position: p2, ...rest2 } = m;
			assert.deepEqual(rest2, rest1, n.name);
		}
		const triggerNamen = v.nodes.filter(n => TRIGGER.test(n.type)).map(n => n.name);
		for (const [von, aus] of Object.entries(v.connections)) if (!triggerNamen.includes(von)) assert.deepEqual(wf.connections[von], aus, von);
	}
	assert.equal(knoten(bauen('assistent', 'supabase'), 'Chat aus der Kursseite').webhookId, '55498f00-289d-43ca-899e-f23fbf4c0d69');
});

test('PostgreSQL-Varianten: pgvector, kein Supabase, eigene Adresse', () => {
	for (const werk of Object.keys(WORKFLOWS)) {
		const wf = bauen(werk, 'postgre');
		assert.match(wf.name, /PostgreSQL\)$/);
		assert.equal(wf.settings.errorWorkflow, FEHLER_WORKFLOW_PG);
		assert.equal(wf.settings.timezone, 'Europe/Berlin');
		for (const n of wf.nodes) {
			assert.ok(!(n.credentials && n.credentials.supabaseApi), 'Supabase-Knoten: ' + n.name);
			assert.ok(!/supabase/i.test(n.type), 'Supabase-Knotentyp: ' + n.name);
			if (n.credentials && n.credentials.postgres) assert.equal(n.credentials.postgres.name, C_DataBaseKnoten.POSTGRE.zugang);
		}
		const ids = new Set(vorlage(werk).nodes.map(n => n.id));
		for (const n of wf.nodes) assert.ok(!ids.has(n.id), 'neue Knoten-ID: ' + n.name);
	}
	const teil = knoten(bauen('teil', 'postgre'), 'In Kurswissen speichern');
	assert.equal(teil.type, '@n8n/n8n-nodes-langchain.vectorStorePGVector');
	assert.deepEqual(teil.parameters, { mode: 'insert', tableName: TABELLE, embeddingBatchSize: 40, options: {} });

	const ein = bauen('einlesen', 'postgre');
	assert.equal(knoten(ein, 'Höchste ID finden'), undefined);
	assert.equal(knoten(ein, 'Lösch-Blöcke bilden'), undefined);
	const loeschen = knoten(ein, 'Alte Einträge löschen');
	assert.equal(loeschen.type, 'n8n-nodes-base.postgres');
	assert.match(loeschen.parameters.query, /to_regclass\('public\.kurs_wissen'\).*delete from kurs_wissen/);
	assert.deepEqual(ziele(ein, 'Alte Einträge löschen'), ['Quellen festlegen']);
	assert.equal(knoten(ein, 'Portion einlesen').parameters.workflowId.value, TEIL_PG_ID);

	const as = bauen('assistent', 'postgre');
	const doku = knoten(as, 'Doku durchsuchen');
	const alt = knoten(vorlage('assistent'), 'Doku durchsuchen').parameters;
	assert.equal(doku.type, '@n8n/n8n-nodes-langchain.vectorStorePGVector');
	assert.deepEqual(doku.parameters, { mode: 'retrieve-as-tool', toolDescription: alt.toolDescription, tableName: TABELLE, topK: 6, includeDocumentMetadata: true, options: {} });
	assert.deepEqual(as.connections['Doku durchsuchen'], { ai_tool: [[{ node: 'Setup-Assistent', type: 'ai_tool', index: 0 }]] });
	assert.equal(knoten(as, 'Chat aus der Kursseite').webhookId, CHAT_WEBHOOK_PG);
	assert.notEqual(CHAT_WEBHOOK_PG, '55498f00-289d-43ca-899e-f23fbf4c0d69');
});

// Weiche-Code wie in n8n: $("Name") liefert Items bzw. isExecuted
const weicheLaufen = (wf, wahl, gelaufen) => {
	const code = knoten(wf, PRUEFEN).parameters.jsCode;
	const daten = { [LESEN]: wahl === null ? [] : [{ json: { schluessel: 'DATENBANK', wert: wahl } }] };
	for (const [name, items] of Object.entries(gelaufen)) daten[name] = items;
	const $ = name => ({ isExecuted: name in daten, all: () => { if (!(name in daten)) throw new Error('nicht gelaufen: ' + name); return daten[name]; } });
	return JSON.parse(JSON.stringify(vm.runInNewContext('(function () {\n' + code + '\n})()', { $ })));
};

test('Weiche: nur die gewählte Variante läuft weiter', () => {
	const items = [{ json: { chatInput: 'Hallo', sessionId: 's1' } }];
	for (const kennung of VARIANTEN) {
		const wf = bauen('assistent', kennung);
		const andere = VARIANTEN.find(k => k !== kennung);
		assert.deepEqual(weicheLaufen(wf, kennung, { 'Chat aus der Kursseite': items }), items);
		assert.deepEqual(weicheLaufen(wf, andere, { 'Chat aus der Kursseite': items }), []);
		assert.throws(() => weicheLaufen(wf, null, { 'Chat aus der Kursseite': items }));
	}
	// zwei Auslöser: weitergegeben wird der, der gelaufen ist
	const ein = bauen('einlesen', 'postgre');
	const hand = [{ json: { hand: true } }];
	assert.deepEqual(weicheLaufen(ein, 'postgre', { 'Von Hand starten': hand }), hand);
	const teil = bauen('teil', 'supabase');
	const auftrag = [{ json: { quelle: 'n8n', url: 'https://docs.n8n.io/llms-full.txt', von: 0, bis: 40 } }];
	assert.deepEqual(weicheLaufen(teil, 'supabase', { 'Teil empfangen': auftrag }), auftrag);
	assert.deepEqual(weicheLaufen(teil, 'postgre', { 'Teil empfangen': auftrag }), []);
});

test('Setup-Assistent: Teilnehmer-Angaben kommen mit und ohne Bild an', () => {
	const NAME = 'Teilnehmer-Angaben lesen';
	const angaben = { teilnehmer_id: 't_1', name: 'Test', kurs: 'Modul 1.1', schritt: 'Level 1' };
	for (const kennung of VARIANTEN) {
		const wf = bauen('assistent', kennung);
		assert.deepEqual(ziele(wf, PRUEFEN), [NAME]);
		assert.deepEqual(ziele(wf, NAME), ['Setup-Assistent']);
		const lesen = item => JSON.parse(JSON.stringify(vm.runInNewContext('(function () {\n' + knoten(wf, NAME).parameters.jsCode + '\n})()', { $input: { all: () => [item] } })))[0];
		// ohne Bild: Objekt; mit Bild (Formular): JSON-Text, das Bild bleibt erhalten
		const ohne = { json: { chatInput: 'Hallo', sessionId: 's1', metadata: angaben }, pairedItem: { item: 0 } };
		assert.deepEqual(lesen(ohne), ohne);
		const bild = { data0: { mimeType: 'image/png', id: 'x' } };
		assert.deepEqual(lesen({ ...ohne, json: { ...ohne.json, metadata: JSON.stringify(angaben) }, binary: bild }), { ...ohne, binary: bild });
		// fehlt oder ist unbrauchbar: leeres Objekt statt Abbruch
		for (const m of [undefined, null, '', 'kaputt{', '[1]', '"text"', 7]) assert.deepEqual(lesen({ json: { chatInput: 'Hallo', metadata: m } }).json, { chatInput: 'Hallo', metadata: {} });
		// gespeichert wird aus dem neuen Knoten, nicht aus dem Auslöser
		const werte = knoten(wf, 'Frage speichern').parameters.columns.value;
		for (const k of Object.keys(angaben)) assert.ok(werte[k].includes("$('" + NAME + "').item.json.metadata?." + k), k);
	}
});

test('konfig.js und Kursseiten: Chat-Adresse je Variante', () => {
	const konfig = repo('docs/team/konfig.js');
	for (const kennung of VARIANTEN) {
		const k = vm.runInNewContext(konfig.replace(/^\s*const DATENBANK = '[a-z]+';/m, "const DATENBANK = '" + kennung + "';") + '\n;teamPortalKonfig()');
		const id = knoten(bauen('assistent', kennung), 'Chat aus der Kursseite').webhookId;
		assert.equal(k.n8n.webhooks.kursChat.url, 'https://n8n.hm-storage.de/webhook/' + id + '/chat');
	}
	for (const seite of ['modul-1-1', 'modul-1-2', 'modul-1-3', 'unternehmer']) {
		const html = repo('docs/' + seite + '/index.html');
		assert.match(html, /<script src="\.\.\/team\/konfig\.js/, seite + ' lädt konfig.js');
		assert.match(html, /webhooks\.kursChat\.url/, seite);
		assert.match(html, /createChat\(\{ webhookUrl: " \+ JSON\.stringify\(KURS_CHAT_HOOK\) \+ "/, seite);
	}
});

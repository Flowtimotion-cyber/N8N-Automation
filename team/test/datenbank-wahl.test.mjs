// Tests für die Datenbank-Wahl (Weiche): team/n8n/C_DatenbankWahl.js, C_DataBaseKnoten.weiche und den Workflow
// „PORTAL: Datenbank-Wahl setzen“ (team/n8n/bauen-datenbank-wahl.mjs). Start: npm run test:team:datenbank-wahl
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { C_DatenbankWahl } from '../n8n/C_DatenbankWahl.js';
import { C_DataBaseKnoten } from '../n8n/C_DataBaseKnoten.mjs';
import { sdkBauen, PLATZHALTER } from '../n8n/bauen-datenbank-wahl.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const W = C_DatenbankWahl;
const zeile = wert => [{ id: 1, schluessel: 'DATENBANK', wert, gesetzt_am: '2026-12-09T10:00:00.000Z' }];
const ordner = mkdtempSync(join(tmpdir(), 'datenbank-wahl-'));

test('C_DatenbankWahl.pruefen: nur die gewählte Variante läuft', () => {
	assert.deepEqual(W.pruefen(zeile('postgre'), 'postgre'), { weiter: true, gewaehlt: 'postgre', fehler: '' });
	assert.deepEqual(W.pruefen(zeile('postgre'), 'supabase'), { weiter: false, gewaehlt: 'postgre', fehler: '' });
	assert.deepEqual(W.pruefen(zeile(' supabase '), 'supabase'), { weiter: true, gewaehlt: 'supabase', fehler: '' });
	// fehlt oder ungültig: beide Varianten brechen mit Fehler ab
	for (const z of [[], [{}], zeile(''), zeile('Postgre'), zeile(null), [{ schluessel: 'ANDERES', wert: 'postgre' }], null]) {
		for (const v of W.WERTE) {
			const r = W.pruefen(z, v);
			assert.equal(r.weiter, false);
			assert.match(r.fehler, /Datenbank-Wahl fehlt/);
		}
	}
	assert.throws(() => W.pruefen(zeile('postgre'), 'mysql'), /unbekannte Variante/);
});

test('C_DatenbankWahl.anfrage: Geheimwort, Wert, nur lesen', () => {
	const jetzt = Date.parse('2026-12-09T11:00:00Z');
	const e = (kopf, body) => ({ headers: kopf, body });
	assert.equal(W.anfrage(e({}, { wert: 'postgre' }), 'g', [], jetzt).code, 401);
	assert.equal(W.anfrage(e({ 'x-wahl-geheim': 'falsch' }, { wert: 'postgre' }), 'g', [], jetzt).code, 401);
	assert.equal(W.anfrage(e({ 'x-wahl-geheim': '' }, {}), '', [], jetzt).code, 401, 'leeres Geheimwort im Workflow gilt nie');
	const lesen = W.anfrage(e({ 'x-wahl-geheim': 'g' }, {}), 'g', zeile('supabase'), jetzt);
	assert.deepEqual(lesen, { speichern: false, code: 200, antwort: { ok: true, bisher: 'supabase', jetzt: 'supabase' } });
	const falsch = W.anfrage(e({ 'x-wahl-geheim': 'g' }, { wert: 'mysql' }), 'g', zeile('supabase'), jetzt);
	assert.equal(falsch.code, 400);
	assert.equal(falsch.speichern, false);
	const ok = W.anfrage(e({ 'x-wahl-geheim': 'g' }, { wert: 'postgre' }), 'g', zeile('supabase'), jetzt);
	assert.deepEqual(ok, { speichern: true, code: 200, antwort: { ok: true, bisher: 'supabase', jetzt: 'postgre' }, zeile: { schluessel: 'DATENBANK', wert: 'postgre', gesetzt_am: '2026-12-09T11:00:00.000Z' } });
});

// Kleiner Workflow mit Zeitplan und Handstart hinter der Weiche
const weicheWorkflow = kennung => {
	const w = C_DataBaseKnoten.weiche(kennung, ['Täglich', 'Manuell starten']);
	const datei = join(ordner, 'weiche.' + kennung + '.gen.js');
	writeFileSync(datei, `import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';
const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.3, config: { name: 'Täglich', parameters: {} } });
const hand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Manuell starten', parameters: {} } });
${w.kopf}
const arbeit = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Arbeit', parameters: { mode: 'runOnceForAllItems', jsCode: "return [{ json: { gelaufen: $input.all().length } }];" } } });
export default workflow('t', 'Test')
	.add(takt).to(${w.kette}).to(arbeit)
	.add(hand).to(${w.lesen});
`);
	return workflowLaden(datei);
};

test('Weiche im Workflow: gewählte Variante läuft (Zeitplan und Handstart), andere endet still, fehlende Wahl bricht ab', async () => {
	for (const kennung of W.WERTE) {
		const wf = weicheWorkflow(kennung);
		const andere = W.WERTE.find(x => x !== kennung);
		for (const start of ['Täglich', 'Manuell starten']) {
			const lauf = wahl => ausfuehren(wf, { start, antworten: { 'Datenbank-Wahl lesen': () => wahl } });
			const ja = await lauf(zeile(kennung));
			assert.deepEqual(ja.ausgaben['Arbeit'].map(i => i.json), [{ gelaufen: 1 }], kennung + ' / ' + start);
			assert.deepEqual(ja.anfragen[0], { knoten: 'Datenbank-Wahl lesen', tabelle: W.TABELLE, wo: { schluessel: 'DATENBANK' } });
			const nein = await lauf(zeile(andere));
			assert.equal(nein.ausgaben['Arbeit'], undefined, kennung + ' bei Wahl ' + andere);
			await assert.rejects(lauf([]), /Datenbank-Wahl fehlt/);
		}
	}
});

test('Workflow „PORTAL: Datenbank-Wahl setzen“: setzen, lesen, abweisen', async () => {
	const datei = join(ordner, 'datenbank-wahl.gen.js');
	writeFileSync(datei, sdkBauen().replace("'" + PLATZHALTER + "'", "'g'"));
	const wf = workflowLaden(datei);
	const lauf = (kopf, body, bisher) => ausfuehren(wf, { body, headers: kopf, antworten: { 'Wahl bisher': () => bisher } });

	const ok = await lauf({ 'x-wahl-geheim': 'g' }, { wert: 'postgre' }, zeile('supabase'));
	assert.equal(ok.code, 200);
	assert.deepEqual(ok.antwort, { ok: true, bisher: 'supabase', jetzt: 'postgre' });
	const s = ok.anfragen.find(a => a.knoten === 'Wahl speichern');
	assert.deepEqual(s.wo, { schluessel: 'DATENBANK' });
	assert.equal(s.zeile.schluessel, 'DATENBANK');
	assert.equal(s.zeile.wert, 'postgre');
	assert.match(s.zeile.gesetzt_am, /^\d{4}-\d\d-\d\dT/);

	const erst = await lauf({ 'x-wahl-geheim': 'g' }, { wert: 'supabase' }, []);
	assert.deepEqual(erst.antwort, { ok: true, bisher: null, jetzt: 'supabase' });

	const lesen = await lauf({ 'x-wahl-geheim': 'g' }, {}, zeile('postgre'));
	assert.equal(lesen.code, 200);
	assert.deepEqual(lesen.antwort, { ok: true, bisher: 'postgre', jetzt: 'postgre' });
	assert.equal(lesen.anfragen.some(a => a.knoten === 'Wahl speichern'), false);

	const fremd = await lauf({ 'x-wahl-geheim': 'x' }, { wert: 'postgre' }, zeile('supabase'));
	assert.equal(fremd.code, 401);
	assert.equal(fremd.anfragen.some(a => a.knoten === 'Wahl speichern'), false);

	const unsinn = await lauf({ 'x-wahl-geheim': 'g' }, { wert: 'mysql' }, zeile('supabase'));
	assert.equal(unsinn.code, 400);
	assert.equal(unsinn.anfragen.some(a => a.knoten === 'Wahl speichern'), false);
});

test('Repo-Datei enthält nur den Platzhalter, kein Geheimwort', () => {
	const sdk = sdkBauen();
	assert.ok(sdk.includes(PLATZHALTER));
	assert.doesNotMatch(sdk, /wahl-[0-9a-f]{48}/);
});

// Tests für team/n8n/C_FehlerMeldung.js (Spam-Bremse, Text) und den Bau des Fehler-Workflows. Start: node --test team/test/fehler-meldung.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { C_FehlerMeldung as F } from '../n8n/C_FehlerMeldung.js';
import { workflowBauen, CODE } from '../n8n/bauen-fehler-meldung.mjs';

const fehler = (wf, text, id = 7) => ({ workflow: { id: wf, name: 'TEAM: ' + wf }, execution: { id, lastNodeExecuted: 'Datenbank', error: { message: text } } });
const MIN = 60e3;

test('Erster Fehler sofort, derselbe danach gestuft still (15 / 60 / 360 Min), mit Zähler', () => {
	const s = {};
	let t = Date.UTC(2026, 11, 3, 12, 0);
	const m = F.pruefen(s, fehler('chat', 'Failed at 12:00, id 4711'), t);
	assert.equal(m.betreff, '⚠️ n8n-Fehler: TEAM: chat');
	assert.match(m.text, /Baustein: Datenbank/);
	assert.match(m.text, /Lauf: {5}https:\/\/n8n\.hm-storage\.de\/workflow\/chat\/executions\/7/);
	assert.equal(F.pruefen(s, fehler('chat', 'Failed at 12:05, id 4712'), t + 5 * MIN), null, 'gleicher Text bis auf Zahlen');
	assert.ok(F.pruefen(s, fehler('nachrichten', 'Failed at 12:05'), t + 5 * MIN), 'anderer Workflow sofort');
	const m2 = F.pruefen(s, fehler('chat', 'Failed at 12:16, id 4713'), t + 16 * MIN);
	assert.match(m2.text, /1 weitere Läufe/);
	assert.match(m2.text, /1 Std lang nicht/);
	assert.equal(F.pruefen(s, fehler('chat', 'Failed at 13:10, id 1'), t + 70 * MIN), null);
	t += 4 * 60 * MIN;
	assert.ok(F.pruefen(s, fehler('chat', 'Failed at 16:00, id 2'), t), 'nach 2 Std Ruhe neue Episode');
});

test('Höchstens 12 Meldungen pro Stunde, dann eine Sammelmeldung', () => {
	const s = {}, t = Date.UTC(2026, 11, 3, 12, 0);
	for (let i = 0; i < 12; i++) assert.ok(F.pruefen(s, fehler('wf' + i, 'x'), t + i));
	const sammel = F.pruefen(s, fehler('wf12', 'x'), t + 20);
	assert.match(sammel.betreff, /zu viele Fehler/);
	assert.equal(F.pruefen(s, fehler('wf13', 'x'), t + 30), null);
});

test('Workflow: Adressen werden geprüft; Code-Knoten läuft wie in n8n', () => {
	assert.throws(() => workflowBauen('', 'n8n <a@b.de>'), /--an/);
	assert.throws(() => workflowBauen('kurt', 'n8n <a@b.de>'), /--an/);
	assert.throws(() => workflowBauen('k@x.de', ''), /--von/);
	const wf = workflowBauen('k@x.de, i@x.de', 'n8n Portal <a@b.de>');
	assert.deepEqual(wf.nodes.map(n => n.type), ['n8n-nodes-base.errorTrigger', 'n8n-nodes-base.code', 'n8n-nodes-base.emailSend']);
	assert.equal(wf.nodes[2].parameters.toEmail, 'k@x.de, i@x.de');
	const statisch = {};
	const lauf = () => vm.runInNewContext('(function () {' + CODE + '})()', {
		$getWorkflowStaticData: () => statisch, $input: { first: () => ({ json: fehler('chat', 'kaputt') }) }, Date
	});
	assert.equal(lauf().length, 1);
	assert.equal(lauf().length, 0, 'zweiter gleicher Fehler still');
});

// Test der Datenbank-Weiche in „TEAM: Portal-API v2“ (beide Varianten, gebaut von team/n8n/bauen.mjs, Weiche aus
// C_DataBaseKnoten.webhookWeicheEinbauen). Start: node --test team/test/portal-api.weiche.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workflowBauen } from '../n8n/bauen.mjs';
import { simulierbar, ausfuehren } from './n8n-simulator.mjs';
import { WAHL } from './weiche-hilfen.mjs';

const FEHLT = 'Die Datenbank-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.';
const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
const aufruf = antworten => ({ body: { token: 'ab'.repeat(16), aktion: 'laden' }, antworten, kontext: { $execution: { mode: 'webhook' } }, datenbank: nieDatenbank });

test('Portal-API v2: Aufbau der Weiche hinter „Team-API“', async () => {
	for (const kennung of ['supabase', 'postgre']) {
		const wf = await workflowBauen(kennung);
		const ziel = k => wf.connections[k].main.map(a => (a || []).map(c => c.node));
		assert.deepEqual(ziel('Team-API'), [['Datenbank-Wahl lesen']]);
		assert.deepEqual(ziel('Datenbank-Wahl lesen'), [['Gewählte Variante?']]);
		assert.deepEqual(ziel('Gewählte Variante?'), [['Richtige Variante?']]);
		assert.deepEqual(ziel('Richtige Variante?'), [['Falsche Variante melden'], ['Wahl fehlt melden'], [kennung === 'postgre' ? 'Team-Daten lesen (SQL)' : 'Team-Daten laden']]);
		assert.deepEqual(ziel('Wahl fehlt melden'), [['Wahl fehlt: Fehler auslösen']]);
		assert.equal(new Set(wf.nodes.map(n => n.id)).size, wf.nodes.length, 'IDs eindeutig');
		assert.deepEqual(await workflowBauen(kennung), wf, 'gleicher Bau, gleiche Datei');
	}
});

test('Portal-API v2: nicht gewählte Variante → 409, Wahl fehlt → 503 und Abbruch, nichts dahinter läuft', async () => {
	for (const [eigene, andere] of [['supabase', 'postgre'], ['postgre', 'supabase']]) {
		const wf = simulierbar(await workflowBauen(eigene));
		const falsch = await ausfuehren(wf, aufruf(WAHL(andere)));
		assert.equal(falsch.code, 409, eigene);
		assert.deepEqual(falsch.antwort.datenbank, { gewaehlt: andere, variante: eigene });
		assert.match(falsch.antwort.fehler, /^Falsche Datenbank-Variante/);
		assert.deepEqual(falsch.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen']);
		for (const zeilen of [[], [{ id: 1, schluessel: 'DATENBANK', wert: 'xyz' }]]) {
			await assert.rejects(ausfuehren(wf, aufruf({ 'Datenbank-Wahl lesen': () => zeilen })), e => {
				assert.match(e.message, /Datenbank-Wahl fehlt oder ist ungültig/);
				assert.deepEqual([e.code, e.antwort], [503, { ok: false, fehler: FEHLT }]);
				return true;
			});
		}
	}
});

// Ohne eingetragenen Zugang wählt n8n nach dem Import selbst einen aus (15.12.2026: „Supabase account Pilot“, falsches Projekt)
test('Portal-API v2 (Supabase): beide HTTP-Knoten bringen den Zugang „Supabase account“ mit', async () => {
	const knoten = (await workflowBauen('supabase')).nodes.filter(n => n.parameters.nodeCredentialType === 'supabaseApi');
	assert.deepEqual(knoten.map(n => n.name).sort(), ['In Supabase schreiben', 'Team-Daten laden']);
	for (const n of knoten) assert.deepEqual(n.credentials, { supabaseApi: { id: 'NpKrSLYxAsarf8ar', name: 'Supabase account' } }, n.name);
});

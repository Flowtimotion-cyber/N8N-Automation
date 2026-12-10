// Gemeinsame Test-Hilfen für die Datenbank-Weiche (C_DataBaseKnoten.weiche / webhookWeiche) im Workflow-Simulator.
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

// Antwort der Datentabelle Portal_Einstellungen: gewählte Variante w
export const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });

// Webhook-Weiche in beiden Varianten prüfen:
//   sdkBauen(kennung, { ungetestetErlauben }) liefert den SDK-Text; aufruf = Optionen für ausfuehren (body, antworten, kontext …)
//   ohne WAHL. Erwartet: Aufruf der nicht gewählten Variante → 409 mit datenbank { gewaehlt, variante }, kein weiterer
//   Knoten mit Anfrage, keine Datenbank; fehlende oder ungültige Wahl → HTTP 503 mit verständlichem fehler, danach Abbruch
//   „Datenbank-Wahl fehlt“ (Stop and Error, Fehler-Workflow); gewählte Variante → weder 409 noch 503.
export async function webhookWeichePruefen(sdkBauen, aufruf, { name = 'weiche' } = {}) {
	const TMP = mkdtempSync(join(tmpdir(), name + '-'));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	for (const [eigene, andere] of [['supabase', 'postgre'], ['postgre', 'supabase']]) {
		const datei = join(TMP, eigene + '.gen.js');
		writeFileSync(datei, sdkBauen(eigene, { ungetestetErlauben: true }));
		const wf = workflowLaden(datei);
		const falsch = await ausfuehren(wf, { ...aufruf, antworten: { ...(aufruf.antworten || {}), ...WAHL(andere) }, datenbank: nieDatenbank });
		assert.equal(falsch.code, 409, eigene + ' bei Wahl ' + andere);
		assert.equal(falsch.antwort.ok, false);
		assert.match(falsch.antwort.fehler, /Falsche Datenbank-Variante/);
		assert.deepEqual(falsch.antwort.datenbank, { gewaehlt: andere, variante: eigene });
		assert.equal(falsch.antwort.konflikt, undefined, 'kein Konflikt-Dialog im Portal');
		assert.deepEqual(falsch.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ': nach der Weiche läuft nichts');
		for (const zeilen of [[], [{ id: 1, schluessel: 'DATENBANK', wert: 'xyz' }]]) {
			await assert.rejects(ausfuehren(wf, { ...aufruf, antworten: { ...(aufruf.antworten || {}), 'Datenbank-Wahl lesen': () => zeilen }, datenbank: nieDatenbank }), e => {
				assert.match(e.message, /Datenbank-Wahl fehlt oder ist ungültig/);
				assert.equal(e.code, 503, eigene + ': 503 vor dem Abbruch');
				assert.deepEqual(e.antwort, { ok: false, fehler: 'Die Datenbank-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.' });
				return true;
			});
		}
		const richtig = await ausfuehren(wf, { ...aufruf, antworten: { ...(aufruf.antworten || {}), ...WAHL(eigene) }, datenbank: aufruf.datenbank || (async () => []) });
		assert.ok(![409, 503].includes(richtig.code), eigene + ' bei Wahl ' + eigene);
		assert.equal(richtig.anfragen[0].knoten, 'Datenbank-Wahl lesen');
	}
}

// Tests für team/n8n/C_WhatsAppWissen.js und den Workflow „KOM: Bot-Wissen laden (manuell)“ in beiden Varianten
// (team/n8n/bauen-wa-wissen.mjs). Start: npm run test:team:wa-wissen
//   1. Gleichheit mit dem Live-Workflow vom 26.11.2026 (team/n8n/wa-wissen.supabase.vorlage.json): „Zeilen bauen“ läuft in vm mit den
//      echten Dateien aus kommunikation/agent/ und mit zufällig zerschnittenen Texten wie C_WhatsAppWissen.
//   2. Workflow im Simulator: PostgreSQL (PGlite, zweimal laden = ersetzen) und Supabase (Aufrufe); GitHub wird gespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_WhatsAppWissen } from '../n8n/C_WhatsAppWissen.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-wa-wissen.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const W = C_WhatsAppWissen;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/wa-wissen.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const PROMPT = readFileSync(pfad('../../kommunikation/agent/systemprompt.md'), 'utf8').replace(/\r\n/g, '\n');
const WISSEN = readFileSync(pfad('../../kommunikation/agent/wissen.md'), 'utf8').replace(/\r\n/g, '\n');
const kopie = x => JSON.parse(JSON.stringify(x));

// Alter Code in vm; new Date() liefert die feste Zeit jetzt. Ergebnis oder { fehler } (der Knoten wirft bei unvollständigem Text)
const altLaufen = (p, w, jetzt) => {
	const knoten = { 'Prompt holen': [{ json: { text: p } }], 'Wissen holen': [{ json: { text: w } }] };
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } };
	const ctx = vm.createContext({ $: n => ({ first: () => knoten[n][0] }), Date: FesteZeit, JSON, String, Error });
	try { return kopie(vm.runInContext('(function(){\n' + ALT['Zeilen bauen'] + '\n})()', ctx))[0].json; }
	catch (e) { return { fehler: e.message }; }
};
const neuLaufen = (p, w, jetzt) => { try { return kopie(W.zeilen(p, w, jetzt)); } catch (e) { return { fehler: e.message }; } };

test('Gleichheit mit dem Live-Workflow: Zeilen bauen (echte Dateien und 2000 zerschnittene Texte)', () => {
	const jetzt = Date.parse('2026-12-07T15:00:00.000Z');
	const echt = neuLaufen(PROMPT, WISSEN, jetzt);
	assert.ok(!echt.fehler, 'die echten Dateien gehen durch: ' + echt.fehler);
	assert.deepEqual(echt, altLaufen(PROMPT, WISSEN, jetzt));
	assert.deepEqual(echt.zeilen.map(z => z.schluessel), ['wa_prompt', 'wa_wissen']);
	assert.ok(!echt.zeilen[1].wert.includes('\n## Quellen'), 'Quellen abgeschnitten');
	let s = 7122026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const schnitt = t => r() < 0.1 ? null : t.slice(Math.floor(r() * r() * t.length), t.length - Math.floor(r() * r() * t.length));
	const arten = { ok: 0, fehler: 0 };
	for (let n = 0; n < 2000; n++) {
		const p = r() < 0.05 ? 'kurz\n---\nx' : schnitt(PROMPT), w = r() < 0.05 ? WISSEN.replace(/Förderung/g, 'Zuschuss') : schnitt(WISSEN);
		const a = altLaufen(p, w, jetzt);
		assert.deepEqual(neuLaufen(p, w, jetzt), a, 'Fall ' + n);
		arten[a.fehler ? 'fehler' : 'ok']++;
	}
	assert.ok(arten.ok > 100 && arten.fehler > 100, 'genug Fälle beider Arten (' + JSON.stringify(arten) + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_WhatsAppWissen.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, Error });
	vm.runInContext(lib + '\nthis.W = C_WhatsAppWissen;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-wissen');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WhatsAppWissen eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}/, 'kein Schlüssel in der Datei');
	}
});

// ===== Workflow im Simulator =====
const github = (prompt, wissen) => ({ 'Prompt holen': a => { assert.equal(a.url, W.QUELLE + 'systemprompt.md'); return [{ text: prompt }]; }, 'Wissen holen': a => { assert.equal(a.url, W.QUELLE + 'wissen.md'); return [{ text: wissen }]; } });

test('Workflow PostgreSQL (PGlite): Prompt und Wissen landen in kom_einstellungen, zweites Laden ersetzt', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec("insert into kom_einstellungen (schluessel, wert) values ('wa_app_secret', 'bleibt'), ('wa_wissen', 'alt')");
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (p, w) => ausfuehren(wf, { start: 'Start', antworten: github(p, w), datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const q = async () => Object.fromEntries((await pg.query("select schluessel, wert from kom_einstellungen order by schluessel")).rows.map(z => [z.schluessel, z.wert]));

	const r = await lauf(PROMPT, WISSEN);
	const erwartet = W.zeilen(PROMPT, WISSEN, Date.now());
	assert.deepEqual(r.ausgaben['Ergebnis'][0].json, { ok: true, ...erwartet.laengen });
	let e = await q();
	assert.equal(e.wa_prompt, erwartet.zeilen[0].wert);
	assert.equal(e.wa_wissen, erwartet.zeilen[1].wert);
	assert.equal(e.wa_app_secret, 'bleibt', 'andere Einstellungen bleiben');

	// Zweites Laden mit geändertem Wissen: ersetzt, keine doppelten Zeilen
	await lauf(PROMPT, WISSEN.replace('Förderung', 'Förderung (neu)'));
	e = await q();
	assert.match(e.wa_wissen, /Förderung \(neu\)/);
	assert.equal((await pg.query("select count(*)::int as n from kom_einstellungen where schluessel like 'wa_%'")).rows[0].n, 3);
	// Unvollständiger Text: Lauf bricht ab, die Datenbank bleibt unverändert
	await assert.rejects(lauf('kurz', WISSEN), /Prompt sieht unvollständig aus/);
	assert.match((await q()).wa_wissen, /Förderung \(neu\)/);
});

test('Workflow Supabase: Aufruf wie vorher (Upsert auf schluessel), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-wissen-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: 'Start', antworten: { ...github(PROMPT, WISSEN), 'In Datenbank speichern': () => [{ statusCode: 201 }] } });
	const a = r.anfragen.find(x => x.knoten === 'In Datenbank speichern');
	assert.equal(a.methode, 'POST');
	assert.match(a.url, /^https:\/\/llhwmzhvhluamxwemaqx\.supabase\.co\/rest\/v1\/kom_einstellungen\?on_conflict=schluessel$/);
	assert.match(a.prefer, /resolution=merge-duplicates/);
	assert.deepEqual(JSON.parse(a.body).map(z => z.schluessel), ['wa_prompt', 'wa_wissen']);
	assert.equal(r.ausgaben['Ergebnis'][0].json.ok, true);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { start: 'Start', antworten: github(PROMPT, WISSEN) }), /VORLÄUFIG gesperrt/);
});

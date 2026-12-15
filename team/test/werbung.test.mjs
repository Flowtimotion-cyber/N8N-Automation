// Tests für team/n8n/C_Werbung.js und den Workflow „TEAM: ChatGPT-Werbung (Portal)“ in beiden Varianten (team/n8n/bauen-werbung.mjs).
// Start: npm run test:team:werbung
//   1. Gleichheit mit der Fassung vom 13.11.2026 (team/n8n/werbung.supabase.vorlage.gen.js, so läuft sie live): die alte Bibliothek
//      (eingebettet in „Anfrage prüfen“) und der alte Code von „Eingang“ laufen in vm mit denselben zufälligen Eingaben wie C_Werbung.
//   2. Workflow im Simulator: PostgreSQL (PGlite: Mitglied aus team_mitglieder) und Supabase (Aufrufe); die Quelle ads-kpis wird gespielt.
// Die Logik selbst (Rechte, Zeitraum, Zwischenspeicher, Zuschnitt) prüft werbung/test/kennzahlen.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_Werbung } from '../n8n/C_Werbung.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-werbung.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);
import { werbungMuster } from '../../werbung/dev/mock.mjs';

const W = C_Werbung;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const ALT_WF = workflowLaden(pfad('../n8n/werbung.supabase.vorlage.gen.js'));
const altCode = name => ALT_WF.knoten.get(name).config.parameters.jsCode;
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));

// Die alte Bibliothek: alles in „Anfrage prüfen“ vor dem eigentlichen Knoten-Code
const ALT_LIB = altCode('Anfrage prüfen').split('\n// Zugang und Zeitraum prüfen')[0];
const ALT = vm.runInNewContext(ALT_LIB + '\n({ ADS_ROLLEN, ADS_TAGE_STANDARD, ADS_TAGE_MIN, ADS_TAGE_MAX, ADS_CACHE_MS, ADS_VERALTET_MAX_MS, ADS_CACHE_EINTRAEGE, ADS_QUELLE, tageBegrenzen, kennzahlenLesen, adsAnfrage, adsAntwort })', {});
const altEingang = body => vm.runInNewContext('(function(){\n' + altCode('Eingang') + '\n})()', { $: () => ({ first: () => ({ json: { body } }) }), JSON, String, RegExp })[0].json;
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

test('Gleichheit mit der Fassung vom 13.11.2026: Konstanten, Eingang, Zeitraum, Anfrage, Antwort (3000 zufällige Fälle)', () => {
	assert.deepEqual([W.ROLLEN, W.TAGE_STANDARD, W.TAGE_MIN, W.TAGE_MAX, W.CACHE_MS, W.VERALTET_MAX_MS, W.CACHE_EINTRAEGE, W.QUELLE],
		[kopie(ALT.ADS_ROLLEN), ALT.ADS_TAGE_STANDARD, ALT.ADS_TAGE_MIN, ALT.ADS_TAGE_MAX, ALT.ADS_CACHE_MS, ALT.ADS_VERALTET_MAX_MS, ALT.ADS_CACHE_EINTRAEGE, ALT.ADS_QUELLE]);
	let s = 7122026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const eins = l => l[Math.floor(r() * l.length)];
	const T0 = Date.parse('2026-12-07T10:00:00Z');
	const TAGE = [undefined, null, '', 'abc', 0, -5, 1, 7, '14', 14.9, 30, 90, 91, 1e9, NaN, Infinity, {}, '30; drop'];
	const ich = () => eins([null, {}, { mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv' }, { mitglied_id: 'm_timo', rolle: 'admin', status: 'gesperrt' },
		{ mitglied_id: 'm_timo', rolle: 'admin', status: 'eingeladen' }, { mitglied_id: 'm_murat', rolle: 'vertrieb', status: 'aktiv' }, { mitglied_id: 'm_x', rolle: undefined, status: 'aktiv' }]);
	const muster = () => eins([werbungMuster('standard', eins([7, 14, 30]), T0), werbungMuster('ohne-leads', 7, T0), werbungMuster('leer', 7, T0)]);
	const body = () => eins([muster(), JSON.stringify(muster()), 'kein json', null, [], { gesamt: {} }, { gesamt: { klicks: '12' }, situationen: [null, { situation: 5, klicks: 'x' }], waehrung: 'euro' }]);
	const cache = () => {
		const c = {};
		for (const t of [7, 14, 30, 1, 2, 3, 4]) if (r() < 0.4) c[t] = { zeit: eins([T0 - 60e3, T0 - Math.floor(r() * 2 * 864e5), T0 + 6e5]), daten: eins([{ kampagne: 'K', gesamt: {} }, null]) };
		return eins([c, c, {}, undefined, null]);
	};
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		const tage = eins(TAGE), jetzt = T0 + Math.floor(r() * 6e5);
		assert.deepEqual(W.tageBegrenzen(tage), ALT.tageBegrenzen(tage), 'Zeitraum ' + n);
		const b = eins([{ token: 'ab'.repeat(16), daten: { tage } }, JSON.stringify({ token: 'AB'.repeat(16), daten: 5 }), '{kaputt', null, { token: 'x'.repeat(30) }, { token: 'a'.repeat(20), daten: [] }]);
		assert.deepEqual(lauf(() => W.eingang(b)), lauf(() => altEingang(b)), 'Eingang ' + n);
		const i = ich(), c = cache();
		const a = lauf(() => ALT.adsAnfrage(i, { tage }, c, jetzt));
		assert.deepEqual(lauf(() => W.anfrage(i, { tage }, c, jetzt)), a, 'Anfrage ' + n);
		const http = { statusCode: eins([200, 200, 201, 401, 403, 500, 0, undefined, '200']), body: body() };
		const t = W.tageBegrenzen(tage);
		const alt = lauf(() => ALT.adsAntwort(http, t, c, jetzt));
		assert.deepEqual(lauf(() => W.antwort(http, t, c, jetzt)), alt, 'Antwort ' + n);
		const art = (a.aktion || 'fehler') + '/' + alt.code + (alt.antwort && alt.antwort.veraltet ? '/veraltet' : '');
		arten[art] = (arten[art] || 0) + 1;
	}
	for (const art of ['fehler/200', 'abrufen/200', 'abrufen/502', 'antwort/200']) assert.ok(Object.keys(arten).some(k => k.startsWith(art.split('/')[0])), art);
	assert.ok(Object.keys(arten).some(k => k.endsWith('/veraltet')) && Object.keys(arten).some(k => k.endsWith('/502')), 'genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, kein Schlüssel', () => {
	const lib = readFileSync(new URL('../n8n/C_Werbung.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, Error });
	vm.runInContext(lib + '\nthis.W = C_Werbung;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-werbung');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_Werbung eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|x-api-key\s*['"]?\s*[:=]/i, 'kein Schlüssel in der Datei');
	}
	assert.deepEqual([VARIANTEN.supabase.webhook, VARIANTEN.postgre.webhook], ['team-ads', 'team-ads-pg']);
});

// ===== Workflow im Simulator =====
const TIMO = 'ab'.repeat(16), MURAT = 'cd'.repeat(16);
const quelle = (status = 200, merk = []) => ({ 'Kennzahlen abrufen': a => { merk.push(a); return status === 200 ? [werbungMuster('standard', 7, Date.now())] : [{ statusCode: status, body: { fehler: 'x' } }]; } });

test('Workflow PostgreSQL (PGlite): Mitglied aus der Datenbank, Rechte, Zwischenspeicher, Datenbankfehler', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, rolle, typ, status, token) values ('mf-anna', 'Anna', 'admin', 'mensch', 'aktiv', '${TIMO}'), ('mf-dan', 'Dan', 'vertrieb', 'mensch', 'aktiv', '${MURAT}')`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const speicher = {};
	const fragen = (body, antworten = quelle()) => ausfuehren(wf, { body, antworten, kontext: { $getWorkflowStaticData: () => speicher }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const abrufe = [];
	const r = await fragen({ token: TIMO, daten: { tage: 7 } }, quelle(200, abrufe));
	assert.equal(r.code, 200);
	assert.equal(r.antwort.ok, true);
	assert.equal(r.antwort.aus_cache, false);
	assert.ok(r.antwort.gesamt.leads > 0 && r.antwort.situationen.length > 0);
	assert.equal(abrufe[0].url, W.QUELLE);
	// zweiter Aufruf innerhalb von fünf Minuten: aus dem Zwischenspeicher, keine Anfrage an die Quelle
	const r2 = await fragen({ token: TIMO, daten: { tage: 7 } }, quelle(200, abrufe));
	assert.deepEqual([r2.code, r2.antwort.aus_cache, abrufe.length], [200, true, 1]);
	// Rolle vertrieb: 403; unbekannter oder kaputter Code: 401
	assert.deepEqual([(await fragen({ token: MURAT })).code, (await fragen({ token: 'ef'.repeat(16) })).code, (await fragen({ token: 'kein-hex' })).code, (await fragen('{kaputt')).code], [403, 401, 401, 401]);
	// Quelle lehnt ab, Zeitraum ohne Zwischenspeicher: 502 mit Hinweis
	const r3 = await fragen({ token: TIMO, daten: { tage: 30 } }, quelle(401));
	assert.deepEqual([r3.code, r3.antwort.fehler], [502, 'Die Datenquelle der ChatGPT-Werbung hat den Zugang abgelehnt. Bitte gib Timo Bescheid.']);
	// Datenbank nicht da: verständliche Meldung statt „Zugang ungültig“, keine Anfrage an die Quelle
	await pg.exec('alter table team_mitglieder rename to team_mitglieder_weg');
	const r4 = await fragen({ token: TIMO, daten: { tage: 14 } }, quelle(200, abrufe));
	assert.equal(r4.antwort.ok, false);
	assert.notEqual(r4.code, 200);
	assert.equal(abrufe.length, 1);
});

test('Workflow Supabase: Aufrufe wie vorher (team_mitglieder per token), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'werbung-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const antworten = { 'Mitglied prüfen': () => [{ mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' }], ...quelle() };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { body: { token: TIMO, daten: { tage: 7 } }, antworten, kontext: { $getWorkflowStaticData: () => ({}) } });
	const m = r.anfragen.find(a => a.knoten === 'Mitglied prüfen');
	assert.deepEqual([m.methode, m.url], ['GET', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_mitglieder?select=mitglied_id,rolle,status,typ&token=eq.' + TIMO]);
	assert.deepEqual([r.code, r.antwort.ok], [200, true]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { body: { token: TIMO }, antworten, kontext: { $getWorkflowStaticData: () => ({}) } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'werbung-weiche' });
});

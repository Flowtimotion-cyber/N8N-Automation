// Tests für team/n8n/C_WhatsAppTeam.js und den Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“ in beiden Varianten
// (team/n8n/bauen-wa-team.mjs). Start: npm run test:team:wa-team
//   1. Gleichheit mit dem Live-Workflow vom 23.11.2026 (team/n8n/wa-team.supabase.vorlage.json): „Aufteilen“ und „Ergebnis bauen“
//      laufen in vm mit denselben zufälligen Eingaben wie C_WhatsAppTeam.
//   2. Workflow im Simulator: PostgreSQL (PGlite, Einträge vom echten Trigger kom_aufgabe_zugewiesen) und Supabase; Meta wird gespielt.
//   3. Weiche: nur die gewählte Variante läuft (die andere fragt weder Meta noch die Datenbank), fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_WhatsAppTeam } from '../n8n/C_WhatsAppTeam.js';
import { sdkBauen, VARIANTEN, WABA } from '../n8n/bauen-wa-team.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const W = C_WhatsAppTeam;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/wa-team.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const altLaufen = (name, eingabe, knoten = {}) => {
	const $ = n => ({ first: () => knoten[n][0], all: () => knoten[n] });
	const ctx = vm.createContext({ $, $input: { first: () => eingabe[0], all: () => eingabe }, JSON, String, Number, Object, Array, RegExp });
	return JSON.parse(JSON.stringify(vm.runInContext('(function(){\n' + ALT[name] + '\n})()', ctx)));
};
const json = x => JSON.parse(JSON.stringify(x));

test('Gleichheit mit dem Live-Workflow: Aufteilen und Ergebnis bauen (2000 Zufallseingaben)', () => {
	let s = 4122026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const w = L => L[Math.floor(r() * L.length)];
	const text = () => w(['', null, 'Kurt', 'Timo Merz', 'Zeile\nmit\tTab', 'viel     Leerraum', 'A'.repeat(45), 'B'.repeat(210), 'Ümlaut ß']);
	let gesendet = 0;
	for (let n = 0; n < 2000; n++) {
		const liste = Array.from({ length: Math.floor(r() * 5) }, (_, i) => r() < 0.1 ? w([null, {}, 'x']) : ({
			id: w([i + 1, 0, null, '7']), art: w(['neue_aufgabe', 'chat_erwaehnung', 'unbekannt', undefined]),
			wa: w(['491701234567', '49170', '+491701234567', 4917012345678, '', null, '1234567890123456']), an_name: text(), von_name: text(), titel: text()
		}));
		const roh = r() < 0.1 ? [{ json: {} }] : [{ json: { liste: r() < 0.1 ? null : liste } }];
		const alt = altLaufen('Aufteilen', roh);
		assert.deepEqual(W.aufteilen(roh[0].json.liste).map(j => ({ json: json(j) })), alt, 'Aufteilen, Fall ' + n);
		if (!alt.length) continue;
		gesendet++;
		const antworten = alt.map(() => ({ json: w([{ statusCode: 200, body: { messages: [{ id: 'wamid.1' }] } }, { statusCode: 200, body: {} }, { statusCode: 400, body: { error: { code: 131026, message: 'Message undeliverable' } } },
			{ statusCode: 500, body: { error: { message: 'x'.repeat(600) } } }, {}, { statusCode: '201', body: { messages: [{}] } }]) }));
		assert.deepEqual(json(W.ergebnisse(alt, antworten)), altLaufen('Ergebnis bauen', antworten, { 'Aufteilen': alt }).map(i => i.json), 'Ergebnis bauen, Fall ' + n);
	}
	assert.ok(gesendet > 300, 'genug Fälle mit Nachrichten (' + gesendet + ')');
	assert.equal(W.vorlageFrei({ body: { data: [{ name: 'neue_aufgabe', status: 'APPROVED' }] } }), true);
	assert.equal(W.vorlageFrei({ body: { data: [{ name: 'neue_aufgabe', status: 'PENDING' }] } }), false);
	assert.equal(W.vorlageFrei(null), false);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_WhatsAppTeam.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp });
	vm.runInContext(lib + '\nthis.W = C_WhatsAppTeam;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-team');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WhatsAppTeam eingebettet');
		assert.match(gen, /newCredential\('Whatsapp Momentum'\)/);
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|EAA[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
	}
});

// ===== Workflow im Simulator =====
const vorlageFrei = () => [{ data: [{ name: 'neue_aufgabe', status: 'APPROVED', language: 'de' }] }];
// Gespielte Cloud API (kom_norm_tel macht aus +49 0… die Nummer 49…, ohne die führende 0): Nummer …0002 wird abgelehnt, alle anderen angenommen
// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weiche)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });
const ohneWahl = L => L.filter(a => a.knoten !== 'Datenbank-Wahl lesen');
const cloudApi = r => JSON.parse(r.body).to.endsWith('0002') ? [{ statusCode: 400, error: { code: 131026, message: 'Message undeliverable' } }] : [{ messages: [{ id: 'wamid.x' }] }];

test('Workflow PostgreSQL (PGlite): Aufgabe zuweisen → Trigger → Vorlage senden → Ergebnis in der Warteschlange', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`
		insert into team_mitglieder (mitglied_id, name, rolle, status, typ, telefon, whatsapp_ok) values
			('m_anna', 'Anna Test', 'admin', 'aktiv', 'mensch', null, false),
			('m_ben', 'Ben Test', 'dozent', 'aktiv', 'mensch', '+49 0000 000001', true),
			('m_bea', 'Bea Test', 'team', 'aktiv', 'mensch', '+49 0000 000002', true),
			('m_clara', 'Clara Test', 'team', 'aktiv', 'mensch', '+49 0000 000003', false)
		on conflict (mitglied_id) do update set telefon = excluded.telefon, whatsapp_ok = excluded.whatsapp_ok;
		insert into team_aufgaben (aufgabe_id, titel, bearbeiter, erstellt_von, prio) values
			('a_1', 'Angebot schreiben', '{m_ben}', 'm_anna', 5),
			('a_2', 'Rückruf', '{m_bea}', 'm_anna', 5),
			('a_3', 'Nur für Clara', '{m_clara}', 'm_anna', 5);
	`);
	const q = async () => (await pg.query("select aufgabe_id, status, versuche, fehler from kom_benachrichtigungen order by id")).rows;
	assert.deepEqual((await q()).map(z => [z.aufgabe_id, z.status]), [['a_1', 'offen'], ['a_2', 'offen'], ['a_3', 'offen']], 'Trigger legt Einträge an');

	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (antworten = {}) => ausfuehren(wf, { start: 'Jede Minute', antworten: { ...WAHL('postgre'), 'Vorlage geprüft?': vorlageFrei, 'Vorlage senden': cloudApi, ...antworten }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const r = await lauf();
	const gesendet = r.anfragen.filter(a => a.knoten === 'Vorlage senden').map(a => JSON.parse(a.body));
	assert.equal(ohneWahl(r.anfragen)[0].url, 'https://graph.facebook.com/v26.0/' + WABA + '/message_templates?name=neue_aufgabe&fields=name,status,language');
	assert.deepEqual(gesendet.map(b => [b.to, b.template.name, b.template.components[0].parameters.map(p => p.text)]),
		[['49000000001', 'neue_aufgabe', ['Ben', 'Anna', 'Angebot schreiben']], ['49000000002', 'neue_aufgabe', ['Bea', 'Anna', 'Rückruf']]]);
	assert.deepEqual((await q()).map(z => [z.aufgabe_id, z.status, z.versuche]), [['a_1', 'gesendet', 1], ['a_2', 'offen', 1], ['a_3', 'uebersprungen', 0]]);
	assert.match((await q())[1].fehler, /131026 Message undeliverable/);
	assert.equal((await q())[2].fehler, 'kein Empfänger mit WhatsApp-Einwilligung');

	// Zwei weitere Läufe: Bea wird noch zweimal versucht, dann „fehler“; Ben bekommt nichts doppelt
	await lauf(); const r3 = await lauf();
	assert.deepEqual((await q()).map(z => [z.aufgabe_id, z.status, z.versuche]), [['a_1', 'gesendet', 1], ['a_2', 'fehler', 3], ['a_3', 'uebersprungen', 0]]);
	assert.equal(r3.anfragen.filter(a => a.knoten === 'Vorlage senden').length, 1);
	// Leere Warteschlange: nichts senden
	const r4 = await lauf();
	assert.equal(r4.anfragen.filter(a => a.knoten === 'Vorlage senden').length, 0);
	// Vorlage nicht freigegeben: Datenbank wird gar nicht gefragt
	await pg.exec("insert into team_aufgaben (aufgabe_id, titel, bearbeiter, erstellt_von) values ('a_4', 'Noch eine', '{m_ben}', 'm_anna')");
	const r5 = await lauf({ 'Vorlage geprüft?': () => [{ data: [{ name: 'neue_aufgabe', status: 'PENDING' }] }] });
	assert.deepEqual(ohneWahl(r5.anfragen).map(a => a.knoten), ['Vorlage geprüft?']);
	assert.equal((await q()).at(-1).status, 'offen');
});

test('Workflow Supabase: Aufrufe wie vorher (rpc), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-team-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const SB = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
	const liste = [{ id: 11, art: 'chat_erwaehnung', aufgabe_id: null, titel: 'Bitte ansehen', an_name: 'Ben', wa: '4900000001', von_name: 'Anna' }, { id: 12, art: 'neue_aufgabe', titel: 'X', an_name: 'Bea', wa: '4900000002', von_name: 'Anna' }];
	const r = await ausfuehren(wf, { start: 'Jede Minute', antworten: { ...WAHL('supabase'), 'Vorlage geprüft?': vorlageFrei, 'Warteschlange holen': () => [{ liste }], 'Vorlage senden': cloudApi, 'Ergebnis melden': () => [{ id: 1, status: 'gesendet' }] } });
	const holen = r.anfragen.find(a => a.knoten === 'Warteschlange holen');
	assert.deepEqual([holen.methode, holen.url, JSON.parse(holen.body)], ['POST', SB + 'rpc/kom_benachrichtigungen_holen', {}]);
	assert.equal(JSON.parse(r.anfragen.find(a => a.knoten === 'Vorlage senden').body).template.name, 'chat_erwaehnung');
	const melden = r.anfragen.filter(a => a.knoten === 'Ergebnis melden');
	assert.deepEqual(melden.map(a => [a.url, JSON.parse(a.body)]), [
		[SB + 'rpc/kom_benachrichtigung_ergebnis', { p_id: 11, p_ok: true, p_fehler: null }],
		[SB + 'rpc/kom_benachrichtigung_ergebnis', { p_id: 12, p_ok: false, p_fehler: '131026 Message undeliverable' }]]);
	// echte Datei: bis zum Test gegen Supabase gesperrt (Lauf bricht ab, der Fehler-Workflow meldet es)
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	await assert.rejects(ausfuehren(echt, { start: 'Jede Minute', antworten: { ...WAHL('supabase'), 'Vorlage geprüft?': vorlageFrei, 'Warteschlange holen': () => [{ liste }] } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: nur die gewählte Variante fragt Meta und die Datenbank, fehlende Wahl bricht ab', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-team-weiche-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	for (const [wf, eigene, andere] of [[workflowLaden(join(TMP, 'sb.gen.js')), 'supabase', 'postgre'], [workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const still = await ausfuehren(wf, { start: 'Jede Minute', antworten: { ...WAHL(andere), 'Vorlage geprüft?': vorlageFrei }, datenbank: nieDatenbank });
		assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ' bei Wahl ' + andere);
		await assert.rejects(ausfuehren(wf, { start: 'Jede Minute', antworten: { 'Datenbank-Wahl lesen': () => [], 'Vorlage geprüft?': vorlageFrei }, datenbank: nieDatenbank }), /Datenbank-Wahl fehlt/);
		const weiter = await ausfuehren(wf, { start: 'Jede Minute', antworten: { ...WAHL(eigene), 'Vorlage geprüft?': () => [{ data: [] }] }, datenbank: nieDatenbank });
		assert.deepEqual(weiter.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen', 'Vorlage geprüft?'], eigene + ' bei Wahl ' + eigene);
	}
});

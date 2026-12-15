// Tests für team/n8n/C_PortalAssistent.js und den Workflow „TEAM: Portal-Assistent (Fragen zu Firma und Portal)“ in beiden Varianten
// (team/n8n/bauen-portal-assistent.mjs). Start: npm run test:team:portal-assistent
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/portal-assistent.supabase.vorlage.json): „Zugang prüfen und Wissen bauen“
//      und „Antwort formen“ laufen in vm mit denselben zufälligen Portaldaten, Anfragen und Zeiten wie C_PortalAssistent.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_laden aus dem Schema) und Supabase (Aufrufe); OpenAI wird gespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_PortalAssistent } from '../n8n/C_PortalAssistent.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-portal-assistent.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const P = C_PortalAssistent;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/portal-assistent.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const kopie = x => JSON.parse(JSON.stringify(x));

// Alter Code in vm; Date.now und new Date() liefern die feste Zeit jetzt
const altLaufen = (name, knoten, jetzt) => {
	const FesteZeit = class extends Date {
		constructor(...a) { if (a.length) super(...a); else super(jetzt); }
		static now() { return jetzt; }
	};
	const ctx = vm.createContext({ $: n => ({ first: () => knoten[n][0] }), $input: { first: () => knoten.$input[0] }, Date: FesteZeit, JSON, String, Number, Math, Array });
	try { return kopie(vm.runInContext('(function(){\n' + ALT[name] + '\n})()', ctx))[0].json; }
	catch (e) { return { fehler: e.constructor.name }; }
};
const neuLaufen = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

// ===== Zufällige Portaldaten =====
let s = 7122026 >>> 0;
const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const eins = l => l[Math.floor(r() * l.length)];
const viele = (n, f) => Array.from({ length: Math.floor(r() * n) }, (_, i) => f(i));
const TAG = 864e5;
const datum = jetzt => new Date(jetzt + Math.floor((r() - 0.7) * 90) * TAG).toISOString().slice(0, 10);
const TEXTE = ['Kurzer Text', 'Zeile 1\nZeile 2  \n\nZeile 3', 'Passwort: geheim123\nNormal', 'api_key = sk-abcdefghijklmnopqrstuv', 'ghp_1234567890abcdefghij Rest',
	'Ein sehr langer Token ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 hier', 'login: kurt\npin: 1234', 'x'.repeat(2000), '', null, 'Förderung und AZAV\n- Punkt'];
const TOKENS = ['t'.repeat(24), 'u'.repeat(30), 'kurz', 'v'.repeat(20)];
const daten = jetzt => {
	const mitglieder = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, i) => ({ mitglied_id: eins(['m_timo', 'm_murat', 'm_ben', 'm_' + i, null]), name: eins(['Timo', 'Murat', 'Ben', 'Claude', 'Anna']), token: eins(TOKENS.concat([null])),
		status: eins(['aktiv', 'aktiv', 'aktiv', 'inaktiv']), typ: eins(['mensch', 'mensch', 'mensch', 'agent']), rolle: eins(['admin', 'team', 'dozent']), funktion: eins([null, 'Leitung', 'Vertrieb']),
		vertrag_std: eins([0, null, 40, 80.5, '60']), abrechnung_ab: eins([null, '2026-10-05', '2026-11-01', 'kaputt']), startguthaben_min: eins([0, 120, null, -60]) }));
	const ids = mitglieder.map(m => m.mitglied_id).concat(['m_weg', null]);
	return {
		mitglieder: r() < 0.05 ? undefined : mitglieder.concat(r() < 0.1 ? [null] : []),
		zeiten: viele(25, () => ({ mitglied_id: eins(ids), datum: r() < 0.05 ? 'kaputt' : datum(jetzt), minuten: eins([30, 240, 480, '90', null]), status: eins(['freigegeben', 'eingereicht', 'offen']) })),
		abrechnung: viele(4, () => ({ mitglied_id: eins(ids), monat: eins(['2026-10', '2026-11', '2026-12']), ausgezahlt_min: eins([4800, 3600, null]), konto_nachher_min: eins([0, 300, -100, null]) })),
		aufgaben: viele(15, () => ({ titel: eins(['Webseite', 'Kurs', 'Steuer']), status: eins(['Offen', 'In Arbeit', 'Erledigt', 'Erledigt']), prio: eins([1, 2, 3]), verantwortlich: eins(ids),
			deadline: eins([null, '2026-12-24']), projekt: eins([null, 'Webseite']), label: eins([null, 'Bug']), beschreibung: eins(TEXTE),
			erledigt_am: eins([null, new Date(jetzt - Math.floor(r() * 60) * TAG).toISOString(), 'kaputt']) })),
		projekte: viele(4, () => ({ name: eins(['Webseite', 'Kurs']), status: eins([null, 'aktiv', 'pausiert']), verantwortlich: eins(ids), beschreibung: eins(TEXTE),
			links: eins([null, [], [{ titel: 'Notion', url: 'https://notion.so/x' }, { url: 'https://x.de/?token=abc' }, { titel: 'kaputt', url: 'ftp://y' }, null]]) })),
		notizen: viele(8, () => ({ titel: eins(['Aktuelles', 'Wochenstand 2026-11-30', 'Wochenstand 2026-12-07', 'Wochenstand 2026-11-23', 'Wochenstand 2026-11-16', 'Wochenstand 2026-11-09', 'Zugänge']),
			projekt: eins(['Firmenwissen', 'Firmenwissen', 'Webseite', null]), inhalt: eins(TEXTE), geaendert: eins([null, '2026-12-01T10:00:00Z']), erstellt: '2026-11-01T10:00:00Z' })).concat(r() < 0.1 ? [null] : []),
		social: viele(6, () => ({ datum: eins([null, datum(jetzt)]), kanal: 'Instagram', status: eins(['Idee', 'Veröffentlicht']), thema: 'Thema', verantwortlich: eins(ids) })),
		vorschlaege: viele(4, () => ({ titel: 'Idee', status: 'neu', bereich: eins([null, 'Aufgaben']), autor: eins(ids), stimmen: eins([null, ['a', 'b']]), antwort: eins([null, 'Machen wir', 'Passwort: x']) })),
		systeme: viele(4, () => ({ name: 'n8n', status: 'läuft', bereich: 'Team', werkzeug: eins([null, 'n8n']), beschreibung: eins(TEXTE) }))
	};
};
const anfrageBody = D => {
	const tok = r() < 0.9 && D.mitglieder && D.mitglieder.length ? (eins(D.mitglieder) || {}).token : eins(TOKENS);
	const b = { token: tok, frage: eins(['Wie trage ich Zeit ein?', 'Wer macht die Webseite?', 'Was ist neu?', '', ' x ', 'y'.repeat(3000)]),
		verlauf: eins([undefined, 'kaputt', [{ rolle: 'user', text: 'Hallo, mein Passwort: 123' }, { rolle: 'assistant', text: 'Hi' }, { rolle: 'system', text: 'x' }, null, { rolle: 'user', text: 5 }]]) };
	return eins([b, b, b, b, JSON.stringify(b), '{kaputt', '', null, undefined, 'null']);
};

test('Gleichheit mit dem Live-Workflow: Zugang prüfen und Wissen bauen (3000 zufällige Fälle)', () => {
	const arten = {};
	for (let n = 0; n < 3000; n++) {
		const jetzt = Date.parse('2026-10-01T00:00:00Z') + Math.floor(r() * 120 * TAG) + Math.floor(r() * TAG);
		const D = r() < 0.03 ? eins([null, {}]) : daten(jetzt);
		const body = anfrageBody(D || {});
		const a = altLaufen('Zugang prüfen und Wissen bauen', { 'Assistent-API': [{ json: { body } }], 'Team-Daten laden': [{ json: D }] }, jetzt);
		assert.deepEqual(neuLaufen(() => P.anfrage(body, D, jetzt)), a, 'Fall ' + n);
		const art = a.fehler ? 'fehler' : a.ok ? 'ok' : 'code' + a.code;
		arten[art] = (arten[art] || 0) + 1;
	}
	assert.ok(arten.ok > 200 && arten.code401 > 300 && arten.code400 > 50 && arten.fehler > 0, 'genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Gleichheit mit dem Live-Workflow: Antwort formen', () => {
	const faelle = [undefined, {}, { statusCode: 200 }, { statusCode: 200, body: { choices: [{ message: { content: '  Hallo  ' } }] } }, { statusCode: 200, body: { choices: [{ message: { content: '' } }] } },
		{ statusCode: 429, body: {} }, { statusCode: 500, body: 'x' }, { statusCode: '201', body: { choices: [{ message: { content: 5 } }] } }, { statusCode: 200, body: { choices: [] } }];
	for (const f of faelle) assert.deepEqual(neuLaufen(() => P.antwort(f)), altLaufen('Antwort formen', { $input: [{ json: f }] }, 0), JSON.stringify(f));
});

test('Wissen: Zugangsdaten geschwärzt, Stunden anderer nur für Admin und Murat', () => {
	const jetzt = Date.parse('2026-12-07T12:00:00Z');
	const D = { mitglieder: [{ mitglied_id: 'm_ben', name: 'Ben', token: 'b'.repeat(24), status: 'aktiv', typ: 'mensch', rolle: 'team', vertrag_std: 40 },
		{ mitglied_id: 'm_murat', name: 'Murat', token: 'm'.repeat(24), status: 'aktiv', typ: 'mensch', rolle: 'team' }],
		notizen: [{ titel: 'Zugänge', projekt: 'Server', inhalt: 'Server: hm-storage\nPasswort: geheim123' }], zeiten: [{ mitglied_id: 'm_ben', datum: '2026-12-01', minuten: 300, status: 'offen' }] };
	const sys = who => P.anfrage({ token: who.repeat(24), frage: 'Wie viele Stunden?' }, D, jetzt).body.messages[0].content;
	assert.doesNotMatch(sys('b'), /geheim123/);
	assert.match(sys('b'), /\[Zeile mit Zugangsdaten entfernt\]/);
	assert.match(sys('b'), /Ben: 5 Std von 40 Std im laufenden Monat.*1 Einträge nicht freigegeben/);
	assert.match(sys('b'), /Stunden anderer Personen sind für dich nicht sichtbar/);
	assert.match(sys('m'), /Team \(nur für dich sichtbar\):\n- Ben: 5 Std/);
	assert.match(sys('m'), /HEUTE: 2026-12-07\. Du sprichst mit Murat/);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_PortalAssistent.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, Error });
	vm.runInContext(lib + '\nthis.P = C_PortalAssistent;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-portal-assistent');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_PortalAssistent eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}/, 'kein Schlüssel in der Datei');
	}
	assert.deepEqual([VARIANTEN.supabase.webhook, VARIANTEN.postgre.webhook], ['team-assistent', 'team-assistent-pg']);
	// Workflow B fragt den Assistenten derselben Variante
	assert.match(readFileSync(new URL('../n8n/wa-antwort.workflow.gen.js', import.meta.url), 'utf8'), /webhook\/team-assistent'/);
	assert.match(readFileSync(new URL('../n8n/wa-antwort.postgre.workflow.gen.js', import.meta.url), 'utf8'), /webhook\/team-assistent-pg'/);
});

// ===== Workflow im Simulator =====
const openai = (pruefen = () => {}) => ({ 'OpenAI fragen': a => { pruefen(JSON.parse(a.body)); return [{ choices: [{ message: { content: 'Antwort der KI' } }] }]; } });

test('Workflow PostgreSQL (PGlite): Zugang über team_laden, Wissen aus der Datenbank, Fehlerwege', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, funktion, rolle, typ, status, token) values
		('mf-anna', 'Anna Muster', 'Geschäftsführung', 'admin', 'mensch', 'aktiv', '${'a'.repeat(48)}'),
		('mf-ben', 'Ben Beispiel', 'Dozent', 'dozent', 'mensch', 'aktiv', '${'b'.repeat(48)}')`);
	await pg.exec("update team_mitglieder set token = '" + 'c'.repeat(48) + "' where mitglied_id = 'agent-claude'");
	await pg.exec("insert into team_notizen (notiz_id, titel, inhalt, projekt) values ('n_fw', 'Aktuelles', 'Kursstart am 12.01.2027\nPasswort: geheim', 'Firmenwissen')");
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (body, antworten = openai()) => ausfuehren(wf, { body, antworten, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	let gefragt;
	const ok = await lauf({ token: 'b'.repeat(48), frage: 'Wann ist Kursstart?', verlauf: [{ rolle: 'user', text: 'Hallo' }] }, openai(b => { gefragt = b; }));
	assert.deepEqual([ok.code, ok.antwort], [200, { ok: true, text: 'Antwort der KI' }]);
	assert.deepEqual([gefragt.model, gefragt.messages.length, gefragt.messages[2]], ['gpt-6.1-terra', 3, { role: 'user', content: 'Wann ist Kursstart?' }]);
	const sys = gefragt.messages[0].content;
	assert.match(sys, /Du sprichst mit Ben Beispiel \(Rolle: dozent\)/);
	assert.match(sys, /### Aktuelles \(Stand \d{4}-\d{2}-\d{2}\)\nKursstart am 12\.01\.2027\n\[Zeile mit Zugangsdaten entfernt\]/);
	assert.match(sys, /- Anna Muster \(Geschäftsführung\)/);
	assert.doesNotMatch(sys, /a{48}|b{48}|geheim/, 'keine Tokens und Passwörter an OpenAI');

	// Agent, falscher Code, leere Frage: keine Anfrage an OpenAI
	for (const [body, code] of [[{ token: 'c'.repeat(48), frage: 'Hallo?' }, 401], [{ token: 'x'.repeat(48), frage: 'Hallo?' }, 401], [JSON.stringify({ token: 'a'.repeat(48), frage: ' ' }), 400]]) {
		const f = await lauf(body);
		assert.deepEqual([f.code, f.antwort.ok], [code, false], JSON.stringify(body));
		assert.ok(!f.anfragen.some(a => a.knoten === 'OpenAI fragen'), 'keine Anfrage an OpenAI');
	}
	// OpenAI ausgelastet
	const voll = await lauf({ token: 'a'.repeat(48), frage: 'Hallo?' }, { 'OpenAI fragen': () => [{ statusCode: 429, body: {} }] });
	assert.deepEqual([voll.code, voll.antwort.fehler], [502, 'Der Assistent ist gerade ausgelastet. Bitte versuch es in einer Minute noch einmal.']);
	// Datenbank nicht da: Lauf bricht ab
	await pg.exec('alter table team_mitglieder rename to team_mitglieder_weg');
	await assert.rejects(lauf({ token: 'a'.repeat(48), frage: 'Hallo?' }), /Team-Daten laden: .*team_mitglieder/);
});

test('Workflow Supabase: Aufruf wie vorher (rpc/team_laden), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'portal-assistent-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const D = { mitglieder: [{ mitglied_id: 'm_ben', name: 'Ben', token: 'b'.repeat(24), status: 'aktiv', typ: 'mensch', rolle: 'team' }] };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { body: { token: 'b'.repeat(24), frage: 'Hallo?' }, antworten: { 'Team-Daten laden': () => [D], ...openai() } });
	const a = r.anfragen.find(x => x.knoten === 'Team-Daten laden');
	assert.deepEqual([a.methode, a.url], ['POST', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/rpc/team_laden']);
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, text: 'Antwort der KI' }]);
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { body: { token: 'b'.repeat(24), frage: 'Hallo?' }, antworten: { 'Team-Daten laden': () => [D], ...openai() } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'assistent-weiche' });
});

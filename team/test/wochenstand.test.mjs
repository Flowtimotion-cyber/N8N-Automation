// Tests für team/n8n/C_Wochenstand.js und den Workflow „TEAM: Wochenstand für den Portal-Assistenten“ in beiden Varianten
// (team/n8n/bauen-wochenstand.mjs). Start: npm run test:team:wochenstand
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/wochenstand.supabase.vorlage.json): „Wochenstand bauen“ und
//      „Kurs-Hinweise vorhanden?“ laufen in vm mit denselben zufälligen Portaldaten und Zeiten (auch Montage) wie C_Wochenstand.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_laden, Notiz anlegen und ersetzen) und Supabase (Aufrufe wie live).
//   3. Weiche: nur die gewählte Variante läuft (die andere liest und schreibt nichts), fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_Wochenstand } from '../n8n/C_Wochenstand.js';
import { sdkBauen, VARIANTEN, TELEGRAM_CHAT } from '../n8n/bauen-wochenstand.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const W = C_Wochenstand;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/wochenstand.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const kopie = x => JSON.parse(JSON.stringify(x));

// Alter Code in vm; Date.now und new Date() liefern die feste Zeit jetzt
const altLaufen = (name, knoten, jetzt) => {
	const FesteZeit = class extends Date {
		constructor(...a) { if (a.length) super(...a); else super(jetzt); }
		static now() { return jetzt; }
	};
	const ctx = vm.createContext({ $: n => ({ first: () => knoten[n][0] }), Date: FesteZeit, JSON, String, Number, Math, Array, Object });
	try { return kopie(vm.runInContext('(function(){\n' + ALT[name] + '\n})()', ctx)).map(i => i.json); }
	catch (e) { return { fehler: e.constructor.name }; }
};
// Alte Ausgabe (je Schreibvorgang ein Item mit methode, pfad, body, upsert; das erste trägt kurs_telegram) in der Form von C_Wochenstand.bauen
const altAlsNeu = items => items.fehler ? items : {
	ops: items.map(o => Object.assign({ tab: o.pfad.split('?')[0] }, o.upsert ? { upsert: true } : {}, { row: o.body })),
	kursTelegram: items[0].kurs_telegram
};
const neuLaufen = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

// ===== Zufällige Portaldaten =====
let s = 7122026 >>> 0;
const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const eins = l => l[Math.floor(r() * l.length)];
const viele = (n, f) => Array.from({ length: Math.floor(r() * n) }, (_, i) => f(i));
const TAG = 864e5;
const zeit = jetzt => eins([null, '', new Date(jetzt + Math.floor((r() - 0.7) * 30 * TAG)).toISOString(), new Date(jetzt - Math.floor(r() * 10) * TAG).toISOString().replace('Z', '+00:00')]);
const tag = jetzt => eins([null, new Date(jetzt + Math.floor((r() - 0.5) * 20) * TAG).toISOString().slice(0, 10)]);
const TEXTE = ['Kurzer Bericht', 'Zeile 1\nPasswort: geheim\nZeile 3', '**Stelle:** Teil 2, Schritt 4\nText dazu\n\n**Von:** Lisa', 'x'.repeat(600), '', null, 'api_key: 123\nRest'];
const daten = jetzt => {
	const ids = ['m_timo', 'm_ben', 'agent-claude', 'kurs:Lisa', 'kurs:', null, 'm_weg'];
	const aufgaben = viele(20, i => ({ aufgabe_id: eins(['a' + i, 'a' + i, null]), titel: eins(['Webseite', 'Kurs', 'Steuer']), status: eins(['Offen', 'In Arbeit', 'Erledigt', 'Erledigt']), prio: eins([1, 2, 3]),
		verantwortlich: eins(ids), deadline: tag(jetzt), projekt: eins([null, 'Webseite']), erstellt: zeit(jetzt), erledigt_am: zeit(jetzt) }));
	return {
		mitglieder: viele(5, () => ({ mitglied_id: eins(ids), name: eins(['Timo', 'Ben', 'Claude']) })).concat(r() < 0.1 ? [null] : []),
		aufgaben: aufgaben.concat(r() < 0.1 ? [null] : []),
		verlauf: viele(8, () => ({ art: eins(['bericht', 'kommentar']), autor: eins(ids), aufgabe_id: eins(aufgaben.map(a => a.aufgabe_id).concat(['a_weg'])), text: eins(TEXTE), erstellt: zeit(jetzt) })),
		vorschlaege: viele(8, () => ({ titel: eins(['🐞 Fehler im Kurs', 'Idee', '💡 Mehr Videos']), text: eins(TEXTE), autor: eins(ids), status: eins(['neu', 'geplant', 'in Arbeit', 'umgesetzt', 'abgelehnt']), erstellt: zeit(jetzt), geaendert: zeit(jetzt) })),
		social: viele(6, () => ({ datum: tag(jetzt), kanal: 'Instagram', status: eins(['Idee', 'Veröffentlicht', 'Geplant']), thema: 'Thema' })),
		systeme: viele(4, () => ({ name: 'n8n', status: 'läuft', geaendert: zeit(jetzt) })),
		projekte: eins([[], [{ name: 'Firmenwissen' }], [{ name: 'Webseite' }]]),
		notizen: eins([[], [{ titel: 'aktuelles' }], [{ titel: 'Aktuelles' }, { titel: 'Über Momentum' }], [null, { titel: 'ÜBER MOMENTUM' }]])
	};
};

test('Gleichheit mit dem Live-Workflow: Wochenstand bauen und Kurs-Hinweise (2000 zufällige Fälle, auch montags)', () => {
	const arten = { montag: 0, zwischen: 0, telegram: 0, firmenwissenNeu: 0 };
	for (let n = 0; n < 2000; n++) {
		// Zeiten um Mitternacht und 7 Uhr Berliner Zeit (Montag ist Tag 0 der Woche ab 2026-11-30)
		const jetzt = Date.parse('2026-11-30T00:00:00+01:00') + Math.floor(r() * 21) * TAG + eins([0, 6 * 3600e3 + 59e3, 7 * 3600e3, 23 * 3600e3 + 30 * 60e3]);
		const D = r() < 0.03 ? eins([null, {}]) : daten(jetzt);
		const a = altAlsNeu(altLaufen('Wochenstand bauen', { 'Team-Daten laden': [{ json: D }] }, jetzt));
		const b = neuLaufen(() => W.bauen(D, jetzt));
		assert.deepEqual(b, a, 'Fall ' + n);
		const altT = altLaufen('Kurs-Hinweise vorhanden?', { 'Wochenstand bauen': [{ json: { kurs_telegram: b.kursTelegram } }] }, jetzt);
		const neuT = W.telegram(b.kursTelegram, jetzt);
		assert.deepEqual(neuT ? [neuT] : [], altT, 'Telegram Fall ' + n);
		arten[/Zwischenstand/.test(b.ops.at(-1).row.inhalt) ? 'zwischen' : 'montag']++;
		if (neuT) arten.telegram++;
		if (b.ops[0].tab === 'team_projekte') arten.firmenwissenNeu++;
	}
	assert.ok(arten.montag > 200 && arten.zwischen > 200 && arten.telegram > 50 && arten.firmenwissenNeu > 200, 'genug Fälle jeder Art (' + JSON.stringify(arten) + ')');
});

test('Telegram: langer Text gekürzt, nur montags', () => {
	const montag = Date.parse('2026-12-07T07:00:00+01:00');
	assert.equal(W.telegram('x'.repeat(5000), montag).text.length, 3992);
	assert.equal(W.telegram('Hinweis', montag + TAG), null);
	assert.equal(W.telegram('', montag), null);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_Wochenstand.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, Error });
	vm.runInContext(lib + '\nthis.W = C_Wochenstand;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wochenstand');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_Wochenstand eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}/, 'kein Schlüssel in der Datei');
	}
});

// ===== Workflow im Simulator =====
// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weiche)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });
const ohneWahl = L => L.filter(a => a.knoten !== 'Datenbank-Wahl lesen');
const istMontag = () => new Date().toLocaleDateString('en-US', { timeZone: 'Europe/Berlin', weekday: 'short' }) === 'Mon';

test('Workflow PostgreSQL (PGlite): Firmenwissen, Startnotizen und Wochenstand anlegen, zweiter Lauf ersetzt', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(`insert into team_aufgaben (aufgabe_id, titel, status, verantwortlich, erstellt_von, deadline) values ('a_offen', 'Testaufgabe offen', 'Offen', 'agent-claude', 'agent-claude', '2020-01-01');
		insert into team_vorschlaege (vorschlag_id, titel, text, autor, status, erstellt) values ('v_kurs', '💡 Mehr Beispiele', 'Bitte mehr Beispiele', 'kurs:Lisa', 'neu', now() - interval '60 days');`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = () => ausfuehren(wf, { start: 'Montags 7 Uhr', antworten: WAHL('postgre'), datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const notizen = async () => (await pg.query("select notiz_id, titel, inhalt, projekt from team_notizen order by notiz_id")).rows;

	const r1 = await lauf();
	assert.equal(r1.ausgaben['Schreiben prüfen'][0].json.geschrieben, 4);
	assert.equal((await pg.query("select count(*)::int as n from team_projekte where name = 'Firmenwissen'")).rows[0].n, 1);
	let N = await notizen();
	assert.deepEqual(N.map(n => n.notiz_id).filter(id => !id.startsWith('n_wochenstand_')), ['n_aktuelles', 'n_ueber_momentum']);
	const ws = N.filter(n => n.notiz_id.startsWith('n_wochenstand_'));
	assert.equal(ws.length, 1);
	assert.match(ws[0].titel, /^Wochenstand KW \d{2}\/\d{4}$/);
	assert.equal(ws[0].projekt, 'Firmenwissen');
	assert.match(ws[0].inhalt, /## Überfällig \(1\)\n- Testaufgabe offen – Claude, war fällig 01\.01\./);
	assert.match(ws[0].inhalt, /Noch offen aus früheren Wochen:\n- 💡 Idee von Lisa \[neu\]: Bitte mehr Beispiele/);
	assert.match(ws[0].inhalt, /Stand der offenen Aufgaben insgesamt: 1\.$/);
	// Telegram nur montags (der Hinweis aus dem Kurs ist da)
	const tg = r1.anfragen.filter(a => a.knoten === 'Telegram an Timo');
	assert.equal(tg.length, istMontag() ? 1 : 0);
	if (tg.length) assert.equal(tg[0].chatId, TELEGRAM_CHAT);

	// Zweiter Lauf: Projekt und Startnotizen sind da, nur der Wochenstand wird ersetzt
	await pg.exec("delete from team_aufgaben");
	const r2 = await lauf();
	assert.equal(r2.ausgaben['Schreiben prüfen'][0].json.geschrieben, 1);
	N = await notizen();
	assert.equal(N.length, 3);
	assert.match(N.find(n => n.notiz_id.startsWith('n_wochenstand_')).inhalt, /Stand der offenen Aufgaben insgesamt: 0\.$/);

	// Datenbank nicht da: Lauf bricht ab
	await pg.exec('alter table team_notizen rename to team_notizen_weg');
	await assert.rejects(lauf(), /Team-Daten laden: .*team_notizen/);
});

test('Workflow Supabase: Aufrufe wie live (rpc/team_laden, POST, Upsert auf notiz_id), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wochenstand-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const D = { projekte: [{ name: 'Firmenwissen' }], notizen: [{ titel: 'Aktuelles' }] };
	const r = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: 'Montags 7 Uhr', antworten: { ...WAHL('supabase'), 'Team-Daten laden': () => [D], 'In Datenbank schreiben': () => [{}] } });
	const a = ohneWahl(r.anfragen).filter(x => x.knoten !== 'Telegram an Timo').map(x => [x.knoten, x.methode, x.url.replace('https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/', ''), x.prefer || '']);
	assert.deepEqual(a, [
		// Der allgemeine Supabase-Ausführungsknoten schickt immer „Prefer: return=minimal“ (live ohne); bei rpc wirkt das nicht – beim Supabase-Test nachprüfen
		['Team-Daten laden', 'POST', 'rpc/team_laden', 'return=minimal'],
		['In Datenbank schreiben', 'POST', 'team_notizen', 'return=minimal'],
		['In Datenbank schreiben', 'POST', 'team_notizen?on_conflict=notiz_id', 'resolution=merge-duplicates,return=minimal']
	]);
	assert.equal(JSON.parse(ohneWahl(r.anfragen)[1].body).notiz_id, 'n_ueber_momentum');
	await assert.rejects(ausfuehren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { start: 'Montags 7 Uhr', antworten: { ...WAHL('supabase'), 'Team-Daten laden': () => [D] } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: nur die gewählte Variante liest und schreibt, fehlende Wahl bricht ab', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wochenstand-weiche-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	const D = { projekte: [{ name: 'Firmenwissen' }], notizen: [{ titel: 'Aktuelles' }] };
	const daten = { 'Team-Daten laden': () => [D], 'In Datenbank schreiben': () => [{}] };
	for (const [wf, eigene, andere] of [[workflowLaden(join(TMP, 'sb.gen.js')), 'supabase', 'postgre'], [workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const still = await ausfuehren(wf, { start: 'Montags 7 Uhr', antworten: { ...WAHL(andere), ...daten }, datenbank: nieDatenbank });
		assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ' bei Wahl ' + andere);
		await assert.rejects(ausfuehren(wf, { start: 'Montags 7 Uhr', antworten: { 'Datenbank-Wahl lesen': () => [], ...daten }, datenbank: nieDatenbank }), /Datenbank-Wahl fehlt/);
	}
	const weiter = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: 'Montags 7 Uhr', antworten: { ...WAHL('supabase'), ...daten } });
	assert.deepEqual(weiter.anfragen.slice(0, 2).map(a => a.knoten), ['Datenbank-Wahl lesen', 'Team-Daten laden']);
});

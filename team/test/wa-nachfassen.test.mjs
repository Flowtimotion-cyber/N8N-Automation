// Tests für team/n8n/C_WhatsAppNachfassen.js und den Workflow „TEAM: WhatsApp-Nachfassen (automatisch)“ in beiden Varianten
// (team/n8n/bauen-wa-nachfassen.mjs). Start: npm run test:team:wa-nachfassen
//   1. Gleichheit mit dem Live-Workflow vom 24.11.2026 (team/n8n/wa-nachfassen.supabase.vorlage.json): „Fällige bestimmen“,
//      „Versand auswerten“ und „Hinweis bauen“ laufen in vm mit denselben zufälligen Eingaben wie C_WhatsAppNachfassen.
//   2. Workflow im Simulator: PostgreSQL (PGlite, alle Fälle: Stufe 1, Stufe 2, Ablehnung, Stufe 3, sensibel, Lead wartet,
//      Meta lehnt ab) und Supabase (Aufrufe); Meta wird gespielt.
//   3. Weiche: nur die gewählte Variante läuft (die andere liest nichts und sendet nichts), fehlende Wahl bricht ab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_WhatsAppNachfassen } from '../n8n/C_WhatsAppNachfassen.js';
import { sdkBauen, VARIANTEN, libFuer } from '../n8n/bauen-wa-nachfassen.mjs';
import { PNID } from '../n8n/bauen-wa-inbox.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const N = C_WhatsAppNachfassen;
const TAG = 86400000;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/wa-nachfassen.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
// Alter Code in vm; Date.now liefert die feste Zeit jetzt
const altLaufen = (name, { jetzt = 0, knoten = {}, eingabe = [], json = undefined, item = {} } = {}) => {
	const $ = n => ({ first: () => knoten[n][0], all: () => knoten[n], item: item[n] });
	const FesteZeit = class extends Date { static now() { return jetzt; } };
	const ctx = vm.createContext({ $, $input: { first: () => eingabe[0], all: () => eingabe }, $json: json, Date: FesteZeit, JSON, String, Number, Object, Array, RegExp, Math });
	return JSON.parse(JSON.stringify(vm.runInContext('(function(){\n' + ALT[name] + '\n})()', ctx)));
};
const kopie = x => JSON.parse(JSON.stringify(x));
// Nur zum Vergleichen: Aufträge an die Datenbank (db) gehören nicht zur alten Ausgabe
const ohneDb = x => { const { db, ...rest } = x; return rest; };

test('Gleichheit mit dem Live-Workflow: Fällige bestimmen (3000 Zufallsläufe)', () => {
	let s = 7122026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const w = L => L[Math.floor(r() * L.length)];
	const jetzt = Date.parse('2026-12-07T09:30:00.000Z');
	const zeit = tage => new Date(jetzt - tage * TAG).toISOString();
	const TEXTE = ['Hallo, ich interessiere mich für einen Kurs', 'Nein danke', 'Bitte STOP', 'kein Interesse mehr', 'Ich habe eine Frage zur Rechnung',
		'Unser Team braucht eine Schulung', 'Wir wollen einen eigenen Chatbot', 'Beratung zur Einführung?', 'Jobcenter zahlt das?', 'stoppuhr', '', null, 'Ja gern', 'Lasst mich in Ruhe'];
	const NAMEN = ['Lisa Müller', 'max', '  ', null, 'Ö', 'José-Maria Test', '123 Firma', 'A'.repeat(40), 'Zoë'];
	let gesamt = { senden: 0, sperren: 0, vorschlag: 0, nichts: 0 };
	for (let n = 0; n < 3000; n++) {
		const konvs = Array.from({ length: Math.floor(r() * 6) }, (_, i) => ({
			konversation_id: 'wa:49' + i, kanal: 'whatsapp', kontakt_extern: '49170' + i, kontakt_name: w(NAMEN), telefon_e164: w([null, '+49170' + i]),
			marke: 'momentum', status: 'offen', einwilligung: 'erteilt', zugewiesen: w([null, null, 'm_anna']), zusammenfassung: w([null, '', 'Fragt nach Weiterbildung', 'Krankenkasse']),
			letzte_kunde_am: r() < 0.05 ? null : zeit(10 + r() * 95)
		}));
		const nachrichten = [];
		for (const k of konvs) {
			const m = Math.floor(r() * 5);
			for (let j = 0; j < m; j++) nachrichten.push({ konversation_id: k.konversation_id, richtung: w(['ein', 'aus', 'aus']), absender: 'x', typ: 'text', text: w(TEXTE), zeit: zeit(r() * 110) });
		}
		if (r() < 0.05) nachrichten.push({ text: 'ohne Gespräch' });
		const protokoll = [];
		for (const k of konvs) {
			const m = Math.floor(r() * 4);
			for (let j = 0; j < m; j++) protokoll.push({ konversation_id: k.konversation_id, aktion: w(['nachfassen', 'nachfassen', 'nachfassen_vorschlag', 'nachfassen_fehler']),
				details: r() < 0.1 ? null : { letzte_kunde_am: r() < 0.85 ? k.letzte_kunde_am : zeit(50) }, erstellt: w([zeit(r() * 30), 'kaputt']) });
		}
		const alt = altLaufen('Fällige bestimmen', { jetzt, knoten: { 'Kandidaten': [{ json: { konvs } }], 'Nachrichten holen': nachrichten.map(json => ({ json })), 'Protokoll holen': protokoll.map(json => ({ json })) } });
		const neu = N.faellige(konvs, nachrichten, protokoll, jetzt).map(json => ({ json: kopie(json) }));
		assert.deepEqual(neu, alt, 'Fall ' + n);
		for (const a of alt) gesamt[a.json.art]++;
	}
	for (const [art, anzahl] of Object.entries(gesamt)) assert.ok(anzahl > 50, 'genug Fälle für ' + art + ' (' + anzahl + ')');
});

test('Zeitpunkt aus Supabase und aus PostgreSQL gilt als dieselbe Anfrage', () => {
	assert.equal(N.gleicheZeit('2026-11-20T10:00:00.123456+00:00', '2026-11-20T10:00:00.123Z'), true);
	assert.equal(N.gleicheZeit('2026-11-20T10:00:00.124Z', '2026-11-20T10:00:00.123Z'), false);
	assert.equal(N.gleicheZeit(null, '2026-11-20T10:00:00.123Z'), false);
	assert.equal(N.gleicheZeit('kaputt', 'kaputt'), true);
	assert.equal(N.gleicheZeit('kaputt', 'anders'), false);
	// Stufe 1 schon gesendet (Protokoll im Supabase-Format) → jetzt Stufe 2
	const jetzt = Date.parse('2026-12-07T09:30:00.000Z');
	const L = '2026-11-14T09:30:00.123Z';
	const f = N.faellige([{ konversation_id: 'k', kontakt_extern: '49', kontakt_name: 'Lisa', letzte_kunde_am: L }],
		[{ konversation_id: 'k', richtung: 'aus', text: 'Hallo', zeit: '2026-11-25T09:30:00.000Z' }],
		[{ konversation_id: 'k', aktion: 'nachfassen', details: { letzte_kunde_am: '2026-11-14T09:30:00.123000+00:00' }, erstellt: '2026-11-28T09:30:00.000Z' }], jetzt);
	assert.deepEqual([f[0].art, f[0].stufe, f[0].vorlage], ['senden', 2, 'termin_angebot']);
});

test('Gleichheit mit dem Live-Workflow: Versand auswerten und Hinweis bauen', () => {
	// Klassen wie im Code-Knoten der PostgreSQL-Variante
	const { N: NK, dataBase } = vm.runInNewContext(libFuer('postgre') + '\n({ N: C_WhatsAppNachfassen, dataBase })', { encodeURIComponent });
	const quelle = [
		{ art: 'senden', konversation_id: 'wa:1', stufe: 1, vorlage: 'nachfassen_interesse', letzte_kunde_am: '2026-11-20T10:00:00.000Z', text: 'Hallo A' },
		{ art: 'senden', konversation_id: 'wa:2', stufe: 2, vorlage: 'termin_angebot', letzte_kunde_am: '2026-11-10T10:00:00.000Z', text: 'Hallo B' },
		{ art: 'senden', konversation_id: 'wa:3', stufe: 1, vorlage: 'nachfassen_interesse', letzte_kunde_am: '2026-11-19T10:00:00.000Z', text: 'Hallo C' },
		{ art: 'senden', konversation_id: 'wa:4', stufe: 1, vorlage: 'nachfassen_interesse', letzte_kunde_am: '2026-11-18T10:00:00.000Z', text: 'Hallo D' }
	];
	const antworten = [{ statusCode: 200, body: { messages: [{ id: 'wamid.A' }] } }, { statusCode: 400, body: { error: { code: 131026, message: 'Message undeliverable' } } },
		{ statusCode: 200, body: {} }, {}].map(json => ({ json }));
	const alt = antworten.map((it, i) => altLaufen('Versand auswerten', { json: it.json, item: { 'Was tun?': { json: quelle[i] } } }).json);
	const neu = kopie(NK.versand(dataBase, quelle, antworten));
	// gesendet: zwei Aufträge (Ausgang, Protokoll) mit gleichem Inhalt; sonst einer (Fehler-Protokoll)
	assert.deepEqual(neu.map(ohneDb), [alt[0], alt[0], alt[1], alt[2], alt[3]]);
	assert.deepEqual(neu.map(x => [x.db.art, x.db.tab]), [['funktion', 'kom_ausgang'], ['neu', 'kom_audit'], ['neu', 'kom_audit'], ['neu', 'kom_audit'], ['neu', 'kom_audit']]);
	assert.deepEqual(neu.map(x => x.db.art === 'neu' ? x.db.body.details : null).map(d => d && Object.keys(d)), [null,
		['stufe', 'vorlage', 'letzte_kunde_am', 'nachricht_id'], ['stufe', 'vorlage', 'letzte_kunde_am', 'fehler'], ['stufe', 'vorlage', 'letzte_kunde_am', 'fehler'], ['stufe', 'vorlage', 'letzte_kunde_am', 'fehler']]);

	const faellig = [{ art: 'senden' }, { art: 'vorschlag', konversation_id: 'wa:5', tage: 75, letzte_kunde_am: '2026-09-23T10:00:00.000Z', zugewiesen: null, name: 'Olaf', telefon: '+4917', thema: 'KI-Beratung' },
		{ art: 'vorschlag', konversation_id: 'wa:6', tage: 99, letzte_kunde_am: '2026-08-30T10:00:00.000Z', zugewiesen: 'm_vera', name: 'Ohne Namen', telefon: '+4918', thema: 'KI-Weiterbildung' }];
	const team = [{ mitglied_id: 'm_anna' }, {}, { mitglied_id: 'm_vera' }];
	const altH = altLaufen('Hinweis bauen', { eingabe: team.map(json => ({ json })), knoten: { 'Fällige bestimmen': faellig.map(json => ({ json })) } }).map(i => i.json);
	const neuH = kopie(NK.hinweise(dataBase, team, faellig));
	assert.deepEqual(neuH.filter((x, i) => i % 2 === 0).map(ohneDb), altH);
	assert.deepEqual(neuH.filter((x, i) => i % 2 === 1).map(x => x.konversation_id), ['wa:5', 'wa:6']);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_WhatsAppNachfassen.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.N = C_WhatsAppNachfassen;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-nachfassen');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WhatsAppNachfassen eingebettet');
		assert.match(gen, /newCredential\('Whatsapp Momentum'\)/);
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|EAA[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
	}
});

// ===== Workflow im Simulator =====
// Gespielte Cloud API: Nummer …16 wird abgelehnt, alle anderen angenommen
let wamid = 0;
const cloudApi = r => JSON.parse(r.body).to.endsWith('16') ? [{ statusCode: 400, error: { code: 131026, message: 'Message undeliverable' } }] : [{ messages: [{ id: 'wamid.test' + (++wamid) }] }];

const TESTDATEN = `
	insert into team_mitglieder (mitglied_id, name, rolle, status, typ) values
		('m_anna', 'Anna Test', 'admin', 'aktiv', 'mensch'),
		('m_vera', 'Vera Test', 'vertrieb', 'aktiv', 'mensch'),
		('m_paul', 'Paul Test', 'vertrieb', 'eingeladen', 'mensch'),
		('m_bot', 'Bot', 'vertrieb', 'aktiv', 'agent')
	on conflict (mitglied_id) do update set rolle = excluded.rolle, status = excluded.status, typ = excluded.typ;
	insert into kom_konversationen (konversation_id, kanal, kontakt_extern, kontakt_name, telefon_e164, marke, status, einwilligung, letzte_kunde_am, zusammenfassung) values
		('wa:4900000011', 'whatsapp', '4900000011', 'Lisa Stufe1',  '+4900000011', 'momentum', 'offen', 'erteilt',   now() - interval '15 days', null),
		('wa:4900000012', 'whatsapp', '4900000012', 'Max Stufe2',   '+4900000012', 'momentum', 'offen', 'unbekannt', now() - interval '22 days', null),
		('wa:4900000013', 'whatsapp', '4900000013', 'Nina Nein',    '+4900000013', 'momentum', 'offen', 'erteilt',   now() - interval '20 days', null),
		('wa:4900000014', 'whatsapp', '4900000014', 'Olaf Stufe3',  null,          'momentum', 'offen', 'erteilt',   now() - interval '75 days', null),
		('wa:4900000015', 'whatsapp', '4900000015', 'Sara Sensibel','+4900000015', 'momentum', 'offen', 'erteilt',   now() - interval '15 days', 'Fragt nach Bildungsgutschein'),
		('wa:4900000016', 'whatsapp', '4900000016', 'Tom Abgelehnt','+4900000016', 'momentum', 'offen', 'erteilt',   now() - interval '16 days', null),
		('wa:4900000017', 'whatsapp', '4900000017', 'Uwe Wartet',   '+4900000017', 'momentum', 'offen', 'erteilt',   now() - interval '15 days', null),
		('wa:4900000018', 'whatsapp', '4900000018', 'Vio Hermetik', '+4900000018', 'hermetik', 'offen', 'erteilt',   now() - interval '15 days', null),
		('wa:4900000019', 'whatsapp', '4900000019', 'Wim Erledigt', '+4900000019', 'momentum', 'erledigt', 'erteilt', now() - interval '15 days', null);
	insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, text, zeit)
		select 't-' || k.konversation_id || '-' || x.n, k.konversation_id, x.richtung, x.absender, x.text, k.letzte_kunde_am + x.versatz
		from kom_konversationen k cross join (values
			(1, 'ein', 'kunde', 'Hallo, ich interessiere mich für eine Schulung für unser Team', interval '0'),
			(2, 'aus', 'ki',    'Gern, wann passt es dir?',                                     interval '5 minutes')) as x(n, richtung, absender, text, versatz)
		where k.konversation_id like 'wa:49000000%';
	-- Nina lehnt zuletzt ab, Uwe schreibt zuletzt (wartet auf uns)
	insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, text, zeit) values
		('t-nina-3', 'wa:4900000013', 'ein', 'kunde', 'Nein danke, kein Interesse', now() - interval '19 days'),
		('t-uwe-3',  'wa:4900000017', 'ein', 'kunde', 'Hallo? Noch jemand da?',     now() - interval '14 days');
	-- Max: Stufe 1 vor 7 Tagen (Zeitpunkt im Supabase-Format, mit Mikrosekunden); Olaf: Stufe 1 und 2 schon gesendet
	insert into kom_audit (konversation_id, wer, aktion, details, erstellt)
		select konversation_id, 'system:nachfassen', 'nachfassen',
			jsonb_build_object('stufe', 1, 'letzte_kunde_am', to_char(letzte_kunde_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"')), now() - interval '7 days'
		from kom_konversationen where konversation_id in ('wa:4900000012', 'wa:4900000014');
	insert into kom_audit (konversation_id, wer, aktion, details, erstellt)
		select konversation_id, 'system:nachfassen', 'nachfassen', jsonb_build_object('stufe', 2, 'letzte_kunde_am', letzte_kunde_am), now() - interval '40 days'
		from kom_konversationen where konversation_id = 'wa:4900000014';
`;

// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weiche)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });

test('Workflow PostgreSQL (PGlite): alle Fälle, zweiter Lauf schickt nichts doppelt', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec(TESTDATEN);
	const q = async (sql, p) => (await pg.query(sql, p)).rows;

	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = () => ausfuehren(wf, { start: 'Werktags 10:30', antworten: { ...WAHL('postgre'), 'WhatsApp senden': cloudApi }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const r = await lauf();
	const gesendet = r.anfragen.filter(a => a.knoten === 'WhatsApp senden');
	assert.ok(gesendet.every(a => a.url === 'https://graph.facebook.com/v26.0/' + PNID + '/messages'));
	const bodies = gesendet.map(a => JSON.parse(a.body));
	assert.deepEqual(bodies.map(b => [b.to, b.template.name, b.template.components[0].parameters.map(p => p.text).filter((x, i) => i !== 1 || b.template.name !== 'nachfassen_interesse')]).sort(), [
		['4900000011', 'nachfassen_interesse', ['Lisa', 'Mitarbeiterschulung']],
		['4900000012', 'termin_angebot', ['Max', 'Mitarbeiterschulung']],
		['4900000016', 'nachfassen_interesse', ['Tom', 'Mitarbeiterschulung']]
	]);
	assert.equal(r.ende, 'Hinweis prüfen');

	// Ausgang gespeichert (nur angenommene), Protokoll je Fall
	const aus = await q("select konversation_id, absender, status, text from kom_nachrichten where nachricht_id like 'wamid.test%' order by konversation_id");
	assert.deepEqual(aus.map(z => [z.konversation_id, z.absender, z.status]), [['wa:4900000011', 'system', 'gesendet'], ['wa:4900000012', 'system', 'gesendet']]);
	assert.match(aus[0].text, /^Hallo Lisa, du hast uns am \d\d\.\d\d\. wegen Mitarbeiterschulung geschrieben/);
	const protokoll = await q("select konversation_id, aktion, details from kom_audit where wer = 'system:nachfassen' and erstellt > now() - interval '1 hour' order by konversation_id, aktion");
	assert.deepEqual(protokoll.map(z => [z.konversation_id, z.aktion]), [
		['wa:4900000011', 'nachfassen'], ['wa:4900000012', 'nachfassen'], ['wa:4900000013', 'nachfassen_sperre'],
		['wa:4900000014', 'nachfassen_vorschlag'], ['wa:4900000016', 'nachfassen_fehler']]);
	assert.deepEqual(protokoll[1].details.stufe, 2);
	assert.equal(protokoll[4].details.fehler.code, 131026);
	assert.equal(protokoll[2].details.grund, 'Lead hat abgelehnt: Nein danke, kein Interesse');

	// Nina gesperrt
	const nina = (await q("select einwilligung, einwilligung_am from kom_konversationen where konversation_id = 'wa:4900000013'"))[0];
	assert.equal(nina.einwilligung, 'widerrufen');
	assert.ok(nina.einwilligung_am);

	// Hinweis zu Olaf an aktive Menschen mit Rolle admin oder vertrieb
	const msgs = await q("select absender, empfaenger, text from team_msgs where text like '%Olaf Stufe3%'");
	assert.equal(msgs.length, 1);
	assert.equal(msgs[0].absender, null);
	const erwartet = (await q("select mitglied_id from team_mitglieder where rolle in ('admin', 'vertrieb') and status = 'aktiv' and typ <> 'agent' order by 1")).map(z => z.mitglied_id);
	assert.ok(erwartet.includes('m_anna') && erwartet.includes('m_vera') && !erwartet.includes('m_bot') && !erwartet.includes('m_paul'));
	assert.deepEqual([...msgs[0].empfaenger].sort(), erwartet);
	assert.match(msgs[0].text, /^\*\*WhatsApp-Lead seit 10 Wochen still:\*\* Olaf Stufe3 \(\+4900000014\), Thema: Mitarbeiterschulung\./);

	// Zweiter Lauf: Lisa und Max haben gerade eine Nachricht bekommen (Abstand), Nina ist gesperrt, Olaf hat seinen Hinweis;
	// nur Tom (vorher abgelehnt) wird noch einmal versucht
	const r2 = await lauf();
	assert.deepEqual(r2.anfragen.filter(a => a.knoten === 'WhatsApp senden').map(a => JSON.parse(a.body).to), ['4900000016']);
	assert.equal((await q("select count(*)::int as n from team_msgs where text like '%Olaf Stufe3%'"))[0].n, 1);
	assert.equal((await q("select count(*)::int as n from kom_audit where aktion = 'nachfassen_sperre'"))[0].n, 1);

	// Fehler der Datenbank bricht den Lauf ab (Fehler-Workflow meldet es)
	await pg.exec("alter table kom_audit rename to kom_audit_weg");
	await assert.rejects(lauf(), /Protokoll holen: .*kom_audit/);
	await pg.exec("alter table kom_audit_weg rename to kom_audit");
});

test('Workflow Supabase: Aufrufe wie vorher (REST), echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-nachfassen-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const SB = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
	const L = new Date(Date.now() - 15 * TAG).toISOString();
	const r = await ausfuehren(wf, { start: 'Werktags 10:30', antworten: { ...WAHL('supabase'),
		'Gespräche holen': () => [{ konversation_id: 'wa:1', kontakt_extern: '4901', kontakt_name: 'Lisa', letzte_kunde_am: L }, { konversation_id: 'wa:2', kontakt_extern: '4902', letzte_kunde_am: L }],
		'Nachrichten holen': () => [{ konversation_id: 'wa:1', richtung: 'aus', text: 'Hallo', zeit: L }, { konversation_id: 'wa:2', richtung: 'ein', text: 'Stop', zeit: L }],
		'Protokoll holen': () => [],
		'WhatsApp senden': cloudApi,
		'Versand speichern': () => [{}], 'Lead sperren': () => [{}]
	} });
	const anfrage = name => r.anfragen.filter(a => a.knoten === name).map(a => [a.methode, decodeURIComponent(a.url), a.body && a.body !== '{}' ? JSON.parse(a.body) : undefined]);
	const [g] = anfrage('Gespräche holen');
	assert.equal(g[0], 'GET');
	assert.match(g[1], /^https:\/\/llhwmzhvhluamxwemaqx\.supabase\.co\/rest\/v1\/kom_konversationen\?select=konversation_id,kanal,kontakt_extern,kontakt_name,telefon_e164,marke,status,einwilligung,zugewiesen,zusammenfassung,letzte_kunde_am&kanal=eq\.whatsapp&marke=eq\.momentum&status=neq\.erledigt&einwilligung=neq\.widerrufen&letzte_kunde_am=lt\.[\d-]+T[\d:.]+Z&letzte_kunde_am=gt\.[\d-]+T[\d:.]+Z&limit=500$/);
	assert.match(anfrage('Nachrichten holen')[0][1], /kom_nachrichten\?select=konversation_id,richtung,absender,typ,text,zeit&konversation_id=in\.\(wa:1,wa:2\)&zeit=gt\.[^&]+&order=zeit\.desc&limit=5000$/);
	assert.match(anfrage('Protokoll holen')[0][1], /kom_audit\?select=konversation_id,aktion,details,erstellt&aktion=in\.\(nachfassen,nachfassen_vorschlag\)&erstellt=gt\.[^&]+&limit=5000$/);
	const versand = anfrage('Versand speichern');
	assert.deepEqual(versand.map(a => [a[0], a[1]]), [['POST', SB + 'rpc/kom_ausgang'], ['POST', SB + 'kom_audit']]);
	assert.equal(versand[0][2].p.status, 'gesendet');
	assert.equal(versand[1][2].aktion, 'nachfassen');
	const sperren = anfrage('Lead sperren');
	assert.deepEqual(sperren.map(a => [a[0], a[1].split('?')[0]]), [['PATCH', SB + 'kom_konversationen'], ['POST', SB + 'kom_audit']]);
	assert.equal(sperren[0][2].einwilligung, 'widerrufen');
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	await assert.rejects(ausfuehren(echt, { start: 'Werktags 10:30', antworten: { ...WAHL('supabase'), 'Gespräche holen': () => [] } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: nur die gewählte Variante liest und sendet, fehlende Wahl bricht ab', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-nachfassen-weiche-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const nieDatenbank = async () => { throw new Error('Datenbank darf nicht gefragt werden'); };
	const leer = { 'Gespräche holen': () => [] };
	for (const [wf, eigene, andere] of [[workflowLaden(join(TMP, 'sb.gen.js')), 'supabase', 'postgre'], [workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen)), 'postgre', 'supabase']]) {
		const still = await ausfuehren(wf, { start: 'Werktags 10:30', antworten: { ...WAHL(andere), ...leer }, datenbank: nieDatenbank });
		assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], eigene + ' bei Wahl ' + andere);
		await assert.rejects(ausfuehren(wf, { start: 'Werktags 10:30', antworten: { 'Datenbank-Wahl lesen': () => [], ...leer }, datenbank: nieDatenbank }), /Datenbank-Wahl fehlt/);
	}
	// eigene Variante: es geht weiter bis zur Datenbank
	const weiter = await ausfuehren(workflowLaden(join(TMP, 'sb.gen.js')), { start: 'Werktags 10:30', antworten: { ...WAHL('supabase'), ...leer, 'Nachrichten holen': () => [], 'Protokoll holen': () => [] } });
	assert.deepEqual(weiter.anfragen.slice(0, 2).map(a => a.knoten), ['Datenbank-Wahl lesen', 'Gespräche holen']);
});

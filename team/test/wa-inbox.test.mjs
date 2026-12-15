// Tests für team/n8n/C_WhatsAppInbox.js (bis 04.12.2026 kommunikation/lib/inbox.js, Tests aus kommunikation/test/inbox.test.mjs übernommen)
// und den Workflow „TEAM: WhatsApp-Inbox (Portal)“ in beiden Varianten (team/n8n/bauen-wa-inbox.mjs). Start: npm run test:team:wa-inbox
// Die WhatsApp Cloud API wird im Simulator gespielt; es wird nichts gesendet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_WhatsAppInbox } from '../n8n/C_WhatsAppInbox.js';
import { sdkBauen, VARIANTEN, PNID } from '../n8n/bauen-wa-inbox.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const I = C_WhatsAppInbox;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const JETZT = Date.parse('2026-10-27T12:00:00Z');
const timo = { mitglied_id: 'timo', name: 'Timo Merz', rolle: 'admin', status: 'aktiv', typ: 'mensch' };

// ===== Logik (aus kommunikation/test/inbox.test.mjs) =====
test('Zugang und Eingaben', () => {
	assert.equal(I.anfrage(null, 'liste').code, 401);
	assert.equal(I.anfrage({ ...timo, typ: 'agent' }, 'liste').code, 401);
	assert.equal(I.anfrage({ ...timo, rolle: 'team' }, 'liste').code, 403);
	assert.equal(I.anfrage(timo, 'loeschen').code, 400);
	assert.equal(I.anfrage({ ...timo, rolle: 'team' }, 'benachrichtigung_aus', { aufgabe_id: 'a_123' }).aktion, 'benachrichtigung_aus');
	assert.equal(I.anfrage({ ...timo, rolle: 'team' }, 'benachrichtigung_aus', { aufgabe_id: "x' or 1" }).code, 400);
	assert.equal(I.anfrage(timo, 'verlauf', { konversation_id: 'x; drop' }).code, 400);
	assert.equal(I.anfrage(timo, 'liste').aktion, 'liste');
	const s = I.anfrage(timo, 'senden', { konversation_id: 'wa:491511234', text: '  Hallo\r\nda ' });
	assert.equal(s.text, 'Hallo\nda'); assert.equal(s.wer, 'mitglied:timo');
	assert.equal(I.anfrage(timo, 'modus', { konversation_id: 'wa:491511234', modus: 'ki' }).modus, 'ki');
	assert.equal(I.anfrage(timo, 'modus', { konversation_id: 'wa:491511234', modus: 'x' }).modus, 'mensch');
	assert.equal(I.anfrage({ ...timo, rolle: 'vertrieb' }, 'status', { konversation_id: 'ig:123456', status: 'erledigt' }).status, 'erledigt');
});

test('Kurztext und 24-Stunden-Fenster', () => {
	assert.equal(I.nachrichtKurz({ typ: 'audio' }), '🎤 Sprachnachricht');
	assert.equal(I.nachrichtKurz({ typ: 'image', text: 'Rechnung' }), '📷 Bild: Rechnung');
	assert.equal(I.fensterOffen('2026-10-27T00:00:01Z', JETZT), true);
	assert.equal(I.fensterOffen('2026-10-26T11:59:00Z', JETZT), false);
	assert.equal(I.fensterOffen(null, JETZT), false);
});

test('Liste: sortiert, letzte Nachricht, wartende Kundennachrichten', () => {
	const konvs = [
		{ konversation_id: 'wa:1', kanal: 'whatsapp', kontakt_extern: '1', kontakt_name: 'Anna', modus: 'mensch', status: 'offen', letzte_kunde_am: '2026-10-27T10:00:00Z' },
		{ konversation_id: 'wa:2', kanal: 'whatsapp', kontakt_extern: '2', modus: 'ki', status: 'offen', letzte_kunde_am: '2026-10-25T10:00:00Z' }
	];
	const nachrichten = [   // neueste zuerst
		{ konversation_id: 'wa:1', richtung: 'ein', text: 'Noch da?', typ: 'text', zeit: '2026-10-27T10:00:00Z' },
		{ konversation_id: 'wa:1', richtung: 'ein', text: 'Hallo', typ: 'text', zeit: '2026-10-27T09:59:00Z' },
		{ konversation_id: 'wa:2', richtung: 'aus', absender: 'ki', text: 'Willkommen', typ: 'text', zeit: '2026-10-25T10:00:05Z' },
		{ konversation_id: 'wa:1', richtung: 'aus', absender: 'ki', text: 'Hi', typ: 'text', zeit: '2026-10-27T09:00:00Z' }
	];
	const L = I.liste(konvs, nachrichten, JETZT);
	assert.deepEqual(L.map(x => x.id), ['wa:1', 'wa:2']);
	assert.equal(L[0].letzte.text, 'Noch da?');
	assert.equal(L[0].offen, 2); assert.equal(L[0].fenster, true); assert.equal(L[0].telefon, '+1');
	assert.equal(L[1].offen, 0); assert.equal(L[1].fenster, false);
});

test('Verlauf, Senden, Versand auswerten', () => {
	const konv = { konversation_id: 'wa:491511234', kanal: 'whatsapp', kontakt_extern: '491511234', letzte_kunde_am: '2026-10-27T11:00:00Z', modus: 'ki' };
	const v = I.verlauf(konv, [{ nachricht_id: 'a', richtung: 'ein', typ: 'text', text: 'Hi', zeit: 'z' }], JETZT);
	assert.equal(v.gespraech.fenster, true); assert.equal(v.nachrichten[0].text, 'Hi');
	const ok = I.sendenPruefen(konv, 'Hallo Anna', JETZT);
	assert.equal(ok.ok, true); assert.equal(ok.wa_body.to, '491511234'); assert.equal(ok.wa_body.text.body, 'Hallo Anna');
	assert.match(I.sendenPruefen({ ...konv, letzte_kunde_am: '2026-10-20T00:00:00Z' }, 'x', JETZT).fehler, /24 Stunden/);
	assert.match(I.sendenPruefen({ ...konv, kanal: 'instagram' }, 'x', JETZT).fehler, /Instagram/);
	assert.equal(I.sendenPruefen(konv, '', JETZT).ok, false);
	assert.deepEqual(I.versandAuswerten({ statusCode: 200, body: { messages: [{ id: 'wamid.1' }] } }), { ok: true, nachricht_id: 'wamid.1' });
	assert.match(I.versandAuswerten({ statusCode: 400, body: { error: { code: 131047 } } }).antwort.fehler, /24-Stunden-Fenster/);
	assert.match(I.versandAuswerten(null).antwort.fehler, /nicht angenommen/);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_WhatsAppInbox.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.I = C_WhatsAppInbox;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(kiste.I.anfrage(timo, 'liste').aktion, 'liste');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-inbox');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WhatsAppInbox eingebettet');
		assert.match(gen, new RegExp("path: '" + v.webhook + "'")); assert.match(gen, /newCredential\('Whatsapp Momentum'\)/);
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|Bearer [A-Za-z0-9]|EAA[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
	}
	assert.ok(!/require\(|crypto/.test(lib));
});

// ===== Workflow im Simulator =====
const TOK = { timo: 'b'.repeat(32), clara: 'c'.repeat(32), agent: 'd'.repeat(32) };
const MITGLIED = {
	[TOK.timo]: { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.clara]: { mitglied_id: 'm_clara', name: 'Clara', rolle: 'team', status: 'aktiv', typ: 'mensch' },
	[TOK.agent]: { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'admin', status: 'aktiv', typ: 'agent' }
};
// Gespielte Cloud API: nimmt an, außer bei Text „FEHLER“
const versendet = [];
const cloudApi = r => { const b = JSON.parse(r.body); versendet.push(b); return b.text.body === 'FEHLER' ? [{ statusCode: 400, error: { code: 131047, message: 'Re-engagement message' } }] : [{ messages: [{ id: 'wamid.test' + versendet.length }] }]; };

test('Workflow Supabase: Abfragen wie vorher, gesperrte Datenbank verständlich, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-inbox-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const SB = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
	const mitglied = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
	const konv = { konversation_id: 'wa:491511234', kanal: 'whatsapp', kontakt_extern: '491511234', modus: 'ki', status: 'offen', letzte_kunde_am: new Date(Date.now() - 3600e3).toISOString() };
	const lauf = (aktion, daten, extra = {}) => ausfuehren(wf, { body: { token: TOK.timo, aktion, daten }, antworten: { 'Mitglied prüfen': mitglied, ...extra } });
	// Liste: dieselben Abfragen wie die Fassung vom 27.10.2026 (Reihenfolge der Angaben in der Adresse kann abweichen)
	let r = await lauf('liste', {}, { 'Gespräche laden': () => [konv], 'Letzte Nachrichten': () => [{ konversation_id: konv.konversation_id, richtung: 'ein', typ: 'text', text: 'Hallo', zeit: konv.letzte_kunde_am }] });
	const teile = u => new Set(decodeURIComponent(u.split('?')[1]).split('&'));
	assert.deepEqual(teile(r.anfragen[1].url), teile(SB + 'kom_konversationen?select=konversation_id,kanal,kontakt_extern,kontakt_name,telefon_e164,marke,modus,status,zugewiesen,zusammenfassung,letzte_kunde_am,erstellt&order=geaendert.desc&limit=200'));
	assert.deepEqual(teile(r.anfragen[2].url), teile(SB + 'kom_nachrichten?select=konversation_id,richtung,absender,typ,text,zeit&order=zeit.desc&limit=1000'));
	assert.deepEqual([r.code, r.antwort.gespraeche[0].id, r.antwort.gespraeche[0].wartet], [200, 'wa:491511234', 1]);
	// Senden: Cloud API, dann kom_ausgang
	r = await lauf('senden', { konversation_id: konv.konversation_id, text: 'Hallo' }, { 'Gespräch zum Senden': () => [konv], 'WhatsApp senden': cloudApi, 'Ausgang speichern': () => [{ neu: true, mensch: true }] });
	assert.equal(r.code, 200); assert.match(r.antwort.hinweis, /Bot pausiert/);
	const ausgang = r.anfragen.find(a => a.knoten === 'Ausgang speichern');
	assert.equal(ausgang.url, SB + 'rpc/kom_ausgang');
	assert.deepEqual(JSON.parse(ausgang.body).p, { konversation_id: 'wa:491511234', nachricht_id: 'wamid.test' + versendet.length, absender: 'mitglied:m_timo', typ: 'text', text: 'Hallo', status: 'gesendet' });
	// Gesperrte Datenbank
	r = await lauf('liste', {}, { 'Mitglied prüfen': () => [{ statusCode: 402, message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.' }] });
	assert.equal(r.code, 503); assert.equal(r.antwort.grund, 'datenbank_gesperrt');
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	r = await ausfuehren(echt, { body: { token: TOK.timo, aktion: 'liste', daten: {} }, antworten: { 'Mitglied prüfen': () => [MITGLIED[TOK.timo]] } });
	assert.equal(r.code, 500); assert.match(r.antwort.fehler, /^VORLÄUFIG gesperrt/);
});

test('Workflow PostgreSQL (PGlite): liste, verlauf, senden, modus, status, benachrichtigung_aus, Rechte', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	for (const [tok, m] of Object.entries(MITGLIED)) {
		await pg.query('insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ($1, $2, $3, $4, $5, $6) on conflict (mitglied_id) do update set token = excluded.token, rolle = excluded.rolle, typ = excluded.typ', [m.mitglied_id, m.name, m.rolle, m.status, m.typ, tok]);
	}
	await pg.exec(`
		insert into kom_konversationen (konversation_id, kanal, kontakt_extern, kontakt_name, modus, letzte_kunde_am, geaendert) values
			('wa:491511234', 'whatsapp', '491511234', 'Anna (Test)', 'ki', now() - interval '1 hour', now()),
			('wa:491519999', 'whatsapp', '491519999', 'Bernd (Test)', 'ki', now() - interval '3 days', now() - interval '3 days');
		insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, typ, text, zeit) values
			('w1', 'wa:491511234', 'ein', 'kunde', 'text', 'Hallo, ich hätte eine Frage', now() - interval '1 hour'),
			('w2', 'wa:491511234', 'aus', 'ki', 'text', 'Gern, worum geht es?', now() - interval '59 minutes'),
			('w3', 'wa:491511234', 'ein', 'kunde', 'audio', null, now() - interval '58 minutes'),
			('w4', 'wa:491519999', 'ein', 'kunde', 'text', 'Alt', now() - interval '3 days');
		insert into kom_benachrichtigungen (art, mitglied_id, aufgabe_id, titel, von) values ('neue_aufgabe', 'm_timo', 'a_42', 'Test', 'm_clara');
	`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (wer, aktion, daten) => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', aktion, daten }, antworten: { 'WhatsApp senden': cloudApi }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	let r = await lauf('timo', 'liste', {});
	assert.equal(r.code, 200);
	assert.deepEqual(r.antwort.gespraeche.map(g => [g.id, g.name, g.fenster, g.wartet, g.letzte.text]), [['wa:491511234', 'Anna (Test)', true, 1, '🎤 Sprachnachricht'], ['wa:491519999', 'Bernd (Test)', false, 1, 'Alt']]);
	r = await lauf('timo', 'verlauf', { konversation_id: 'wa:491511234' });
	assert.deepEqual([r.code, r.antwort.nachrichten.map(n => n.id), r.antwort.gespraech.telefon], [200, ['w1', 'w2', 'w3'], '+491511234']);
	assert.equal((await lauf('timo', 'verlauf', { konversation_id: 'wa:000000' })).code, 404);

	// Senden: geht raus, wird abgelegt, Bot pausiert
	const vorher = versendet.length;
	r = await lauf('timo', 'senden', { konversation_id: 'wa:491511234', text: 'Hallo Anna, ich melde mich gleich.' });
	assert.equal(r.code, 200); assert.match(r.antwort.hinweis, /Bot pausiert/);
	assert.equal(versendet.length, vorher + 1); assert.equal(versendet.at(-1).to, '491511234');
	assert.equal(r.anfragen.find(a => a.knoten === 'WhatsApp senden').url, 'https://graph.facebook.com/v26.0/' + PNID + '/messages');
	let z = (await pg.query("select modus, zugewiesen from kom_konversationen where konversation_id = 'wa:491511234'")).rows[0];
	assert.deepEqual(z, { modus: 'mensch', zugewiesen: 'm_timo' });
	assert.equal((await pg.query("select count(*)::int as n from kom_nachrichten where absender = 'mitglied:m_timo'")).rows[0].n, 1);
	// Senden: Fenster zu → nichts geht raus; Cloud API lehnt ab → 502
	r = await lauf('timo', 'senden', { konversation_id: 'wa:491519999', text: 'Hallo' });
	assert.equal(r.code, 400); assert.match(r.antwort.fehler, /24 Stunden/); assert.equal(versendet.length, vorher + 1);
	r = await lauf('timo', 'senden', { konversation_id: 'wa:491511234', text: 'FEHLER' });
	assert.equal(r.code, 502); assert.match(r.antwort.fehler, /24-Stunden-Fenster/);

	// Modus und Status
	r = await lauf('timo', 'modus', { konversation_id: 'wa:491511234', modus: 'ki' });
	assert.deepEqual([r.code, r.antwort.modus], [200, 'ki']);
	assert.equal((await pg.query("select modus from kom_konversationen where konversation_id = 'wa:491511234'")).rows[0].modus, 'ki');
	assert.equal((await pg.query("select count(*)::int as n from kom_audit where aktion = 'ki_aktiviert'")).rows[0].n, 1);
	r = await lauf('timo', 'status', { konversation_id: 'wa:491511234', status: 'erledigt' });
	assert.deepEqual([r.code, r.antwort.status], [200, 'erledigt']);
	assert.equal((await pg.query("select status from kom_konversationen where konversation_id = 'wa:491511234'")).rows[0].status, 'erledigt');

	// Automatische WhatsApp abwählen: darf auch Clara (team)
	r = await lauf('clara', 'benachrichtigung_aus', { aufgabe_id: 'a_42' });
	assert.equal(r.code, 200);
	z = (await pg.query("select status, fehler from kom_benachrichtigungen where aufgabe_id = 'a_42'")).rows[0];
	assert.deepEqual(z, { status: 'uebersprungen', fehler: 'im Portal abgewählt von mitglied:m_clara' });

	// Rechte
	assert.equal((await lauf('clara', 'liste', {})).code, 403);
	assert.equal((await lauf('agent', 'liste', {})).code, 401);
	assert.equal((await lauf('kaputt', 'liste', {})).code, 401);
});

test('Portal: Adresse je Datenbank-Variante', () => {
	const html = readFileSync(new URL('../../docs/team/index.html', import.meta.url), 'utf8');
	assert.match(html, /WH\.whatsapp\.url/);
	const mit = db => vm.runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8').replace(/^\tconst DATENBANK = '[a-z]+';.*$/m, "\tconst DATENBANK = '" + db + "';") + '\n;teamPortalKonfig()');
	assert.equal(mit('supabase').n8n.webhooks.whatsapp.url, 'https://n8n.hm-storage.de/webhook/team-inbox');
	assert.equal(mit('postgre').n8n.webhooks.whatsapp.url, 'https://n8n.hm-storage.de/webhook/team-inbox-pg');
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'wa-inbox-weiche' });
});

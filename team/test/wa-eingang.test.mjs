// Tests für team/n8n/C_WhatsAppEingang.js (bis 04.12.2026 kommunikation/lib/whatsapp.js, Tests aus kommunikation/test/whatsapp.test.mjs
// übernommen) und den Workflow „KOM: WhatsApp Eingang (Workflow A)“ in beiden Varianten (team/n8n/bauen-wa-eingang.mjs).
// Start: npm run test:team:wa-eingang
//   1. Logik (Beispiele nach der Webhook-Referenz der WhatsApp Cloud API)
//   2. Gleichheit mit dem Live-Workflow vom 27.10.2026 (team/n8n/wa-eingang.supabase.vorlage.json): Normalisieren in vm, Zufallseingaben
//   3. Workflow im Simulator: PostgreSQL (PGlite, Signatur mit einem TEST-App-Secret) und Supabase
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import vm from 'node:vm';
import { C_WhatsAppEingang } from '../n8n/C_WhatsAppEingang.js';
import { sdkBauen, VARIANTEN, AUSLOESER, LIVE as LIVE_DATEI, supabaseAusLive } from '../n8n/bauen-wa-eingang.mjs';
import { PNID } from '../n8n/bauen-wa-inbox.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, simulierbar, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen, WAHL } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const { normalisiere, e164, inhalt, quelle } = C_WhatsAppEingang;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

// ===== Logik (aus kommunikation/test/whatsapp.test.mjs) =====
const NUMMER = '1412160901975864';
const huelle = (value, field = 'messages') => ({
	object: 'whatsapp_business_account',
	entry: [{ id: '1681755303343172', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '491773051079', phone_number_id: NUMMER }, ...value } }] }]
});

test('Textnachricht mit Profilname', () => {
	const r = normalisiere(huelle({
		contacts: [{ profile: { name: 'Erika Muster' }, wa_id: '4915112345678' }],
		messages: [{ from: '4915112345678', id: 'wamid.T1', timestamp: '1793037000', type: 'text', text: { body: 'Hallo, ich interessiere mich für eine Schulung' } }]
	}), NUMMER);
	assert.equal(r.nachrichten.length, 1);
	const n = r.nachrichten[0];
	assert.equal(n.konversation_id, 'wa:4915112345678');
	assert.equal(n.telefon_e164, '+4915112345678');
	assert.equal(n.kontakt_name, 'Erika Muster');
	assert.equal(n.typ, 'text');
	assert.equal(n.text, 'Hallo, ich interessiere mich für eine Schulung');
	assert.equal(n.zeit, new Date(1793037000 * 1000).toISOString());
	assert.equal(n.quelle, null);
});

test('Fremde Nummer und falsches Feld werden ignoriert', () => {
	const fremd = huelle({ messages: [{ from: '49151', id: 'wamid.X', timestamp: '1', type: 'text', text: { body: 'x' } }] });
	fremd.entry[0].changes[0].value.metadata.phone_number_id = '999';
	assert.deepEqual(normalisiere(fremd, NUMMER).nachrichten, []);
	assert.equal(normalisiere(fremd, NUMMER).ignoriert, 1);
	assert.equal(normalisiere(huelle({}, 'account_update'), NUMMER).ignoriert, 1);
	assert.equal(normalisiere({ object: 'page', entry: [] }, NUMMER).ignoriert, 1);
	assert.equal(normalisiere(null, NUMMER).ignoriert, 1);
});

test('Statusmeldungen inkl. Fehler', () => {
	const r = normalisiere(huelle({ statuses: [
		{ id: 'wamid.O1', status: 'delivered', timestamp: '1793037100', recipient_id: '4915112345678' },
		{ id: 'wamid.O2', status: 'failed', timestamp: '1793037200', recipient_id: '4915112345678', errors: [{ code: 131047, title: 'Re-engagement message', error_data: { details: 'Message failed to send because more than 24 hours have passed' } }] },
		{ id: 'wamid.O3', status: 'deleted', timestamp: '1' }
	] }), NUMMER);
	assert.deepEqual(r.status.map(s => s.status), ['zugestellt', 'fehlgeschlagen']);
	assert.equal(r.status[1].fehler[0].code, 131047);
	assert.match(r.status[1].fehler[0].details, /24 hours/);
	assert.equal(r.ignoriert, 1);
});

test('Antwort-Buttons, Listen, Medien, Standort, Reaktion, Unbekanntes', () => {
	assert.deepEqual(inhalt({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: 'weg_umsetzung', title: 'Umsetzung' } } }),
		{ typ: 'interactive', text: 'Umsetzung', medien: { auswahl_id: 'weg_umsetzung', art: 'button_reply' } });
	assert.equal(inhalt({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'l1', title: 'Mitarbeiterschulung' } } }).text, 'Mitarbeiterschulung');
	const bild = inhalt({ type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg', sha256: 'abc', caption: 'Screenshot' } });
	assert.equal(bild.text, 'Screenshot');
	assert.equal(bild.medien.id, 'MEDIA1');
	assert.equal(inhalt({ type: 'document', document: { id: 'D1', filename: 'Angebot.pdf', mime_type: 'application/pdf' } }).medien.dateiname, 'Angebot.pdf');
	assert.equal(inhalt({ type: 'location', location: { latitude: 47.98, longitude: 8.82, name: 'Büro', address: 'Tuttlingen' } }).text, 'Büro, Tuttlingen');
	assert.equal(inhalt({ type: 'reaction', reaction: { message_id: 'wamid.O1', emoji: '👍' } }).text, '👍');
	assert.deepEqual(inhalt({ type: 'order' }), { typ: 'unsupported', text: '', medien: { original_typ: 'order' } });
});

test('Click-to-WhatsApp-Referral nur aus echten Daten', () => {
	assert.equal(quelle({}), null);
	assert.equal(quelle({ referral: {} }), null);
	assert.deepEqual(quelle({ referral: { source_type: 'ad', source_id: '120200', headline: 'KI-Schulung', ctwa_clid: 'ARA1', body: 'nicht übernommen' } }),
		{ source_type: 'ad', source_id: '120200', headline: 'KI-Schulung', ctwa_clid: 'ARA1' });
});

test('Mehrere Nachrichten in einem Webhook, langer Text gekürzt, e164', () => {
	const r = normalisiere(huelle({ messages: [
		{ from: '4915112345678', id: 'wamid.A', timestamp: '1', type: 'text', text: { body: 'x'.repeat(5000) } },
		{ from: '436641234567', id: 'wamid.B', timestamp: '2', type: 'text', text: { body: 'Servus' } },
		{ id: 'wamid.ohne_absender', type: 'text' }
	] }), NUMMER);
	assert.equal(r.nachrichten.length, 2);
	assert.equal(r.nachrichten[0].text.length, 4096);
	assert.equal(r.nachrichten[1].konversation_id, 'wa:436641234567');
	assert.equal(r.ignoriert, 1);
	assert.equal(e164('123'), null);
	assert.equal(e164('+49 151 1234 5678'), '+4915112345678');
});

// ===== Gleichheit mit dem Live-Workflow =====
const LIVE = JSON.parse(readFileSync(new URL('../n8n/wa-eingang.supabase.vorlage.json', import.meta.url), 'utf8'));
const altNormalisieren = (roh, jetzt) => {
	const knoten = { 'Einstellungen': [{ json: { phone_number_id: PNID } }], 'Rohdaten lesen': [{ json: { roh } }] };
	const ctx = vm.createContext({ $: n => ({ first: () => knoten[n][0] }), JSON, String, Number, Object, Array, RegExp, Date: class extends Date { static now() { return jetzt; } } });
	return JSON.parse(JSON.stringify(vm.runInContext('(function(){\n' + LIVE.code['Normalisieren'] + '\n})()', ctx))).map(i => i.json);
};

test('Gleichheit mit dem Live-Workflow: Normalisieren (2000 Zufallseingaben)', () => {
	let s = 27102026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const w = L => L[Math.floor(r() * L.length)];
	const JETZT = Date.parse('2026-12-04T12:00:00Z');
	const nachricht = () => w([
		{ from: w(['4915112345678', '490000000001', '+49 151', '']), id: w(['wamid.' + Math.floor(r() * 1e6), '']), timestamp: w(['1793037000', '', 'x', undefined]), type: 'text', text: { body: w(['Hallo', '', 'x'.repeat(5000)]) }, context: w([undefined, { id: 'wamid.ALT' }]) },
		{ from: '4915112345678', id: 'wamid.B', type: 'interactive', interactive: w([{ type: 'button_reply', button_reply: { id: 'a', title: 'Ja' } }, { type: 'list_reply', list_reply: { id: 'l', title: 'Liste' } }, {}]) },
		{ from: '4915112345678', id: 'wamid.M', type: w(['image', 'audio', 'video', 'document', 'sticker']), image: { id: 'I', caption: 'Bild' }, audio: { id: 'A', mime_type: 'audio/ogg' }, document: { id: 'D', filename: 'x.pdf' } },
		{ from: '4915112345678', id: 'wamid.L', type: w(['location', 'reaction', 'contacts', 'button', 'order']), location: { latitude: 1, longitude: 2, name: 'Büro' }, reaction: { emoji: '👍', message_id: 'm' }, contacts: [{}, {}], button: { text: 'Ok', payload: 'p' },
			referral: w([undefined, {}, { source_type: 'ad', headline: 'KI', extra: 'nein' }]) },
		null, { id: 'ohne-von' }
	]);
	const status = () => w([{ id: 'wamid.S', status: w(['sent', 'delivered', 'read', 'failed', 'deleted']), timestamp: '1793037100', errors: w([undefined, [], [{ code: 131026, title: 'Undeliverable', error_data: { details: 'x' } }, { code: 1, message: 'm' }]]) }, null, {}]);
	let mit = 0;
	for (let n = 0; n < 2000; n++) {
		const value = { messaging_product: 'whatsapp', metadata: { phone_number_id: w([PNID, PNID, PNID, '999', '']) },
			contacts: w([undefined, [{ wa_id: '4915112345678', profile: { name: w(['Erika', '']) } }, null]]),
			messages: Array.from({ length: Math.floor(r() * 3) }, nachricht), statuses: Array.from({ length: Math.floor(r() * 3) }, status) };
		const body = w([{ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: w(['messages', 'messages', 'account_update']), value }, w([{ field: 'messages', value }, null])] }] }, { object: 'page', entry: [] }, null]);
		const roh = r() < 0.03 ? 'kein json' : JSON.stringify(body);
		const alt = altNormalisieren(roh, JETZT);
		let erwartet = [];
		try { const b = JSON.parse(roh); const x = normalisiere(b, PNID, JETZT); erwartet = [...x.nachrichten, ...x.status]; } catch (e) {}
		assert.deepEqual(JSON.parse(JSON.stringify(erwartet)), alt, 'Fall ' + n);
		if (alt.length) mit++;
	}
	assert.ok(mit > 150, 'genug Fälle mit Ergebnis (' + mit + ')');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_WhatsAppEingang.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.W = C_WhatsAppEingang;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-eingang');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WhatsAppEingang eingebettet');
		assert.match(gen, new RegExp("path: '" + v.webhook + "'"));
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|EAA[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
	}
});

// ===== Workflow im Simulator =====
const SECRET = 'test-app-secret-nur-fuer-tests';
const signieren = roh => 'sha256=' + createHmac('sha256', SECRET).update(roh, 'utf8').digest('hex');
const webhook = (value) => ({ object: 'whatsapp_business_account', entry: [{ id: '1681755303343172', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '491773051079', phone_number_id: PNID }, ...value } }] }] });
// POST wie von Meta: roher Body als Binärdaten (rawBody), Signatur im Kopf
const post = (wf, body, opt = {}) => {
	const roh = typeof body === 'string' ? body : JSON.stringify(body);
	return ausfuehren(wf, { start: 'WA Eingang (POST)', headers: { 'x-hub-signature-256': opt.signatur === undefined ? signieren(roh) : opt.signatur }, binaer: { data: { mimeType: 'application/json', data: Buffer.from(roh, 'utf8').toString('base64') } }, body: JSON.parse(roh === 'kaputt' ? '{}' : roh), ...opt.rest });
};

test('Workflow PostgreSQL (PGlite): Signatur, Speichern, Duplikat, Status, Weitergabe an B, Verifizierung', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.query("insert into kom_einstellungen (schluessel, wert) values ('wa_app_secret', $1), ('wa_verify_token', 'test-verify') on conflict (schluessel) do update set wert = excluded.wert", [SECRET]);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const datenbank = async (sql, params) => (await pg.query(sql, params)).rows;
	const lauf = (body, opt = {}) => post(wf, body, { ...opt, rest: { datenbank } });

	// Neue Textnachricht: 200, gespeichert, weiter an B
	const n1 = webhook({ contacts: [{ profile: { name: 'Test Anna' }, wa_id: '490000000001' }], messages: [{ from: '490000000001', id: 'wamid.T1', timestamp: '1793037000', type: 'text', text: { body: 'Hallo, ich hätte gern Infos.' } }] });
	let r = await lauf(n1);
	assert.deepEqual([r.code, r.antwort], [200, 'EVENT_RECEIVED']);
	const z = (await pg.query("select konversation_id, richtung, absender, text from kom_nachrichten where nachricht_id = 'wamid.T1'")).rows[0];
	assert.deepEqual(z, { konversation_id: 'wa:490000000001', richtung: 'ein', absender: 'kunde', text: 'Hallo, ich hätte gern Infos.' });
	assert.equal((await pg.query("select kontakt_name from kom_konversationen where konversation_id = 'wa:490000000001'")).rows[0].kontakt_name, 'Test Anna');
	const b = r.anfragen.filter(a => a.knoten === 'Workflow B starten');
	assert.equal(b.length, 1);
	assert.equal(b[0].items.length, 1);
	assert.equal(b[0].items[0].nachricht.nachricht_id, 'wamid.T1');
	assert.equal(b[0].items[0].nachricht.db, undefined, 'ohne Datenbank-Auftrag');
	assert.equal(b[0].items[0].eingang.neu, true);
	assert.equal(b[0].items[0].eingang.erstkontakt, true);
	// Dieselbe Nachricht noch einmal (Meta wiederholt): gespeichert bleibt eine, B wird nicht gestartet
	r = await lauf(n1);
	assert.equal(r.code, 200);
	assert.equal(r.anfragen.filter(a => a.knoten === 'Workflow B starten').length, 0);
	assert.equal((await pg.query("select count(*)::int as n from kom_nachrichten where nachricht_id = 'wamid.T1'")).rows[0].n, 1);
	// Status zu einer gesendeten Nachricht
	await pg.query("insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, typ, text, status, zeit) values ('wamid.AUS1', 'wa:490000000001', 'aus', 'ki', 'text', 'Gern!', 'gesendet', now())");
	r = await lauf(webhook({ statuses: [{ id: 'wamid.AUS1', status: 'delivered', timestamp: '1793037100', recipient_id: '490000000001' }] }));
	assert.equal(r.code, 200);
	assert.equal((await pg.query("select status from kom_nachrichten where nachricht_id = 'wamid.AUS1'")).rows[0].status, 'zugestellt');
	// Nachricht und Status in einem Aufruf
	r = await lauf(webhook({ messages: [{ from: '490000000002', id: 'wamid.T2', timestamp: '1793037200', type: 'audio', audio: { id: 'M1', mime_type: 'audio/ogg' } }], statuses: [{ id: 'wamid.AUS1', status: 'read', timestamp: '1793037300' }] }));
	assert.equal(r.anfragen.filter(a => a.knoten === 'Workflow B starten').length, 1);
	assert.equal((await pg.query("select status from kom_nachrichten where nachricht_id = 'wamid.AUS1'")).rows[0].status, 'gelesen');
	// Falsche oder fehlende Signatur: 401, nichts gespeichert
	const n3 = webhook({ messages: [{ from: '490000000001', id: 'wamid.T3', timestamp: '1793037400', type: 'text', text: { body: 'x' } }] });
	r = await lauf(n3, { signatur: 'sha256=' + '0'.repeat(64) });
	assert.deepEqual([r.code, r.antwort], [401, 'invalid signature']);
	r = await lauf(n3, { signatur: '' });
	assert.equal(r.code, 401);
	assert.equal((await pg.query("select count(*)::int as n from kom_nachrichten where nachricht_id = 'wamid.T3'")).rows[0].n, 0);
	// Fremde Nummer: 200, nichts gespeichert
	r = await lauf({ ...n3, entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: '999' }, messages: [{ from: '1', id: 'wamid.F', type: 'text', text: { body: 'x' } }] } }] }] });
	assert.equal(r.code, 200);
	assert.equal((await pg.query("select count(*)::int as n from kom_nachrichten where nachricht_id = 'wamid.F'")).rows[0].n, 0);
	// Verifizierung (GET)
	const get = q => ausfuehren(wf, { start: 'WA Verifizierung (GET)', query: q, datenbank });
	r = await get({ 'hub.mode': 'subscribe', 'hub.verify_token': 'test-verify', 'hub.challenge': '12345' });
	assert.deepEqual([r.code, r.antwort], [200, '12345']);
	r = await get({ 'hub.mode': 'subscribe', 'hub.verify_token': 'falsch', 'hub.challenge': '12345' });
	assert.deepEqual([r.code, r.antwort], [403, 'forbidden']);
});

test('Workflow Supabase: dieselben Funktionsaufrufe wie live, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-eingang-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const SB = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
	const body = webhook({ messages: [{ from: '4915112345678', id: 'wamid.S1', timestamp: '1793037000', type: 'text', text: { body: 'Hallo' } }], statuses: [{ id: 'wamid.X', status: 'sent', timestamp: '1793037000' }] });
	const antworten = { 'Signatur prüfen': () => [{ ok: true }], 'Nachricht speichern (kom_eingang)': () => [{ neu: true, erstkontakt: false, konversation_id: 'wa:4915112345678' }], 'Status speichern (kom_status)': () => [{ ok: true }] };
	const r = await post(wf, body, { rest: { antworten } });
	assert.equal(r.code, 200);
	const roh = JSON.stringify(body);
	const sig = r.anfragen.find(a => a.knoten === 'Signatur prüfen');
	assert.deepEqual([sig.methode, sig.url, JSON.parse(sig.body)], ['POST', SB + 'rpc/kom_wa_signatur_ok', { roh, signatur: signieren(roh) }]);
	const ein = r.anfragen.find(a => a.knoten === 'Nachricht speichern (kom_eingang)');
	assert.equal(ein.url, SB + 'rpc/kom_eingang');
	assert.deepEqual(JSON.parse(ein.body), { p: normalisiere(body, PNID, 0).nachrichten[0] });
	const st = r.anfragen.find(a => a.knoten === 'Status speichern (kom_status)');
	assert.deepEqual([st.url, JSON.parse(st.body).p.status], [SB + 'rpc/kom_status', 'gesendet']);
	const b = r.anfragen.find(a => a.knoten === 'Workflow B starten');
	assert.equal(b.workflowId, 'DVGX3cltu2qbqLJE');
	assert.deepEqual(b.items[0].eingang, { neu: true, erstkontakt: false, konversation_id: 'wa:4915112345678' });
	// Signatur ungültig → 401; Datenbankfehler → Lauf bricht ab (Fehler-Workflow)
	assert.equal((await post(wf, body, { rest: { antworten: { ...antworten, 'Signatur prüfen': () => [{ ok: false }] } } })).code, 401);
	await assert.rejects(post(wf, body, { rest: { antworten: { ...antworten, 'Signatur prüfen': () => [{ statusCode: 500, message: 'kaputt' }] } } }), /Signatur prüfen/);
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	await assert.rejects(post(echt, body, { rest: { antworten } }), /VORLÄUFIG gesperrt/);
});

// ===== Gruppe D (11.12.2026): Weiche je Auslöser, Supabase-Fassung aus dem Live-Workflow unter wa-eingang-sb =====
test('Weiche (POST und GET): nicht gewählte Variante 409, fehlende Wahl 503 und Abbruch', async () => {
	const roh = JSON.stringify(webhook({ messages: [] }));
	await webhookWeichePruefen(sdkBauen, { start: 'WA Eingang (POST)', headers: { 'x-hub-signature-256': signieren(roh) }, binaer: { data: { mimeType: 'application/json', data: Buffer.from(roh).toString('base64') } }, body: JSON.parse(roh), antworten: { 'Signatur prüfen': () => [{ ok: false }] } }, { name: 'wa-eingang-post', zusatz: ' (POST)' });
	await webhookWeichePruefen(sdkBauen, { start: 'WA Verifizierung (GET)', query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'x', 'hub.challenge': '1' }, antworten: { 'Verify-Token prüfen': () => [{ ok: false }] } }, { name: 'wa-eingang-get', zusatz: ' (GET)' });
});

test('Supabase-Fassung zum Import: Live-Workflow mit Adresse wa-eingang-sb und zwei Weichen, sonst unverändert', async () => {
	const live = JSON.parse(readFileSync(LIVE_DATEI, 'utf8'));
	const wf = supabaseAusLive(live);
	const out = JSON.parse(readFileSync(pfad('../n8n/out/' + VARIANTEN.supabase.json), 'utf8').replace(/^\uFEFF/, ''));
	assert.deepEqual(out, JSON.parse(JSON.stringify(wf)), 'out/' + VARIANTEN.supabase.json + ' neu bauen: npm run team:bauen-wa-eingang');
	assert.equal(wf.name, live.name);
	assert.equal(wf.nodes.length, live.nodes.length + 12);
	assert.equal(wf.settings.timezone, 'Europe/Berlin');
	assert.equal(wf.settings.errorWorkflow, live.settings.errorWorkflow);
	for (const a of AUSLOESER) {
		const t = wf.nodes.find(n => n.name === a.name);
		assert.equal(t.parameters.path, 'wa-eingang-sb');
		assert.ok(![VARIANTEN.postgre.webhookIds.get, VARIANTEN.postgre.webhookIds.post, 'cd5a3b19-8bd9-4f86-bc04-74b29a0bfb6a', '3c4b1d5c-17be-40c9-bc72-1bfbb5a062bb'].includes(t.webhookId), 'eigene webhookId');
		assert.deepEqual(wf.connections[a.name].main, [[{ node: 'Datenbank-Wahl lesen' + a.zusatz, type: 'main', index: 0 }]]);
		assert.deepEqual(wf.connections['Richtige Variante?' + a.zusatz].main[2], live.connections[a.name].main[0], a.name + ': Ausgang 2 wie bisher');
	}
	// alle übrigen Knoten wörtlich wie live (Zugänge, Parameter)
	for (const n of live.nodes) {
		const m = wf.nodes.find(x => x.name === n.name);
		const ohne = x => { const { position, parameters, ...rest } = x; return { ...rest, parameters: { ...parameters, path: undefined } }; };
		assert.deepEqual(ohne({ ...m, webhookId: undefined }), ohne({ ...n, webhookId: undefined }), n.name);
	}
	// im Simulator: Wahl postgre → 409 ohne Datenbank, Wahl supabase → weiter zur Prüfung des Verify-Tokens
	const sim = simulierbar(wf);
	const q = { 'hub.mode': 'subscribe', 'hub.verify_token': 'x', 'hub.challenge': '1' };
	let r = await ausfuehrenOhneWahl(sim, { start: 'WA Verifizierung (GET)', query: q, antworten: WAHL('postgre', ' (GET)') });
	assert.equal(r.code, 409);
	let gefragt = false;
	r = await ausfuehrenOhneWahl(sim, { start: 'WA Verifizierung (GET)', query: q, antworten: { ...WAHL('supabase', ' (GET)'), 'Verify-Token prüfen': () => { gefragt = true; return [{ statusCode: 200, ok: false }]; } } }).catch(e => e);
	assert.ok(gefragt, 'gewählte Variante prüft das Verify-Token');
});

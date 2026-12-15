// Tests für team/n8n/C_WhatsAppVorlage.js und den Workflow „TEAM: WhatsApp-Vorlage senden (App)“ in beiden Varianten
// (team/n8n/bauen-wa-vorlage.mjs). Start: npm run test:team:wa-vorlage
//   1. Gleichheit mit dem Live-Workflow vom 24.11.2026 (team/n8n/wa-vorlage.supabase.vorlage.json): die Code-Knoten laufen in vm
//      mit denselben zufälligen Eingaben wie C_WhatsAppVorlage.
//   2. Workflow im Simulator: PostgreSQL (PGlite) und Supabase; die WhatsApp Cloud API wird gespielt, es wird nichts gesendet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_WhatsAppVorlage } from '../n8n/C_WhatsAppVorlage.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-wa-vorlage.mjs';
import { PNID } from '../n8n/bauen-wa-inbox.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const V = C_WhatsAppVorlage;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const LIVE = JSON.parse(readFileSync(new URL('../n8n/wa-vorlage.supabase.vorlage.json', import.meta.url), 'utf8'));
const json = x => JSON.parse(JSON.stringify(x));
// Code-Knoten der Live-Fassung ausführen: eingabe = Items von $input, knoten = Items anderer Knoten für $('…')
const altLaufen = (name, eingabe, knoten = {}) => {
	const $ = n => ({ first: () => knoten[n][0], all: () => knoten[n] });
	const ctx = vm.createContext({ $, $input: { first: () => eingabe[0], all: () => eingabe }, JSON, String, Number, Object, Array, RegExp, Date });
	return json(vm.runInContext('(function(){\n' + LIVE.code[name] + '\n})()', ctx)).map(i => i.json);
};

test('Gleichheit mit dem Live-Workflow: alle Code-Knoten (3000 Zufallseingaben)', () => {
	let s = 24112026 >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const w = L => L[Math.floor(r() * L.length)];
	const wert = () => w(['Anna', '', '  ', 'Mitarbeiter\nschulung', 'a  b\t c', 'x'.repeat(60), 'y'.repeat(61), null, 7, '18.11.']);
	const zaehler = { ok: 0, gesendet: 0 };
	for (let n = 0; n < 3000; n++) {
		// Eingang
		const body = w([null, 'kein json', JSON.stringify({ token: 'a'.repeat(32), aktion: 'vorlage' }), { token: w(['a'.repeat(32), 'A'.repeat(32), 'abc', 5]), aktion: w(['vorlage', 'liste', undefined]),
			daten: w([null, [], { konversation_id: w(['wa:491511234', 'wa:ab', 'ig:491511234', 'wa:49 15', undefined]), vorlage: w(['rueckfrage_offen', 'nachfassen_interesse', 'termin_angebot', 'gibtsnicht', undefined]),
				werte: w([undefined, 'x', Array.from({ length: Math.floor(r() * 4) }, wert), [wert(), wert()], [wert(), wert(), wert()]]) }]) }]);
		const e = altLaufen('Eingang', [], { 'Vorlage-API': [{ json: { body } }] })[0];
		assert.deepEqual(json(V.eingang(body)), e, 'Eingang, Fall ' + n);
		// Vorlage prüfen
		// Meist gültiger Zugang und gültige Vorlage, damit auch Senden und Melden oft drankommen
		const gut = r() < 0.6;
		const ich = gut && r() < 0.9 ? { mitglied_id: 'm_a', name: 'A', rolle: w(['admin', 'dozent', 'vertrieb']), status: 'aktiv', typ: 'mensch' }
			: w([null, { mitglied_id: 'm_a', name: 'A', rolle: w(['admin', 'dozent', 'vertrieb', 'team']), status: w(['aktiv', 'gesperrt']), typ: w(['mensch', 'mensch', 'agent']) }]);
		if (gut) {
			const vl = w(['rueckfrage_offen', 'nachfassen_interesse', 'termin_angebot']);
			e.aktion = 'vorlage';
			e.daten = { konversation_id: w(['wa:491511234', 'wa:491511234', 'wa:ab']), vorlage: vl, werte: Array.from({ length: vl === 'nachfassen_interesse' ? 3 : 2 }, () => r() < 0.9 ? w(['Anna', 'Mitarbeiter\nschulung', 'a  b\t c', 'x'.repeat(60), '18.11.']) : wert()) };
		}
		const a = altLaufen('Vorlage prüfen', ich ? [{ json: ich }] : [{ json: {} }], { 'Eingang': [{ json: e }] })[0];
		assert.deepEqual(json(V.pruefen(ich, e)), a, 'Vorlage prüfen, Fall ' + n);
		if (!a.ok) continue;
		zaehler.ok++;
		// Nachricht bauen
		const k = w([null, { konversation_id: a.konversation_id, kanal: w(['whatsapp', 'whatsapp', 'instagram']), kontakt_extern: w(['491511234', '491511234', '4915', '+491511234', null]) }]);
		const nb = altLaufen('Nachricht bauen', k ? [{ json: k }] : [{ json: {} }], { 'Vorlage prüfen': [{ json: a }] })[0];
		assert.deepEqual(json(V.nachrichtBauen(a, k)), nb, 'Nachricht bauen, Fall ' + n);
		if (!nb.ok) continue;
		// Versand auswerten, Gesendet melden
		const http = w([{ statusCode: 200, body: { messages: [{ id: 'wamid.1' }] } }, { statusCode: 200, body: {} }, { statusCode: 400, body: { error: { code: 132001, message: 'Template does not exist' } } },
			{ statusCode: 400, body: { error: { code: 131026, message: 'Message undeliverable' } } }, { statusCode: 500 }, {}]);
		const va = altLaufen('Versand auswerten', [{ json: http }]);
		assert.deepEqual(json(V.versandAuswerten(http)), va[0], 'Versand auswerten, Fall ' + n);
		if (!va[0].ok) continue;
		zaehler.gesendet++;
		const alt = altLaufen('Gesendet melden', [], { 'Vorlage prüfen': [{ json: a }], 'Versand auswerten': va.map(j => ({ json: j })) });
		const neu = json(V.gesendetAntwort(a, va[0].nachricht_id, true));
		delete alt[0].antwort.nachricht.zeit; delete neu.antwort.nachricht.zeit;
		assert.deepEqual(neu, alt[0], 'Gesendet melden, Fall ' + n);
	}
	assert.ok(zaehler.ok > 150 && zaehler.gesendet > 20, 'genug Fälle: ' + JSON.stringify(zaehler));
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_WhatsAppVorlage.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date });
	vm.runInContext(lib + '\nthis.V = C_WhatsAppVorlage;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-vorlage');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_WhatsAppVorlage eingebettet');
		assert.match(gen, new RegExp("path: '" + v.webhook + "'"));
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|EAA[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
	}
});

// ===== Workflow im Simulator =====
const TOK = { timo: 'b'.repeat(32), clara: 'c'.repeat(32), agent: 'd'.repeat(32) };
const MITGLIED = {
	[TOK.timo]: { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.clara]: { mitglied_id: 'm_clara', name: 'Clara', rolle: 'team', status: 'aktiv', typ: 'mensch' },
	[TOK.agent]: { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'admin', status: 'aktiv', typ: 'agent' }
};
// Gespielte Cloud API: nimmt an, außer bei der Vorlage termin_angebot (bei Meta nicht freigegeben)
const versendet = [];
const cloudApi = r => { const b = JSON.parse(r.body); versendet.push(b); return b.template.name === 'termin_angebot' ? [{ statusCode: 400, error: { code: 132001, message: 'Template name does not exist in the translation' } }] : [{ messages: [{ id: 'wamid.v' + versendet.length }] }]; };
const VORLAGE = { konversation_id: 'wa:491519999', vorlage: 'rueckfrage_offen', werte: ['Bernd', 'Mitarbeiterschulung'] };

test('Workflow PostgreSQL (PGlite): senden, ablegen, Bot pausiert; Rechte und Fehler', async t => {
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
			('wa:491519999', 'whatsapp', '491519999', 'Bernd (Test)', 'ki', now() - interval '3 days', now() - interval '3 days');
	`);
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (wer, daten, aktion = 'vorlage') => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', aktion, daten }, antworten: { 'WhatsApp senden': cloudApi }, datenbank: async (sql, params) => (await pg.query(sql, params)).rows });

	const vorher = versendet.length;
	let r = await lauf('timo', VORLAGE);
	assert.equal(r.code, 200); assert.match(r.antwort.hinweis, /^Vorlage gesendet\. Sobald/);
	assert.equal(r.antwort.nachricht.text, 'Hallo Bernd, zu deiner Anfrage bei der Momentum KI Akademie zum Thema Mitarbeiterschulung haben wir noch eine Rückfrage. Antworte kurz auf diese Nachricht, dann machen wir direkt weiter.');
	assert.equal(r.anfragen.find(a => a.knoten === 'WhatsApp senden').url, 'https://graph.facebook.com/v26.0/' + PNID + '/messages');
	assert.equal(versendet.length, vorher + 1);
	assert.deepEqual(versendet.at(-1), { messaging_product: 'whatsapp', to: '491519999', type: 'template', template: { name: 'rueckfrage_offen', language: { code: 'de' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Bernd' }, { type: 'text', text: 'Mitarbeiterschulung' }] }] } });
	assert.deepEqual((await pg.query("select modus, zugewiesen from kom_konversationen where konversation_id = 'wa:491519999'")).rows[0], { modus: 'mensch', zugewiesen: 'm_timo' });
	assert.deepEqual((await pg.query("select nachricht_id, absender, richtung, status from kom_nachrichten where konversation_id = 'wa:491519999'")).rows,
		[{ nachricht_id: 'wamid.v' + versendet.length, absender: 'mitglied:m_timo', richtung: 'aus', status: 'gesendet' }]);

	// Meta lehnt ab (Vorlage nicht freigegeben) → 502, nichts abgelegt
	r = await lauf('timo', { ...VORLAGE, vorlage: 'termin_angebot' });
	assert.deepEqual([r.code, r.antwort.fehler], [502, 'Nicht gesendet: Diese Vorlage ist bei Meta (noch) nicht freigegeben.']);
	assert.equal((await pg.query("select count(*)::int as n from kom_nachrichten")).rows[0].n, 1);
	// Rechte, Eingaben, unbekanntes Gespräch: nichts geht raus
	const n0 = versendet.length;
	assert.equal((await lauf('kaputt', VORLAGE)).code, 401);
	assert.equal((await lauf('agent', VORLAGE)).code, 401);
	assert.equal((await lauf('clara', VORLAGE)).code, 403);
	assert.equal((await lauf('timo', VORLAGE, 'liste')).code, 400);
	assert.equal((await lauf('timo', { ...VORLAGE, werte: ['Bernd'] })).code, 400);
	r = await lauf('timo', { ...VORLAGE, konversation_id: 'wa:000000' });
	assert.deepEqual([r.code, r.antwort.fehler], [404, 'Gespräch nicht gefunden.']);
	assert.equal(versendet.length, n0);
});

test('Workflow Supabase: Abfragen wie vorher, gesperrte Datenbank verständlich, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'wa-vorlage-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const SB = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
	const mitglied = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
	const konv = { konversation_id: 'wa:491519999', kanal: 'whatsapp', kontakt_extern: '491519999' };
	const lauf = (extra = {}) => ausfuehren(wf, { body: { token: TOK.timo, aktion: 'vorlage', daten: VORLAGE }, antworten: { 'Mitglied prüfen': mitglied, 'Gespräch laden': () => [konv], 'WhatsApp senden': cloudApi, 'Ausgang speichern': () => [{ neu: true, mensch: true }], ...extra } });
	let r = await lauf();
	assert.equal(r.code, 200);
	const teile = u => new Set(decodeURIComponent(u.split('?')[1]).split('&'));
	assert.deepEqual(teile(r.anfragen[0].url), teile(SB + 'team_mitglieder?select=mitglied_id,name,rolle,status,typ&token=eq.' + TOK.timo));
	assert.deepEqual(teile(r.anfragen[1].url), teile(SB + 'kom_konversationen?select=konversation_id,kanal,kontakt_extern&konversation_id=eq.wa:491519999'));
	const ausgang = r.anfragen.find(a => a.knoten === 'Ausgang speichern');
	assert.equal(ausgang.url, SB + 'rpc/kom_ausgang');
	assert.deepEqual(JSON.parse(ausgang.body).p, { konversation_id: 'wa:491519999', nachricht_id: 'wamid.v' + versendet.length, absender: 'mitglied:m_timo', typ: 'text', text: r.antwort.nachricht.text, status: 'gesendet' });
	// Ablegen scheitert: trotzdem „gesendet“ (sonst würde doppelt gesendet), mit Hinweis
	r = await lauf({ 'Ausgang speichern': () => [{ statusCode: 500, message: 'kaputt' }] });
	assert.equal(r.code, 200); assert.match(r.antwort.hinweis, /nicht im Verlauf gespeichert/);
	// Gesperrte Datenbank
	r = await lauf({ 'Mitglied prüfen': () => [{ statusCode: 402, message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.' }] });
	assert.equal(r.code, 503); assert.equal(r.antwort.grund, 'datenbank_gesperrt');
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	await assert.rejects(ausfuehren(echt, { body: { token: TOK.timo, aktion: 'vorlage', daten: VORLAGE }, antworten: { 'Mitglied prüfen': () => [MITGLIED[TOK.timo]] } }), /VORLÄUFIG gesperrt/);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'wa-vorlage-weiche' });
});

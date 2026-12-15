// Tests für team/n8n/C_Vertrieb.js (Vertriebs-Pipeline, Portal ↔ Twenty CRM) und den Workflow in beiden Varianten
// (team/n8n/bauen-vertrieb.mjs). Start: npm run test:team:vertrieb
//   1. Gleichheit mit dem Live-Workflow vom 31.10.2026 (team/n8n/vertrieb.supabase.vorlage.json): dessen Code-Knoten laufen in vm
//      mit denselben zufälligen Eingaben wie C_Vertrieb (Anfrage prüfen, Aufträge, Folgeaufträge, Antwort bauen).
//   2. Workflow im Simulator: Supabase (Anfrage an PostgREST wie vorher) und PostgreSQL (PGlite mit Gesamtschema); Twenty wird gespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_Vertrieb } from '../n8n/C_Vertrieb.js';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-vertrieb.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const VORLAGE = JSON.parse(readFileSync(new URL('../n8n/vertrieb.supabase.vorlage.json', import.meta.url), 'utf8'));
const ALT = Object.fromEntries(VORLAGE.nodes.filter(n => n.parameters.jsCode).map(n => [n.name, n.parameters.jsCode]));
const JETZT = new Date('2026-12-04T10:30:00.000Z');

// Live-Code-Knoten in vm ausführen: knoten = { Name: [items] }, festes „jetzt“ für new Date() ohne Argumente
function altLaufen(name, knoten, { modus = 'webhook' } = {}) {
	const T = JETZT.getTime();
	class FestDatum extends Date {
		constructor(...a) { if (a.length) super(...a); else super(T); }
		static now() { return T; }
	}
	const $ = n => {
		if (!knoten[n]) throw new Error('Knoten „' + n + '“ nicht gelaufen');
		return { first: () => knoten[n][0], all: () => knoten[n], isExecuted: true };
	};
	const ctx = vm.createContext({ $, $execution: { mode: modus }, Date: FestDatum, encodeURIComponent, JSON, Object, Array, String, Number, Math, isNaN, isFinite, Set, RegExp, Error });
	return JSON.parse(JSON.stringify(vm.runInContext('(function(){\n' + ALT[name] + '\n})()', ctx)));
}
const json = x => JSON.parse(JSON.stringify(x));

// ===== Zufallseingaben (fester Startwert, damit Fehler nachvollziehbar sind) =====
function zufall(saat) {
	let s = saat >>> 0;
	const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
	const w = L => L[Math.floor(r() * L.length)];
	return { r, w };
}
const UUID = ['0b6d1a2e-3c4f-4a5b-8c6d-7e8f9a0b1c2d', '9F1E2D3C-4B5A-4978-8695-A4B3C2D1E0F9', 'f0e1d2c3-b4a5-4697-8879-6a5b4c3d2e1f'];
const ICH = [null, { mitglied_id: 'm_kurt', name: 'Kurt', rolle: 'admin', status: 'aktiv' }, { mitglied_id: 'm_murat', name: 'Murat', rolle: 'vertrieb', status: 'aktiv' },
	{ mitglied_id: 'm_doz', name: 'Dora', rolle: 'dozent', status: 'aktiv' }, { mitglied_id: 'm_team', name: 'Tim', rolle: 'team', status: 'aktiv' }, { mitglied_id: 'm_x', name: 'X', rolle: 'admin', status: 'gesperrt' }];
function eingabeZufall(Z) {
	const { r, w } = Z;
	const vlt = (L, p = 0.6) => r() < p ? w(L) : undefined;
	const d = {
		id: vlt(UUID.concat(UUID, ['abc', '', 'c-1001']), 0.8), stage: vlt(C_Vertrieb.STUFEN.concat(['QUATSCH', ''])),
		betrag: vlt(['1.234,5', '', 'x', 12, '0', ' 99,99 ', null]), ownerId: vlt(UUID.concat(['', 'tw_timo', null])),
		closeDate: vlt(['2026-12-01', '2026-12-01T10:00:00Z', 'quatsch', '', null]), naechsterFollowup: vlt(['2027-01-15', '', 'morgen']),
		name: vlt(['Müller GmbH', '', 'x', '  Bäckerei\u0001 Sonne  ', 'A'.repeat(200)]),
		kontakt: vlt([{}, { id: w(UUID) }, { id: 'p-1', vorname: 'Hans', nachname: 'Müller', email: w(['hans@example.invalid', 'kaputt@', '', 'A@B.DE']), telefon: w(['0170 123456', '0041 79 1234567', '+1 555 1234', '', '00 43 660 12345', '12']) },
			{ vorname: '', nachname: '' }, { nachname: 'Nur Nach' }]),
		text: vlt(['', 'x', 'Erstgespräch gut gelaufen.', 'Erstgespräch gut gelaufen.', 'Z'.repeat(50010)]), art: vlt(['anruf', 'notiz', 'termin', 'mail', 'transkript', 'quatsch']),
		titel: vlt(['', 'Eigener Titel']), personId: vlt(UUID.concat(['p-1']), 0.7), q: vlt(['a', 'Mü(ller)', 'x%y:z', '', '  hans  ', '"[]\\'])
	};
	for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
	// meist erlaubte Mitglieder, damit viele Fälle bis zu Twenty kommen
	return { ich: w(ICH.concat([ICH[1], ICH[1], ICH[2], ICH[2], ICH[3]])), token: w(['a'.repeat(32), 'a'.repeat(32), 'a'.repeat(32), 'ungueltig']), aktion: w(['liste', 'details', 'stufe', 'speichern', 'notiz', 'kontakt_suchen', 'loeschen', '']), daten: d };
}
// Twenty-Antwort zu einem Auftrag (Erfolg, Fehler oder leer; bei „opp“ ggf. mehrere Seiten)
function twentyZufall(Z, o) {
	const { r, w } = Z;
	const x = r();
	if (x < 0.08) return [w([{ error: { message: 'Bad Request' } }, { error: 'kaputt' }, { statusCode: 400, messages: ['Feld unbekannt'] }, { statusCode: 500, message: 'Serverfehler' }])];
	if (x < 0.11) return [];
	const person = i => ({ id: 'p' + i, name: { firstName: w(['Hans', '', 'Eva']), lastName: w(['Müller', 'Ö']) }, emails: r() < 0.5 ? { primaryEmail: 'p' + i + '@example.invalid' } : undefined, phones: r() < 0.5 ? { primaryPhoneCallingCode: '+49', primaryPhoneNumber: '170' + i } : {}, companyId: r() < 0.3 ? 'f' + i : null });
	const opp = i => ({ id: 'o' + w([i, i, 1]), name: w(['Chance ' + i, '']), stage: w(C_Vertrieb.STUFEN.concat([null])), amount: w([null, { amountMicros: 1234560000, currencyCode: 'EUR' }, { amountMicros: null }]),
		kiflowId: w([null, 'k1']), pointOfContact: r() < 0.6 ? person(i) : null, company: r() < 0.3 ? { id: 'f' + i, name: 'Firma' } : null, noteTargets: r() < 0.5 ? [{}, {}] : undefined,
		createdAt: '2026-11-0' + (1 + (i % 9)) + 'T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z', qualiScore: w([null, 0, 7]), konversationsverlauf: w([null, 'Hallo', { markdown: 'MD-Verlauf' }]) });
	switch (o.key) {
		case 'opp': return Array.from({ length: 1 + Math.floor(r() * 3) }, (_, s) => ({ data: { opportunities: Array.from({ length: Math.floor(r() * 4) }, (_, i) => opp(s * 10 + i)) }, pageInfo: { hasNextPage: false } }));
		case 'mit': return [{ data: { workspaceMembers: [{ id: 'w1', name: { firstName: 'Timo', lastName: '' } }, { id: 'w2', userEmail: 'x@example.invalid' }, { id: 'w3' }] } }];
		case 'opp1': return [{ data: { opportunity: r() < 0.8 ? opp(1) : {} } }];
		case 'notizen': return [{ data: { noteTargets: [{ note: { id: 'n1', title: 'A', bodyV2: { markdown: 'Text 1' }, createdAt: '2026-12-01T08:00:00Z' } }, { note: { id: 'n2', bodyV2: 'roh', createdAt: '2026-12-02T08:00:00Z' } }, { note: { id: 'n3', deletedAt: 'x' } }, { note: null }] } }];
		case 'suche': return [{ data: { people: [person(1), person(2)] } }];
		default: return [w([{ data: { ['create' + o.key]: { id: 'neu-' + o.key } } }, { data: {} }, { data: { x: { id: 'neu-' + o.key } } }])];
	}
}
// Items eines HTTP-Knotens je Item wie in n8n (pairedItem = Auftrag)
const httpItems = (ops, Z) => ops.flatMap((o, i) => { const L = twentyZufall(Z, o); return (L.length ? L : [{}]).map(j => ({ json: j, pairedItem: { item: i } })); });

test('Gleichheit mit dem Live-Workflow: Anfrage prüfen, Aufträge, Folgeaufträge, Antwort bauen (3000 Zufallseingaben)', () => {
	const Z = zufall(20261204);
	let weiter = 0, zweite = 0;
	for (let n = 0; n < 3000; n++) {
		const e = eingabeZufall(Z);
		const knoten = { 'Eingang': [{ json: { token: e.token, aktion: e.aktion, daten: e.daten } }], 'Mitglied prüfen': [{ json: e.ich || {} }] };
		const alt = altLaufen('Anfrage prüfen', knoten)[0].json;
		const neu = json(C_Vertrieb.anfrage(e.ich, e.token, e.aktion, e.daten, JETZT));
		assert.deepEqual(neu, alt, 'Anfrage prüfen, Fall ' + n + ': ' + JSON.stringify(e).slice(0, 300));
		if (!alt.weiter) continue;
		weiter++;
		knoten['Anfrage prüfen'] = [{ json: alt }];
		const auftraegeAlt = altLaufen('Aufträge', knoten);
		assert.deepEqual(C_Vertrieb.auftraege(alt).map(j => ({ json: json(j) })), auftraegeAlt, 'Aufträge, Fall ' + n);
		knoten['Aufträge'] = auftraegeAlt;
		const ops1 = auftraegeAlt.map(i => i.json);
		knoten['Twenty'] = httpItems(ops1, Z);
		const folgeAlt = altLaufen('Folgeaufträge', knoten);
		assert.deepEqual(C_Vertrieb.folgeauftraege(ops1, knoten['Twenty']).map(j => ({ json: json(j) })), folgeAlt, 'Folgeaufträge, Fall ' + n);
		let ops2 = [], items2 = [];
		if (!folgeAlt[0].json.leer) {
			zweite++;
			knoten['Folgeaufträge'] = folgeAlt;
			ops2 = folgeAlt.map(i => i.json);
			items2 = knoten['Twenty 2'] = httpItems(ops2, Z);
		}
		const antwortAlt = altLaufen('Antwort bauen', knoten)[0].json;
		assert.deepEqual(json(C_Vertrieb.antwort(alt, ops1, knoten['Twenty'], ops2, items2, JETZT)), antwortAlt, 'Antwort bauen, Fall ' + n + ' (' + e.aktion + ')');
	}
	assert.ok(weiter > 700 && zweite > 40, 'genug Fälle mit Twenty-Aufrufen (' + weiter + ') und zweiter Runde (' + zweite + ')');
});

test('Testlauf aus dem Editor: nur bei manueller Ausführung und daten._test', () => {
	const knoten = { 'Eingang': [{ json: { token: 'ungueltig', aktion: 'liste', daten: { _test: true } } }], 'Mitglied prüfen': [{ json: {} }] };
	assert.equal(altLaufen('Anfrage prüfen', knoten, { modus: 'manual' })[0].json.code, 401);
	assert.deepEqual(json(C_Vertrieb.anfrage(C_Vertrieb.TESTLAUF, 'ungueltig', 'liste', { _test: true }, JETZT)), altLaufen('Anfrage prüfen', knoten, { modus: 'test' })[0].json);
});

test('Einzelfälle: Rechte, Stufe mit Abschlussgrund, neuer Kontakt vor der Chance, Notiz mit zwei Verknüpfungen', () => {
	const kurt = ICH[1];
	assert.equal(C_Vertrieb.anfrage(ICH[4], 'a'.repeat(32), 'liste', {}).code, 403);
	assert.equal(C_Vertrieb.anfrage(null, 'a'.repeat(32), 'liste', {}).code, 401);
	assert.deepEqual(C_Vertrieb.anfrage(kurt, 'a'.repeat(32), 'stufe', { id: UUID[0], stage: 'CUSTOMER' }).ops[0].body, { stage: 'CUSTOMER', abschlussGrund: 'WON' });
	const s = C_Vertrieb.anfrage(kurt, 'a'.repeat(32), 'speichern', { betrag: '1.500,50', kontakt: { vorname: 'Eva', nachname: 'Neu', telefon: '0170 1234567' } });
	assert.equal(s.ops[0].key, 'person');
	assert.deepEqual(s.ops[0].body.phones, { primaryPhoneNumber: '1701234567', primaryPhoneCallingCode: '+49', primaryPhoneCountryCode: 'DE' });
	assert.deepEqual(s.ops[0].folge[0].body, { name: 'Eva Neu', amount: { amountMicros: 1500500000, currencyCode: 'EUR' }, pointOfContactId: '$ID' });
	const f = C_Vertrieb.folgeauftraege(C_Vertrieb.auftraege(s), [{ json: { data: { createPerson: { id: 'p-neu' } } } }]);
	assert.equal(f[0].body.pointOfContactId, 'p-neu');
	const no = C_Vertrieb.anfrage(kurt, 'a'.repeat(32), 'notiz', { id: UUID[0], personId: UUID[1], text: 'Gut gelaufen', art: 'anruf' }, JETZT);
	assert.equal(no.ops[0].body.title, 'Anruf vom 4.12.2026 (Kurt)');
	assert.deepEqual(no.ops[0].folge.map(x => x.key), ['ziel', 'ziel2']);
	assert.equal(C_Vertrieb.anfrage(kurt, 'a'.repeat(32), 'speichern', { kontakt: { vorname: 'A', email: 'kaputt@' } }).antwort.fehler, 'Bitte eine gültige E-Mail-Adresse für den Kontakt eingeben.');
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell', () => {
	const lib = readFileSync(new URL('../n8n/C_Vertrieb.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, isNaN, isFinite, Set, Error, encodeURIComponent });
	vm.runInContext(lib + '\nthis.V = C_Vertrieb;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(kiste.V.anfrage(ICH[1], 'a'.repeat(32), 'liste', {}).weiter, 1);
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-vertrieb');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_Vertrieb eingebettet');
		assert.match(gen, new RegExp("path: '" + v.webhook + "'")); assert.match(gen, /newCredential\('Twentyapi'\)/);
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|Bearer [A-Za-z0-9]/, 'kein Schlüssel in der Datei');
	}
	assert.ok(!/require\(|crypto/.test(lib));
});

// ===== Workflow im Simulator =====
const TOK = { kurt: 'b'.repeat(32), tim: 'c'.repeat(32) };
const MITGLIED = { [TOK.kurt]: { mitglied_id: 'm_kurt', name: 'Kurt', rolle: 'admin', status: 'aktiv', typ: 'mensch' }, [TOK.tim]: { mitglied_id: 'm_tim', name: 'Tim', rolle: 'team', status: 'aktiv', typ: 'mensch' } };
// Gespieltes Twenty: zwei Seiten Chancen, Mitglieder, angelegte Datensätze
function twenty(r) {
	if (/^https:\/\/twenty\.hm-storage\.de\/rest\/opportunities\?limit=200/.test(r.url)) return [
		{ data: { opportunities: [{ id: 'o1', name: 'Müller GmbH', stage: 'SCREENING', amount: { amountMicros: 4500000000, currencyCode: 'EUR' } }] }, pageInfo: { hasNextPage: true, endCursor: 'c1' } },
		{ data: { opportunities: [{ id: 'o2', name: 'Café Ecke', stage: 'CUSTOMER' }] }, pageInfo: { hasNextPage: false } }];
	if (/workspaceMembers/.test(r.url)) return [{ data: { workspaceMembers: [{ id: 'w1', name: { firstName: 'Timo', lastName: 'T' } }] } }];
	if (r.methode === 'POST' && /\/notes$/.test(r.url)) return [{ data: { createNote: { id: 'n-neu' } } }];
	if (r.methode === 'POST' && /\/noteTargets$/.test(r.url)) return [{ data: { createNoteTarget: { id: 'nt-' + JSON.parse(r.body).noteId } } }];
	if (r.methode === 'PATCH') return [{ data: { updateOpportunity: { id: 'o1' } } }];
	throw new Error('Twenty-Anfrage nicht gespielt: ' + r.methode + ' ' + r.url);
}
const antworten = extra => ({ 'Twenty': twenty, 'Twenty 2': twenty, ...extra });
async function pruefeAblauf(lauf) {
	// Liste: beide Seiten, Mitglieder
	let r = await lauf('kurt', 'liste', {});
	assert.equal(r.code, 200);
	assert.deepEqual(r.antwort.chancen.map(c => [c.id, c.stage, c.betrag]), [['o1', 'SCREENING', 4500], ['o2', 'CUSTOMER', null]]);
	assert.deepEqual([r.antwort.gesamt, r.antwort.mitglieder[0].name], [2, 'Timo T']);
	// Notiz: erste Runde (Notiz + letzter Kontakt), zweite Runde (zwei Verknüpfungen mit der neuen Notiz-ID)
	r = await lauf('kurt', 'notiz', { id: UUID[0], personId: UUID[1], text: 'Gut gelaufen', art: 'anruf' });
	assert.deepEqual([r.code, r.antwort], [200, { ok: true, id: UUID[0] }]);
	const tw = r.anfragen.filter(a => /twenty/.test(a.url));
	assert.deepEqual(tw.map(a => a.methode + ' ' + a.url.replace('https://twenty.hm-storage.de/rest/', '')), ['POST notes', 'PATCH opportunities/' + UUID[0], 'POST noteTargets', 'POST noteTargets']);
	assert.deepEqual(JSON.parse(tw[3].body), { noteId: 'n-neu', targetPersonId: UUID[1] });
	// Rechte und Zugang
	assert.equal((await lauf('tim', 'liste', {})).code, 403);
	assert.equal((await lauf('kaputt', 'liste', {})).code, 401);
	// Fehler von Twenty
	r = await lauf('kurt', 'stufe', { id: UUID[0], stage: 'LOST' }, { 'Twenty': () => [{ error: { message: 'Unauthorized' } }] });
	assert.deepEqual([r.code, r.antwort.fehler], [502, 'Twenty meldet: Unauthorized']);
}

test('Workflow Supabase: Mitglied prüfen wie vorher, Twenty-Abläufe, gesperrte Datenbank verständlich', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'vertrieb-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const mitglied = r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; };
	const lauf = (wer, aktion, daten, extra = {}) => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', aktion, daten }, antworten: antworten({ 'Mitglied prüfen': mitglied, ...extra }) });
	const r = await lauf('kurt', 'liste', {});
	assert.equal(r.anfragen[0].url, 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_mitglieder?select=mitglied_id,name,rolle,status,typ&token=eq.' + TOK.kurt);
	await pruefeAblauf(lauf);
	const g = await lauf('kurt', 'liste', {}, { 'Mitglied prüfen': () => [{ statusCode: 402, message: 'Service for this project is restricted due to the following violations: exceed_cached_egress_quota.' }] });
	assert.equal(g.code, 503); assert.equal(g.antwort.grund, 'datenbank_gesperrt');
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	const e = await ausfuehren(echt, { body: { token: TOK.kurt, aktion: 'liste', daten: {} }, antworten: antworten({ 'Mitglied prüfen': () => [MITGLIED[TOK.kurt]] }) });
	assert.equal(e.code, 500); assert.match(e.antwort.fehler, /^VORLÄUFIG gesperrt/);
});

test('Workflow PostgreSQL: Mitglied aus der Datenbank (PGlite), Twenty-Abläufe', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	for (const [tok, m] of Object.entries(MITGLIED)) {
		await pg.query("insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ($1, $2, $3, $4, $5, $6) on conflict (mitglied_id) do update set token = excluded.token, rolle = excluded.rolle", [m.mitglied_id, m.name, m.rolle, m.status, m.typ, tok]);
	}
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const lauf = (wer, aktion, daten, extra = {}) => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', aktion, daten }, antworten: antworten(extra), datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	const r = await lauf('kurt', 'liste', {});
	assert.match(r.anfragen[0].sql, /FROM "team_mitglieder" WHERE "token" = \$1/);
	await pruefeAblauf(lauf);
});

test('Portal: Adresse je Datenbank-Variante', () => {
	const html = readFileSync(new URL('../../docs/team/index.html', import.meta.url), 'utf8');
	assert.match(html, /const VERTRIEB_API = WH\.vertrieb\.url;/);
	const mit = db => vm.runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8').replace(/^\tconst DATENBANK = '[a-z]+';.*$/m, "\tconst DATENBANK = '" + db + "';") + '\n;teamPortalKonfig()');
	assert.equal(mit('supabase').n8n.webhooks.vertrieb.url, 'https://n8n.hm-storage.de/webhook/team-vertrieb');
	assert.equal(mit('postgre').n8n.webhooks.vertrieb.url, 'https://n8n.hm-storage.de/webhook/team-vertrieb-pg');
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'vertrieb-weiche' });
});

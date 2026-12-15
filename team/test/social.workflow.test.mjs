// Tests für den Medienspeicher (C_MedienSpeicher, C_MedienSpeicher_Supabase) und den Workflow „TEAM: Social-Upload“ in beiden
// Varianten (team/n8n/bauen-social.mjs). Start: npm run test:team:social
// Der Workflow läuft im Simulator (n8n-simulator.mjs):
//   - Supabase: geprüft werden die HTTP-Anfragen an Supabase und die Antworten ans Portal. Die erwarteten Adressen sind genau die,
//     die der Workflow vor der Umstellung auf C_DataBase/C_MedienSpeicher von Hand gebaut hat (Vergleich alt/neu am 26.11.2026).
//     Simuliert wird ein Testbau ohne die Sperre „VORLÄUFIG“ (C_DataBase_Supabase.UNGETESTET); die echte Datei ist gesperrt.
//   - PostgreSQL + S3: die Aufträge laufen gegen ein echtes PostgreSQL (PGlite, ganzes Team-Schema), Adressen werden mit der
//     echten Signierfunktion (C_MedienSpeicher_S3) signiert.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { LIB, sdkBauen, libFuer, VARIANTEN } from '../n8n/bauen-social.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const N8N = new URL('../n8n/', import.meta.url);
const GEN = fileURLToPath(new URL(VARIANTEN.supabase.gen, N8N));
const GEN_PG = fileURLToPath(new URL(VARIANTEN.postgre.gen, N8N));
// Testbau der Supabase-Variante ohne Sperre (nur im Temp-Ordner)
const TMP = mkdtempSync(join(tmpdir(), 'social-test-'));
const GEN_TEST = join(TMP, 'social.supabase.test.gen.js');
writeFileSync(GEN_TEST, sdkBauen('supabase', { ungetestetErlauben: true }));
const SUPA = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
const STORAGE = 'https://llhwmzhvhluamxwemaqx.supabase.co/storage/v1/';

// Alle Klassen wie im Code-Knoten; ausdruck wird danach ausgewertet
const LIB_TEST = libFuer('supabase', { ungetestetErlauben: true });
const lib = ausdruck => vm.runInNewContext(LIB_TEST + '\n' + ausdruck, { encodeURIComponent });   // wie im n8n-Code-Knoten: ohne URL

// ===== Medienspeicher =====

test('C_MedienSpeicher ist nur die Schnittstelle; Bereiche und Pfade werden geprüft', () => {
	assert.throws(() => lib('new C_MedienSpeicher("x", {})'), /nur die Schnittstelle/);
	assert.throws(() => lib('class C_MedienSpeicher_Halb extends C_MedienSpeicher { constructor() { super("halb", {}); } }; new C_MedienSpeicher_Halb().loeschen("a", "b")'), /C_MedienSpeicher_Halb implementiert loeschen\(\) nicht/);
	assert.throws(() => lib('new C_MedienSpeicher_Supabase("https://s", { "../x": { oeffentlich: true } })'), /ungültiger Bereichsname/);
	assert.throws(() => lib('medienSpeicher.loeschen("gibts-nicht", "a.mp4")'), /unbekannter Bereich/);
	assert.throws(() => lib('medienSpeicher.loeschen("constructor", "a.mp4")'), /unbekannter Bereich/, 'keine geerbten Objekt-Eigenschaften als Bereich');
	for (const p of ['', '/a.mp4', 'a//b.mp4', '../a.mp4', '2026/../../x', 'a/./b', null]) {
		assert.throws(() => lib('medienSpeicher.loeschen("medien-roh", ' + JSON.stringify(p) + ')'), /ungültiger Pfad/, 'Pfad ' + p);
		assert.throws(() => lib('medienSpeicher.uploadAdresseHolen("medien-roh", ' + JSON.stringify(p) + ')'), /ungültiger Pfad/, 'Pfad ' + p);
	}
});

test('C_MedienSpeicher_Supabase: Aufträge und Adressen wie bisher im Workflow', () => {
	const r = JSON.parse(JSON.stringify(lib(`[
		medienSpeicher.kennung,
		medienSpeicher.bereiche,
		medienSpeicher.uploadAdresseHolen('medien-roh', '2026/10/up_a_Dreh ä.mov'),
		medienSpeicher.loeschen('medien-roh', '2026/10/up_a_x.mov'),
		medienSpeicher.uploadAdresse({ url: '/object/upload/sign/medien-roh/a.mov?token=t' }),
		medienSpeicher.uploadAdresse({ url: 'https://anders.example/x' }),
		medienSpeicher.uploadAdresse({ message: 'Fehler' }),
		medienSpeicher.oeffentlicheAdresse('social-ideen', 'ideen/2026/10/bild_a_b c.png'),
		medienSpeicher.oeffentlicheAdresse('social-ideen', '')
	]`)));
	assert.deepEqual(r, [
		'supabase',
		{ 'medien-roh': { oeffentlich: false }, 'social-ideen': { oeffentlich: true }, 'social-medien': { oeffentlich: true } },
		{ methode: 'POST', pfad: 'object/upload/sign/medien-roh/2026/10/up_a_Dreh%20%C3%A4.mov', body: {} },
		{ methode: 'DELETE', pfad: 'object/medien-roh/2026/10/up_a_x.mov', body: {} },
		STORAGE + 'object/upload/sign/medien-roh/a.mov?token=t',
		'https://anders.example/x',
		null,
		STORAGE + 'object/public/social-ideen/ideen/2026/10/bild_a_b%20c.png',
		null
	]);
	assert.throws(() => lib('medienSpeicher.oeffentlicheAdresse("medien-roh", "a.mov")'), /privat/, 'privater Bereich hat keine öffentliche Adresse');
});

// ===== Aufträge aus C_Social =====

test('C_Social.auftraege: jeder Datenbank- und Speicher-Knoten des Workflows bekommt einen Auftrag', () => {
	const ich = '{ mitglied_id: "m_timo", rolle: "admin", status: "aktiv" }';
	const r = JSON.parse(JSON.stringify(lib(`const A = (aktion, daten) => C_Social.auftraege(C_Social.anfrage(${ich}, aktion, daten, 1790000000000), dataBase, medienSpeicher);
		const Z = { upload_id: 'up_abcdef', bucket: 'medien-roh', pfad: '2026/10/a.mov', status: 'hochgeladen', erstellt_von: 'm_timo', im_team: false };
		const L = C_Social.uploadAuftraege(A('upload_loeschen', { upload_id: 'up_abcdef' }), Z, dataBase, medienSpeicher);
		const S = C_Social.uploadAuftraege(A('upload_ansehen', { upload_id: 'up_abcdef' }), Z, dataBase, medienSpeicher);
		const T = C_Social.uploadAuftraege(A('upload_teilen', { upload_id: 'up_abcdef', im_team: true }), Z, dataBase, medienSpeicher);
		({
			'Mitglied prüfen': C_Social.mitgliedLesen(dataBase, 'abc'),
			'Ideen laden': A('laden').db.ideen,
			'Uploads laden': A('laden').db.uploads,
			'Medien laden': A('laden').db.medien,
			'Idee speichern': A('idee_speichern', { warum_stark: 'x' }).db,
			'Idee in Papierkorb': A('idee_loeschen', { idee_id: 'idee_abcdef' }).db,
			'Upload anlegen': A('upload_url', { dateiname: 'a.mov', groesse: 1, einwilligung: true, thema: 'Test' }).db,
			'Upload-Adresse signieren': A('upload_url', { dateiname: 'a.mov', groesse: 1, einwilligung: true, thema: 'Test' }).speicher,
			'Bild-Adresse signieren': A('idee_bild_url', { dateiname: 'a.png', groesse: 1 }).speicher,
			'Upload-Status setzen': A('upload_status', { upload_id: 'up_abcdef', status: 'geschnitten' }).db,
			'Upload suchen': A('upload_loeschen', { upload_id: 'up_abcdef' }).db,
			'Datei löschen': L.speicher,
			'Als gelöscht markieren': L.db,
			'Lese-Adresse signieren': S.speicher,
			'Freigabe setzen': T.db
		})`)));
	// Alle HTTP-Knoten der Supabase-Variante (außer Kalender, deren Aufträge in .db.<feld> stehen) haben hier einen Auftrag
	const wf = workflowLaden(GEN);
	const http = [...wf.knoten.values()].filter(k => k.type === 'n8n-nodes-base.httpRequest').map(k => k.name)
		.filter(n => !['Kennzahlen laden', 'Beiträge mit Link laden', 'Konto laden', 'Auswertung laden'].includes(n));
	assert.deepEqual(Object.keys(r).sort(), http.sort(), 'jeder ausführende Knoten hat einen Auftrag');
	for (const [knoten, auftrag] of Object.entries(r)) assert.ok(auftrag.methode, knoten + ': Methode im Auftrag');
	// Alle Ausführungsknoten liefern die ganze Antwort als Text (rpc-Funktionen antworten mit Text, Fehler 21.11.2026)
	for (const k of [...wf.knoten.values()].filter(k => k.type === 'n8n-nodes-base.httpRequest')) {
		assert.deepEqual(k.config.parameters.options.response.response, { fullResponse: true, neverError: true, responseFormat: 'text' }, k.name);
	}
});

test('Eingebetteter Code läuft ohne URL (wie im n8n-Code-Knoten)', () => {
	assert.equal(lib('typeof URL'), 'undefined', 'Testkiste soll wie n8n kein URL haben');
	const insta = 'https://www.instagram.com/p/DfRyne7A5Gc/?evlk=c2wzYXV0ZW44Nngy';
	const r = JSON.parse(JSON.stringify(lib(`[
		C_Social.linkGueltig(${JSON.stringify(insta)}), C_Social.kanalAusLink(${JSON.stringify(insta)}), C_Social.titelAusLink(${JSON.stringify(insta)}),
		C_Social.linkGueltig('https://www.linkedin.com/feed/update/urn:li:activity:1'), C_Social.linkGueltig('https://müller-beispiel.de/seite#a'),
		C_Social.linkGueltig('http://unsicher.de/x'), C_Social.linkGueltig('https://localhost/a'), C_Social.linkGueltig('javascript:alert(1)'), C_Social.linkGueltig('https://a b.de/x'),
		C_Social.anfrage({ mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv' }, 'idee_speichern', { link: ${JSON.stringify(insta)}, titel: 'Erklärvideo', kanal: 'Instagram', warum_stark: 'Stil', status: 'neu' }, 1790000000000).idee.kanal
	]`)));
	assert.deepEqual(r, [true, 'Instagram', 'instagram.com/p/DfRyne7A5Gc', true, true, false, false, false, false, 'Instagram']);
});

// ===== Workflow im Simulator =====

const TOK = { timo: 'a'.repeat(32), lilli: 'b'.repeat(32), agent: 'c'.repeat(32), murat: 'd'.repeat(32) };
const MITGLIED = {
	[TOK.timo]:  { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' },
	[TOK.lilli]: { mitglied_id: 'm_lillien', name: 'Lillien', rolle: 'team', status: 'aktiv', typ: 'mensch' },
	[TOK.agent]: { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'agent', status: 'aktiv', typ: 'agent' },
	[TOK.murat]: { mitglied_id: 'm_murat', name: 'Murat', rolle: 'team', status: 'aktiv', typ: 'mensch' }
};
const ZEIT = 1790000000000;   // 2026-09-21
const kontext = () => {
	let n = 0;
	const M = Object.create(Math); M.random = () => ((n++ * 0.137) % 1) + 0.001;
	class D extends Date { constructor(...a) { super(...(a.length ? a : [ZEIT])); } static now() { return ZEIT; } }
	return { Math: M, Date: D };
};
const antworten = (extra = {}) => Object.assign({
	'Mitglied prüfen': r => { const t = /token=eq\.([^&]*)/.exec(r.url)[1]; return MITGLIED[t] ? [MITGLIED[t]] : []; },
	'Ideen laden': () => [{ idee_id: 'idee_1', geaendert: '2026-09-01', bild_pfad: 'ideen/2026/09/bild_abcdef_a b.png' }],
	'Uploads laden': () => [{ upload_id: 'up_1', pfad: '2026/09/up_1_x.mov', status: 'hochgeladen', erstellt: '2026-09-02', bucket: 'medien-roh' }],
	'Medien laden': () => [{ medien_id: 'med_1', bucket: 'social-medien', pfad: '2026/09/med_1_r.mp4', status: 'hochgeladen', erstellt: '2026-09-03', erstellt_von: 'm_lillien', dateiname: 'r.mp4' }],
	'Idee speichern': () => [{}], 'Idee in Papierkorb': () => [{}], 'Upload anlegen': () => [{}], 'Upload-Status setzen': () => [{}],
	'Upload-Adresse signieren': () => [{ url: '/object/upload/sign/medien-roh/x?token=t' }],
	'Bild-Adresse signieren': () => [{ url: '/object/upload/sign/social-ideen/y?token=u' }],
	'Upload suchen': () => [{ upload_id: 'up_abcdef', bucket: 'medien-roh', pfad: '2026/09/up_abcdef_D ä.mov', status: 'hochgeladen', erstellt_von: 'm_lillien', im_team: false }],
	'Datei löschen': () => [{}], 'Als gelöscht markieren': () => [{}], 'Freigabe setzen': () => [{}],
	'Lese-Adresse signieren': () => [{ signedURL: '/object/sign/medien-roh/2026/09/up_abcdef_D%20%C3%A4.mov?token=s' }],
	// Posting-Kalender (team/n8n/social-kalender.js)
	'Kennzahlen laden': () => [{ media_id: '1', permalink: 'https://www.instagram.com/reel/AbC/', typ: 'Reel', veroeffentlicht: '2026-09-01T10:00:00Z', hook: 'Hook', reichweite: 100, saves: 2, shares: 3, kommentare: 5, alter_tage: 4 }],
	'Beiträge mit Link laden': () => [{ post_id: 'p_abcdef', permalink: 'https://instagram.com/reels/AbC', thema: 'Datenschutz', hook: 'Hook', quelle: 'Säule=Datenschutz', format: 'Reel' }],
	'Konto laden': () => [{ datum: '2026-09-02', follower: 50 }],
	'Auswertung laden': () => [{ woche: '2026-08-31', zusammenfassung: 'gut', lernpunkte: ['a'], regeln: ['b'] }]
}, extra);
const WF = workflowLaden(GEN_TEST);
const lauf = (wer, aktion, daten, extra) => ausfuehren(WF, { body: { token: TOK[wer] || 'kaputt', aktion, daten }, antworten: antworten(extra), kontext: kontext() });
const ohneMitglied = r => r.anfragen.slice(1).map(a => [a.knoten, a.methode, a.url, a.body]);

test('SDK-Dateien sind aktuell (sonst: npm run team:bauen-social)', () => {
	assert.equal(readFileSync(GEN, 'utf8').replace(/\r\n/g, '\n'), sdkBauen('supabase'));
	assert.equal(readFileSync(GEN_PG, 'utf8').replace(/\r\n/g, '\n'), sdkBauen('postgre'));
});

test('Supabase-Variante (echte Datei): solange ungetestet, antwortet sie mit „VORLÄUFIG gesperrt“ statt abzubrechen', async () => {
	const r = await ausfuehren(workflowLaden(GEN), { body: { token: TOK.lilli, aktion: 'laden', daten: {} }, antworten: antworten(), kontext: kontext() });
	assert.equal(r.code, 500);
	assert.match(r.antwort.fehler, /^VORLÄUFIG gesperrt: C_DataBase_Supabase\.ergebnis/);
	assert.equal(r.anfragen.length, 1, 'nur „Mitglied prüfen“ ausgeführt, nichts geschrieben');
});

test('Workflow: Zugang über Token, unbekannte Aktion, Agent', async () => {
	const r = await lauf('kaputt', 'laden');
	assert.deepEqual(r.anfragen.map(a => a.url), [SUPA + 'team_mitglieder?select=mitglied_id,name,rolle,status,typ&token=eq.ungueltig']);
	assert.equal(r.code, 401);
	assert.equal((await lauf('lilli', 'unsinn')).code, 400);
	assert.equal((await lauf('agent', 'idee_speichern', { warum_stark: 'x' })).code, 403);
	assert.equal((await lauf('timo', 'laden')).anfragen[0].url, SUPA + 'team_mitglieder?select=mitglied_id,name,rolle,status,typ&token=eq.' + TOK.timo);
});

test('Workflow: laden', async () => {
	const r = await lauf('lilli', 'laden');
	assert.deepEqual(ohneMitglied(r), [
		['Ideen laden', 'GET', SUPA + 'team_social_ideen?select=*&order=geaendert.desc&limit=200', '{}'],
		['Uploads laden', 'GET', SUPA + 'team_social_uploads?select=*&status=neq.geloescht&order=erstellt.desc&limit=50', '{}'],
		['Medien laden', 'GET', SUPA + 'team_social_medien?select=*&status=eq.hochgeladen&order=erstellt.desc&limit=200', '{}'],
		['Kennzahlen laden', 'GET', SUPA + 'team_social_kennzahlen?select=*&order=veroeffentlicht.desc&limit=200', '{}'],
		['Beiträge mit Link laden', 'GET', SUPA + 'team_social?select=post_id,permalink,thema,hook,quelle,format&permalink=not.is.null&limit=500', '{}'],
		['Konto laden', 'GET', SUPA + 'team_social_konto_tag?select=*&order=datum.desc&limit=90', '{}'],
		['Auswertung laden', 'GET', SUPA + 'team_social_auswertung?select=*&order=woche.desc&limit=1', '{}']
	]);
	assert.equal(r.code, 200);
	// Posting-Kalender: „Kalender anhängen“ ergänzt die Antwort
	assert.equal(r.antwort.kennzahlen.length, 1);
	assert.equal(r.antwort.kennzahlen[0].post_id, 'p_abcdef', 'über den Permalink verbunden');
	assert.equal(r.antwort.kennzahlen[0].saeule, 'Datenschutz');
	assert.equal(r.antwort.kennzahlen[0].mitnehm_rate, 10);
	assert.equal(r.antwort.konto[0].follower, 50);
	assert.deepEqual(r.antwort.auswertung.regeln, ['b']);
	assert.ok(Array.isArray(r.antwort.ideen) && Array.isArray(r.antwort.uploads), 'Ideen und Uploads bleiben');
	assert.deepEqual(r.antwort.medien.map(m => [m.medien_id, m.url]), [['med_1', STORAGE + 'object/public/social-medien/2026/09/med_1_r.mp4']]);
	assert.equal(r.antwort.ideen[0].bild_url, STORAGE + 'object/public/social-ideen/ideen/2026/09/bild_abcdef_a%20b.png');
	assert.equal(r.antwort.uploads[0].pfad, undefined, 'Teammitglied sieht keinen Pfad');
});

test('Workflow: laden ohne Kalender-Tabellen liefert leere Kalenderlisten', async () => {
	const leer = () => [{}];
	const r = await lauf('lilli', 'laden', {}, { 'Kennzahlen laden': leer, 'Beiträge mit Link laden': leer, 'Konto laden': leer, 'Auswertung laden': leer });
	assert.equal(r.code, 200);
	assert.deepEqual([r.antwort.kennzahlen, r.antwort.konto, r.antwort.auswertung], [[], [], null]);
	assert.equal(r.antwort.ideen.length, 1);
});

test('Workflow: Ideen speichern und in den Papierkorb', async () => {
	const r = await lauf('lilli', 'idee_speichern', { link: 'https://www.instagram.com/reel/abc/', idee_id: 'idee_abcdef' });
	const [[knoten, methode, url, body]] = ohneMitglied(r);
	assert.deepEqual([knoten, methode, url], ['Idee speichern', 'POST', SUPA + 'rpc/team_idee_speichern']);
	assert.deepEqual(Object.keys(JSON.parse(body)), ['p', 'p_von']);
	assert.equal(JSON.parse(body).p.kanal, 'Instagram');
	assert.equal(r.antwort.id, 'idee_abcdef');
	assert.deepEqual(ohneMitglied(await lauf('lilli', 'idee_loeschen', { idee_id: 'idee_abcdef' })), [
		['Idee in Papierkorb', 'POST', SUPA + 'rpc/team_loeschen', '{"p_art":"idee","p_id":"idee_abcdef","p_von":"m_lillien"}']
	]);
});

test('Workflow: Video hochladen (Eintrag + signierte Adresse im privaten Bereich)', async () => {
	const r = await lauf('lilli', 'upload_url', { dateiname: 'Dreh ä.mov', groesse: 5, einwilligung: true, thema: 'Werkstatt' });
	const a = ohneMitglied(r);
	const id = JSON.parse(a[0][3]).p.upload_id;
	assert.deepEqual(a.map(x => x.slice(0, 2)), [['Upload anlegen', 'POST'], ['Upload-Adresse signieren', 'POST']]);
	assert.equal(a[0][2], SUPA + 'rpc/team_upload_anlegen');
	assert.equal(a[1][2], STORAGE + 'object/upload/sign/medien-roh/2026/09/' + id + '_Dreh-ae.mov');
	assert.equal(a[1][3], '{}');
	assert.equal(r.antwort.url, STORAGE + 'object/upload/sign/medien-roh/x?token=t');
	assert.equal(r.antwort.bucket, 'medien-roh');
	const f = await lauf('lilli', 'upload_url', { dateiname: 'a.mov', groesse: 5, einwilligung: true, thema: 'Werkstatt' }, { 'Upload-Adresse signieren': () => [{ message: 'Bucket fehlt' }] });
	assert.equal(f.code, 502); assert.match(f.antwort.fehler, /Bucket fehlt/);
});

test('Workflow: Bild zu einer Idee (signierte Adresse + öffentliche Adresse)', async () => {
	const r = await lauf('lilli', 'idee_bild_url', { dateiname: 'Shot 1.PNG', groesse: 10, mime: 'image/png' });
	const [[knoten, methode, url]] = ohneMitglied(r);
	assert.deepEqual([knoten, methode], ['Bild-Adresse signieren', 'POST']);
	assert.match(url, /^https:\/\/llhwmzhvhluamxwemaqx\.supabase\.co\/storage\/v1\/object\/upload\/sign\/social-ideen\/ideen\/2026\/09\/bild_[a-z0-9]+_Shot-1\.PNG$/);
	assert.equal(r.antwort.bild_url, url.replace('/object/upload/sign/', '/object/public/'));
});

test('Workflow: öffentliches Medium (medien_url) – Eintrag team_medium_anlegen, Adresse im Bucket social-medien, öffentliche URL', async () => {
	const r = await lauf('lilli', 'medien_url', { dateiname: 'Reel.mp4', groesse: 10, einwilligung: true });
	const a = ohneMitglied(r);
	assert.deepEqual(a.map(x => x.slice(0, 2)), [['Upload anlegen', 'POST'], ['Upload-Adresse signieren', 'POST']]);
	assert.equal(a[0][2], SUPA + 'rpc/team_medium_anlegen');
	const p = JSON.parse(a[0][3]).p;
	assert.match(a[1][2], new RegExp('object/upload/sign/social-medien/2026/09/' + p.upload_id + '_Reel\\.mp4$'));
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.equal(r.antwort.medien_id, p.upload_id);
	assert.equal(r.antwort.bild_url, STORAGE + 'object/public/social-medien/2026/09/' + p.upload_id + '_Reel.mp4');
	assert.equal(p.url, r.antwort.bild_url, 'URL steht im Eintrag');
});

test('Workflow: Status melden', async () => {
	assert.deepEqual(ohneMitglied(await lauf('agent', 'upload_status', { upload_id: 'up_abcdef', status: 'beauftragt', run_id: 'run_abcd1' })), [
		['Upload-Status setzen', 'POST', SUPA + 'rpc/team_upload_status', '{"p_id":"up_abcdef","p_status":"beauftragt","p_von":"agent-claude","p_run":"run_abcd1","p_fehler":null}']
	]);
});

test('Workflow: Rohvideo löschen (wer hochgeladen hat oder Admin; nicht gefunden; kaputter Pfad)', async () => {
	const r = await lauf('timo', 'upload_loeschen', { upload_id: 'up_abcdef' });
	assert.deepEqual(ohneMitglied(r), [
		['Upload suchen', 'GET', SUPA + 'team_social_uploads?select=upload_id,bucket,pfad,status,erstellt_von,im_team&upload_id=eq.up_abcdef', '{}'],
		['Datei löschen', 'DELETE', STORAGE + 'object/medien-roh/2026/09/up_abcdef_D%20%C3%A4.mov', '{}'],
		['Als gelöscht markieren', 'POST', SUPA + 'rpc/team_upload_status', '{"p_id":"up_abcdef","p_status":"geloescht","p_von":"m_timo"}']
	]);
	assert.equal(r.code, 200);
	assert.equal((await lauf('lilli', 'upload_loeschen', { upload_id: 'up_abcdef' })).code, 200, 'wer hochgeladen hat, darf löschen');
	const fremd = await lauf('murat', 'upload_loeschen', { upload_id: 'up_abcdef' });
	assert.equal(fremd.code, 403); assert.equal(fremd.anfragen.length, 2, 'nichts gelöscht');
	const weg = await lauf('timo', 'upload_loeschen', { upload_id: 'up_abcdef' }, { 'Upload suchen': () => [] });
	assert.equal(weg.code, 404); assert.equal(weg.anfragen.length, 2, 'nichts gelöscht');
	const kaputt = await lauf('timo', 'upload_loeschen', { upload_id: 'up_abcdef' }, { 'Upload suchen': () => [{ upload_id: 'up_abcdef', bucket: 'medien-roh', pfad: '../x' }] });
	assert.equal(kaputt.code, 409); assert.equal(kaputt.anfragen.length, 2, 'nichts gelöscht');
});

test('Workflow: Video ansehen (befristete Lese-Adresse; Rechte; Speicher ohne Adresse)', async () => {
	const r = await lauf('lilli', 'upload_ansehen', { upload_id: 'up_abcdef' });
	assert.deepEqual(ohneMitglied(r), [
		['Upload suchen', 'GET', SUPA + 'team_social_uploads?select=upload_id,bucket,pfad,status,erstellt_von,im_team&upload_id=eq.up_abcdef', '{}'],
		['Lese-Adresse signieren', 'POST', STORAGE + 'object/sign/medien-roh/2026/09/up_abcdef_D%20%C3%A4.mov', '{"expiresIn":3600}']
	]);
	assert.equal(r.code, 200);
	assert.deepEqual(r.antwort, { ok: true, id: 'up_abcdef', url: STORAGE + 'object/sign/medien-roh/2026/09/up_abcdef_D%20%C3%A4.mov?token=s', gueltig_sek: 3600, herunterladen: false });
	// Herunterladen: dieselbe Lese-Adresse, Supabase nimmt den Dateinamen als download= (aus dem Pfad, ohne upload_id)
	const h = await lauf('lilli', 'upload_ansehen', { upload_id: 'up_abcdef', herunterladen: true });
	assert.equal(h.antwort.url, STORAGE + 'object/sign/medien-roh/2026/09/up_abcdef_D%20%C3%A4.mov?token=s&download=D%20%C3%A4.mov');
	assert.equal(h.antwort.herunterladen, true);
	assert.equal((await lauf('timo', 'upload_ansehen', { upload_id: 'up_abcdef' })).code, 200, 'Admin');
	const fremd = await lauf('murat', 'upload_ansehen', { upload_id: 'up_abcdef' });
	assert.equal(fremd.code, 403); assert.equal(fremd.anfragen.length, 2, 'keine Adresse ausgestellt');
	const geteilt = { 'Upload suchen': () => [{ upload_id: 'up_abcdef', bucket: 'medien-roh', pfad: '2026/09/a.mov', status: 'hochgeladen', erstellt_von: 'm_lillien', im_team: true }] };
	assert.equal((await lauf('murat', 'upload_ansehen', { upload_id: 'up_abcdef' }, geteilt)).code, 200, 'im Team freigegeben');
	assert.equal((await lauf('agent', 'upload_ansehen', { upload_id: 'up_abcdef' })).code, 403);
	const weg = await lauf('lilli', 'upload_ansehen', { upload_id: 'up_abcdef' }, { 'Lese-Adresse signieren': () => [{ statusCode: '404', error: 'not_found', message: 'Object not found' }] });
	assert.equal(weg.code, 502); assert.match(weg.antwort.fehler, /Object not found/);
});

test('Workflow: Video im Team freigeben und Freigabe zurücknehmen (nur wer hochgeladen hat)', async () => {
	const r = await lauf('lilli', 'upload_teilen', { upload_id: 'up_abcdef', im_team: true });
	assert.deepEqual(ohneMitglied(r).slice(1), [['Freigabe setzen', 'POST', SUPA + 'rpc/team_upload_teilen', '{"p_id":"up_abcdef","p_im_team":true,"p_von":"m_lillien"}']]);
	assert.equal(r.code, 200); assert.equal(r.antwort.im_team, true); assert.match(r.antwort.hinweis, /für alle im Team sichtbar/);
	const zurueck = await lauf('lilli', 'upload_teilen', { upload_id: 'up_abcdef', im_team: false });
	assert.equal(JSON.parse(zurueck.anfragen[2].body).p_im_team, false); assert.equal(zurueck.antwort.im_team, false);
	assert.equal((await lauf('timo', 'upload_teilen', { upload_id: 'up_abcdef', im_team: true })).code, 403, 'auch Admin nicht');
	assert.equal((await lauf('lilli', 'upload_teilen', { upload_id: 'up_abcdef' })).code, 400, 'im_team fehlt');
	assert.equal((await lauf('lilli', 'upload_teilen', { upload_id: 'up_abcdef', im_team: true }, { 'Upload suchen': () => [] })).code, 404);
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'social-weiche' });
});

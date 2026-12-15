// Tests für den Workflow „TEAM: Social-Upload (PostgreSQL, S3)“ (team/n8n/social.postgre.workflow.gen.js, gebaut von bauen-social.mjs).
// Start: npm run test:team:social
// Der Workflow läuft im Simulator (n8n-simulator.mjs). Die Datenbank-Aufträge laufen gegen ein echtes PostgreSQL (PGlite) mit dem
// ganzen Team-Schema (team/server/pg-schema.mjs); Speicher-Adressen signiert die echte C_MedienSpeicher_S3 mit Test-Schlüsseln.
// Nicht geprüft: der Postgres-Knoten und der Signier-Knoten in n8n selbst (dafür ein Probelauf in n8n).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { VARIANTEN } from '../n8n/bauen-social.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);

const N8N = new URL('../n8n/', import.meta.url);
const WF = workflowLaden(fileURLToPath(new URL(VARIANTEN.postgre.gen, N8N)));
const S3 = vm.runInNewContext(['C_MedienSpeicher.js', 'C_MedienSpeicher_S3.js'].map(d => readFileSync(new URL(d, N8N), 'utf8')).join('\n') + '\nC_MedienSpeicher_S3', { encodeURIComponent });
const S3_ZUGANG = { intern: 'http://127.0.0.1:8333', region: 'us-east-1', zugang: 'testzugang', geheim: 'testgeheim' };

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

let pg = null, grund = '';
before(async () => {
	let PGlite, pgcrypto;
	try {
		({ PGlite } = await import('@electric-sql/pglite'));
		({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto'));
	} catch (e) { grund = e.message; return; }
	// Fehler beim Aufbau sollen den Test scheitern lassen, nicht überspringen
	pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	// team_schema.sql legt schon Mitglieder an (u. a. m_timo): Testwerte darüberschreiben
	for (const [t, m] of Object.entries(MITGLIED)) {
		await pg.query('insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ($1, $2, $3, $4, $5, $6) ' +
			'on conflict (mitglied_id) do update set name = excluded.name, rolle = excluded.rolle, status = excluded.status, typ = excluded.typ, token = excluded.token',
			[m.mitglied_id, m.name, m.rolle, m.status, m.typ, t]);
	}
});

// datenbankFehler: statt der Datenbank einen Fehler melden (z. B. keine Verbindung)
const lauf = (wer, aktion, daten, { extra = {}, datenbankFehler = null } = {}) => ausfuehren(WF, {
	body: { token: TOK[wer] || 'kaputt', aktion, daten },
	antworten: { 'Datei löschen: abrufen': () => [{ statusCode: 204 }], ...extra },
	kontext: kontext(),
	datenbank: datenbankFehler ? async () => { throw new Error(datenbankFehler); } : async (sql, params) => (await pg.query(sql, params)).rows,
	s3: { klasse: S3, zugang: S3_ZUGANG, jetzt: new Date(ZEIT) }
});
const zeile = async (sql, params) => (await pg.query(sql, params)).rows[0];

test('PostgreSQL+S3: laden, Idee speichern und wieder laden, Zugang', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	let r = await lauf('lilli', 'laden');
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual([r.antwort.ideen, r.antwort.uploads], [[], []]);
	// Kalender: Startdaten aus supabase/team_social_kennzahlen.sql (Momentaufnahme 29.11., Auswertung 30.11.)
	assert.ok(r.antwort.kennzahlen.length > 0 && r.antwort.konto.length > 0 && r.antwort.auswertung, 'Kalender aus den Tabellen');
	assert.ok(r.anfragen.every(a => a.sql), 'nur Postgres-Knoten');
	assert.equal(r.anfragen[0].sql, 'SELECT "mitglied_id", "name", "rolle", "status", "typ" FROM "team_mitglieder" WHERE "token" = $1');
	assert.deepEqual(r.anfragen[0].params, [TOK.lilli], 'Token nur als Parameter');
	assert.match(r.anfragen.find(a => a.knoten === 'Beiträge mit Link laden').sql, /WHERE "permalink" IS NOT NULL/);
	r = await lauf('lilli', 'idee_speichern', { link: 'https://www.instagram.com/reel/abc/', warum_stark: 'starker Hook', idee_id: 'idee_pgtest1' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	r = await lauf('lilli', 'laden');
	assert.deepEqual(r.antwort.ideen.map(i => [i.idee_id, i.kanal, i.art]), [['idee_pgtest1', 'Instagram', 'link']]);
	r = await lauf('lilli', 'idee_loeschen', { idee_id: 'idee_pgtest1' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual((await lauf('lilli', 'laden')).antwort.ideen, [], 'im Papierkorb');
	assert.equal((await lauf('kaputt', 'laden')).code, 401);
	assert.equal((await lauf('agent', 'idee_speichern', { warum_stark: 'x' })).code, 403);
});

test('PostgreSQL+S3: Kalender aus den Tabellen (Kennzahlen über den Permalink mit dem Beitrag verbunden)', async t => {
	if (!pg) return t.skip(grund);
	await pg.query("insert into team_social (post_id, thema, kanal, status, permalink, quelle) values ('p_kal1', 'Datenschutz', 'Instagram', 'Veröffentlicht', 'https://instagram.com/reels/KaL1', 'Säule=Datenschutz')");
	await pg.query("insert into team_social_kennzahlen (media_id, permalink, typ, veroeffentlicht, hook, reichweite, saves, shares, kommentare, alter_tage) values ('k1', 'https://www.instagram.com/reel/KaL1/', 'Reel', '2026-09-01T10:00:00Z', 'Hook', 100, 2, 3, 5, 4) on conflict (media_id) do nothing");
	const r = await lauf('lilli', 'laden');
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const k = r.antwort.kennzahlen.find(x => x.media_id === 'k1');
	assert.ok(k, 'Kennzahl geladen');
	assert.equal(k.post_id, 'p_kal1');
	assert.equal(k.saeule, 'Datenschutz');
	assert.equal(k.mitnehm_rate, 10);
});

test('PostgreSQL+S3: Bild zu einer Idee – signierte Upload-Adresse im öffentlichen Bereich, feste öffentliche Adresse, keine Supabase-Kopfzeile', async t => {
	if (!pg) return t.skip(grund);
	const r = await lauf('lilli', 'idee_bild_url', { dateiname: 'Shot 1.PNG', groesse: 10, mime: 'image/png' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.match(r.antwort.url, /^https:\/\/speicher\.hm-storage\.de\/oeffentlich\/social-ideen\/ideen\/2026\/09\/bild_[a-z0-9]+_Shot-1\.PNG\?X-Amz-Algorithm=AWS4-HMAC-SHA256&/);
	assert.match(r.antwort.url, /X-Amz-Signature=[0-9a-f]{64}$/);
	assert.match(r.antwort.bild_url, /^https:\/\/hm-storage\.de\/TeamPortalDB\/social-ideen\/ideen\/2026\/09\/bild_[a-z0-9]+_Shot-1\.PNG$/);
	assert.deepEqual(r.antwort.kopf, {}, 'S3: kein x-upsert (die CORS-Regel des Speichers erlaubt nur Content-Type)');
	assert.deepEqual(r.anfragen.map(a => a.knoten), ['Mitglied prüfen', 'Bild-Adresse signieren']);
});

test('PostgreSQL+S3: öffentliches Medium – Eintrag, öffentliche URL, Liste, löschen nur selbst oder Admin', async t => {
	if (!pg) return t.skip(grund);
	let r = await lauf('lilli', 'medien_url', { dateiname: 'Reel.mp4', groesse: 10, einwilligung: true });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const id = r.antwort.medien_id;
	assert.match(id, /^med_[a-z0-9]+$/);
	assert.match(r.antwort.url, new RegExp('^https://speicher\\.hm-storage\\.de/oeffentlich/social-medien/2026/09/' + id + '_Reel\\.mp4\\?X-Amz-'));
	const url = 'https://hm-storage.de/TeamPortalDB/social-medien/2026/09/' + id + '_Reel.mp4';
	assert.equal(r.antwort.bild_url, url);
	assert.deepEqual(r.anfragen.map(a => a.knoten), ['Mitglied prüfen', 'Upload anlegen', 'Upload-Adresse signieren']);
	assert.deepEqual(await zeile('select status, erstellt_von, url, mime from team_social_medien where medien_id = $1', [id]), { status: 'hochladen', erstellt_von: 'm_lillien', url, mime: 'video/mp4' });
	assert.deepEqual((await lauf('lilli', 'laden')).antwort.medien, [], 'erst nach medien_fertig in der Liste');
	assert.notEqual((await lauf('murat', 'medien_fertig', { medien_id: id })).code, 200, 'fertig melden nur, wer hochgeladen hat (die Datenbank lehnt ab)');
	r = await lauf('lilli', 'medien_fertig', { medien_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	r = await lauf('murat', 'laden');
	assert.deepEqual(r.antwort.medien.map(m => [m.medien_id, m.erstellt_von, m.url, m.dateiname]), [[id, 'm_lillien', url, 'Reel.mp4']], 'alle sehen die Liste');
	assert.equal((await lauf('murat', 'medien_loeschen', { medien_id: id })).code, 403);
	r = await lauf('timo', 'medien_loeschen', { medien_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.match(r.antwort.hinweis, /öffentliche URL funktioniert nicht mehr/);
	const abruf = r.anfragen.find(a => a.knoten === 'Datei löschen: abrufen');
	assert.match(abruf.url, new RegExp('^http://127\\.0\\.0\\.1:8333/oeffentlich/social-medien/2026/09/' + id + '_Reel\\.mp4\\?X-Amz-'));
	assert.equal((await zeile('select status from team_social_medien where medien_id = $1', [id])).status, 'geloescht');
	assert.deepEqual((await lauf('lilli', 'laden')).antwort.medien, []);
	assert.equal((await lauf('lilli', 'medien_loeschen', { medien_id: id })).code, 404, 'schon gelöscht');
	// eigenes Medium darf man selbst löschen (Zeit und Zufall sind im Test fest, die neue ID ist dieselbe: alte Zeile vorher entfernen)
	await pg.query('delete from team_social_medien where medien_id = $1', [id]);
	r = await lauf('murat', 'medien_url', { dateiname: 'bild.jpg', groesse: 10, einwilligung: true });
	await lauf('murat', 'medien_fertig', { medien_id: r.antwort.medien_id });
	assert.equal((await lauf('murat', 'medien_loeschen', { medien_id: r.antwort.medien_id })).code, 200);
});

test('PostgreSQL+S3: Video hochladen, im Team freigeben, ansehen, löschen', async t => {
	if (!pg) return t.skip(grund);
	let r = await lauf('lilli', 'upload_url', { dateiname: 'Dreh ä.mov', groesse: 5, einwilligung: true, thema: 'Werkstatt' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const id = r.antwort.upload_id;
	assert.match(r.antwort.url, new RegExp('^https://speicher\\.hm-storage\\.de/privat/medien-roh/2026/09/' + id + '_Dreh-ae\\.mov\\?X-Amz-'));
	assert.deepEqual(r.antwort.kopf, {});
	assert.deepEqual(r.anfragen.map(a => a.knoten), ['Mitglied prüfen', 'Upload anlegen', 'Upload-Adresse signieren']);
	assert.equal(r.anfragen[2].signieren.methode, 'PUT');
	assert.deepEqual(await zeile('select status, erstellt_von, im_team from team_social_uploads where upload_id = $1', [id]), { status: 'hochladen', erstellt_von: 'm_lillien', im_team: false }, 'angelegt, Upload läuft noch (hochgeladen meldet das Portal danach)');

	assert.equal((await lauf('murat', 'upload_ansehen', { upload_id: id })).code, 403, 'noch nicht freigegeben');
	r = await lauf('lilli', 'upload_teilen', { upload_id: id, im_team: true });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.equal((await zeile('select im_team from team_social_uploads where upload_id = $1', [id])).im_team, true);
	r = await lauf('murat', 'upload_ansehen', { upload_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.match(r.antwort.url, /^https:\/\/speicher\.hm-storage\.de\/privat\/medien-roh\/.*X-Amz-Expires=3600&/);
	assert.equal(r.antwort.herunterladen, false);
	// Herunterladen: Dateiname als response-content-disposition mitsigniert (vor X-Amz-Signature, nichts angehängt)
	r = await lauf('murat', 'upload_ansehen', { upload_id: id, herunterladen: true });
	assert.equal(r.antwort.herunterladen, true);
	assert.match(r.antwort.url, /&response-content-disposition=attachment%3B%20filename%3D%22Dreh-ae\.mov%22%3B%20filename%2A%3DUTF-8%27%27Dreh-ae\.mov&X-Amz-Signature=[0-9a-f]{64}$/);

	assert.equal((await lauf('murat', 'upload_loeschen', { upload_id: id })).code, 403);
	r = await lauf('timo', 'upload_loeschen', { upload_id: id });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	const [, , sign, abruf] = r.anfragen;
	assert.deepEqual([sign.knoten, sign.signieren.methode, sign.signieren.wo], ['Datei löschen: signieren', 'DELETE', 'intern']);
	assert.equal(abruf.knoten, 'Datei löschen: abrufen');
	assert.equal(abruf.methode, 'DELETE');
	assert.match(abruf.url, new RegExp('^http://127\\.0\\.0\\.1:8333/privat/medien-roh/2026/09/' + id + '_Dreh-ae\\.mov\\?X-Amz-'));
	assert.equal((await zeile('select status from team_social_uploads where upload_id = $1', [id])).status, 'geloescht');
	assert.equal((await lauf('timo', 'upload_ansehen', { upload_id: id })).code, 404, 'gelöscht');
});

test('PostgreSQL+S3: Status vom Agenten; Fehler der Datenbank kommen als verständliche Antwort', async t => {
	if (!pg) return t.skip(grund);
	let r = await lauf('lilli', 'upload_url', { dateiname: 'b.mp4', groesse: 5, einwilligung: true, thema: 'Zweites Video' });
	const id = r.antwort.upload_id;
	r = await lauf('agent', 'upload_status', { upload_id: id, status: 'beauftragt', run_id: 'run_abcd1' });
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual(await zeile('select status, run_id from team_social_uploads where upload_id = $1', [id]), { status: 'beauftragt', run_id: 'run_abcd1' });
	// Fehler in einer SQL-Funktion (unbekannte Upload-ID): kein Abbruch, Antwort mit Text
	r = await lauf('agent', 'upload_status', { upload_id: 'up_gibtsnicht', status: 'beauftragt' });
	assert.equal(r.code, 503);
	assert.equal(r.antwort.grund, 'datenbank_fehler');
	assert.match(r.antwort.fehler, /Upload nicht gefunden/);
	// Datenbank nicht erreichbar
	r = await lauf('lilli', 'laden', {}, { datenbankFehler: 'connect ECONNREFUSED 127.0.0.1:5432' });
	assert.equal(r.code, 503);
	assert.equal(r.antwort.grund, 'datenbank_nicht_erreichbar');
	assert.match(r.antwort.fehler, /^Datenbank: Die Datenbank \(PostgreSQL\) ist gerade nicht erreichbar/);
});

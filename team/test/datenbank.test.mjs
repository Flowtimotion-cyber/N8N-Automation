// Test der gemeinsamen Datenbank-Schnittstelle C_DataBase (team/n8n) und des PostgreSQL-Gesamtschemas (team/server/pg-schema.mjs).
//   node --test team/test/datenbank.test.mjs        (PGlite als devDependency: npm install)
//
// PostgreSQL: Aufträge von C_DataBase_Postgre laufen gegen ein echtes PostgreSQL (PGlite) mit dem ganzen Team-Schema;
// die Ausgabe wird so nachgebildet, wie der Postgres-Knoten von n8n sie liefert (eine Zeile je Item, ohne Zeilen ein
// leeres Item, bei Fehler { message, error }), und mit dataBase.ergebnis gelesen.
// Supabase: Was noch nicht gegen Supabase getestet ist (C_DataBase_Supabase.UNGETESTET), muss mit „VORLÄUFIG gesperrt“ abbrechen.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { REIHENFOLGE, schemaText } from '../server/pg-schema.mjs';
import { C_DataBaseKnoten } from '../n8n/C_DataBaseKnoten.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const N8N = join(REPO, 'team', 'n8n');
const lies = d => readFileSync(join(N8N, d), 'utf8');

// Klassen wie im n8n-Code-Knoten zusammengesetzt
function klassen(variante) {
	const code = lies('C_DataBase.js') + '\n' + lies(variante + '.js') + '\n' + lies('C_MedienSpeicher.js') + '\n' + lies('C_MedienSpeicher_Supabase.js') + '\n' + lies('C_MedienSpeicher_S3.js') +
		'\n({ C_DataBase, ' + variante + ', C_MedienSpeicher_Supabase, C_MedienSpeicher_S3, dataBase: new ' + variante + '() })';
	return vm.runInNewContext(code, { encodeURIComponent });
}
const PG = klassen('C_DataBase_Postgre');
const SB = klassen('C_DataBase_Supabase');

let db = null, grund = '';
before(async () => {
	try {
		const { PGlite } = await import('@electric-sql/pglite');
		const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
		db = new PGlite({ extensions: { pgcrypto } });
		await db.exec(schemaText());
	} catch (e) { grund = e.message; db = null; }
});

// Wie der Postgres-Knoten von n8n: Zeilen als Items, ohne Zeilen ein leeres Item (alwaysOutputData), Fehler wie n8n v2 als
// { message: <Text der Datenbank>, error: { description: 'Failed query: …' } } (so am 03.12.2026 im echten n8n gesehen)
async function ausfuehren(auftrag) {
	try {
		const r = await db.query(auftrag.sql, auftrag.params);
		return r.rows.length ? r.rows.map(z => JSON.parse(JSON.stringify(z))) : [{}];
	} catch (e) { return [{ message: e.message, error: { description: 'Failed query: ' + auftrag.sql, level: 'warning' } }]; }
}
// Objekte aus dem vm-Kontext haben andere Prototypen: für deepEqual als JSON normalisieren
const j = x => JSON.parse(JSON.stringify(x));
const lauf = async auftrag => j(PG.dataBase.ergebnis(await ausfuehren(auftrag), auftrag));
// Fehler aus dem vm-Kontext: nur den Text prüfen
const wirft = (fn, re) => assert.throws(fn, e => re.test(e.message));

test('Schema: alle supabase/*.sql sind in der Reihenfolge, alles läuft auf reinem PostgreSQL', t => {
	if (!db) return t.skip('PGlite fehlt: ' + grund);
	const dateien = readdirSync(join(REPO, 'supabase')).filter(f => f.endsWith('.sql')).sort();
	assert.deepEqual([...REIHENFOLGE].sort(), dateien, 'neue SQL-Datei? hinten an REIHENFOLGE in team/server/pg-schema.mjs anhängen');
});

test('PostgreSQL: neu (eine und mehrere Zeilen, mit zurueck), lesen mit leer / nicht leer', async t => {
	if (!db) return t.skip(grund);
	const D = PG.dataBase;
	let e = await lauf(D.neu('team_projekte', { projekt_id: 'pt1', name: 'Test 1' }));
	assert.deepEqual([e.ok, e.zeilen], [true, []]);
	e = await lauf(D.neu('team_projekte', [{ projekt_id: 'pt2', name: 'Test 2', farbe: 'rot' }, { projekt_id: 'pt3', name: 'Test 3' }], { zurueck: true }));
	assert.equal(e.ok, true);
	assert.deepEqual(e.zeilen.map(z => [z.projekt_id, z.farbe, z.status]), [['pt2', 'rot', 'aktiv'], ['pt3', null, 'aktiv']], 'Defaults kommen zurück');
	e = await lauf(D.lesen('team_projekte', { spalten: ['projekt_id'], wo: [['projekt_id', 'in', ['pt1', 'pt2', 'pt3']], ['farbe', 'leer']], sortierung: ['projekt_id'] }));
	assert.deepEqual(e.zeilen.map(z => z.projekt_id), ['pt1', 'pt3']);
	e = await lauf(D.lesen('team_projekte', { spalten: ['projekt_id'], wo: [['projekt_id', 'in', ['pt1', 'pt2', 'pt3']], ['farbe', 'nicht leer']] }));
	assert.deepEqual(e.zeilen.map(z => z.projekt_id), ['pt2']);
	e = await lauf(D.lesen('team_projekte', { wo: [['projekt_id', '=', 'gibt-es-nicht']] }));
	assert.deepEqual([e.ok, e.zeilen], [true, []], 'keine Zeilen: leere Liste, kein Fehler');
});

test('PostgreSQL: aendernWo mit mehreren Bedingungen, mit und ohne zurueck', async t => {
	if (!db) return t.skip(grund);
	const D = PG.dataBase;
	await lauf(D.neu('team_projekte', [{ projekt_id: 'pw1', name: 'W 1' }, { projekt_id: 'pw2', name: 'W 2', farbe: 'blau' }]));
	let e = await lauf(D.aendernWo('team_projekte', [['projekt_id', 'in', ['pw1', 'pw2']], ['farbe', 'leer']], { name: 'W 1 neu', farbe: 'grün' }, { zurueck: true }));
	assert.deepEqual(e.zeilen.map(z => [z.projekt_id, z.name, z.farbe]), [['pw1', 'W 1 neu', 'grün']], 'nur die Zeile, auf die alle Bedingungen passen');
	e = await lauf(D.aendernWo('team_projekte', [['projekt_id', '=', 'pw2'], ['farbe', '=', 'rot']], { name: 'nein' }, { zurueck: true }));
	assert.deepEqual([e.ok, e.zeilen], [true, []], 'nichts geändert: keine Zeilen');
	e = await lauf(D.aendernWo('team_projekte', [['projekt_id', '=', 'pw2']], { name: 'W 2 neu' }));
	assert.deepEqual([e.ok, e.zeilen], [true, []]);
	e = await lauf(D.lesen('team_projekte', { spalten: ['name'], wo: [['projekt_id', '=', 'pw2']] }));
	assert.equal(e.zeilen[0].name, 'W 2 neu');
	wirft(() => D.aendernWo('team_projekte', [], { name: 'x' }), /Bedingung fehlt/);
	// Supabase (Sperre umgangen): dieselben Filter wie bei lesen
	const K = SB.C_DataBase_Supabase, alt = K.UNGETESTET;
	K.UNGETESTET = {};
	try {
		assert.deepEqual(j(SB.dataBase.aendernWo('t', [['a', '=', 'x y'], ['b', 'leer']], { c: 1 }, { zurueck: true })), { methode: 'PATCH', pfad: 't?a=eq.x%20y&b=is.null', body: { c: 1 }, kopf: { Prefer: 'return=representation' } });
		assert.equal(SB.dataBase.aendernWo('t', [['a', '=', 'x']], { c: 1 }).kopf.Prefer, 'return=minimal');
	} finally { K.UNGETESTET = alt; }
});

test('PostgreSQL: ersetzen (Upsert) mit einer und mehreren Zeilen', async t => {
	if (!db) return t.skip(grund);
	const D = PG.dataBase;
	let e = await lauf(D.ersetzen('team_social_konto_tag', [{ datum: '2026-12-01', follower: 10 }, { datum: '2026-12-02', follower: 11 }], 'datum'));
	assert.equal(e.ok, true, e.fehler);
	e = await lauf(D.ersetzen('team_social_konto_tag', { datum: '2026-12-02', follower: 12, folgt: 3 }, 'datum'));
	assert.equal(e.ok, true, e.fehler);
	e = await lauf(D.lesen('team_social_konto_tag', { spalten: ['datum', 'follower', 'folgt'], wo: [['datum', '>=', '2026-12-01']], sortierung: ['datum'] }));
	assert.deepEqual(e.zeilen.map(z => [String(z.datum).slice(0, 10), z.follower, z.folgt]), [['2026-12-01', 10, null], ['2026-12-02', 12, 3]]);
});

test('PostgreSQL: funktion mit Listen-Parameter (text[]), einzelnem Wert und Zeilen (SETOF)', async t => {
	if (!db) return t.skip(grund);
	const D = PG.dataBase, L = PG.C_DataBase.liste;
	await lauf(D.neu('team_mitglieder', [{ mitglied_id: 'm_a', name: 'A "Ä"', status: 'aktiv' }, { mitglied_id: 'm_b', name: 'B', status: 'aktiv' }]));
	// team_chat_anlegen(p_mitglied text, p_art text, p_titel text, p_mitglieder text[], …) returns jsonb
	let e = await lauf(D.funktion('team_chat_anlegen', { p_mitglied: 'm_a', p_art: 'gruppe', p_titel: 'Test, mit "Zeichen"', p_mitglieder: L(['m_a', 'm_b']) }));
	assert.equal(e.ok, true, e.fehler);
	assert.equal(typeof e.wert, 'object', 'jsonb kommt als Objekt');
	assert.deepEqual(e.zeilen, []);
	// Text-Rückgabe: team_loeschen(p_art, p_id, p_von) returns text
	await lauf(D.neu('team_notizen', { notiz_id: 'n_test1', titel: 'Testnotiz' }));
	e = await lauf(D.funktion('team_loeschen', { p_art: 'notiz', p_id: 'n_test1', p_von: 'm_a' }));
	assert.equal(e.ok, true, e.fehler);
	assert.equal(typeof e.wert, 'string', 'text kommt als Text');
	// SETOF: social_faellig(p_kanaele text[]) returns setof team_social
	await lauf(D.neu('team_social', { post_id: 'p_test1', thema: 'x', kanal: 'Instagram', status: 'Geplant', datum: '2026-01-01' }));
	e = await lauf(D.funktion('social_faellig', { p_kanaele: L(['instagram']) }, { zeilen: true }));
	assert.equal(e.ok, true, e.fehler);
	assert.ok(Array.isArray(e.zeilen));
	assert.equal(e.wert, null);
	// Array-Literal: Sonderzeichen sicher
	assert.equal(PG.C_DataBase_Postgre.wert(L(['a,b', 'c"d', 'e\\f', null])), '{"a,b","c\\"d","e\\\\f",NULL}');
});

test('PostgreSQL: Fehler der Datenbank → ergebnis ok: false mit Text, fehlerAntwortVon für das Portal', async t => {
	if (!db) return t.skip(grund);
	const D = PG.dataBase;
	const e = await lauf(D.neu('team_projekte', { projekt_id: 'pt1', name: 'doppelt' }));
	assert.equal(e.ok, false);
	assert.match(e.fehler, /duplicate key|unique/i);
	const a = D.fehlerAntwortVon(e);
	assert.equal(a.code, 503);
	assert.equal(a.antwort.grund, 'datenbank_fehler');
	assert.match(a.antwort.fehler, /PostgreSQL/);
	assert.equal(D.fehlerAntwortVon({ fehler: 'connect ECONNREFUSED 127.0.0.1:5432' }).antwort.grund, 'datenbank_nicht_erreichbar');
});

test('Supabase: bekannte Aufträge unverändert, Neues ist VORLÄUFIG gesperrt (UNGETESTET)', () => {
	const D = SB.dataBase, L = SB.C_DataBase.liste;
	// schon live getestet (Portal-API, Social): unverändert, ohne kopf
	assert.deepEqual(JSON.parse(JSON.stringify(D.neu('team_projekte', { name: 'x' }))), { methode: 'POST', pfad: 'team_projekte', body: { name: 'x' } });
	assert.deepEqual(JSON.parse(JSON.stringify(D.aendern('t', 'id', 'a b', { x: 1 }))), { methode: 'PATCH', pfad: 't?id=eq.a%20b', body: { x: 1 } });
	assert.deepEqual(JSON.parse(JSON.stringify(D.funktion('team_loeschen', { p_art: 'a' }))), { methode: 'POST', pfad: 'rpc/team_loeschen', body: { p_art: 'a' } });
	assert.equal(D.lesen('t', { wo: [['a', '=', 'x']], limit: 5 }).pfad, 't?select=*&a=eq.x&limit=5');
	// Liste wird für PostgREST ausgepackt (das ist dieselbe Anfrage wie bisher mit einer JSON-Liste)
	assert.deepEqual(JSON.parse(JSON.stringify(D.funktion('f', { p: L(['a', 'b']) }))).body, { p: ['a', 'b'] });
	// gesperrt, bis gegen Supabase getestet
	const gesperrt = /^VORLÄUFIG gesperrt: C_DataBase_Supabase\./;
	wirft(() => D.ersetzen('t', { a: 1 }, 'a'), gesperrt);
	wirft(() => D.neu('t', [{ a: 1 }]), gesperrt);
	wirft(() => D.neu('t', { a: 1 }, { zurueck: true }), gesperrt);
	wirft(() => D.funktion('f', {}, { zeilen: true }), gesperrt);
	wirft(() => D.lesen('t', { wo: [['a', 'leer']] }), gesperrt);
	wirft(() => D.ergebnis([{ statusCode: 200, body: '[]' }], D.lesen('t', {})), gesperrt);
	wirft(() => D.aendernWo('t', [['a', '=', 'x']], { b: 1 }), gesperrt);
	assert.deepEqual(j(Object.keys(SB.C_DataBase_Supabase.UNGETESTET).sort()), ['aendernWo', 'ergebnis', 'ersetzen', 'funktion zeilen', 'lesen leer', 'neu mit Liste/zurueck'],
		'Liste der noch zu testenden Supabase-Funktionen (nach einem Test hier und in UNGETESTET austragen)');
	// Speicher: ergebnis ebenso gesperrt
	const ms = new SB.C_MedienSpeicher_Supabase('https://x.supabase.co/storage/v1/', { roh: { oeffentlich: false } });
	wirft(() => ms.ergebnis([{ statusCode: 200, body: '{}' }], ms.loeschen('roh', 'a.mp4')), /^VORLÄUFIG gesperrt: C_MedienSpeicher_Supabase\.ergebnis/);
});

test('Supabase: ergebnis-Auswertung selbst (Sperre für den Test umgangen) – damit der spätere Test nur noch die Verbindung prüft', () => {
	const K = SB.C_DataBase_Supabase;
	const gesperrt = K.UNGETESTET;
	K.UNGETESTET = {};
	try {
		const D = new K();
		assert.deepEqual(j(D.ergebnis([{ statusCode: 200, body: '[{"a":1}]' }], D.lesen('t', {}))), { ok: true, zeilen: [{ a: 1 }], wert: null, status: 200 });
		assert.deepEqual(j(D.ergebnis([{ statusCode: 200, body: '"idee_1"' }], D.funktion('team_idee_speichern', {}))), { ok: true, zeilen: [], wert: 'idee_1', status: 200 });
		assert.deepEqual(j(D.ergebnis([{ statusCode: 204, body: '' }], D.aendern('t', 'id', 1, { a: 1 }))), { ok: true, zeilen: [], wert: null, status: 204 });
		const f = D.ergebnis([{ statusCode: 402, body: '{"message":"Service for this project is restricted due to the following violations: exceed_cached_egress_quota."}' }], D.lesen('t', {}));
		assert.equal(f.ok, false);
		assert.equal(D.fehlerAntwortVon(f).antwort.grund, 'datenbank_gesperrt');
	} finally { K.UNGETESTET = gesperrt; }
});

test('C_DataBaseKnoten: Ausführungsknoten beider Varianten sind gültiger SDK-Code', () => {
	const sdk = { node: d => d, expr: s => ({ ausdruck: s }), newCredential: n => ({ neu: n }) };
	const auswerten = code => new Function(...Object.keys(sdk), 'return ' + code)(...Object.values(sdk));
	const sb = auswerten(C_DataBaseKnoten.db('supabase', 'Lesen', "$('A').first().json.db"));
	assert.equal(sb.type, 'n8n-nodes-base.httpRequest');
	assert.equal(sb.config.parameters.url.ausdruck, "=https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/{{ ($('A').first().json.db).pfad }}".slice(1));
	assert.deepEqual(sb.config.parameters.options.response.response, { fullResponse: true, neverError: true, responseFormat: 'text' });
	const pg = auswerten(C_DataBaseKnoten.db('postgre', 'Lesen', "$('A').first().json.db"));
	assert.equal(pg.type, 'n8n-nodes-base.postgres');
	assert.equal(pg.config.onError, 'continueRegularOutput');
	assert.equal(pg.config.parameters.query.ausdruck, "{{ ($('A').first().json.db).sql }}");
	const s3 = C_DataBaseKnoten.speicher('s3', 'Datei löschen', 'dateiWeg', { abruf: true });
	assert.match(s3.kette, /^dateiWegSignieren\.to\(dateiWegAbrufen\)$/);
	const s3Kopf = new Function(...Object.keys(sdk), s3.kopf + '; return [dateiWegSignieren, dateiWegAbrufen];')(...Object.values(sdk));
	assert.equal(s3Kopf[0].type, 'CUSTOM.medienSpeicherS3');
	assert.equal(s3Kopf[1].config.parameters.url.ausdruck, '{{ $json.speicher.url }}');
	assert.throws(() => C_DataBaseKnoten.db('oracle', 'x', 'y'), /unbekannte Datenbank/);
});

test('PostgreSQL: Fehler aus raise exception kommt als Text der Datenbank an, nicht als „Failed query“', async t => {
	if (!db) return t.skip('PGlite fehlt: ' + grund);
	await db.exec("create or replace function test_fehler() returns jsonb language plpgsql as $$ begin raise exception 'Diese Datei lässt sich nicht mehr wiederherstellen.'; end $$");
	const e = await lauf(PG.dataBase.funktion('test_fehler', {}));
	assert.equal(e.ok, false);
	assert.equal(e.fehler, 'Diese Datei lässt sich nicht mehr wiederherstellen.');
});

// Tests für team/n8n/C_Diktat.js (bis 03.12.2026 vertrieb/lib/diktat.js), die Nachbildung vertrieb/dev/mock.mjs und den Workflow
// „TEAM: Diktat“ in beiden Varianten (team/n8n/bauen-diktat.mjs). Start: npm run test:team:diktat
// Die Ablage (Tabelle team_diktate) läuft gegen PostgreSQL (PGlite) mit dem echten Schema; ohne PGlite werden diese Tests übersprungen.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_Diktat } from '../n8n/C_Diktat.js';
import { sdkBauen, VARIANTEN, libFuer, EINSTELLUNGEN } from '../n8n/bauen-diktat.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren as ausfuehrenOhneWahl } from './n8n-simulator.mjs';
import { mitWahl, webhookWeichePruefen } from './weiche-hilfen.mjs';

// Weiche: die eigene Variante ist gewählt, wenn der Test nichts anderes angibt
const ausfuehren = mitWahl(ausfuehrenOhneWahl);
import { diktatAntwortMock, DIKTATE } from '../../vertrieb/dev/mock.mjs';

// Klassen wie im n8n-Code-Knoten (mit dataBase der Variante); Supabase mit aufgehobener Sperre, um die Aufträge zu vergleichen
const klassen = kennung => vm.runInNewContext(libFuer(kennung, { ungetestetErlauben: true }) + '\n({ C_Diktat, dataBase })', { encodeURIComponent });
const PG = klassen('postgre'), SB = klassen('supabase');
const j = x => JSON.parse(JSON.stringify(x));
const D = C_Diktat;
const A = (ich, f, d) => D.anfrage(PG.dataBase, ich, f, d, '2026-12-03T10:00:00.000Z');

const murat = { mitglied_id: 'm_murat', name: 'Murat', rolle: 'vertrieb', typ: 'mensch', status: 'aktiv' };
const agent = { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'agent', typ: 'agent', status: 'aktiv' };
const datei = { mimeType: 'audio/webm', fileSize: 120000 };
const ID = c => 'dk_' + c.repeat(32);

let pg = null, grund = '';
before(async () => {
	try {
		const { PGlite } = await import('@electric-sql/pglite');
		const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
		pg = new PGlite({ extensions: { pgcrypto } });
		await pg.exec(schemaText());
		for (const [id, name, rolle, typ, token] of [['m_murat', 'Murat', 'vertrieb', 'mensch', 'a'.repeat(32)], ['m_timo', 'Timo', 'admin', 'mensch', 'b'.repeat(32)], ['agent-claude', 'Claude', 'agent', 'agent', 'c'.repeat(32)], ['m_anna', 'Anna', 'team', 'mensch', 'd'.repeat(32)]]) {
			await pg.query("insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ($1, $2, $3, 'aktiv', $4, $5) on conflict (mitglied_id) do update set token = excluded.token, rolle = excluded.rolle, typ = excluded.typ", [id, name, rolle, typ, token]);
		}
	} catch (e) { grund = 'PGlite fehlt: ' + e.message; pg = null; }
});
// Wie der Postgres-Knoten von n8n (siehe team/test/datenbank.test.mjs)
async function ausfuehrenPg(auftrag) {
	try {
		const r = await pg.query(auftrag.sql, auftrag.params);
		return r.rows.length ? r.rows.map(z => JSON.parse(JSON.stringify(z))) : [{}];
	} catch (e) { return [{ message: e.message, error: { description: 'Failed query: ' + auftrag.sql, level: 'warning' } }]; }
}
const lauf = async auftrag => j(PG.dataBase.ergebnis(await ausfuehrenPg(auftrag), auftrag));

// ===== Logik (unverändert aus vertrieb/lib/diktat.js übernommen; alt und neu an 3000 Eingaben verglichen) =====
test('Rechte: nur aktive Menschen mit Rolle admin, dozent oder vertrieb', () => {
	assert.equal(A(null, {}, datei).code, 401);
	assert.equal(A({ ...murat, status: 'gesperrt' }, {}, datei).code, 401);
	assert.equal(A({ ...murat, status: 'eingeladen' }, {}, datei).code, 403);
	assert.equal(A({ ...murat, rolle: 'team' }, {}, datei).code, 403);
	assert.equal(A({ ...murat, rolle: 'agent', typ: 'agent' }, {}, datei).code, 403);
	assert.equal(A({ ...murat, rolle: 'admin' }, {}, datei).aktion, 'transkribieren');
	assert.equal(A({ ...murat, rolle: 'dozent' }, {}, datei).aktion, 'transkribieren');
});
test('Eingabe: Datei, Größe, Typ, Dauer, Felder', () => {
	assert.equal(A(murat, {}, null).code, 400);
	assert.equal(A(murat, {}, { mimeType: 'audio/webm', fileSize: D.MAX_AUDIO_BYTES + 1 }).code, 413);
	assert.equal(A(murat, {}, { mimeType: 'application/pdf', fileSize: 10 }).code, 415);
	assert.equal(A(murat, { dauer_sek: 3600 }, datei).code, 413);
	const r = A(murat, { chance_id: 'abc-123', chance_name: 'Müller GmbH', art: 'termin', modus: 'gespraech', dauer_sek: '95', kontakt_name: '<b>Hans</b>' }, datei);
	assert.equal(r.aktion, 'transkribieren');
	assert.deepEqual([r.kontext.chance_id, r.kontext.art, r.kontext.modus, r.kontext.dauer_sek, r.kontext.name], ['abc-123', 'termin', 'gespraech', 95, 'Murat']);
	const r2 = A(murat, { chance_id: 'böse id;drop', art: 'x', modus: 'y' }, { mimeType: '', fileSize: 5 });
	assert.deepEqual([r2.kontext.chance_id, r2.kontext.art, r2.kontext.modus, r2.kontext.mime], ['', 'anruf', 'diktat', 'audio/webm']);
});
test('Prompts enthalten Wörterbuch und Kontext, verlangen JSON', () => {
	assert.match(D.transkriptionsPrompt(), /Bildungsgutschein/);
	const p = D.bereinigungsPrompt({ modus: 'diktat', art: 'anruf', chance_name: 'Müller GmbH', kontakt_name: 'Hans' }, 'hallo');
	assert.match(p.system, /JSON/); assert.match(p.system, /nichts dazuerfinden/); assert.match(p.user, /Müller GmbH/); assert.match(p.user, /Diktat nach dem Gespräch/);
});
test('Modellantwort robust lesen: Codezaun, Text drumherum, kaputtes JSON', () => {
	const ok = D.llmAntwortLesen('```json\n{"text":"Sauber.","zusammenfassung":"Kurz.","punkte":["a","b"],"naechste_schritte":["Angebot schicken"],"termine":["03.11.2026"]}\n```', 'roh');
	assert.equal(ok.text, 'Sauber.'); assert.equal(ok.bereinigt, true); assert.deepEqual(ok.punkte, ['a', 'b']);
	const mitText = D.llmAntwortLesen('Hier das Ergebnis: {"text":"X","punkte":"einzeln"} Danke', 'roh');
	assert.equal(mitText.text, 'X'); assert.deepEqual(mitText.punkte, ['einzeln']);
	const kaputt = D.llmAntwortLesen('{"text": "unvollständig', 'roh');
	assert.equal(kaputt.text, 'roh'); assert.equal(kaputt.bereinigt, false);
	assert.equal(D.llmAntwortLesen('', 'roh').text, 'roh');
});
test('Kosten nur geschätzt und so gekennzeichnet', () => { const k = D.kostenSchaetzung(600); assert.equal(k.usd, 0.03); assert.match(k.hinweis, /geschätzt/); });
test('Aktivitätstext und Antwort', () => {
	const r = D.antwort('rohtext hier', '{"text":"Herr Müller möchte ein Angebot.","zusammenfassung":"Angebot gewünscht.","punkte":["3 Mitarbeitende"],"naechste_schritte":["Angebot bis Freitag"],"termine":["07.11.2026"]}', { name: 'Murat', modus: 'diktat', art: 'anruf', dauer_sek: 120, chance_id: 'c1' }, '2026-10-29T10:00:00Z');
	assert.equal(r.code, 200); assert.equal(r.antwort.ok, true); assert.equal(r.antwort.roh, 'rohtext hier');
	assert.match(r.antwort.aktivitaet, /🎙️ Diktat von Murat am 29\.10\.2026/); assert.match(r.antwort.aktivitaet, /\*\*Nächste Schritte:\*\*\n- Angebot bis Freitag/); assert.match(r.antwort.aktivitaet, /Wortlaut \(bereinigt\)/);
	assert.equal(r.antwort.modelle.transkription, 'gpt-4o-mini-transcribe'); assert.match(r.antwort.kosten.hinweis, /geschätzt/);
	assert.equal(D.antwort('   ', '', {}, '').code, 422);
	const roh = D.antwort('nur roh', 'kein json', { modus: 'gespraech' }, '2026-10-29T10:00:00Z');
	assert.match(roh.antwort.aktivitaet, /Gesprächsmitschnitt/); assert.match(roh.antwort.aktivitaet, /Rohtranskript/); assert.equal(roh.antwort.bereinigt, false);
	assert.doesNotMatch(roh.antwort.aktivitaet, /KI-bereinigt/);
	assert.match(D.aktivitaetBauen({ text: 'x', bereinigt: true }, {}, 'kein datum'), /🎙️ Diktat, KI-bereinigt/);
});
test('Lange Aufnahme: Stück (teil=1) nur bereinigen, ohne Zusammenfassung', () => {
	const r = A(murat, { teil: '1', pc_ton: '1', modus: 'gespraech', dauer_sek: '300' }, datei);
	assert.equal(r.aktion, 'transkribieren');
	assert.equal(r.kontext.teil, true); assert.equal(r.kontext.pc_ton, true);
	assert.equal(A(murat, {}, datei).kontext.teil, false);
	const p = D.bereinigungsPrompt(r.kontext, 'roh');
	assert.match(p.system, /Abschnitt/); assert.match(p.system, /\{"text"/); assert.doesNotMatch(p.system, /zusammenfassung/);
	const a = D.teilAntwort('roh text', '```json\n{"text":"Sauberer Text."}\n```', r.kontext);
	assert.equal(a.code, 200); assert.equal(a.antwort.teil, true); assert.equal(a.antwort.text, 'Sauberer Text.'); assert.equal(a.antwort.roh, 'roh text'); assert.equal(a.antwort.bereinigt, true);
	const b = D.teilAntwort('roh text', 'kaputt', r.kontext);
	assert.equal(b.antwort.text, 'roh text'); assert.equal(b.antwort.bereinigt, false);
});
test('Lange Aufnahme: aktion=zusammenfassen braucht keine Datei, nur Text', () => {
	assert.equal(A(murat, { aktion: 'zusammenfassen', transkript: '' }, null).code, 400);
	assert.equal(A(murat, { aktion: 'zusammenfassen', transkript: 'x'.repeat(D.MAX_GESAMT_ZEICHEN + 1) }, null).code, 413);
	assert.equal(A(null, { aktion: 'zusammenfassen', transkript: 'Hallo' }, null).code, 401);
	const r = A(murat, { aktion: 'zusammenfassen', transkript: 'Teil eins. Teil zwei.', dauer_sek: '5400', pc_ton: '1', modus: 'gespraech' }, null);
	assert.equal(r.aktion, 'zusammenfassen'); assert.equal(r.kontext.dauer_sek, 5400); assert.equal(r.transkript, 'Teil eins. Teil zwei.');
	const p = D.zusammenfassungsPrompt(r.kontext, r.transkript);
	assert.match(p.system, /NICHT zurück/); assert.match(p.user, /Computerton/); assert.match(p.user, /90 Min/);
	const g = D.gesamtAntwort(r.transkript, JSON.stringify({ zusammenfassung: 'Kurz.', punkte: ['A'], naechste_schritte: ['B'], termine: [] }), r.kontext, '2026-11-24T10:00:00Z');
	assert.equal(g.code, 200); assert.equal(g.antwort.gesamt, true); assert.equal(g.antwort.text, 'Teil eins. Teil zwei.'); assert.equal(g.antwort.zusammengefasst, true);
	assert.match(g.antwort.aktivitaet, /Mitschnitt mit Computerton/); assert.match(g.antwort.aktivitaet, /Kurz\./); assert.match(g.antwort.aktivitaet, /Teil zwei/);
	assert.equal(g.antwort.kosten.usd, 0.27);
	const ohne = D.gesamtAntwort('Text', '', r.kontext, '2026-11-24T10:00:00Z');
	assert.equal(ohne.antwort.zusammengefasst, false); assert.equal(ohne.antwort.text, 'Text');
	assert.equal(D.jsonAusLlm('kein json'), null);
});
test('Stille: Echo des Prompts wird entfernt, Prompt bei PC-Ton neutral', () => {
	assert.equal(D.transkriptSaeubern(D.transkriptionsPrompt()), '', 'nur Echo → leer (= keine Sprache)');
	assert.equal(D.transkriptSaeubern(D.transkriptionsPrompt({ pc_ton: true })), '');
	assert.equal(D.transkriptSaeubern('Hallo zusammen. ' + D.transkriptionsPrompt({ pc_ton: true }) + ' Und weiter geht es.'), 'Hallo zusammen. Und weiter geht es.');
	assert.equal(D.transkriptSaeubern('Wir reden über den Bildungsgutschein und QCG.'), 'Wir reden über den Bildungsgutschein und QCG.', 'echte Begriffe bleiben');
	assert.match(D.transkriptionsPrompt({ pc_ton: true }), /^Deutsche Aufnahme/); assert.match(D.transkriptionsPrompt(), /^Deutsches Vertriebsgespräch/);
});
test('Zusammenfassung: Vorlagen, lange Texte gegliedert, Entscheidungen und offene Fragen', () => {
	assert.deepEqual(Object.keys(D.VORLAGEN), ['meeting', 'vertrieb', 'lernen', 'aufgaben']);
	assert.match(D.zusammenfassungsPrompt({ pc_ton: true }, 'kurz').system, /Meeting-Protokoll/);
	assert.match(D.zusammenfassungsPrompt({}, 'kurz').system, /Vertriebsgespräch/);
	assert.match(D.zusammenfassungsPrompt({ vorlage: 'lernen' }, 'kurz').system, /Lerninhalt/);
	assert.match(D.zusammenfassungsPrompt({}, 'x'.repeat(20000)).system, /6 bis 12 Sätze/);
	assert.match(D.zusammenfassungsPrompt({}, 'kurz').system, /3 bis 6 Sätze/);
	const k = A(murat, { aktion: 'zusammenfassen', transkript: 'Text.', diktat_id: ID('b'), vorlage: 'lernen' }, null).kontext;
	assert.equal(k.diktat_id, ID('b')); assert.equal(k.vorlage, 'lernen');
	assert.equal(A(murat, { aktion: 'zusammenfassen', transkript: 'Text.', vorlage: 'quatsch' }, null).kontext.vorlage, '');
	const g = D.gesamtAntwort('Text.', JSON.stringify({ zusammenfassung: 'Kurz.', entscheidungen: ['A wird gemacht'], offene_fragen: ['Wann?'], naechste_schritte: ['B'] }), k, '2026-11-24T10:00:00Z');
	assert.deepEqual(g.antwort.entscheidungen, ['A wird gemacht']); assert.deepEqual(g.antwort.offene_fragen, ['Wann?']); assert.equal(g.antwort.vorlage, 'lernen');
	assert.match(g.antwort.aktivitaet, /\*\*Entscheidungen:\*\*\n- A wird gemacht/); assert.match(g.antwort.aktivitaet, /\*\*Offene Fragen:\*\*/);
});

// ===== Ablage: Aufträge über C_DataBase =====
test('Ablage, Supabase: dieselben PostgREST-Anfragen wie die bisherige Fassung (vertrieb/lib/diktat.js)', () => {
	const S = (ich, f) => j(D.anfrage(SB.dataBase, ich, f, null, 'JETZT'));
	const id = ID('a'), zeile = 'team_diktate?diktat_id=eq.' + id + '&mitglied_id=eq.m_murat&geloescht_am=is.null';
	assert.deepEqual(S(murat, { aktion: 'liste' }).db, { methode: 'GET', pfad: 'team_diktate?select=diktat_id,erstellt,titel,art,modus,pc_ton,dauer_sek,ziel,chance_id,zusammenfassung,vorschau,ki_lesen&mitglied_id=eq.m_murat&geloescht_am=is.null&order=erstellt.desc&limit=200' });
	assert.equal(S(murat, { aktion: 'lesen', diktat_id: id }).db.pfad, 'team_diktate?select=*&diktat_id=eq.' + id + '&mitglied_id=eq.m_murat&geloescht_am=is.null');
	assert.deepEqual(S(murat, { aktion: 'ki', diktat_id: id, ki_lesen: '1' }).db, { methode: 'PATCH', pfad: zeile, body: { ki_lesen: true, geaendert: 'JETZT' }, kopf: { Prefer: 'return=representation' } });
	assert.equal(S(murat, { aktion: 'loeschen', diktat_id: id }).db.pfad, zeile);
	assert.equal(S(agent, { aktion: 'ki_liste' }).db.pfad, 'team_diktate_ki?select=diktat_id,von,erstellt,titel,ziel,dauer_sek,zusammenfassung&order=erstellt.desc&limit=50');
	assert.equal(S(agent, { aktion: 'ki_lesen', diktat_id: id }).db.pfad, 'team_diktate_ki?select=*&diktat_id=eq.' + id);
	const k = A(murat, { aktion: 'zusammenfassen', transkript: 'Text.' }, null).kontext;
	const neu = j(D.speichernAuftrag(SB.dataBase, { text: 'Text.' }, k, 'JETZT'));
	assert.deepEqual([neu.methode, neu.pfad, neu.kopf.Prefer, neu.body.mitglied_id], ['POST', 'team_diktate', 'return=representation', 'm_murat']);
	const erg = j(D.speichernAuftrag(SB.dataBase, { zusammenfassung: 'Z' }, { ...k, diktat_id: id }, 'JETZT'));
	assert.deepEqual([erg.methode, erg.pfad, erg.body.text], ['PATCH', zeile, undefined]);
	// echte Sperre: alles mit „leer“ bzw. aendernWo ist bis zum Test gegen Supabase gesperrt
	const echt = vm.runInNewContext(libFuer('supabase') + '\n({ C_Diktat, dataBase })', { encodeURIComponent });
	assert.throws(() => echt.C_Diktat.anfrage(echt.dataBase, murat, { aktion: 'liste' }, null), e => /^VORLÄUFIG gesperrt/.test(e.message));
});
test('Ablage, PostgreSQL: nur eigene Aufnahmen, Liste ohne ganzen Text, falsche ID abgewiesen', () => {
	const liste = A(murat, { aktion: 'liste' }, null);
	assert.deepEqual([liste.aktion, liste.art, liste.db.art, liste.db.tab], ['db', 'liste', 'lesen', 'team_diktate']);
	assert.ok(!liste.db.spalten.includes('text') && !liste.db.spalten.includes('roh'), 'Liste lädt nicht den ganzen Text');
	assert.match(liste.db.sql, /WHERE "mitglied_id" = \$1 AND "geloescht_am" IS NULL ORDER BY "erstellt" DESC LIMIT 200$/);
	assert.equal(A(murat, { aktion: 'lesen', diktat_id: 'dk_x; drop' }, null).code, 400);
	const ki = A(murat, { aktion: 'ki', diktat_id: ID('a'), ki_lesen: '1' }, null);
	assert.deepEqual([ki.db.art, ki.db.zurueck, ki.db.body.ki_lesen], ['aendernWo', true, true]);
	assert.equal(A(murat, { aktion: 'ki', diktat_id: ID('a'), ki_lesen: '0' }, null).db.body.ki_lesen, false);
	const zu = A(murat, { aktion: 'zuordnen', diktat_id: ID('a'), ziel: 'Müller GmbH', chance_id: 'c-1', text: 'Gegengelesen.' }, null);
	assert.deepEqual([zu.db.body.ziel, zu.db.body.chance_id, zu.db.body.text], ['Müller GmbH', 'c-1', 'Gegengelesen.']);
	assert.equal(A(murat, { aktion: 'zuordnen', diktat_id: ID('a'), ziel: 'nur kopiert' }, null).db.body.text, undefined, 'ohne Text bleibt der gespeicherte');
	const weg = A(murat, { aktion: 'loeschen', diktat_id: ID('a') }, null);
	assert.equal(weg.db.body.text, ''); assert.equal(weg.db.body.roh, ''); assert.equal(weg.db.body.ki_lesen, false); assert.ok(weg.db.body.geloescht_am);
	assert.equal(A(null, { aktion: 'liste' }, null).code, 401);
	assert.equal(A({ ...murat, rolle: 'team' }, { aktion: 'liste' }, null).code, 403);
	// KI-Agenten: nur die Sicht team_diktate_ki
	assert.equal(A(agent, {}, datei).code, 403, 'Agenten nehmen nichts auf');
	assert.equal(A(agent, { aktion: 'liste' }, null).code, 403, 'keine eigene Ablage');
	assert.equal(A(agent, { aktion: 'ki_liste' }, null).db.tab, 'team_diktate_ki');
	assert.equal(A(agent, { aktion: 'ki_lesen' }, null).code, 400);
	assert.equal(A({ ...agent, status: 'gesperrt' }, { aktion: 'ki_liste' }, null).code, 401);
	assert.equal(A(murat, { aktion: 'ki_liste' }, datei).aktion, 'transkribieren', 'Menschen nutzen ihre eigene Liste');
});
test('Ablage gegen PostgreSQL (PGlite): speichern, Liste, lesen, KI-Haken, zuordnen, neu zusammenfassen, löschen, KI-Sicht', async t => {
	if (!pg) return t.skip(grund);
	const timo = { ...murat, mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin' };
	const db = async (ich, f) => { const r = A(ich, f, null); return j(D.dbAntwort(r.art, await lauf(r.db))); };
	// speichern
	const k = A(murat, { aktion: 'zusammenfassen', transkript: 'Text eins.', roh: 'text eins', dauer_sek: '3720', pc_ton: '1', modus: 'gespraech', ki_lesen: '1', chance_name: 'Müller GmbH', chance_id: 'c-1' }, null).kontext;
	assert.equal(D.titel(k), '🖥️ Mitschnitt mit Computerton · Müller GmbH (62 Min.)');
	const g = D.gesamtAntwort('Text eins.', '{"zusammenfassung":"Kurz.","entscheidungen":["E"]}', k, '2026-11-24T10:00:00Z');
	const ok = D.gespeichertAntwort({ ...g, db: {} }, await lauf(D.speichernAuftrag(PG.dataBase, g.antwort, k, '2026-12-03T10:00:00Z')));
	assert.equal(ok.db, undefined); assert.equal(ok.antwort.gespeichert, true); assert.match(ok.antwort.diktat_id, D.ID);
	const id = ok.antwort.diktat_id;
	const k2 = A(timo, { aktion: 'zusammenfassen', transkript: 'Timos Text.' }, null).kontext;
	const t2 = D.gespeichertAntwort(D.gesamtAntwort('Timos Text.', '', k2, ''), await lauf(D.speichernAuftrag(PG.dataBase, { text: 'Timos Text.' }, k2, '2026-12-03T10:00:00Z')));
	// Liste: nur eigene, mit Vorschau, ohne ganzen Text
	let r = await db(murat, { aktion: 'liste' });
	assert.equal(r.code, 200);
	assert.deepEqual(r.antwort.diktate.map(z => [z.diktat_id, z.ki_lesen, z.pc_ton, z.dauer_sek, z.vorschau, z.zusammenfassung]), [[id, true, true, 3720, 'Text eins.', 'Kurz.\n\nEntscheidungen: E']]);
	assert.equal((await db(timo, { aktion: 'liste' })).antwort.diktate[0].diktat_id, t2.antwort.diktat_id);
	// lesen: eigene ja, fremde nicht
	r = await db(murat, { aktion: 'lesen', diktat_id: id });
	assert.deepEqual([r.code, r.antwort.diktat.text, r.antwort.diktat.roh, r.antwort.diktat.ziel], [200, 'Text eins.', 'text eins', 'Müller GmbH']);
	assert.equal((await db(timo, { aktion: 'lesen', diktat_id: id })).code, 404);
	assert.equal((await db(timo, { aktion: 'ki', diktat_id: id, ki_lesen: '0' })).code, 404, 'fremde Aufnahme nicht änderbar');
	// KI-Sicht: freigegeben mit Namen
	r = await db(agent, { aktion: 'ki_liste' });
	assert.deepEqual(r.antwort.diktate.map(z => [z.diktat_id, z.von]), [[id, 'Murat']]);
	assert.equal((await db(agent, { aktion: 'ki_lesen', diktat_id: id })).antwort.diktat.text, 'Text eins.');
	r = await db(murat, { aktion: 'ki', diktat_id: id, ki_lesen: '0' });
	assert.deepEqual([r.code, r.antwort.ki_lesen, r.antwort.geloescht], [200, false, false]);
	assert.equal((await db(agent, { aktion: 'ki_lesen', diktat_id: id })).code, 404, 'nach Abhaken nicht mehr für die KI');
	// zuordnen mit gegengelesenem Text
	r = await db(murat, { aktion: 'zuordnen', diktat_id: id, ziel: 'Bäckerei Sonne', chance_id: 'c-2', text: 'Gegengelesen.' });
	assert.deepEqual([r.code, r.antwort.ziel], [200, 'Bäckerei Sonne']);
	assert.equal((await db(murat, { aktion: 'lesen', diktat_id: id })).antwort.diktat.text, 'Gegengelesen.');
	// neu zusammenfassen: vorhandene Zeile ergänzen, Text bleibt
	const kn = A(murat, { aktion: 'zusammenfassen', transkript: 'Gegengelesen.', diktat_id: id, vorlage: 'aufgaben' }, null).kontext;
	const gn = D.gesamtAntwort('Gegengelesen.', '{"zusammenfassung":"Neu.","punkte":["P"]}', kn, '');
	const an = D.gespeichertAntwort(gn, await lauf(D.speichernAuftrag(PG.dataBase, gn.antwort, kn, '2026-12-03T11:00:00Z')));
	assert.deepEqual([an.antwort.gespeichert, an.antwort.diktat_id], [true, id]);
	r = await db(murat, { aktion: 'lesen', diktat_id: id });
	assert.deepEqual([r.antwort.diktat.zusammenfassung, r.antwort.diktat.punkte, r.antwort.diktat.text], ['Neu.', ['P'], 'Gegengelesen.']);
	assert.equal((await db(murat, { aktion: 'liste' })).antwort.diktate.length, 1, 'keine zweite Zeile');
	// fremde Aufnahme neu zusammenfassen: nichts gespeichert, Hinweis
	const fremd = D.gespeichertAntwort(gn, await lauf(D.speichernAuftrag(PG.dataBase, gn.antwort, { ...kn, mitglied_id: 'm_timo' }, '')));
	assert.equal(fremd.antwort.gespeichert, false);
	// löschen: Inhalt weg, aus der Liste verschwunden
	r = await db(murat, { aktion: 'loeschen', diktat_id: id });
	assert.deepEqual([r.code, r.antwort.geloescht], [200, true]);
	assert.deepEqual((await db(murat, { aktion: 'liste' })).antwort.diktate, []);
	assert.equal((await db(murat, { aktion: 'lesen', diktat_id: id })).code, 404);
	const roh = (await pg.query('select text, roh, titel from team_diktate where diktat_id = $1', [id])).rows[0];
	assert.deepEqual(roh, { text: '', roh: '', titel: '(gelöscht)' });
});
test('Ablage: Fehler der Datenbank verständlich, Text kommt trotzdem an', async t => {
	const fehlt = { ok: false, zeilen: [], wert: null, fehler: 'relation "team_diktate" does not exist', status: 0, code: null };
	assert.match(D.dbAntwort('liste', fehlt).antwort.fehler, /team_diktate\.sql/);
	assert.match(D.dbAntwort('liste', { ok: false, fehler: 'x', code: 'PGRST205', status: 404 }).antwort.fehler, /team_diktate\.sql/);
	assert.match(D.dbAntwort('liste', { ok: false, fehler: 'connect ECONNREFUSED', status: 0 }).antwort.fehler, /nicht erreichbar \(connect ECONNREFUSED\)/);
	assert.equal(D.dbAntwort('liste', fehlt).code, 502);
	const g = D.gesamtAntwort('Text eins.', '', {}, '');
	const r = D.gespeichertAntwort({ ...g, db: {} }, fehlt);
	assert.equal(r.antwort.gespeichert, false); assert.match(r.antwort.hinweis, /Tabelle team_diktate fehlt/); assert.equal(r.antwort.text, 'Text eins.');
	assert.doesNotMatch(D.gespeichertAntwort(g, { ok: false, fehler: 'VORLÄUFIG gesperrt' }).antwort.hinweis, /fehlt/);
	if (!pg) return t.skip(grund);
	// echter Fehler von PostgreSQL: Tabelle unbekannt
	const e = await lauf({ sql: 'select * from team_diktate_gibts_nicht', params: [] });
	assert.equal(e.ok, false);
});

// ===== Nachbildung für den Testserver =====
test('Nachbildung (vertrieb/dev/mock.mjs): Aufnahme speichern, Liste, löschen', () => {
	DIKTATE.length = 0;
	const mitglieder = [{ ...murat, token: 't1' }];
	const mp = felder => ({ felder: { token: 't1', ...felder }, datei: null });
	const [c, a] = diktatAntwortMock({ felder: { token: 't1' }, datei: { mimeType: 'audio/webm', fileSize: 10, fileName: 'a.webm' } }, mitglieder, Date.parse('2026-12-03T10:00:00Z'));
	assert.deepEqual([c, a.gespeichert, a.testadapter], [200, true, true]);
	let [c2, l] = diktatAntwortMock(mp({ aktion: 'liste' }), mitglieder, Date.now());
	assert.deepEqual([c2, l.diktate.length, l.diktate[0].diktat_id], [200, 1, a.diktat_id]);
	assert.equal(diktatAntwortMock(mp({ aktion: 'loeschen', diktat_id: a.diktat_id }), mitglieder, Date.now())[1].geloescht, true);
	[c2, l] = diktatAntwortMock(mp({ aktion: 'liste' }), mitglieder, Date.now());
	assert.deepEqual(l.diktate, []);
});

// ===== Workflow im Simulator =====
const TOK = { murat: 'a'.repeat(32), timo: 'b'.repeat(32), agent: 'c'.repeat(32), anna: 'd'.repeat(32) };
const AUDIO = { datei: { mimeType: 'audio/webm', fileSize: 120000, fileName: 'aufnahme.webm', data: 'AAAA' } };
// OpenAI-Antworten (der HTTP-Knoten liefert mit fullResponse { statusCode, body } mit body als Objekt)
const OPENAI = {
	'Transkribieren (OpenAI)': () => [{ text: 'also ich hab grad mit herrn müller telefoniert' }],
	'Bereinigen und zusammenfassen (OpenAI)': () => [{ choices: [{ message: { content: JSON.stringify({ text: 'Ich habe gerade mit Herrn Müller telefoniert.', zusammenfassung: 'Telefonat mit Müller.', punkte: ['P'], naechste_schritte: [], termine: [] }) } }] }]
};
const genDatei = v => new URL('../n8n/' + VARIANTEN[v].gen, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

test('Workflow PostgreSQL (PGlite): Aufnahme → gespeichert, Liste, KI-Agent, Stück ohne Speichern, falscher Token', async t => {
	if (!pg) return t.skip(grund);
	const wf = workflowLaden(genDatei('postgre'));
	const lauf = (wer, felder, mitAudio) => ausfuehren(wf, { body: { token: TOK[wer] || 'kaputt', ...felder }, binaer: mitAudio ? AUDIO : null, antworten: OPENAI,
		datenbank: async (sql, params) => (await pg.query(sql, params)).rows });
	let r = await lauf('timo', { art: 'anruf', modus: 'diktat', dauer_sek: '42', chance_id: 'c-9', chance_name: 'Müller GmbH', ki_lesen: '1' }, true);
	assert.equal(r.code, 200, JSON.stringify(r.antwort));
	assert.deepEqual([r.antwort.text, r.antwort.zusammenfassung, r.antwort.gespeichert], ['Ich habe gerade mit Herrn Müller telefoniert.', 'Telefonat mit Müller.', true]);
	assert.match(r.anfragen[0].sql, /FROM "team_mitglieder" WHERE "token" = \$1/);
	const id = r.antwort.diktat_id;
	assert.match(id, D.ID);
	r = await lauf('timo', { aktion: 'liste' });
	assert.equal(r.code, 200); assert.ok(r.antwort.diktate.some(z => z.diktat_id === id && z.ziel === 'Müller GmbH'));
	r = await lauf('agent', { aktion: 'ki_lesen', diktat_id: id });
	assert.deepEqual([r.code, r.antwort.diktat.von, r.antwort.diktat.roh], [200, 'Timo', 'also ich hab grad mit herrn müller telefoniert']);
	// neu zusammenfassen mit Vorlage (Feld vorlage kommt vom Portal durch)
	r = await lauf('timo', { aktion: 'zusammenfassen', transkript: 'Ich habe gerade mit Herrn Müller telefoniert.', diktat_id: id, vorlage: 'aufgaben' });
	assert.deepEqual([r.code, r.antwort.vorlage, r.antwort.gespeichert, r.antwort.diktat_id], [200, 'aufgaben', true, id]);
	// Stück einer langen Aufnahme: nichts gespeichert
	const vorher = (await pg.query('select count(*)::int as n from team_diktate')).rows[0].n;
	r = await lauf('timo', { teil: '1', pc_ton: '1', dauer_sek: '60' }, true);
	assert.deepEqual([r.code, r.antwort.teil, r.antwort.gespeichert], [200, true, undefined]);
	assert.equal((await pg.query('select count(*)::int as n from team_diktate')).rows[0].n, vorher);
	assert.equal((await lauf('kaputt', { aktion: 'liste' })).code, 401);
	assert.equal((await lauf('anna', { aktion: 'liste' })).code, 403);
	r = await lauf('timo', { aktion: 'loeschen', diktat_id: id });
	assert.deepEqual([r.code, r.antwort.geloescht], [200, true]);
});
test('Workflow PostgreSQL: Datenbank nicht erreichbar → 503 statt „Keine Verbindung“', async () => {
	const wf = workflowLaden(genDatei('postgre'));
	const r = await ausfuehren(wf, { body: { token: TOK.timo, aktion: 'liste' }, antworten: OPENAI, datenbank: async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:5432'); } });
	assert.equal(r.code, 503); assert.equal(r.antwort.grund, 'datenbank_nicht_erreichbar');
});
test('Workflow Supabase: gleiche Anfragen wie bisher (Sperre im Test aufgehoben), echte Datei bis zum Test gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'diktat-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const timo = { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' };
	const antworten = { ...OPENAI, 'Mitglied prüfen': () => [timo], 'Diktate (Datenbank)': r => r.methode === 'POST' ? [{ diktat_id: ID('e') }] : [] };
	let r = await ausfuehren(wf, { body: { token: TOK.timo }, binaer: AUDIO, antworten });
	assert.deepEqual([r.code, r.antwort.gespeichert, r.antwort.diktat_id], [200, true, ID('e')]);
	const sp = r.anfragen.find(a => a.knoten === 'Diktate (Datenbank)');
	assert.deepEqual([sp.methode, sp.url, sp.prefer], ['POST', 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_diktate', 'return=representation']);
	r = await ausfuehren(wf, { body: { token: TOK.timo, aktion: 'liste' }, antworten });
	assert.equal(r.anfragen[1].url, 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/team_diktate?select=diktat_id,erstellt,titel,art,modus,pc_ton,dauer_sek,ziel,chance_id,zusammenfassung,vorschau,ki_lesen&mitglied_id=eq.m_timo&geloescht_am=is.null&order=erstellt.desc&limit=200');
	assert.deepEqual([r.code, r.antwort.diktate], [200, []]);
	// echte Datei: bis zum Test gegen Supabase gesperrt
	const echt = workflowLaden(genDatei('supabase'));
	r = await ausfuehren(echt, { body: { token: TOK.timo, aktion: 'liste' }, antworten });
	assert.equal(r.code, 500); assert.match(r.antwort.fehler, /^VORLÄUFIG gesperrt/);
});

test('Eingebetteter Code läuft ohne URL und require, n8n-Dateien sind aktuell, Einstellungen wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_Diktat.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, RegExp, Date, isNaN });
	vm.runInContext(lib + '\nthis.K = C_Diktat;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(kiste.K.antwort('roh', '', {}, '2026-12-03T10:00:00Z').code, 200);
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-diktat');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_Diktat eingebettet');
		assert.match(gen, new RegExp("path: '" + v.webhook + "'")); assert.match(gen, /newCredential\('OpenAI account'\)/);
		assert.doesNotMatch(gen, /sk-[A-Za-z0-9]{10,}|service_role|eyJ[\w-]{20,}/, 'kein Schlüssel in der Datei');
	}
	assert.ok(!/require\(|crypto/.test(lib));
	// Datenschutz: erfolgreiche Ausführungen (mit Audio) speichert n8n nicht
	assert.equal(EINSTELLUNGEN.saveDataSuccessExecution, 'none');
});

test('Portal: Adresse je Datenbank aus konfig.js', () => {
	const html = readFileSync(new URL('../../docs/team/index.html', import.meta.url), 'utf8');
	assert.match(html, /const DIKTAT_API = WH\.diktat\.url;/);
	const mit = db => vm.runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8').replace(/^\tconst DATENBANK = '[a-z]+';/m, "\tconst DATENBANK = '" + db + "';") + '\n;teamPortalKonfig()');
	assert.equal(mit('supabase').n8n.webhooks.diktat.url, 'https://n8n.hm-storage.de/webhook/team-diktat');
	assert.equal(mit('postgre').n8n.webhooks.diktat.url, 'https://n8n.hm-storage.de/webhook/team-diktat-pg');
});

test('Weiche: Aufruf der nicht gewählten Variante bekommt 409, fehlende Wahl 503 und Abbruch', async () => {
	await webhookWeichePruefen(sdkBauen, { body: { token: 'ab'.repeat(16), aktion: 'liste', daten: {} }, kontext: { $execution: { mode: 'webhook' } } }, { name: 'diktat-weiche' });
});

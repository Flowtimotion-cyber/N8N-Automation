// Tests für den Workflow „KOM: WhatsApp Antwort (Workflow B)“ in beiden Varianten (team/n8n/bauen-wa-antwort.mjs).
// Start: npm run test:team:wa-antwort
//   1. Gleichheit mit der Live-Fassung: Die bisherige SDK-Datei (kommunikation/n8n/wa-antwort.workflow.gen.js, entspricht live bis auf
//      crm_test und onError am Team-Kontakt) und die neue Supabase-Variante laufen im Simulator mit denselben gespielten Antworten;
//      alle Anfragen nach außen (Datenbank, OpenAI, WhatsApp, Portal-Assistent, Telegram, Twenty) müssen gleich sein.
//   2. PostgreSQL (PGlite): Workflow A → Workflow B hintereinander, mit dem echten Schema; Twenty bleibt aus (crm_aus).
// Gesendet wird nichts: OpenAI, WhatsApp, Telegram und Twenty werden gespielt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHmac } from 'node:crypto';
import { sdkBauen, VARIANTEN } from '../n8n/bauen-wa-antwort.mjs';
import { VARIANTEN as VARIANTEN_A } from '../n8n/bauen-wa-eingang.mjs';
import { PNID } from '../n8n/bauen-wa-inbox.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';
import { mitWahl } from './weiche-hilfen.mjs';

const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const TMP = mkdtempSync(join(tmpdir(), 'wa-antwort-test-'));
const laden = (name, quelle) => { writeFileSync(join(TMP, name), quelle); return workflowLaden(join(TMP, name)); };

// Feste Zeit in den Code-Knoten (Nachbereitung, CRM), damit beide Läufe vergleichbar sind
const JETZT = Date.parse('2026-12-04T15:00:00Z');
class FesteZeit extends Date { constructor(...a) { super(...(a.length ? a : [JETZT])); } static now() { return JETZT; } }
const kontext = { Date: FesteZeit };

const ki = obj => [{ choices: [{ message: { content: JSON.stringify(obj) } }] }];
const nachricht = (wa, text, extra = {}) => ({ art: 'nachricht', kanal: 'whatsapp', konversation_id: 'wa:' + wa, kontakt_extern: wa, kontakt_name: 'Test Kontakt', telefon_e164: '+' + wa,
	nachricht_id: 'wamid.' + wa + '.' + text.length, antwort_auf: null, typ: 'text', text, medien: null, quelle: null, zeit: '2026-12-04T14:59:00.000Z', ...extra });

// ===== 1. Gleichheit mit der Live-Fassung =====
// Anfrage vergleichbar machen: Adresse ohne Reihenfolge der Angaben (und ohne select=*), Body als Objekt
const normal = a => {
	const [basis, q = ''] = String(a.url || '').split('?');
	const teile = decodeURIComponent(q).split('&').filter(x => x && x !== 'select=*').sort();
	let body = a.body;
	try { body = typeof body === 'string' ? JSON.parse(body) : body; } catch (e) {}
	// GET ohne Body: die SDK-Fassung hat keinen, die Datenbank-Knoten einen leeren
	if (body && typeof body === 'object' && !Array.isArray(body) && !Object.keys(body).length) body = undefined;
	return { knoten: a.knoten, methode: a.methode, url: basis + (teile.length ? '?' + teile.join('&') : ''), body, chatId: a.chatId, text: a.text };
};
const nachAussen = r => r.anfragen.map(normal);

// Gespielte Gegenstellen; db = Antworten der Datenbank je Knoten (Liste von Zeilen bzw. ein Objekt für Funktionen)
const gegenstellen = (db, extra = {}) => ({
	'Team-Kontakt': () => [db.team || {}],
	'Konversation laden': () => db.konv ? [db.konv] : [],
	'Verlauf laden': () => db.verlauf || [],
	'Bot-Wissen laden': () => [{ schluessel: 'wa_prompt', wert: 'PROMPT' }, { schluessel: 'wa_wissen', wert: 'WISSEN' }],
	'Team-Zugang': () => [{ token: 'a'.repeat(32) }],
	'Portal-Assistent fragen': () => [{ ok: true, text: 'Die **Antwort** aus dem Portal.' }],
	'Ansicht setzen': () => [{}],
	'Modus nochmal prüfen': () => [{ modus: (db.konv || {}).modus || 'ki' }],
	'KI fragen': () => db.ki || ki({ antwort: 'Gern helfe ich dir.', marke: 'momentum', zusammenfassung: 'Interesse an Schulung', uebergabe: false }),
	'WhatsApp senden': () => [{ messages: [{ id: 'wamid.aus.1' }] }],
	'Ausgang speichern': () => [{ neu: true }],
	'Konversation aktualisieren': () => [{}],
	'KI pausieren': () => [{ ok: true }],
	'CRM-Stand speichern': () => [{}],
	'CRM-Fehler speichern': () => [{}],
	'Twenty: Person suchen': () => [{ data: { people: [] } }],
	'Twenty: Person speichern': () => [{ data: { createPerson: { id: 'p-1' } } }],
	'Twenty: Chancen der Person': () => [{ data: { opportunities: [] } }],
	'Twenty: Chance speichern': () => [{ data: { createOpportunity: { id: 'o-1' } } }],
	'Twenty: Notiz anlegen': () => [{ data: { createNote: { id: 'n-1' } } }],
	'Twenty: Notiz verknüpfen': () => [{ data: { createNoteTarget: { id: 't-1' } } }],
	'Twenty: Notizen der Chance': () => [{ data: { noteTargets: [] } }],
	'Twenty: Chance fortschreiben': () => [{ data: { updateOpportunity: { id: 'o-1' } } }],
	'Twenty: Notiz fortschreiben': () => [{ data: { updateNote: { id: 'n-1' } } }],
	...extra
});

const FAELLE = {
	'Kunde, Erstkontakt nur Gruß (feste Begrüßung)': { items: [{ nachricht: nachricht('4915100000001', 'Hallo'), eingang: { neu: true, erstkontakt: true } }], db: { konv: { konversation_id: 'wa:4915100000001', modus: 'ki' } } },
	'Kunde, Frage → KI → Antwort, neu in der Pipeline (Twenty)': { items: [{ nachricht: nachricht('4915100000002', 'Was kostet eine Schulung für 10 Leute?'), eingang: { neu: true, erstkontakt: true } }], db: { konv: { konversation_id: 'wa:4915100000002', modus: 'ki' } } },
	'Kunde wünscht Menschen → Übergabe, Bot pausiert, Telegram': { items: [{ nachricht: nachricht('4915100000003', 'Bitte ruft mich an'), eingang: { neu: true, erstkontakt: false } }],
		db: { konv: { konversation_id: 'wa:4915100000003', modus: 'ki', twenty_chance_id: 'o-9', crm_notiz_id: 'n-9', zusammenfassung: 'alt' }, ki: ki({ antwort: 'Ich gebe dich an Karsten weiter.', marke: 'momentum', uebergabe: true, uebergabe_grund: 'Rückruf', zusammenfassung: 'Rückruf gewünscht' }) } },
	'Mensch hat übernommen → still': { items: [{ nachricht: nachricht('4915100000004', 'Noch eine Frage'), eingang: { neu: true } }], db: { konv: { konversation_id: 'wa:4915100000004', modus: 'mensch' } } },
	'Teammitglied fragt → Portal-Assistent': { items: [{ nachricht: nachricht('4915100000005', 'Wann ist das nächste Teamtreffen?'), eingang: { neu: true } }], db: { team: { mitglied_id: 'm_ben', name: 'Ben' }, konv: { konversation_id: 'wa:4915100000005', modus: 'ki' } } },
	'Teammitglied /kunde → Ansicht umschalten': { items: [{ nachricht: nachricht('4915100000006', '/kunde'), eingang: { neu: true } }], db: { team: { mitglied_id: 'm_ben', name: 'Ben' }, konv: { konversation_id: 'wa:4915100000006', modus: 'ki' } } },
	'Teammitglied /team → Ansicht zurück': { items: [{ nachricht: nachricht('4915100000007', '/team'), eingang: { neu: true } }], db: { team: { mitglied_id: 'm_ben', name: 'Ben' }, konv: { konversation_id: 'wa:4915100000007', modus: 'ki', ansicht: 'kunde' } } },
	'Neuere Nachricht folgt → still': { items: [{ nachricht: nachricht('4915100000008', 'Teil 1'), eingang: { neu: true } }], db: { konv: { konversation_id: 'wa:4915100000008', modus: 'ki' }, verlauf: [{ nachricht_id: 'wamid.spaeter', richtung: 'ein', zeit: '2026-12-04T14:59:30.000Z' }] } }
};

test('Gleichheit mit der Live-Fassung: dieselben Anfragen nach außen in allen Wegen', async () => {
	const alt = workflowLaden(pfad('../../kommunikation/n8n/wa-antwort.workflow.gen.js'));
	const neu = laden('sb.gen.js', sdkBauen('supabase', { ungetestetErlauben: true }));
	for (const [name, f] of Object.entries(FAELLE)) {
		const lauf = wf => ausfuehren(wf, { start: 'Start', items: f.items, antworten: gegenstellen(f.db), kontext });
		const a = nachAussen(await lauf(alt)), n = nachAussen(await lauf(neu));
		// live steht crm_test auf true, die bisherige SDK-Datei auf false: wirkt nur für Teammitglieder und den Testmodus (hier nicht)
		assert.deepEqual(n, a, name);
		assert.ok(a.length >= 3, name + ': Anfragen gesehen');
	}
	// Twenty: angelegt wird nur beim Kunden mit KI-Antwort; bei Übergabe wird fortgeschrieben
	const lauf = async f => nachAussen(await ausfuehren(neu, { start: 'Start', items: FAELLE[f].items, antworten: gegenstellen(FAELLE[f].db), kontext })).map(x => x.knoten);
	assert.ok((await lauf('Kunde, Frage → KI → Antwort, neu in der Pipeline (Twenty)')).includes('Twenty: Chance speichern'));
	assert.ok((await lauf('Kunde wünscht Menschen → Übergabe, Bot pausiert, Telegram')).includes('Twenty: Chance fortschreiben'));
	assert.deepEqual(await lauf('Mensch hat übernommen → still'), ['Team-Kontakt', 'Konversation laden', 'Verlauf laden']);
});

test('Twenty-Fehler gehen wie live in „CRM-Fehler vermerken“', async () => {
	const alt = workflowLaden(pfad('../../kommunikation/n8n/wa-antwort.workflow.gen.js'));
	const neu = laden('sb2.gen.js', sdkBauen('supabase', { ungetestetErlauben: true }));
	const f = FAELLE['Kunde, Frage → KI → Antwort, neu in der Pipeline (Twenty)'];
	const extra = { 'Twenty: Chance speichern': () => [{ $fehler: 'Twenty nicht erreichbar' }] };
	const lauf = wf => ausfuehren(wf, { start: 'Start', items: f.items, antworten: gegenstellen(f.db, extra), kontext });
	const a = nachAussen(await lauf(alt)), n = nachAussen(await lauf(neu));
	assert.deepEqual(n, a);
	const fehler = n.find(x => x.knoten === 'CRM-Fehler speichern');
	assert.match(fehler.body.crm_fehler, /anlegen: .*Twenty nicht erreichbar/);
});

test('n8n-Dateien sind aktuell, Twenty in der PostgreSQL-Variante aus, Supabase-Variante gesperrt', async () => {
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-wa-antwort');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|EAA[A-Za-z0-9]{20,}|sk-[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
		assert.equal(/"crm_aus"/.test(gen), v.crmAus, kennung + ': crm_aus');
	}
	const echt = workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen));
	const f = FAELLE['Kunde, Erstkontakt nur Gruß (feste Begrüßung)'];
	await assert.rejects(ausfuehren(echt, { start: 'Start', items: f.items, antworten: gegenstellen(f.db), kontext }), /VORLÄUFIG gesperrt/);
});

// ===== 2. PostgreSQL: Workflow A → Workflow B =====
const SECRET = 'test-app-secret-nur-fuer-tests';
const webhook = value => ({ object: 'whatsapp_business_account', entry: [{ id: '1681755303343172', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: PNID }, ...value } }] }] });
const textNachricht = (wa, id, text, name = 'Test Anna') => webhook({ contacts: [{ profile: { name }, wa_id: wa }], messages: [{ from: wa, id, timestamp: String(Math.floor(JETZT / 1000)), type: 'text', text: { body: text } }] });

test('PostgreSQL (PGlite): Nachricht über A und B – Begrüßung, KI-Antwort, Übergabe, Team, ohne Twenty', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.query("insert into kom_einstellungen (schluessel, wert) values ('wa_app_secret', $1), ('wa_prompt', 'PROMPT'), ('wa_wissen', 'WISSEN') on conflict (schluessel) do update set wert = excluded.wert", [SECRET]);
	await pg.exec(`insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token, telefon, whatsapp_ok) values ('m_ben', 'Ben Test', 'dozent', 'aktiv', 'mensch', '${'e'.repeat(32)}', '+490000000003', true)
		on conflict (mitglied_id) do update set telefon = excluded.telefon, whatsapp_ok = excluded.whatsapp_ok, token = excluded.token`);
	const datenbank = async (sql, params) => (await pg.query(sql, params)).rows;
	const A = workflowLaden(pfad('../n8n/' + VARIANTEN_A.postgre.gen));
	const B = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	// A mit signierter Nachricht, dann B mit dem, was A weitergibt
	const durch = async (body, antworten = {}) => {
		const roh = JSON.stringify(body);
		const a = await mitWahl(ausfuehren)(A, { start: 'WA Eingang (POST)', headers: { 'x-hub-signature-256': 'sha256=' + createHmac('sha256', SECRET).update(roh).digest('hex') },
			binaer: { data: { data: Buffer.from(roh).toString('base64') } }, body, datenbank });
		assert.equal(a.code, 200);
		const start = a.anfragen.find(x => x.knoten === 'Workflow B starten');
		if (!start) return null;
		return ausfuehren(B, { start: 'Start', items: start.items, antworten: gegenstellen({}, { 'Team-Kontakt': undefined, ...antworten }), datenbank, kontext });
	};
	const raus = r => r.anfragen.filter(x => !x.sql).map(x => x.knoten);

	// 1. Erstkontakt „Hallo“: feste Begrüßung, im Verlauf abgelegt, Telegram „Neue WhatsApp-Anfrage“ an Timo, kein Twenty
	let r = await durch(textNachricht('490000000001', 'wamid.P1', 'Hallo'));
	assert.deepEqual(raus(r), ['WhatsApp senden', 'Telegram an Timo']);
	const gesendet = JSON.parse(r.anfragen.find(x => x.knoten === 'WhatsApp senden').body);
	assert.equal(gesendet.to, '490000000001');
	const tg = r.anfragen.find(x => x.knoten === 'Telegram an Timo');
	assert.equal(tg.chatId, '1535402553'); assert.match(tg.text, /Neue WhatsApp-Anfrage/);
	assert.equal(r.ausgaben['Nachbereitung'][0].json.crm.aktion, 'nichts');
	let z = await datenbank("select absender, richtung, status from kom_nachrichten where konversation_id = 'wa:490000000001' and richtung = 'aus'");
	assert.deepEqual(z, [{ absender: 'ki', richtung: 'aus', status: 'gesendet' }]);

	// 2. Frage → KI; Twenty wäre dran („anlegen“), ist aber aus
	r = await durch(textNachricht('490000000001', 'wamid.P2', 'Was kostet eine Schulung?'));
	assert.deepEqual(raus(r), ['KI fragen', 'WhatsApp senden']);
	const crm = r.ausgaben['Nachbereitung'][0].json.crm;
	assert.equal(crm.aktion, 'nichts'); assert.match(crm.grund, /crm_aus/); assert.equal(crm.geplant.aktion, 'anlegen');
	z = await datenbank("select zusammenfassung, marke, modus from kom_konversationen where konversation_id = 'wa:490000000001'");
	assert.deepEqual(z, [{ zusammenfassung: 'Interesse an Schulung', marke: 'momentum', modus: 'ki' }]);

	// 3. Übergabe an einen Menschen: Bot pausiert, Status wartet_auf_team, Telegram „Mensch gewünscht“
	r = await durch(textNachricht('490000000001', 'wamid.P3', 'Bitte ruft mich an'), { 'KI fragen': () => ki({ antwort: 'Ich gebe dich weiter.', uebergabe: true, uebergabe_grund: 'Rückruf', zusammenfassung: 'Rückruf gewünscht' }) });
	assert.match(r.anfragen.find(x => x.knoten === 'Telegram an Timo').text, /Mensch gewünscht/);
	z = await datenbank("select modus, status from kom_konversationen where konversation_id = 'wa:490000000001'");
	assert.deepEqual(z, [{ modus: 'mensch', status: 'wartet_auf_team' }]);
	// 4. Danach schweigt der Bot
	r = await durch(textNachricht('490000000001', 'wamid.P4', 'Hallo?'));
	assert.deepEqual(raus(r), []);

	// 5. Teammitglied (Ben, +490000000003): Portal-Assistent mit seinem Token
	r = await durch(textNachricht('490000000003', 'wamid.P5', 'Wann ist das nächste Teamtreffen?', 'Ben'));
	assert.deepEqual(raus(r), ['Portal-Assistent fragen', 'WhatsApp senden']);
	assert.equal(JSON.parse(r.anfragen.find(x => x.knoten === 'Portal-Assistent fragen').body).token, 'e'.repeat(32));
	assert.equal(JSON.parse(r.anfragen.find(x => x.knoten === 'WhatsApp senden').body).text.body, 'Die *Antwort* aus dem Portal.');
	// 6. /kunde: Ansicht in der Datenbank umgeschaltet
	r = await durch(textNachricht('490000000003', 'wamid.P6', '/kunde', 'Ben'));
	z = await datenbank("select ansicht, modus from kom_konversationen where konversation_id = 'wa:490000000003'");
	assert.deepEqual(z, [{ ansicht: 'kunde', modus: 'ki' }]);
	assert.equal(r.anfragen.filter(x => /^Twenty/.test(x.knoten)).length, 0, 'nie Twenty');
});

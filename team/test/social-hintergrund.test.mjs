// Tests für die PostgreSQL-Varianten der Social-Hintergrundläufe (team/n8n/bauen-social-hintergrund.mjs):
//   - zeitgesteuerte Läufe (MIT_WEICHE): Auslöser → Datenbank-Weiche → …; die Weiche lässt nur bei Wahl „postgre“ weiter
//   - gesperrt (Standard): jeder Trigger (bzw. die Weiche) führt auf „VORLÄUFIG gesperrt“, der mit einer Meldung abbricht
//   - ungesperrt: Freigabe-Erinnerung und Plan & Änderungen laufen im Simulator gegen ein echtes PostgreSQL (PGlite, ganzes Schema)
// Start: npm run test:team:social
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import vm from 'node:vm';
import { pgVariante, FEHLER_WORKFLOW_PG, WORKFLOWS, MIT_WEICHE } from '../n8n/bauen-social-hintergrund.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { ausfuehren } from './n8n-simulator.mjs';

// Veröffentlicher nur, wenn die Vorlage (Export der Live-Fassung) da ist
const MIT_VORLAGE = k => !WORKFLOWS[k].vorlage || existsSync(new URL('../n8n/' + WORKFLOWS[k].vorlage, import.meta.url));

// n8n-JSON → Struktur, die der Simulator ausführt (wie workflowLaden: knoten mit weiter/faelle)
function simulierbar(wf) {
	const knoten = new Map();
	const wert = v => typeof v === 'string' && v.startsWith('=') ? { ausdruck: v.slice(1) } : (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wert(x)])) : v);
	for (const n of wf.nodes) {
		const { name, type, typeVersion, parameters, ...rest } = n;
		knoten.set(name, { name, type, version: typeVersion, config: { name, parameters: wert(parameters), ...rest }, weiter: [], faelle: [] });
	}
	for (const [von, c] of Object.entries(wf.connections)) {
		const n = knoten.get(von);
		const aus = (c.main || []).map(a => (a || []).map(z => knoten.get(z.node)));
		if (/\.(if|switch|splitInBatches)$/.test(n.type)) aus.forEach((a, i) => { n.faelle[i] = a[0]; });
		else n.weiter.push(...(aus[0] || []));
	}
	return { name: wf.name, knoten };
}

let pg = null, grund = '';
before(async () => {
	try {
		const { PGlite } = await import('@electric-sql/pglite');
		const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
		pg = new PGlite({ extensions: { pgcrypto } });
		await pg.exec(schemaText());
		await pg.query("insert into team_mitglieder (mitglied_id, name, rolle, status, typ, token) values ('m_timo', 'Timo', 'admin', 'aktiv', 'mensch', 'a') on conflict do nothing");
	} catch (e) { grund = e.message; pg = null; }
});
const datenbank = async (sql, params) => (await pg.query(sql, params)).rows;
// Datenbank-Wahl für die Weiche (C_DataBaseKnoten.weicheKnoten)
const WAHL = w => ({ 'Datenbank-Wahl lesen': () => [{ id: 1, schluessel: 'DATENBANK', wert: w }] });

test('Gesperrt: Name, Webhook „-pg“, Fehler-Workflow; jeder Trigger bricht mit „VORLÄUFIG gesperrt“ ab', async () => {
	for (const k of ['erinnerung', 'planLuecken', 'veroeffentlicher'].filter(MIT_VORLAGE)) {
		const wf = pgVariante(k);
		assert.match(wf.name, /PostgreSQL\)$/, k);
		assert.equal(wf.settings.errorWorkflow, FEHLER_WORKFLOW_PG);
		assert.ok(!wf.nodes.some(n => n.credentials && n.credentials.supabaseApi), k + ': kein Supabase-Knoten mehr');
		const trigger = wf.nodes.filter(n => /(scheduleTrigger|manualTrigger|webhook)$/.test(n.type));
		for (const t of trigger) {
			if (MIT_WEICHE.includes(k)) {
				assert.equal(wf.connections[t.name].main[0][0].node, 'Datenbank-Wahl lesen', k + ': ' + t.name);
				assert.match(wf.connections['Gewählte Variante?'].main[0][0].node, /^VORLÄUFIG gesperrt/, k + ': Sperre hinter der Weiche');
			} else assert.match(wf.connections[t.name].main[0][0].node, /^VORLÄUFIG gesperrt/, k + ': ' + t.name);
		}
	}
	assert.equal(pgVariante('planLuecken').nodes.find(n => n.type.endsWith('webhook')).parameters.path, 'social-plan-luecken-intern-pg');
	const sim = simulierbar(pgVariante('erinnerung'));
	await assert.rejects(ausfuehren(sim, { start: 'Täglich 08:31', antworten: WAHL('postgre') }), /^Error: VORLÄUFIG gesperrt: „SOCIAL: Freigabe-Erinnerung täglich \(Momentum, PostgreSQL\)“/);
});

test('Weiche: zeitgesteuerte Läufe enden bei Wahl „supabase“ still (auch Handstart), ohne Wahl mit Fehler; Webhook ohne Weiche', async () => {
	for (const k of MIT_WEICHE.filter(MIT_VORLAGE)) {
		const wf = pgVariante(k);
		const sim = simulierbar(wf);
		for (const t of wf.nodes.filter(n => /(scheduleTrigger|manualTrigger)$/.test(n.type))) {
			const r = await ausfuehren(sim, { start: t.name, antworten: WAHL('supabase') });
			assert.deepEqual(r.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], k + ': ' + t.name);
			await assert.rejects(ausfuehren(sim, { start: t.name, antworten: { 'Datenbank-Wahl lesen': () => [] } }), /Datenbank-Wahl fehlt/);
		}
	}
	assert.ok(!pgVariante('planLuecken').nodes.some(n => n.name === 'Datenbank-Wahl lesen'), 'Plan & Änderungen: nur Webhook, keine Weiche');
});

test('Freigabe-Erinnerung (ungesperrt) gegen PostgreSQL: Beitrag „Zur Freigabe“ in 2 Tagen → Aufgabe für die Admins', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	const datum = new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10);
	await pg.query("insert into team_social (post_id, datum, uhrzeit, kanal, thema, status) values ('p_erinn01', $1, '12:30', 'Instagram', 'Erinnerungstest', 'Zur Freigabe') on conflict do nothing", [datum]);
	const wf = simulierbar(pgVariante('erinnerung', { gesperrt: false }));
	const r = await ausfuehren(wf, { start: 'Täglich 08:31', datenbank, antworten: WAHL('postgre') });
	const aus = r.ausgaben['Freigaben prüfen und erinnern'];
	assert.equal(aus.length, 1);
	assert.equal(typeof aus[0].json, 'object');
	const auf = await pg.query("select titel, prio from team_aufgaben where titel like 'Social Media freigeben%'");
	assert.equal(auf.rows.length, 1, JSON.stringify(aus[0].json));
});

test('Plan & Änderungen (ungesperrt) gegen PostgreSQL: Lücken, Änderungswünsche, Fehler aus SQL wie bei Supabase (neverError)', async t => {
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	const wf = simulierbar(pgVariante('planLuecken', { gesperrt: false }));
	const lauf = body => ausfuehren(wf, { body, start: 'Plan von Claude', datenbank }).then(r => r.ausgaben['Antwort'][0].json);
	let a = await lauf({ aktion: 'luecken', tage: 7, abstand: 2 });
	assert.equal(a.ok, true, JSON.stringify(a));
	assert.ok(Array.isArray(a.luecken));
	a = await lauf({ aktion: 'aenderungen' });
	assert.deepEqual([a.ok, a.aenderungen], [true, []]);
	a = await lauf({ aktion: 'umsetzen', post_id: 'p_gibtsnicht', felder: { text: 'x' }, antwort: 'y' });
	assert.equal(a.ok, false);
	assert.match(String(a.fehler), /keinen offenen Änderungswunsch/);
});

// ===== Veröffentlicher: die Datenbank-Knoten einzeln gegen PostgreSQL (Instagram- und Telegram-Knoten laufen nicht) =====
// Code-Knoten wie in n8n: $input, $(…), $now (Luxon; hier nur die benutzten Methoden), runOnceForEachItem je Item mit $input.item
class Jetzt {
	constructor(d) { this.d = d; }
	setZone() { return this; }
	toUTC() { return this; }
	startOf() { const d = new Date(this.d); d.setUTCHours(0, 0, 0, 0); return new Jetzt(d); }
	toISO() { return this.d.toISOString(); }
}
const codeLaufen = (knoten, eingabe, ausgaben) => {
	const $ = name => ({ first: () => ausgaben[name][0], all: () => ausgaben[name] });
	const lauf = $input => vm.runInNewContext('(function(){\n' + knoten.parameters.jsCode + '\n})()', { $, $input, $now: new Jetzt(new Date()), encodeURIComponent });
	if (knoten.parameters.mode === 'runOnceForEachItem') return eingabe.map(item => lauf({ item, first: () => item, all: () => eingabe }));
	return lauf({ first: () => eingabe[0], all: () => eingabe });
};
// „X: Auftrag“ → „X: Datenbank“ (je Item, außer executeOnce) → „X“; liefert die Items von „X“
async function dbKnoten(wf, name, eingabe) {
	const k = n => wf.nodes.find(x => x.name === n);
	const ausgaben = {};
	ausgaben[name + ': Auftrag'] = JSON.parse(JSON.stringify(codeLaufen(k(name + ': Auftrag'), eingabe, ausgaben)));
	const dbk = k(name + ': Datenbank');
	const auftraege = dbk.executeOnce ? ausgaben[name + ': Auftrag'].slice(0, 1) : ausgaben[name + ': Auftrag'];
	const zeilen = [];
	for (const a of auftraege) {
		try { const r = await datenbank(a.json.db.sql, a.json.db.params); zeilen.push(...(r.length ? r : [{}]).map(z => ({ json: JSON.parse(JSON.stringify(z)) }))); }
		catch (e) { zeilen.push({ json: { message: e.message, error: { description: 'Failed query' } } }); }
	}
	return JSON.parse(JSON.stringify(codeLaufen(k(name), zeilen, ausgaben)));
}

test('Veröffentlicher (ungesperrt): Takt, Sicherheit, fällige Beiträge, Fehler und Erfolg gegen PostgreSQL', async t => {
	if (!MIT_VORLAGE('veroeffentlicher')) return t.skip('Vorlage fehlt');
	if (!pg) return t.skip('PGlite fehlt: ' + grund);
	const wf = pgVariante('veroeffentlicher', { gesperrt: false });
	const tag = n => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);
	await pg.query(`insert into team_social (post_id, datum, uhrzeit, kanal, thema, status, freigegeben_von, veroeffentlicht_am) values
		('p_ig01', $1, '18:30', 'Instagram', 'geplant', 'Geplant', 'm_timo', null),
		('p_ig02', $2, '12:30', 'Instagram', 'gestern', 'Veröffentlicht', 'm_timo', now() - interval '1 day'),
		('p_ig03', $3, '12:30', 'Instagram', 'alt', 'Veröffentlicht', 'm_timo', now() - interval '40 days'),
		('p_ig04', $1, '18:30', 'Instagram', 'ohne Freigabe', 'Geplant', null, null),
		('p_li01', $1, '18:30', 'LinkedIn', 'anderer Kanal', 'Geplant', 'm_timo', null),
		('p_ig05', $4, '09:00', 'Instagram', 'fällig', 'Geplant', 'm_timo', null)`, [tag(5), tag(-1), tag(-40), tag(-2)]);
	let r = await dbKnoten(wf, 'Takt: freigegebene holen', [{ json: {} }]);
	assert.deepEqual(r.map(i => i.json.post_id), ['p_ig05', 'p_ig02', 'p_ig01'], 'Geplant mit Freigabe und Veröffentlichte der letzten 30 Tage, nach Datum');
	r = await dbKnoten(wf, 'Takt: neues Datum speichern', [{ json: { post_id: 'p_ig01', datum: tag(7), uhrzeit: '12:30' } }, { json: { post_id: 'p_ig05', datum: tag(-2), uhrzeit: '09:00' } }]);
	assert.equal(r.length, 2);
	assert.deepEqual((await pg.query("select datum, uhrzeit from team_social where post_id = 'p_ig01'")).rows[0], { datum: tag(7), uhrzeit: '12:30' });
	await pg.query("update team_social set veroeffentlicht_am = now() where post_id = 'p_ig02'");
	r = await dbKnoten(wf, 'Sicherheit: Portal heute', [{ json: {} }]);
	assert.deepEqual(r.map(i => i.json.post_id), ['p_ig02'], 'heute veröffentlicht');
	r = await dbKnoten(wf, 'Fällige Beiträge holen (sperrt sie)', [{ json: {} }]);
	assert.deepEqual(r.map(i => i.json.post_id), ['p_ig05'], 'nur fällige Instagram-Beiträge mit Freigabe');
	r = await dbKnoten(wf, 'Fehler im Portal speichern', [{ json: { post_id: 'p_ig05', fehler: 'Testfehler' } }]);
	assert.deepEqual([r[0].json.post_id, r[0].json.versuche, r[0].json.zurueck_zur_freigabe], ['p_ig05', 1, false]);
	// Erfolg: Ausdrücke greifen auf „Container planen“ und „Auf Instagram veröffentlichen“ zu
	const k = wf.nodes.find(n => n.name === 'Im Portal als veröffentlicht speichern: Auftrag');
	const a = codeLaufen(k, [{ json: { permalink: 'https://www.instagram.com/p/xyz/' } }], { 'Container planen': [{ json: { post_id: 'p_ig05' } }], 'Auf Instagram veröffentlichen': [{ json: { id: '1789' } }] });
	await datenbank(a[0].json.db.sql, a[0].json.db.params);
	assert.deepEqual((await pg.query("select status, plattform_id, permalink from team_social where post_id = 'p_ig05'")).rows[0], { status: 'Veröffentlicht', plattform_id: '1789', permalink: 'https://www.instagram.com/p/xyz/' });
	// Aufbau: kein Supabase-Knoten, Takt speichert je Item, die anderen einmal
	assert.ok(!wf.nodes.some(n => n.credentials && n.credentials.supabaseApi));
	assert.equal(wf.nodes.find(n => n.name === 'Takt: neues Datum speichern: Datenbank').executeOnce, undefined);
	assert.equal(wf.nodes.find(n => n.name === 'Sicherheit: Portal heute: Datenbank').executeOnce, true);
});

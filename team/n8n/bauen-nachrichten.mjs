// Baut die n8n-SDK-Dateien für „TEAM: Nachrichten (Portal)“, eine je Datenbank-Variante:
//   supabase:  Webhook team-msgs     → team/n8n/nachrichten.workflow.gen.js
//   postgre:   Webhook team-msgs-pg  → team/n8n/nachrichten.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js, POSTGRE.zugang)
// Start: node team/n8n/bauen-nachrichten.mjs   (schreibt zusätzlich team/n8n/out/nachrichten.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Klassen C_MsgsList_Global/C_MsgsList_User) schickt { token, aktion, daten }
//   → Eingang (Leseauftrag Mitglied) → Mitglied prüfen → Anfrage prüfen (C_Nachrichten.anfrage, Absender = angemeldetes Mitglied)
//   → Datenbank (SQL-Funktion team_msgs_*, supabase/team_nachrichten.sql) → Antwort bauen (C_Nachrichten.antwort) → JSON ans Portal.
// Alles über C_DataBase (team/n8n/C_DataBaseKnoten.mjs). Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“;
// live läuft bis dahin die vorige Fassung (gebaut von nachrichten/n8n/bauen-nachrichten.mjs, Stand 23.11.2026).
// Getestet: team/test/nachrichten.test.mjs (Logik), team/test/nachrichten.workflow.test.mjs (Simulator, PostgreSQL gegen PGlite).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const ORIGIN = 'https://flowtimotion-cyber.github.io';
const FEHLER_WORKFLOW = 'pka7MaqDJwuhjHpY';

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Nachrichten (Portal)', webhook: 'team-msgs', gen: 'nachrichten.workflow.gen.js', json: 'nachrichten.supabase.workflow.json', webhookId: null },
	postgre:  { db: 'postgre',  name: 'TEAM: Nachrichten (Portal, PostgreSQL)', webhook: 'team-msgs-pg', gen: 'nachrichten.postgre.workflow.gen.js', json: 'nachrichten.postgre.workflow.json', webhookId: '3b8e5c1d-7a24-4f60-9d13-2c6e8f0a4b71' }
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-nachrichten.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const dbFehler = e => { const f = dataBase.fehlerAntwortVon(e); return [{ json: { aktion: 'antwort', code: f.code, antwort: f.antwort } }]; };`;

export function libFuer(kennung, { ungetestetErlauben = false } = {}) {
	const v = VARIANTEN[kennung];
	if (!v) throw new Error('bauen-nachrichten: unbekannte Variante „' + kennung + '“');
	return C_DataBaseKnoten.lib({ db: v.db, klassen: ['C_Nachrichten'], hilfen: HILFEN, ungetestetErlauben });
}

export function sdkBauen(kennung, optionen = {}) {
	const v = VARIANTEN[kennung];
	if (!v) throw new Error('bauen-nachrichten: unbekannte Variante „' + kennung + '“');
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	const fall = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;
	const A = "$('Anfrage prüfen').first().json";

	const eingangJs = `${LIB}
// Anfrage des Portals lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht.
let b = $('Nachrichten-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
return [{ json: { token, aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {}, db: C_Nachrichten.mitgliedLesen(dataBase, token) } }];`;
	// Fehler beim Festlegen (z. B. „VORLÄUFIG gesperrt“) gehen als Antwort ans Portal, statt den Workflow abzubrechen
	const anfrageJs = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) return dbFehler(m);
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const a = C_Nachrichten.anfrage(ich, E0.aktion, E0.daten);
	if (a.aktion === 'rpc') a.db = C_Nachrichten.auftrag(a, dataBase);
	return [{ json: a }];
} catch (e) {
	return [{ json: { aktion: 'antwort', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const antwortJs = `${LIB}
const a = ${A};
try {
	const r = C_Nachrichten.antwort(a, E('Datenbank', a.db), dataBase);
	return [{ json: { aktion: 'antwort', code: r.code, antwort: r.antwort } }];
} catch (e) {
	return [{ json: { aktion: 'antwort', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;

	return `// GENERIERT von team/n8n/bauen-nachrichten.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Klassen C_MsgsList_Global, C_MsgsList_User).
// Eingabe: { token, aktion: laden | senden | oeffnen | ungelesen | gesendet | bearbeiten, daten }. Zugriff: jedes nicht gesperrte Mitglied, nur auf die eigene Liste.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; SQL-Funktionen team_msgs_* (supabase/team_nachrichten.sql, team_bearbeiten.sql).
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Nachrichten-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
const eingang = ${code('Eingang', eingangJs)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', anfrageJs)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${fall('rpc')}, ${fall('antwort')}] } } } });
const datenbank = ${C_DataBaseKnoten.db(v.db, 'Datenbank', A + '.db')};
const antwortBauen = ${code('Antwort bauen', antwortJs)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, datenbank.to(antwortBauen).to(antwort))
		.onCase(1, antwort));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), { executionOrder: 'v1', availableInMCP: true, errorWorkflow: FEHLER_WORKFLOW });
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

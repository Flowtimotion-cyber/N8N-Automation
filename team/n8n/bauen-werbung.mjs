// Baut die n8n-SDK-Dateien für „TEAM: ChatGPT-Werbung (Portal)“, eine je Datenbank-Variante (nur „Mitglied prüfen“ braucht die Datenbank):
//   supabase:  Webhook team-ads     → team/n8n/werbung.workflow.gen.js
//   postgre:   Webhook team-ads-pg  → team/n8n/werbung.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-werbung   (schreibt zusätzlich team/n8n/out/werbung.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Register „ChatGPT-Werbung“) schickt { token, daten: { tage } }
//   → Eingang → Mitglied prüfen (C_DataBase, Rolle laut C_Werbung.ROLLEN) → Anfrage prüfen (Zeitraum 1 bis 90, Zwischenspeicher 5 Minuten
//   je Zeitraum im Workflow-Speicher) → sonst Kennzahlen abrufen: GET C_Werbung.QUELLE?tage=N mit den Zugangsdaten „Team-Portal KPI“
//   (Header x-api-key) → Antwort bauen → Antwort senden.
// Der Schlüssel der Quelle steht nur in den n8n-Zugangsdaten, nie in dieser Datei, im Repo oder im Portal.
// Logik: team/n8n/C_Werbung.js (bis 07.12.2026 werbung/lib/kennzahlen.js mit werbung/n8n/bauen-werbung.mjs; die damals erzeugte
// SDK-Datei liegt als Vergleich in team/n8n/werbung.supabase.vorlage.gen.js, live seit 13.11.2026 als 0zGdfWautIznsbFU).
// Neu gegenüber live: Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal statt als „Zugang ungültig“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 13.11.2026.
// Datenbank-Weiche hinter dem Webhook „Werbung-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { C_Werbung } from './C_Werbung.js';

const hier = dirname(fileURLToPath(import.meta.url));
// newCredential('Name') statt fester ID: Der n8n-MCP-Import übernimmt nur diese Form.
const CRED_QUELLE = "{ httpHeaderAuth: newCredential('Team-Portal KPI') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: ChatGPT-Werbung (Portal)', webhook: 'team-ads', gen: 'werbung.workflow.gen.js', json: 'werbung.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: ChatGPT-Werbung (Portal, PostgreSQL)', webhook: 'team-ads-pg', gen: 'werbung.postgre.workflow.gen.js', json: 'werbung.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live: erfolgreiche Läufe nicht speichern
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, saveDataSuccessExecution: 'none' };

// Lage im Editor wie live
export const POSITIONEN = {
	'Werbung-API': [0, 80], 'Eingang': [224, 80], 'Mitglied prüfen': [448, 80], 'Anfrage prüfen': [672, 80], 'Was tun?': [896, 80],
	'Kennzahlen abrufen': [1120, 0], 'Antwort bauen': [1344, 0], 'Antwort senden': [1568, 80]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-werbung.mjs) =====
const W = C_Werbung;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-werbung: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_Werbung'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Werbung-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;

	const JS = {
		eingang: `// Anfrage des Portals lesen: { token, daten: { tage } }
const e = W.eingang($('Werbung-API').first().json.body);
return [{ json: { ...e, db: W.mitgliedLesen(dataBase, e.token) } }];`,
		// Zugang und Zeitraum prüfen, Zwischenspeicher befragen (Workflow-Speicher, hält über Aufrufe hinweg).
		// Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal.
		anfrage: `const E = $('Eingang').first().json;
const m = dataBase.ergebnis($('Mitglied prüfen').all().map(i => i.json), E.db);
if (!m.ok) { const f = dataBase.fehlerAntwortVon(m); return [{ json: { aktion: 'fehler', code: f.code, antwort: f.antwort } }]; }
const ich = E.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
const sd = $getWorkflowStaticData('global');
return [{ json: W.anfrage(ich, E.daten, sd.ads || {}, Date.now()) }];`,
		// Antwort der Quelle prüfen, zuschneiden und für fünf Minuten merken
		antwort: `const a = $('Anfrage prüfen').first().json;
const r = $input.first().json || {};
const sd = $getWorkflowStaticData('global');
const erg = W.antwort({ statusCode: r.statusCode, body: r.body }, a.tage, sd.ads || {}, Date.now());
sd.ads = erg.cache;
return [{ json: { aktion: 'antwort', code: erg.code, antwort: erg.antwort } }];`
	};

	return `// GENERIERT von team/n8n/bauen-werbung.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Register „ChatGPT-Werbung“).
// Eingabe: { token, daten: { tage } }. Zugriff: aktive Mitglieder mit einer Rolle aus C_Werbung.ROLLEN.
// Ablauf: Mitglied prüfen (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → Zwischenspeicher (5 Minuten) → Quelle ads-kpis mit den
// Zugangsdaten „Team-Portal KPI“ → JSON-Antwort. Speichert nichts außer dem Zwischenspeicher. Logik: team/n8n/C_Werbung.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Werbung-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS.eingang)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', JS.anfrage)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { mode: 'expression', numberOutputs: 2, output: expr("{{ $json.aktion === 'abrufen' ? 0 : 1 }}") } } });
const quelle = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Kennzahlen abrufen', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url: '${C_Werbung.QUELLE}', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendQuery: true, queryParameters: { parameters: [{ name: 'tage', value: expr('{{ $json.tage }}') }] }, options: { timeout: 30000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_QUELLE} } });
const antwortBauen = ${code('Antwort bauen', JS.antwort)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, quelle.to(antwortBauen).to(antwort))
		.onCase(1, antwort));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Werbung-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

// Baut die n8n-SDK-Dateien für „TEAM: Klassenbuch (Notion → Portal)“, eine je Datenbank-Variante (nur „Mitglied prüfen“ braucht die Datenbank):
//   supabase:  Webhook team-klassenbuch     → team/n8n/klassenbuch.workflow.gen.js
//   postgre:   Webhook team-klassenbuch-pg  → team/n8n/klassenbuch.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-klassenbuch   (schreibt zusätzlich team/n8n/out/klassenbuch.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, [Kurs & Teilnehmer] und [Übersicht] → [Dashboard] → [Kurse & Teilnehmer]) schickt { token, aktion: 'liste' }
//   → Eingang → Mitglied prüfen (C_DataBase) → Zugang prüfen (Rollen laut C_Klassenbuch.ROLLEN) → Erlaubt?
//   → Klassenbuch lesen → Teilnehmer lesen (Notion, Zugangsdaten „Notion account“) → Antwort bauen → Antwort senden; sonst Fehler senden.
// Die Notion-Datenbanken bleiben in beiden Varianten dieselben.
// Logik: team/n8n/C_Klassenbuch.js. Den Workflow gab es bis 08.12.2026 nur in n8n (nej6aYHT2S7Ztip2, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/klassenbuch.supabase.vorlage.json.
// Neu gegenüber live: Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal statt als „Zugang ungültig“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
// Datenbank-Weiche hinter dem Webhook „Klassenbuch-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { C_Klassenbuch } from './C_Klassenbuch.js';

const hier = dirname(fileURLToPath(import.meta.url));
// newCredential('Name') statt fester ID: Der n8n-MCP-Import übernimmt nur diese Form.
const CRED_NOTION = "{ notionApi: newCredential('Notion account') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Klassenbuch (Notion → Portal)', webhook: 'team-klassenbuch', gen: 'klassenbuch.workflow.gen.js', json: 'klassenbuch.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: Klassenbuch (Notion → Portal, PostgreSQL)', webhook: 'team-klassenbuch-pg', gen: 'klassenbuch.postgre.workflow.gen.js', json: 'klassenbuch.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true };

// Lage im Editor wie live
export const POSITIONEN = {
	'Klassenbuch-API': [0, 96], 'Eingang': [224, 96], 'Mitglied prüfen': [448, 96], 'Zugang prüfen': [672, 96], 'Erlaubt?': [896, 96],
	'Fehler senden': [1120, 0], 'Klassenbuch lesen': [1120, 192], 'Teilnehmer lesen': [1344, 192], 'Antwort bauen': [1568, 192], 'Antwort senden': [1792, 192]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-klassenbuch.mjs) =====
const W = C_Klassenbuch;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-klassenbuch: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_Klassenbuch'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Klassenbuch-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const antwortKnoten = name => `node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(name)}, parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } })`;

	const notion = (name, quelle) => `node({ type: 'n8n-nodes-base.notion', version: 3, config: { name: '${name}', executeOnce: true, alwaysOutputData: true, parameters: { resource: 'databasePage', operation: 'getAll', dataSourceId: { __rl: true, mode: 'id', value: '${quelle}' }, returnAll: true, options: {} }, credentials: ${CRED_NOTION} } })`;

	const JS = {
		eingang: `// Anfrage des Portals lesen: { token, aktion }
const e = W.eingang($('Klassenbuch-API').first().json.body);
return [{ json: { ...e, db: W.mitgliedLesen(dataBase, e.token) } }];`,
		// Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal
		zugang: `const E = $('Eingang').first().json;
const m = dataBase.ergebnis($('Mitglied prüfen').all().map(i => i.json), E.db);
if (!m.ok) { const f = dataBase.fehlerAntwortVon(m); return [{ json: { weiter: 0, code: f.code, antwort: f.antwort } }]; }
return [{ json: W.zugang(m.zeilen.find(z => z && z.mitglied_id) || null, E, $execution.mode === 'test') }];`,
		antwort: `// Klassenbuch-Daten für das Portal (ohne E-Mail-Adressen)
return [{ json: W.antwort($('Klassenbuch lesen').all().map(i => i.json), $('Teilnehmer lesen').all().map(i => i.json), new Date().toISOString()) }];`
	};

	return `// GENERIERT von team/n8n/bauen-klassenbuch.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal ([Kurs & Teilnehmer], [Übersicht] → [Dashboard] → [Kurse & Teilnehmer]).
// Eingabe: { token, aktion }. Zugriff: aktive Mitglieder mit einer Rolle aus C_Klassenbuch.ROLLEN.
// Ablauf: Mitglied prüfen (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → Notion: Klassenbuch und Teilnehmer lesen → JSON-Antwort.
// Nur lesen. Logik: team/n8n/C_Klassenbuch.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Klassenbuch-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS.eingang)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const zugang = ${code('Zugang prüfen', JS.zugang)};
const erlaubt = switchCase({ version: 3.2, config: { name: 'Erlaubt?', parameters: { mode: 'expression', numberOutputs: 2, output: expr('{{ $json.weiter ? 1 : 0 }}') } } });
const fehler = ${antwortKnoten('Fehler senden')};
const kurstage = ${notion('Klassenbuch lesen', C_Klassenbuch.KLASSENBUCH)};
const teilnehmer = ${notion('Teilnehmer lesen', C_Klassenbuch.TEILNEHMER)};
const antwortBauen = ${code('Antwort bauen', JS.antwort)};
const antwort = ${antwortKnoten('Antwort senden')};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(zugang)
	.to(erlaubt
		.onCase(0, fehler)
		.onCase(1, kurstage.to(teilnehmer).to(antwortBauen).to(antwort)));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Klassenbuch-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

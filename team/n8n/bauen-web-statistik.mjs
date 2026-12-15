// Baut die n8n-SDK-Dateien für „TEAM: Webseiten-Statistik (Portal)“, eine je Datenbank-Variante (nur „Mitglied prüfen“ braucht die Datenbank):
//   supabase:  Webhook team-web     → team/n8n/web-statistik.workflow.gen.js
//   postgre:   Webhook team-web-pg  → team/n8n/web-statistik.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-web-statistik   (schreibt zusätzlich team/n8n/out/web-statistik.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Übersicht → Unterreiter „Webseiten“) schickt { token }
//   → Eingang → Mitglied prüfen (C_DataBase) → Zugang prüfen → Erlaubt? → Statistik lesen (n8n-Data-Table Web_Statistik, alle Zeilen)
//   → Antwort bauen → Antwort senden; sonst Fehler senden.
// Die Data Table bleibt in beiden Varianten dieselbe (gefüllt von „WEB: Statistik speichern (intern)“, ZUkdUEeQ8q7q3JK3).
// Logik: team/n8n/C_WebStatistik.js. Den Workflow gab es bis 08.12.2026 nur in n8n (mkgTfndZQnmnpsdW, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/web-statistik.supabase.vorlage.json.
// Neu gegenüber live: Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal statt als „Zugang ungültig“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { C_WebStatistik } from './C_WebStatistik.js';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Webseiten-Statistik (Portal)', webhook: 'team-web', gen: 'web-statistik.workflow.gen.js', json: 'web-statistik.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: Webseiten-Statistik (Portal, PostgreSQL)', webhook: 'team-web-pg', gen: 'web-statistik.postgre.workflow.gen.js', json: 'web-statistik.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true };

// Lage im Editor wie live, davor die Weiche (Datenbank-Wahl, 409 bei falscher Variante)
export const POSITIONEN = {
	'Web-API': [0, 96], 'Datenbank-Wahl lesen': [224, 96], 'Gewählte Variante?': [448, 96], 'Richtige Variante?': [672, 96], 'Falsche Variante melden': [896, -192], 'Wahl fehlt melden': [896, -48], 'Wahl fehlt: Fehler auslösen': [1120, -48],
	'Eingang': [896, 96], 'Mitglied prüfen': [1120, 96], 'Zugang prüfen': [1344, 96], 'Erlaubt?': [1568, 96],
	'Fehler senden': [1792, 0], 'Statistik lesen': [1792, 192], 'Antwort bauen': [2016, 192], 'Antwort senden': [2240, 192]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-web-statistik.mjs) =====
const W = C_WebStatistik;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-web-statistik: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WebStatistik'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ['Web-API']);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const antwortKnoten = name => `node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(name)}, parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } })`;

	const JS = {
		eingang: `// Anfrage des Portals lesen: { token }
const e = W.eingang($('Web-API').first().json.body);
return [{ json: { ...e, db: W.mitgliedLesen(dataBase, e.token) } }];`,
		// Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal
		zugang: `const E = $('Eingang').first().json;
const m = dataBase.ergebnis($('Mitglied prüfen').all().map(i => i.json), E.db);
if (!m.ok) { const f = dataBase.fehlerAntwortVon(m); return [{ json: { weiter: 0, code: f.code, antwort: f.antwort } }]; }
return [{ json: W.zugang(m.zeilen.find(z => z && z.mitglied_id) || null, E, $execution.mode === 'test') }];`,
		antwort: `// Webseiten-Statistik (Lovable Analytics + Google Search Console) je Seite
return [{ json: W.antwort($('Statistik lesen').all().map(i => i.json)) }];`
	};

	return `// GENERIERT von team/n8n/bauen-web-statistik.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Übersicht → Unterreiter „Webseiten“).
// Eingabe: { token }. Zugriff: jedes Mitglied, das nicht gesperrt ist.
// Weiche: nur die gewählte Datenbank-Variante antwortet, die andere mit HTTP 409 (C_DataBaseKnoten.webhookWeiche).
// Ablauf: Mitglied prüfen (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → n8n-Data-Table Web_Statistik lesen → JSON-Antwort.
// Nur lesen. Logik: team/n8n/C_WebStatistik.js.
import { workflow, node, trigger, switchCase, expr } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Web-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS.eingang)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const zugang = ${code('Zugang prüfen', JS.zugang)};
const erlaubt = switchCase({ version: 3.2, config: { name: 'Erlaubt?', parameters: { mode: 'expression', numberOutputs: 2, output: expr('{{ $json.weiter ? 1 : 0 }}') } } });
const fehler = ${antwortKnoten('Fehler senden')};
const lesen = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Statistik lesen', executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: '${C_WebStatistik.DATENTABELLE}' }, returnAll: true } } });
const antwortBauen = ${code('Antwort bauen', JS.antwort)};
const antwort = ${antwortKnoten('Antwort senden')};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(zugang)
	.to(erlaubt
		.onCase(0, fehler)
		.onCase(1, lesen.to(antwortBauen).to(antwort)));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		for (const n of wf.nodes) if (POSITIONEN[n.name]) n.position = POSITIONEN[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

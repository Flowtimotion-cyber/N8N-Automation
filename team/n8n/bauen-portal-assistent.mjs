// Baut die n8n-SDK-Dateien für „TEAM: Portal-Assistent (Fragen zu Firma und Portal)“, eine je Datenbank-Variante:
//   supabase:  → team/n8n/portal-assistent.workflow.gen.js           Webhook team-assistent
//   postgre:   → team/n8n/portal-assistent.postgre.workflow.gen.js   Webhook team-assistent-pg   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-portal-assistent   (schreibt zusätzlich team/n8n/out/portal-assistent.<variante>.workflow.json zum Import)
//
// Aufrufer: das Team-Portal (Knopf „Assistent“ unten rechts, Adresse aus docs/team/konfig.js: webhooks.assistent) und Workflow B
// (WhatsApp, Team-Weg, Adresse aus konfig.js: n8n.assistentApis).
// Ablauf: Assistent-API (Webhook) → Daten-Auftrag → Team-Daten laden (team_laden) → Zugang prüfen und Wissen bauen → Zugang ok?
//   ja: OpenAI fragen → Antwort formen → Antwort senden;  nein: Fehler melden (401 / 400).
// Logik: team/n8n/C_PortalAssistent.js. Neu gegenüber live (TJ5E1KT5MvzxvoD9): Knoten „Daten-Auftrag“ (der Leseauftrag kommt über C_DataBase).
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
// Datenbank-Weiche hinter dem Webhook „Assistent-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const KONFIG = runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8') + '\n;teamPortalKonfig()');
const pfadVon = url => url.slice(url.lastIndexOf('/') + 1);

export const VARIANTEN = {
	supabase: { db: 'supabase', name: KONFIG.n8n.assistentApis.supabase.workflow, kennung: 'team-portal-assistent', webhook: pfadVon(KONFIG.n8n.assistentApis.supabase.url), gen: 'portal-assistent.workflow.gen.js', json: 'portal-assistent.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: KONFIG.n8n.assistentApis.postgre.workflow,  kennung: 'team-portal-assistent-pg', webhook: pfadVon(KONFIG.n8n.assistentApis.postgre.url), gen: 'portal-assistent.postgre.workflow.gen.js', json: 'portal-assistent.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true };

export const POSITIONEN = {
	'Assistent-API': [0, 96], 'Daten-Auftrag': [224, 96], 'Team-Daten laden': [448, 96], 'Zugang prüfen und Wissen bauen': [672, 96], 'Zugang ok?': [896, 96],
	'OpenAI fragen': [1120, 0], 'Antwort formen': [1344, 0], 'Antwort senden': [1568, 0], 'Fehler melden': [1120, 192]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-portal-assistent.mjs) =====
const P = C_PortalAssistent;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-portal-assistent: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_PortalAssistent'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Assistent-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const melden = name => `node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(name)}, parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } })`;

	const JS = {
		auftrag: `return [{ json: { db: P.datenAuftrag(dataBase) } }];`,
		// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es; der Aufrufer bekommt eine Fehlerantwort von n8n)
		anfrage: `const r = dataBase.ergebnis($('Team-Daten laden').all().map(i => i.json), $('Daten-Auftrag').first().json.db);
if (!r.ok) throw new Error('Team-Daten laden: ' + r.fehler);
return [{ json: P.anfrage($('Assistent-API').first().json.body, r.wert, Date.now()) }];`,
		antwort: `return [{ json: P.antwort($input.first().json) }];`
	};

	return `// GENERIERT von team/n8n/bauen-portal-assistent.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Knopf „Assistent“) und von Workflow B (WhatsApp, Team-Weg).
// Prüft den Portal-Zugang, baut das Wissen (rollengerecht, ohne Zugangsdaten) und fragt OpenAI.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_PortalAssistent.js.
import { workflow, node, trigger, switchCase, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Assistent-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: 'https://flowtimotion-cyber.github.io' } } } });
${weiche.kopf}
const auftrag = ${code('Daten-Auftrag', JS.auftrag)};
const laden = ${C_DataBaseKnoten.db(v.db, 'Team-Daten laden', "$('Daten-Auftrag').first().json.db")};
const anfrage = ${code('Zugang prüfen und Wissen bauen', JS.anfrage)};
const zugangOk = ifElse({ version: 2.2, config: { name: 'Zugang ok?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.ok }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const openai = node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: 'OpenAI fragen', parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi', sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { timeout: 90000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: { openAiApi: newCredential('OpenAI account') } } });
const formen = ${code('Antwort formen', JS.antwort)};
const senden = ${melden('Antwort senden')};
const fehler = ${melden('Fehler melden')};

export default workflow('${v.kennung}', '${v.name}')
	.add(api).to(${weiche.kette('auftrag')})
	.add(auftrag).to(laden).to(anfrage)
	.to(zugangOk
		.onTrue(openai.to(formen).to(senden))
		.onFalse(fehler));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Assistent-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

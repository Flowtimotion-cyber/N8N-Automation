// Baut die Verteiler für Webhooks mit fester Adresse (Gruppe D, Beschluss 11.12.2026), Logik team/n8n/C_Verteiler.js:
//   wa-eingang                      → team/n8n/verteiler-wa-eingang.workflow.gen.js                      (Meta: GET Verifizierung, POST Nachrichten)
//   vertrieb-reaktivierung-antwort  → team/n8n/verteiler-reaktivierung-antwort.workflow.gen.js           (GoHighLevel: POST)
// Start: npm run team:bauen-verteiler   (schreibt zusätzlich team/n8n/out/verteiler-<name>.workflow.json zum Import)
//
// Ablauf: Auslöser (feste Adresse) → Datenbank-Wahl lesen → Ziel bestimmen → Ziel gewählt?
//   ja:   [GET oder POST?] → Weiterleiten (GET) bzw. Weiterleiten (POST, Body byte-genau, Kopfzeilen) → Antwort auswerten
//         → Antwort weitergeben (Status, Content-Type und Text der Variante) → Weiterleitung gescheitert? → ggf. Abbruch (Fehler-Workflow)
//   nein: Wahl fehlt melden (503) → Wahl fehlt: Fehler auslösen
// Ziel: <pfad>-sb bzw. <pfad>-pg. Die Varianten haben selbst noch eine Webhook-Weiche (409/503), falls sie direkt aufgerufen werden.
// Reihenfolge beim Einspielen: erst die Supabase-Fassung mit neuer Adresse …-sb veröffentlichen (gibt die feste Adresse frei), dann den Verteiler.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { C_DatenbankWahl } from './C_DatenbankWahl.js';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const KONFIG = runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8') + '\n;teamPortalKonfig()');
export const BASIS = KONFIG.n8n.webhookBasis;

// ausloeser: [{ name, methode, raw, webhookId }]; kopf: Kopfzeilen, die an die Variante weitergehen
export const VERTEILER = {
	'wa-eingang': { name: 'KOM: WhatsApp Eingang – Verteiler (Meta)', pfad: 'wa-eingang', gen: 'verteiler-wa-eingang.workflow.gen.js', json: 'verteiler-wa-eingang.workflow.json',
		ausloeser: [{ name: 'WA Verifizierung (GET)', methode: 'GET', raw: false, webhookId: 'c3201b83-250d-459d-acfe-7ee1dd7ddbc5' },
			{ name: 'WA Eingang (POST)', methode: 'POST', raw: true, webhookId: 'cb3fe1e1-9cbd-4f1d-abc8-a27fa157b939' }],
		kopf: ['content-type', 'x-hub-signature-256'] },
	'vertrieb-reaktivierung-antwort': { name: 'VERTRIEB: Reaktivierung Antwort – Verteiler (GoHighLevel)', pfad: 'vertrieb-reaktivierung-antwort', gen: 'verteiler-reaktivierung-antwort.workflow.gen.js', json: 'verteiler-reaktivierung-antwort.workflow.json',
		ausloeser: [{ name: 'Reaktivierung-Antwort', methode: 'POST', raw: true, webhookId: '4e0b7f52-9d1a-4c63-b8e5-2a7f9c1d6e30' }],
		kopf: ['content-type', 'x-reakt-secret'] }
};

// Einstellungen: keine erfolgreichen Läufe speichern (Nachrichteninhalte, Telefonnummern), Fehlerläufe ganz, höchstens 60 s
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveManualExecutions: true, saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none', executionTimeout: 60, errorWorkflow: FEHLER_WORKFLOW };

const quelle = datei => readFileSync(new URL('./' + datei, import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '').trim();

/** Code des Knotens „Ziel bestimmen“: Wahl auswerten, Auftrag für die Weiterleitung, Binärdaten des Auslösers mitgeben. */
export function zielJs(v) {
	return '// ===== C_DatenbankWahl.js =====\n' + quelle('C_DatenbankWahl.js') + '\n\n// ===== C_Verteiler.js =====\n' + quelle('C_Verteiler.js') + `

// ===== Ziel bestimmen (team/n8n/bauen-verteiler.mjs) =====
const AUSLOESER = ${JSON.stringify(v.ausloeser.map(a => ({ name: a.name, methode: a.methode })))};
const start = AUSLOESER.find(a => $(a.name).isExecuted);
const eintrag = $(start.name).first();
const a = C_Verteiler.auftrag($(${JSON.stringify(C_DataBaseKnoten.WEICHE_LESEN)}).all().map(i => i.json), ${JSON.stringify(BASIS)}, ${JSON.stringify(v.pfad)}, eintrag.json, ${JSON.stringify(v.kopf)});
const item = { json: Object.assign({ methode: start.methode }, a) };
if (eintrag.binary) item.binary = eintrag.binary;
return [item];`;
}

export function sdkBauen(schluessel) {
	const v = VERTEILER[schluessel];
	if (!v) throw new Error('bauen-verteiler: unbekannter Verteiler „' + schluessel + '“');
	const mitGet = v.ausloeser.some(a => a.methode === 'GET');
	const tabelle = `{ __rl: true, mode: 'id', value: ${JSON.stringify(C_DatenbankWahl.TABELLE)}, cachedResultName: ${JSON.stringify(C_DatenbankWahl.TABELLEN_NAME)} }`;
	const antwortOpt = `{ timeout: 20000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } }`;
	const ausloeser = v.ausloeser.map((a, i) => `const ausloeser${i} = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: ${JSON.stringify(a.name)}, parameters: { httpMethod: '${a.methode}', path: '${v.pfad}', responseMode: 'responseNode', options: { ${a.raw ? 'rawBody: true' : ''} } } } });`).join('\n');
	const wenn = (name, ausdruck) => `ifElse({ version: 2.2, config: { name: ${JSON.stringify(name)}, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr(${JSON.stringify('{{ ' + ausdruck + ' }}')}), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } })`;
	const weiter = mitGet ? 'getOderPost.onTrue(weiterGet.to(auswerten)).onFalse(weiterPost.to(auswerten))' : 'weiterPost.to(auswerten)';
	return `// GENERIERT von team/n8n/bauen-verteiler.mjs – nicht von Hand ändern.
// ${v.name}: feste Adresse ${v.pfad} → ${v.pfad}-sb (Supabase) bzw. ${v.pfad}-pg (PostgreSQL) je nach Datenbank-Wahl.
// Logik: team/n8n/C_Verteiler.js (mit C_DatenbankWahl.js eingebettet).
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

${ausloeser}
const wahlLesen = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: ${JSON.stringify(C_DataBaseKnoten.WEICHE_LESEN)}, executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: ${tabelle}, matchType: 'allConditions', filters: { conditions: [{ keyName: 'schluessel', condition: 'eq', keyValue: ${JSON.stringify(C_DatenbankWahl.SCHLUESSEL)} }] } } } });
const ziel = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Ziel bestimmen', parameters: { mode: 'runOnceForAllItems', jsCode: ${JSON.stringify(zielJs(v))} } } });
const gewaehlt = ${wenn('Ziel gewählt?', '$json.weiter')};
const wahlFehlt = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(C_DataBaseKnoten.WEICHE_503)}, parameters: { respondWith: 'text', responseBody: expr('{{ $json.text }}'), options: { responseCode: 503, responseHeaders: { entries: [{ name: 'Content-Type', value: expr('{{ $json.typ }}') }] } } } } });
const wahlStop = node({ type: 'n8n-nodes-base.stopAndError', version: 1, config: { name: ${JSON.stringify(C_DataBaseKnoten.WEICHE_STOP)}, parameters: { errorMessage: expr('{{ $json.intern }}') } } });
${mitGet ? `const getOderPost = ${wenn('GET oder POST?', "$json.methode === 'GET'")};
const weiterGet = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Weiterleiten (GET)', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'GET', url: expr('{{ $json.url }}'), options: ${antwortOpt} } } });` : ''}
const weiterPost = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Weiterleiten (POST)', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'POST', url: expr('{{ $json.url }}'), sendHeaders: true, specifyHeaders: 'json', jsonHeaders: expr('{{ JSON.stringify($json.kopf) }}'), sendBody: true, contentType: 'binaryData', inputDataFieldName: 'data', options: ${antwortOpt} } } });
const auswerten = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Antwort auswerten', parameters: { mode: 'runOnceForAllItems', jsCode: ${JSON.stringify('// ===== C_Verteiler.js =====\n' + quelle('C_Verteiler.js') + '\n\nreturn [{ json: C_Verteiler.antwort($input.first().json) }];')} } } });
const weitergeben = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort weitergeben', parameters: { respondWith: 'text', responseBody: expr('{{ $json.text }}'), options: { responseCode: expr('{{ $json.code }}'), responseHeaders: { entries: [{ name: 'Content-Type', value: expr('{{ $json.typ }}') }] } } } } });
const gescheitert = ${wenn('Weiterleitung gescheitert?', "!!$json.fehler")};
const scheiterStop = node({ type: 'n8n-nodes-base.stopAndError', version: 1, config: { name: 'Weiterleitung gescheitert: Fehler auslösen', parameters: { errorMessage: expr('{{ $json.fehler }}') } } });

export default workflow('verteiler-${v.pfad}', '${v.name}')
${v.ausloeser.map((a, i) => `	.add(ausloeser${i}).to(wahlLesen)`).join('\n')}
	.add(wahlLesen).to(ziel).to(gewaehlt
		.onTrue(${weiter})
		.onFalse(wahlFehlt.to(wahlStop)))
	.add(auswerten).to(weitergeben).to(gescheitert.onTrue(scheiterStop));
`;
}

// Lage im Editor
const LAGE = { 'Datenbank-Wahl lesen': [224, 300], 'Ziel bestimmen': [448, 300], 'Ziel gewählt?': [672, 300], 'Wahl fehlt melden': [896, 500], 'Wahl fehlt: Fehler auslösen': [1120, 500],
	'GET oder POST?': [896, 200], 'Weiterleiten (GET)': [1120, 100], 'Weiterleiten (POST)': [1120, 300], 'Antwort auswerten': [1344, 200], 'Antwort weitergeben': [1568, 200],
	'Weiterleitung gescheitert?': [1792, 200], 'Weiterleitung gescheitert: Fehler auslösen': [2016, 200] };

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [schluessel, v] of Object.entries(VERTEILER)) {
		writeFileSync(join(hier, v.gen), sdkBauen(schluessel));
		const wf = sdkNachJson(join(hier, v.gen), EINSTELLUNGEN);
		v.ausloeser.forEach((a, i) => { const t = wf.nodes.find(n => n.name === a.name); t.webhookId = a.webhookId; t.position = [0, 200 + 200 * i]; });
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)');
	}
}

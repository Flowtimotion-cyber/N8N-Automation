// Baut die n8n-SDK-Datei für „PORTAL: Datenbank-Wahl setzen“ (team/n8n/datenbank-wahl.workflow.gen.js) und die Importdatei
// team/n8n/out/datenbank-wahl.workflow.json. Start: npm run team:bauen-datenbank-wahl
//
// Der Workflow hält die Wahl der Datenbank (Supabase / PostgreSQL) in der n8n-Datentabelle Portal_Einstellungen fest; die Weiche
// (C_DataBaseKnoten.weiche, Logik C_DatenbankWahl) in allen Workflows mit zwei Varianten liest sie. Gesetzt wird sie mit
//	npm run team:datenbank-wahl          (Wert aus der lokalen docs/team/konfig.js)
// Ablauf: Webhook portal-datenbank-wahl (POST, Kopfzeile x-wahl-geheim, body { wert }) → Wahl bisher (Datentabelle) → Anfrage prüfen
//   → Speichern? → ja: Wahl speichern (Upsert) → Antwort senden;  nein: Antwort senden (nur lesen, 401 Geheimwort, 400 Wert).
// Geheimwort: Im *.gen.js steht nur der Platzhalter __DATENBANK_WAHL_GEHEIM__ (Repo). In die Importdatei (team/n8n/out/, nicht im
// Repo) setzt dieser Generator das Geheimwort aus team/server/datenbank-wahl.hide.json (entsteht zufällig beim ersten Bau, nie im Repo).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { C_DatenbankWahl } from './C_DatenbankWahl.js';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const NAME = 'PORTAL: Datenbank-Wahl setzen';
export const WEBHOOK = 'portal-datenbank-wahl';
export const GEN = 'datenbank-wahl.workflow.gen.js';
export const JSON_DATEI = 'datenbank-wahl.workflow.json';
export const PLATZHALTER = '__DATENBANK_WAHL_GEHEIM__';
export const GEHEIM_DATEI = join(hier, '..', 'server', 'datenbank-wahl.hide.json');

export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all' };

export const POSITIONEN = {
	'Datenbank-Wahl': [0, 0], 'Wahl bisher': [224, 0], 'Anfrage prüfen': [448, 0], 'Speichern?': [672, 0], 'Wahl speichern': [896, -96], 'Antwort senden': [1120, 0]
};

/** Geheimwort für den Workflow und npm run team:datenbank-wahl (legt die Datei beim ersten Aufruf an). */
export function geheimwort() {
	if (!existsSync(GEHEIM_DATEI)) {
		writeFileSync(GEHEIM_DATEI, JSON.stringify({ geheim: 'wahl-' + randomBytes(24).toString('hex') }, null, '\t') + '\n');
		console.log('neu angelegt: team/server/datenbank-wahl.hide.json (Geheimwort)');
	}
	return JSON.parse(readFileSync(GEHEIM_DATEI, 'utf8')).geheim;
}

export function sdkBauen() {
	const W = C_DatenbankWahl;
	const LIB = '// ===== C_DatenbankWahl.js =====\n' + readFileSync(new URL('./C_DatenbankWahl.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '').trim() + '\n';
	const jsQuelle = js => 'LIB + ' + JSON.stringify(js);
	const tabelle = `{ __rl: true, mode: 'id', value: ${JSON.stringify(W.TABELLE)}, cachedResultName: ${JSON.stringify(W.TABELLEN_NAME)} }`;
	const filter = `matchType: 'allConditions', filters: { conditions: [{ keyName: 'schluessel', condition: 'eq', keyValue: ${JSON.stringify(W.SCHLUESSEL)} }] }`;
	// Das Geheimwort steht nur hier (Platzhalter im Repo, in der Importdatei vom Generator ersetzt)
	const pruefen = `const GEHEIM = '${PLATZHALTER}';
const zeilen = $('Wahl bisher').all().map(i => i.json);
return [{ json: C_DatenbankWahl.anfrage($('Datenbank-Wahl').first().json, GEHEIM, zeilen, Date.now()) }];`;

	return `// GENERIERT von team/n8n/bauen-datenbank-wahl.mjs – nicht von Hand ändern.
// ${NAME}. Webhook ${WEBHOOK} (POST, Kopfzeile x-wahl-geheim, body { wert: 'supabase' | 'postgre' }; ohne wert nur lesen).
// Schreibt die Wahl in die n8n-Datentabelle ${W.TABELLEN_NAME} (Zeile ${W.SCHLUESSEL}); Aufruf: npm run team:datenbank-wahl.
// Logik: team/n8n/C_DatenbankWahl.js.
import { workflow, node, trigger, ifElse, expr } from '@n8n/workflow-sdk';

// Klasse aus team/n8n (getestet), im Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Datenbank-Wahl', parameters: { httpMethod: 'POST', path: '${WEBHOOK}', responseMode: 'responseNode', options: {} } } });
const bisher = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Wahl bisher', executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: ${tabelle}, ${filter} } } });
const pruefen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Anfrage prüfen', parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle('\n' + pruefen)} } } });
const speichern = ifElse({ version: 2.2, config: { name: 'Speichern?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.speichern }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const schreiben = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Wahl speichern', parameters: { resource: 'row', operation: 'upsert', dataTableId: ${tabelle}, ${filter}, columns: { mappingMode: 'defineBelow', value: { schluessel: expr("{{ $('Anfrage prüfen').first().json.zeile.schluessel }}"), wert: expr("{{ $('Anfrage prüfen').first().json.zeile.wert }}"), gesetzt_am: expr("{{ $('Anfrage prüfen').first().json.zeile.gesetzt_am }}") }, matchingColumns: [], schema: [] } } } });
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify($('Anfrage prüfen').first().json.antwort) }}"), options: { responseCode: expr("{{ $('Anfrage prüfen').first().json.code }}") } } } });

export default workflow('${WEBHOOK}', '${NAME}')
	.add(api).to(bisher).to(pruefen)
	.to(speichern
		.onTrue(schreiben.to(antwort))
		.onFalse(antwort));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	writeFileSync(join(hier, GEN), sdkBauen());
	const wf = sdkNachJson(join(hier, GEN), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: FEHLER_WORKFLOW_PG }));
	for (const n of wf.nodes) if (POSITIONEN[n.name]) n.position = POSITIONEN[n.name];
	// Nur die Importdatei bekommt das Geheimwort (out/ ist nicht im Repo)
	const k = wf.nodes.find(n => n.name === 'Anfrage prüfen');
	k.parameters.jsCode = k.parameters.jsCode.replace("'" + PLATZHALTER + "'", "'" + geheimwort() + "'");
	writeFileSync(join(hier, 'out', JSON_DATEI), JSON.stringify(wf, null, '\t') + '\n');
	console.log('geschrieben: team/n8n/' + GEN + ' und team/n8n/out/' + JSON_DATEI + ' (' + wf.nodes.length + ' Knoten, mit Geheimwort)' +
		(C_DataBaseKnoten.weicheOhneTabelle() ? '  ⚠ ID der Datentabelle ' + C_DatenbankWahl.TABELLEN_NAME + ' fehlt noch (C_DatenbankWahl.TABELLE)' : ''));
}

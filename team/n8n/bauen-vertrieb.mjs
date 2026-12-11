// Baut die n8n-SDK-Dateien für „TEAM: Vertrieb-Pipeline (Twenty)“, eine je Datenbank-Variante (nur „Mitglied prüfen“ braucht die Datenbank):
//   supabase:  Webhook team-vertrieb     → team/n8n/vertrieb.workflow.gen.js
//   postgre:   Webhook team-vertrieb-pg  → team/n8n/vertrieb.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-vertrieb   (schreibt zusätzlich team/n8n/out/vertrieb.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Register Vertrieb und Diktat) schickt JSON { token, aktion, daten }
//   → Eingang → Mitglied prüfen (C_DataBase) → Anfrage prüfen (C_Vertrieb.anfrage)
//   → sofort antworten (Fehler, Rechte) oder Aufträge → Twenty (REST, je Auftrag, seitenweise) → Folgeaufträge
//   → ggf. Twenty 2 (Aufträge mit neu angelegter ID) → Antwort bauen → Antwort senden.
// Die Daten liegen in Twenty (twenty.hm-storage.de); Credentials: Datenbank (siehe C_DataBaseKnoten) und „Twentyapi“ (Bearer).
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026
// (team/n8n/vertrieb.supabase.vorlage.json).
// Datenbank-Weiche hinter dem Webhook „Vertrieb-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
// newCredential('Name') statt fester ID: Der n8n-MCP-Import übernimmt nur diese Form.
const CRED_TWENTY = "{ httpBearerAuth: newCredential('Twentyapi') }";
export const TWENTY_REST = 'https://twenty.hm-storage.de/rest/';

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Vertrieb-Pipeline (Twenty)', webhook: 'team-vertrieb', gen: 'vertrieb.workflow.gen.js', json: 'vertrieb.supabase.workflow.json', webhookId: null, fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: Vertrieb-Pipeline (Twenty, PostgreSQL)', webhook: 'team-vertrieb-pg', gen: 'vertrieb.postgre.workflow.gen.js', json: 'vertrieb.postgre.workflow.json', webhookId: '3b7e9d41-6c2a-4f85-9e13-a8d0c5f7b264', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true };

// Lage im Editor (wie live; Fehler und Antwort gehen jetzt in denselben Antwort-Knoten)
export const POSITIONEN = {
	'Vertrieb-API': [0, 96], 'Eingang': [224, 96], 'Mitglied prüfen': [448, 96], 'Anfrage prüfen': [672, 96], 'Was ist zu tun?': [896, 96],
	'Aufträge': [1120, 192], 'Twenty': [1344, 192], 'Folgeaufträge': [1568, 192], 'Zweiter Schritt?': [1792, 192], 'Twenty 2': [2016, 272],
	'Antwort bauen': [2240, 192], 'Antwort senden': [2464, 96]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-vertrieb.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-vertrieb: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_Vertrieb'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Vertrieb-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	// Switch-Regel: Zahl aus einem Ausdruck gleich einem festen Wert
	const fall = (key, ausdruck, wert) => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr(${JSON.stringify('{{ ' + ausdruck + ' }}')}), operator: { type: 'number', operation: 'equals' }, rightValue: ${wert} }], combinator: 'and' } }`;
	const twenty = (name, seiten) => `node({ type: 'n8n-nodes-base.httpRequest', version: 4.2, config: { name: ${JSON.stringify(name)}, alwaysOutputData: true, onError: 'continueRegularOutput', retryOnFail: true, maxTries: 3, waitBetweenTries: 3000, ` +
		`parameters: { method: expr('{{ $json.methode }}'), url: expr(${JSON.stringify("{{ '" + TWENTY_REST + "' + $json.pfad }}")}), authentication: 'genericCredentialType', genericAuthType: 'httpBearerAuth', ` +
		`sendBody: true, specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body || {}) }}'), ` +
		(seiten
			// alle Seiten holen (Twenty: pageInfo.hasNextPage / endCursor); höchstens 15 Seiten, 150 ms Abstand (Limit 100 Abrufe/Minute)
			? `options: { pagination: { pagination: { paginationMode: 'updateAParameterInEachRequest', parameters: { parameters: [{ name: 'starting_after', type: 'qs', value: expr('{{ $response.body.pageInfo.endCursor }}') }] }, ` +
				`paginationCompleteWhen: 'other', completeExpression: expr('{{ !$response.body.pageInfo || !$response.body.pageInfo.hasNextPage }}'), limitPagesFetched: true, maxRequests: 15, requestInterval: 150 } } } }, `
			: `options: {} }, `) +
		`credentials: ${CRED_TWENTY} } })`;

	const eingangJs = `${LIB}
// Anfrage des Portals lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht.
let b = $('Vertrieb-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
return [{ json: { token, aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {}, db: C_Vertrieb.mitgliedLesen(dataBase, token) } }];`;
	// Zugang und Rechte prüfen, Aufträge an Twenty festlegen. Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal.
	const anfrageJs = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) { const f = dataBase.fehlerAntwortVon(m); return [{ json: { weiter: 0, code: f.code, antwort: f.antwort } }]; }
	let ich = m.zeilen.find(z => z && z.mitglied_id) || null;
	// Testlauf nur aus dem n8n-Editor (manuelle Ausführung), nie über die echte Webhook-Adresse
	if (!ich && typeof $execution !== 'undefined' && $execution.mode === 'test' && E0.daten && E0.daten._test === true) ich = C_Vertrieb.TESTLAUF;
	return [{ json: C_Vertrieb.anfrage(ich, E0.token, E0.aktion, E0.daten) }];
} catch (e) {
	return [{ json: { weiter: 0, code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const auftraegeJs = `${LIB}
// Ein Item je Twenty-Aufruf
return C_Vertrieb.auftraege($('Anfrage prüfen').first().json).map(json => ({ json }));`;
	const folgeJs = `${LIB}
// Zweiter Schritt, wenn ein Auftrag auf eine neu angelegte ID wartet (z. B. Notiz → mit Chance verknüpfen)
return C_Vertrieb.folgeauftraege($('Aufträge').all().map(i => i.json), $('Twenty').all()).map(json => ({ json }));`;
	const antwortJs = `${LIB}
const a = $('Anfrage prüfen').first().json;
let ops2 = [], items2 = [];
try { if ($('Twenty 2').isExecuted) { ops2 = $('Folgeaufträge').all().map(i => i.json); items2 = $('Twenty 2').all(); } } catch (e) {}
return [{ json: C_Vertrieb.antwort(a, $('Aufträge').all().map(i => i.json), $('Twenty').all(), ops2, items2) }];`;

	return `// GENERIERT von team/n8n/bauen-vertrieb.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Register Vertrieb und Diktat).
// Eingabe JSON: { token, aktion: liste | details | stufe | speichern | notiz | kontakt_suchen, daten }. Zugriff: Rollen admin, dozent, vertrieb.
// Ablauf: Mitglied prüfen (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → Aufträge an Twenty (REST) → JSON-Antwort. Logik: team/n8n/C_Vertrieb.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Vertrieb-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', eingangJs)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', anfrageJs)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was ist zu tun?', parameters: { rules: { values: [${fall('twenty', '$json.weiter', 1)}, ${fall('antworten', '$json.weiter', 0)}] }, options: {} } } });
const auftraege = ${code('Aufträge', auftraegeJs)};
const twenty1 = ${twenty('Twenty', true)};
const folge = ${code('Folgeaufträge', folgeJs)};
const zweiter = switchCase({ version: 3.2, config: { name: 'Zweiter Schritt?', parameters: { rules: { values: [${fall('fertig', '$json.leer ? 0 : 1', 0)}, ${fall('zweiter', '$json.leer ? 0 : 1', 1)}] }, options: {} } } });
const twenty2 = ${twenty('Twenty 2', false)};
const antwortBauen = ${code('Antwort bauen', antwortJs)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, auftraege.to(twenty1).to(folge).to(zweiter
			.onCase(0, antwortBauen.to(antwort))
			.onCase(1, twenty2.to(antwortBauen))))
		.onCase(1, antwort));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Vertrieb-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

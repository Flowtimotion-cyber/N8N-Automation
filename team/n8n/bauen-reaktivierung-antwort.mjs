// Baut die n8n-SDK-Dateien für „VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe“ (Karsten-Brücke), eine je Datenbank-Variante:
//   supabase:  → team/n8n/reaktivierung-antwort.workflow.gen.js           Webhook vertrieb-reaktivierung-antwort,    Portal-API team-api-v2
//   postgre:   → team/n8n/reaktivierung-antwort.postgre.workflow.gen.js   Webhook vertrieb-reaktivierung-antwort-pg, Portal-API team-api-v2-pg
// Start: npm run team:bauen-reaktivierung-antwort   (schreibt zusätzlich team/n8n/out/reaktivierung-antwort.<variante>.workflow.json zum Import)
//
// Ablauf: Reaktivierung-Antwort (Webhook) → [Webhook-Weiche] → Secret-Wahl lesen → Eingang prüfen → Aufgabe anlegen?
//   ja: Agenten-Token holen → Token lesen → Aufgabe anlegen (Portal-API v2) → Ergebnis auswerten → Antwort senden;
//   nein: Antwort senden (401 Secret, 200 gesperrt/doppelt, 503 Secret-Wahl fehlt) → Secret-Wahl fehlt? → ja: Stop and Error.
// Logik: team/n8n/C_ReaktivierungAntwort.js. Neu gegenüber live (sJO0sRp9EZLpKtSV): Knoten „Token lesen“ (das Token kommt über C_DataBase).
//
// Secrets (11.12.2026): In den *.gen.js steht nur der Platzhalter __REAKT_SECRETS__ (Repo). In die Importdatei der PostgreSQL-Variante
// (team/n8n/out/, nicht im Repo) setzt dieser Generator alle Secrets aus team/server/reakt-test.hide.json ein, mit ihrem Namen:
// „secret“ = TEST-Secret (entsteht zufällig beim ersten Bau), „secret1“ = das echte Secret aus GoHighLevel (von Hand eingetragen),
// weitere „secret2“ … möglich. Welches gilt, steht in der n8n-Datentabelle Portal_Einstellungen, Zeile GHL_SECRET (wert = Name);
// fehlt die Zeile oder ist der Name unbekannt: 503 und Fehler-Workflow. Testaufrufe: node team/server/reakt-test.mjs [--secret <name>].
// Die Supabase-Variante aus dem SDK ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“.
//
// Gruppe D (11.12.2026): Die feste Adresse vertrieb-reaktivierung-antwort (in GoHighLevel eingetragen) gehört jetzt dem Verteiler
// (team/n8n/bauen-verteiler.mjs); er reicht jeden Aufruf an …-sb oder …-pg weiter, je nach Datenbank-Wahl. Beide Varianten haben
// hinter dem Webhook die Webhook-Weiche (409 nicht gewählte Variante, 503 Wahl fehlt). Importiert wird für Supabase der Live-Workflow
// sJO0sRp9EZLpKtSV mit Adresse vertrieb-reaktivierung-antwort-sb und Weiche. Weil er das echte Secret enthält, liegt er nur lokal:
// team/n8n/out/reaktivierung-antwort.live.json (git-ignoriert, über die n8n-API gelesen); fehlt die Datei, entsteht keine Supabase-Importdatei.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { C_DatenbankWahl } from './C_DatenbankWahl.js';
import { C_ReaktivierungAntwort } from './C_ReaktivierungAntwort.js';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const KONFIG = runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8') + '\n;teamPortalKonfig()');
export const PLATZHALTER = '__REAKT_SECRETS__';
export const SECRET_WAHL_LESEN = 'Secret-Wahl lesen';
export const TEST_SECRET_DATEI = join(hier, '..', 'server', 'reakt-test.hide.json');

export const VARIANTEN = {
	// webhookId bis 11.12.2026 (Adresse vertrieb-reaktivierung-antwort): 2d145f8b-0404-4aad-b59d-bc3246a7fb7c
	supabase: { db: 'supabase', name: 'VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe', kennung: 'vertrieb-reaktivierung-antwort', webhook: 'vertrieb-reaktivierung-antwort-sb', webhookId: '6b196233-630b-4d19-b8bf-b114bdc6b094', portalApi: KONFIG.n8n.portalApis.supabase.url, gen: 'reaktivierung-antwort.workflow.gen.js', json: 'reaktivierung-antwort.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe (PostgreSQL)', kennung: 'vertrieb-reaktivierung-antwort-pg', webhook: 'vertrieb-reaktivierung-antwort-pg', webhookId: 'ab33ebf5-f972-4752-a957-5d6401502352', portalApi: KONFIG.n8n.portalApis.postgre.url, gen: 'reaktivierung-antwort.postgre.workflow.gen.js', json: 'reaktivierung-antwort.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live: nur Fehlerläufe speichern (im Body können E-Mail und Telefon stehen)
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataSuccessExecution: 'none', saveDataErrorExecution: 'all' };

export const AUSLOESER = 'Reaktivierung-Antwort';
export const LIVE = join(hier, 'out', 'reaktivierung-antwort.live.json');

/** Supabase-Fassung zum Import: Live-Workflow (mit echtem Secret, nur lokal) mit Adresse …-sb und Weiche. */
export function supabaseAusLive(live) {
	const v = VARIANTEN.supabase;
	return C_DataBaseKnoten.liveMitWebhookWeiche(live, 'supabase', { pfad: v.webhook, ausloeser: [{ name: AUSLOESER, webhookId: v.webhookId }], einstellungen: { timezone: 'Europe/Berlin' } });
}

export const POSITIONEN = {
	'Reaktivierung-Antwort': [0, 80], 'Secret-Wahl lesen': [224, 80], 'Eingang prüfen': [448, 80], 'Aufgabe anlegen?': [672, 80], 'Agenten-Token holen': [896, 0],
	'Token lesen': [1120, 0], 'Aufgabe anlegen (Portal-API v2)': [1344, 0], 'Ergebnis auswerten': [1568, 0], 'Antwort senden': [1792, 80],
	'Secret-Wahl fehlt?': [2016, 80], 'Secret-Wahl fehlt: Fehler auslösen': [2240, 0]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-reaktivierung-antwort.mjs) =====
const R = C_ReaktivierungAntwort;
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-reaktivierung-antwort: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_ReaktivierungAntwort'], hilfen: HILFEN, ungetestetErlauben });

/** Alle Secrets aus reakt-test.hide.json mit Namen secret, secret1, secret2 … (legt die Datei mit dem TEST-Secret beim ersten Aufruf an). */
export function secrets() {
	testSecret();
	const j = JSON.parse(readFileSync(TEST_SECRET_DATEI, 'utf8'));
	return Object.fromEntries(Object.entries(j).filter(([k, v]) => /^secret\d*$/.test(k) && typeof v === 'string' && v));
}

/** TEST-Secret für die PostgreSQL-Variante (legt die Datei beim ersten Aufruf an). */
export function testSecret() {
	if (!existsSync(TEST_SECRET_DATEI)) {
		writeFileSync(TEST_SECRET_DATEI, JSON.stringify({ secret: 'test-' + randomBytes(24).toString('hex') }, null, '\t') + '\n');
		console.log('neu angelegt: team/server/reakt-test.hide.json (TEST-Secret)');
	}
	return JSON.parse(readFileSync(TEST_SECRET_DATEI, 'utf8')).secret;
}

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, [AUSLOESER]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;

	const JS = {
		// Die Secrets stehen nur hier ({ name: secret }; Platzhalter im Repo, in die Importdatei setzt sie der Generator ein).
		// Welches gilt, sagt Portal_Einstellungen (Zeile GHL_SECRET); fehlt die Wahl: 503, danach Abbruch (Fehler-Workflow).
		eingang: `const SECRETS = '${PLATZHALTER}';
const wahl = R.secretWahl($('${SECRET_WAHL_LESEN}').all().map(i => i.json), SECRETS);
if (wahl.fehler) return [{ json: { aktion: 'fehler', code: 503, intern: wahl.fehler, antwort: { ok: false, fehler: 'Die Secret-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.' } } }];
const e = R.eingang($('Reaktivierung-Antwort').first().json, wahl.secret, Date.now(), $getWorkflowStaticData('global'));
return [{ json: e.aktion === 'anlegen' ? { ...e, db: R.tokenAuftrag(dataBase) } : e }];`,
		// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es; der Aufrufer bekommt eine Fehlerantwort von n8n)
		token: `const r = E('Agenten-Token holen', $('Eingang prüfen').first().json.db);
if (!r.ok) throw new Error('Agenten-Token holen: ' + r.fehler);
return [{ json: { token: R.token(r.zeilen) } }];`,
		ergebnis: `return [{ json: R.ergebnis($input.first().json) }];`
	};

	return `// GENERIERT von team/n8n/bauen-reaktivierung-antwort.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom GoHighLevel-Workflow „Reaktivierung: Antwort → Karsten“ (Header x-reakt-secret).
// Legt über die Portal-API (${v.portalApi}) eine Aufgabe für Karsten an; die WhatsApp an ihn kommt vom Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_ReaktivierungAntwort.js.
import { workflow, node, trigger, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Reaktivierung-Antwort', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: {} } } });
const tabelle = { __rl: true, mode: 'id', value: ${JSON.stringify(C_DatenbankWahl.TABELLE)}, cachedResultName: ${JSON.stringify(C_DatenbankWahl.TABELLEN_NAME)} };
const secretLesen = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: '${SECRET_WAHL_LESEN}', executeOnce: true, alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: tabelle, matchType: 'allConditions', filters: { conditions: [{ keyName: 'schluessel', condition: 'eq', keyValue: '${C_ReaktivierungAntwort.SECRET_WAHL}' }] } } } });
const eingang = ${code('Eingang prüfen', JS.eingang)};
const anlegen = ifElse({ version: 2.2, config: { name: 'Aufgabe anlegen?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'anlegen' }], combinator: 'and' } } } });
const tokenHolen = ${C_DataBaseKnoten.db(v.db, 'Agenten-Token holen', "$('Eingang prüfen').first().json.db")};
const tokenLesen = ${code('Token lesen', JS.token)};
const aufgabe = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Aufgabe anlegen (Portal-API v2)', executeOnce: true, parameters: { method: 'POST', url: '${v.portalApi}', sendHeaders: true, headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }, { name: 'User-Agent', value: 'momentum-agent/1' }] }, sendBody: true, contentType: 'raw', rawContentType: 'application/json', body: expr("{{ JSON.stringify({ token: $json.token || '', aktion: 'aufgabe_speichern', daten: $('Eingang prüfen').first().json.daten }) }}"), options: { timeout: 90000, response: { response: { fullResponse: true, neverError: true } } } } } });
const ergebnis = ${code('Ergebnis auswerten', JS.ergebnis)};
${weiche.kopf}
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });
const wahlFehlt = ifElse({ version: 2.2, config: { name: 'Secret-Wahl fehlt?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ !!$json.intern }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const wahlStop = node({ type: 'n8n-nodes-base.stopAndError', version: 1, config: { name: 'Secret-Wahl fehlt: Fehler auslösen', parameters: { errorMessage: expr('{{ $json.intern }}') } } });

export default workflow('${v.kennung}', '${v.name}')
	.add(api).to(${weiche.kette('secretLesen')})
	.add(secretLesen).to(eingang).to(anlegen
		.onTrue(tokenHolen.to(tokenLesen).to(aufgabe).to(ergebnis).to(antwort))
		.onFalse(antwort))
	.add(antwort).to(wahlFehlt.onTrue(wahlStop));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, [AUSLOESER]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		wf.nodes.find(n => n.name === AUSLOESER).webhookId = v.webhookId;
		// Nur die Importdatei der PostgreSQL-Variante bekommt die Secrets (out/ ist nicht im Repo)
		let namen = '';
		if (kennung === 'postgre') {
			const alle = secrets();
			namen = Object.keys(alle).join(', ');
			const knoten = wf.nodes.find(n => n.name === 'Eingang prüfen');
			const vorher = knoten.parameters.jsCode;
			knoten.parameters.jsCode = vorher.replace("'" + PLATZHALTER + "'", JSON.stringify(alle));
			if (knoten.parameters.jsCode === vorher) throw new Error('Platzhalter der Secrets nicht gefunden');
		}
		if (kennung === 'supabase') {
			// Import: Live-Workflow mit neuer Adresse und Weiche (der SDK-Bau bleibt bis zum Test gegen Supabase gesperrt)
			if (!existsSync(LIVE)) { console.log('⚠ team/n8n/out/reaktivierung-antwort.live.json fehlt: keine Supabase-Importdatei (Live-Workflow sJO0sRp9EZLpKtSV über die n8n-API sichern)'); continue; }
			const sb = supabaseAusLive(JSON.parse(readFileSync(LIVE, 'utf8')));
			writeFileSync(join(hier, 'out', v.json), JSON.stringify(sb, null, '\t') + '\n');
			console.log('geschrieben: team/n8n/' + v.gen + ' (SDK, VORLÄUFIG gesperrt) und team/n8n/out/' + v.json + ' (Live + Weiche, Adresse ' + v.webhook + ', mit echtem Secret, ' + sb.nodes.length + ' Knoten)');
			continue;
		}
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' +
			(kennung === 'postgre' ? ', mit den Secrets ' + namen + ' (Wahl: Portal_Einstellungen, Zeile ' + C_ReaktivierungAntwort.SECRET_WAHL + ')' : ', Secret als Platzhalter') + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

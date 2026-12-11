// Baut die n8n-SDK-Dateien für „TEAM: WhatsApp-Vorlage senden (App)“, eine je Datenbank-Variante:
//   supabase:  Webhook team-inbox-vorlage     → team/n8n/wa-vorlage.workflow.gen.js
//   postgre:   Webhook team-inbox-vorlage-pg  → team/n8n/wa-vorlage.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-vorlage   (schreibt zusätzlich team/n8n/out/wa-vorlage.<variante>.workflow.json zum Import)
//
// Ablauf: Portal (Register WhatsApp, Gespräch mit geschlossenem 24-Stunden-Fenster) oder Handy-App schickt { token, aktion: 'vorlage', daten }
//   → Eingang → Mitglied prüfen → Vorlage prüfen → Erlaubt? → Gespräch laden → Nachricht bauen → Darf raus? → WhatsApp senden (Cloud API)
//   → Versand auswerten → Gesendet? → Ausgang speichern (kom_ausgang, pausiert den Bot) → Gesendet melden → Antwort senden.
// Logik: team/n8n/C_WhatsAppVorlage.js. Credentials: Datenbank (siehe C_DataBaseKnoten) und „Whatsapp Momentum“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 24.11.2026
// (OsLyyXUA3G4WyETH, nur in n8n gebaut; Referenz team/n8n/wa-vorlage.supabase.vorlage.json).
// Datenbank-Weiche hinter dem Webhook „Vorlage-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { PNID } from './bauen-wa-inbox.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const CRED_WA = "{ httpHeaderAuth: newCredential('Whatsapp Momentum') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: WhatsApp-Vorlage senden (App)', webhook: 'team-inbox-vorlage', gen: 'wa-vorlage.workflow.gen.js', json: 'wa-vorlage.supabase.workflow.json', webhookId: 'fe096bbb-21ad-4518-8657-41e3c6077b64', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: WhatsApp-Vorlage senden (App, PostgreSQL)', webhook: 'team-inbox-vorlage-pg', gen: 'wa-vorlage.postgre.workflow.gen.js', json: 'wa-vorlage.postgre.workflow.json', webhookId: 'c3e81f5a-6b2d-4a97-8e10-5f4d2b7a9c63', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live (dort zusätzlich binaryMode: 'separate', ohne Bedeutung ohne Binärdaten)
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true };

// Lage im Editor (wie live)
export const POSITIONEN = {
	'Vorlage-API': [0, 224], 'Eingang': [224, 224], 'Mitglied prüfen': [448, 224], 'Vorlage prüfen': [672, 224], 'Erlaubt?': [896, 224],
	'Gespräch laden': [1120, 144], 'Nachricht bauen': [1344, 144], 'Darf raus?': [1568, 144], 'WhatsApp senden': [1792, 80], 'Versand auswerten': [2016, 80],
	'Gesendet?': [2240, 80], 'Ausgang speichern': [2464, 0], 'Gesendet melden': [2688, 0], 'Antwort senden': [2912, 224]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-vorlage.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const dbFehler = e => { const f = dataBase.fehlerAntwortVon(e); return [{ json: { ok: false, code: f.code, antwort: f.antwort } }]; };
const A = () => $('Vorlage prüfen').first().json;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-vorlage: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WhatsAppVorlage'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Vorlage-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const db = (name, auftrag) => C_DataBaseKnoten.db(v.db, name, auftrag);
	const wenn = name => `ifElse({ version: 2.2, config: { name: ${JSON.stringify(name)}, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.ok }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } })`;

	const JS = {
		eingang: `// Anfrage lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht.
const e = C_WhatsAppVorlage.eingang($('Vorlage-API').first().json.body);
return [{ json: { ...e, db: C_WhatsAppVorlage.mitgliedLesen(dataBase, e.token) } }];`,
		// Zugang und Vorlage prüfen; Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal
		pruefen: `const E0 = $('Eingang').first().json;
const m = E('Mitglied prüfen', E0.db);
if (!m.ok) return dbFehler(m);
const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
const a = C_WhatsAppVorlage.pruefen(ich, E0);
if (a.ok) a.db = C_WhatsAppVorlage.gespraechLesen(dataBase, a.konversation_id);
return [{ json: a }];`,
		bauen: `const a = A();
const k = E('Gespräch laden', a.db); if (!k.ok) return dbFehler(k);
return [{ json: C_WhatsAppVorlage.nachrichtBauen(a, k.zeilen.find(z => z && z.konversation_id) || null) }];`,
		versand: `// Antwort der Cloud API auswerten; bei Erfolg den Auftrag zum Ablegen festlegen
const r = C_WhatsAppVorlage.versandAuswerten($input.first().json);
if (r.ok) r.db = C_WhatsAppVorlage.ausgangAuftrag(dataBase, A(), r.nachricht_id);
return [{ json: r }];`,
		gesendet: `const v = $('Versand auswerten').first().json;
let abgelegt = false;
try { abgelegt = E('Ausgang speichern', v.db).ok; } catch (e) {}
return [{ json: C_WhatsAppVorlage.gesendetAntwort(A(), v.nachricht_id, abgelegt) }];`
	};

	return `// GENERIERT von team/n8n/bauen-wa-vorlage.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}: freigegebene WhatsApp-Vorlage senden, wenn das 24-Stunden-Fenster zu ist.
// Zugriff: aktive Menschen mit Rolle admin, dozent oder vertrieb. Die gesendete Vorlage pausiert den Bot (kom_ausgang).
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_WhatsAppVorlage.js.
import { workflow, node, trigger, switchCase, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Vorlage-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS.eingang)};
const mitglied = ${db('Mitglied prüfen', "$('Eingang').first().json.db")};
const pruefen = ${code('Vorlage prüfen', JS.pruefen)};
const erlaubt = ${wenn('Erlaubt?')};
const gespraech = ${db('Gespräch laden', "$('Vorlage prüfen').first().json.db")};
const bauen = ${code('Nachricht bauen', JS.bauen)};
const darfRaus = ${wenn('Darf raus?')};
const senden = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'WhatsApp senden', parameters: { method: 'POST', url: 'https://graph.facebook.com/v26.0/${PNID}/messages', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.wa_body) }}'), options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_WA} } });
const auswerten = ${code('Versand auswerten', JS.versand)};
const gesendet = ${wenn('Gesendet?')};
const speichern = ${db('Ausgang speichern', "$('Versand auswerten').first().json.db")};
const fertig = ${code('Gesendet melden', JS.gesendet)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(pruefen)
	.to(erlaubt
		.onTrue(gespraech.to(bauen).to(darfRaus
			.onTrue(senden.to(auswerten).to(gesendet.onTrue(speichern.to(fertig).to(antwort)).onFalse(antwort)))
			.onFalse(antwort)))
		.onFalse(antwort));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Vorlage-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

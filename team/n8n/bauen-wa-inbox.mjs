// Baut die n8n-SDK-Dateien für „TEAM: WhatsApp-Inbox (Portal)“, eine je Datenbank-Variante (bis 04.12.2026 kommunikation/n8n/bauen-inbox.mjs):
//   supabase:  Webhook team-inbox     → team/n8n/wa-inbox.workflow.gen.js
//   postgre:   Webhook team-inbox-pg  → team/n8n/wa-inbox.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-inbox   (schreibt zusätzlich team/n8n/out/wa-inbox.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Register WhatsApp; Aufgaben-Dialog für „benachrichtigung_aus“) schickt JSON { token, aktion, daten }
//   → Eingang → Mitglied prüfen (C_DataBase) → Anfrage prüfen (C_WhatsAppInbox.anfrage + auftraege) → je Aktion:
//     liste:   Gespräche laden → Letzte Nachrichten → Liste bauen
//     verlauf: Gespräch laden → Nachrichten laden → Verlauf bauen
//     senden:  Gespräch zum Senden → Senden prüfen → Darf raus? → WhatsApp senden (Cloud API) → Versand auswerten → Gesendet?
//              → Ausgang speichern (kom_ausgang, pausiert den Bot) → Gesendet melden
//     modus:   Modus setzen (kom_modus_setzen) → Modus melden      status: Status setzen → Status melden
//     benachrichtigung_aus: WhatsApp abwählen (kom_benachrichtigungen) → Abwahl melden
//   → Antwort senden.
// Credentials: Datenbank (siehe C_DataBaseKnoten) und „Whatsapp Momentum“ (Header Auth für die Cloud API).
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 27.10.2026
// (gebaut vom früheren kommunikation/n8n/bauen-inbox.mjs).
// Datenbank-Weiche hinter dem Webhook „Inbox-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
// WhatsApp-Nummer HermetikFlow (Cloud API) und Zugang dazu; newCredential('Name'): Der n8n-MCP-Import übernimmt nur diese Form.
export const PNID = '1412160901975864';
const CRED_WA = "{ httpHeaderAuth: newCredential('Whatsapp Momentum') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: WhatsApp-Inbox (Portal)', webhook: 'team-inbox', gen: 'wa-inbox.workflow.gen.js', json: 'wa-inbox.supabase.workflow.json', webhookId: null, fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: WhatsApp-Inbox (Portal, PostgreSQL)', webhook: 'team-inbox-pg', gen: 'wa-inbox.postgre.workflow.gen.js', json: 'wa-inbox.postgre.workflow.json', webhookId: '7d4a2c18-9e5b-4f03-a6c1-2b8e0f9d3a57', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live: erfolgreiche Ausführungen nicht speichern (Gesprächsinhalte)
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, saveDataSuccessExecution: 'none' };

// Lage im Editor (wie live)
export const POSITIONEN = {
	'Inbox-API': [0, 608], 'Eingang': [224, 608], 'Mitglied prüfen': [448, 608], 'Anfrage prüfen': [672, 608], 'Was tun?': [896, 544],
	'Gespräche laden': [2240, 0], 'Letzte Nachrichten': [2464, 0], 'Liste bauen': [2688, 0],
	'Gespräch laden': [2240, 192], 'Nachrichten laden': [2464, 192], 'Verlauf bauen': [2688, 192],
	'Gespräch zum Senden': [1120, 528], 'Senden prüfen': [1344, 528], 'Darf raus?': [1568, 528], 'WhatsApp senden': [1792, 464], 'Versand auswerten': [2016, 464],
	'Gesendet?': [2240, 464], 'Ausgang speichern': [2464, 384], 'Gesendet melden': [2688, 384],
	'Modus setzen': [2464, 800], 'Modus melden': [2688, 800], 'Status setzen': [2464, 992], 'Status melden': [2688, 992],
	'WhatsApp abwählen': [2464, 1184], 'Abwahl melden': [2688, 1184], 'Antwort senden': [2912, 608]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-inbox.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const dbFehler = e => { const f = dataBase.fehlerAntwortVon(e); return [{ json: { aktion: 'fehler', ok: false, code: f.code, antwort: f.antwort } }]; };
const A = () => $('Anfrage prüfen').first().json;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-inbox: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WhatsAppInbox'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Inbox-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const db = (name, auftrag) => C_DataBaseKnoten.db(v.db, name, auftrag);
	const AD = "$('Anfrage prüfen').first().json.db";
	const fall = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;
	const wenn = name => `ifElse({ version: 2.2, config: { name: ${JSON.stringify(name)}, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.ok }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } })`;

	const JS = {
		eingang: `// Anfrage des Portals lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht.
let b = $('Inbox-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
return [{ json: { token, aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {}, db: C_WhatsAppInbox.mitgliedLesen(dataBase, token) } }];`,
		// Zugang prüfen, Datenbank-Aufträge der Aktion festlegen. Fehler der Datenbank (z. B. gesperrt) gehen verständlich ans Portal.
		anfrage: `const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) return dbFehler(m);
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const a = C_WhatsAppInbox.anfrage(ich, E0.aktion, E0.daten);
	if (a.aktion !== 'fehler') a.db = C_WhatsAppInbox.auftraege(dataBase, a);
	return [{ json: a }];
} catch (e) {
	return [{ json: { aktion: 'fehler', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`,
		liste: `const a = A();
const k = E('Gespräche laden', a.db.konv); if (!k.ok) return dbFehler(k);
const n = E('Letzte Nachrichten', a.db.nachr); if (!n.ok) return dbFehler(n);
return [{ json: { code: 200, antwort: { ok: true, gespraeche: C_WhatsAppInbox.liste(k.zeilen, n.zeilen, Date.now()), stand: new Date().toISOString() } } }];`,
		verlauf: `const a = A();
const k = E('Gespräch laden', a.db.konv); if (!k.ok) return dbFehler(k);
const konv = k.zeilen.find(z => z && z.konversation_id);
if (!konv) return [{ json: { code: 404, antwort: { ok: false, fehler: 'Gespräch nicht gefunden.' } } }];
const n = E('Nachrichten laden', a.db.nachr); if (!n.ok) return dbFehler(n);
return [{ json: { code: 200, antwort: { ok: true, ...C_WhatsAppInbox.verlauf(konv, n.zeilen, Date.now()) } } }];`,
		senden: `const a = A();
const k = E('Gespräch zum Senden', a.db.konv); if (!k.ok) return dbFehler(k);
const p = C_WhatsAppInbox.sendenPruefen(k.zeilen.find(z => z && z.konversation_id), a.text, Date.now());
return [{ json: p.ok ? { ok: true, wa_body: p.wa_body } : { ok: false, code: 400, antwort: { ok: false, fehler: p.fehler } } }];`,
		versand: `// Antwort der Cloud API auswerten; bei Erfolg den Auftrag zum Ablegen festlegen
const r = C_WhatsAppInbox.versandAuswerten($input.first().json);
if (r.ok) r.db = C_WhatsAppInbox.ausgangAuftrag(dataBase, A(), r.nachricht_id);
return [{ json: r }];`,
		gesendet: `const v = $('Versand auswerten').first().json;
let abgelegt = false;
try { abgelegt = E('Ausgang speichern', v.db).ok; } catch (e) {}
return [{ json: C_WhatsAppInbox.gesendetAntwort(A(), v.nachricht_id, abgelegt) }];`,
		modus: `const a = A();
const r = E('Modus setzen', a.db.modus); if (!r.ok) return dbFehler(r);
return [{ json: { code: 200, antwort: { ok: true, modus: a.modus } } }];`,
		status: `const a = A();
const r = E('Status setzen', a.db.status); if (!r.ok) return dbFehler(r);
return [{ json: { code: 200, antwort: { ok: true, status: a.status } } }];`,
		abwahl: `const r = E('WhatsApp abwählen', A().db.abwahl); if (!r.ok) return dbFehler(r);
return [{ json: { code: 200, antwort: { ok: true } } }];`
	};

	return `// GENERIERT von team/n8n/bauen-wa-inbox.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (docs/team/index.html, Register WhatsApp).
// Aktionen: liste, verlauf, senden (nur WhatsApp, nur im 24-Stunden-Fenster), modus (ki|mensch), status (offen|erledigt), benachrichtigung_aus.
// Zugriff: aktive Menschen mit Rolle admin, dozent oder vertrieb (benachrichtigung_aus: alle Menschen). Antwort aus dem Portal pausiert den Bot (kom_ausgang).
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_WhatsAppInbox.js.
import { workflow, node, trigger, ifElse, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Inbox-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS.eingang)};
const mitglied = ${db('Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', JS.anfrage)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${['liste', 'verlauf', 'senden', 'modus', 'status', 'fehler', 'benachrichtigung_aus'].map(fall).join(', ')}] } } } });
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

// liste
const gespraeche = ${db('Gespräche laden', AD + '.konv')};
const letzte = ${db('Letzte Nachrichten', AD + '.nachr')};
const liste = ${code('Liste bauen', JS.liste)};
// verlauf
const gespraech = ${db('Gespräch laden', AD + '.konv')};
const nachrichten = ${db('Nachrichten laden', AD + '.nachr')};
const verlauf = ${code('Verlauf bauen', JS.verlauf)};
// senden
const gespraechSenden = ${db('Gespräch zum Senden', AD + '.konv')};
const sendenPruefen = ${code('Senden prüfen', JS.senden)};
const darfRaus = ${wenn('Darf raus?')};
const senden = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'WhatsApp senden', parameters: { method: 'POST', url: 'https://graph.facebook.com/v26.0/${PNID}/messages', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.wa_body) }}'), options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_WA} } });
const auswerten = ${code('Versand auswerten', JS.versand)};
const gesendet = ${wenn('Gesendet?')};
const speichern = ${db('Ausgang speichern', "$('Versand auswerten').first().json.db")};
const fertig = ${code('Gesendet melden', JS.gesendet)};
// modus
const modus = ${db('Modus setzen', AD + '.modus')};
const modusOk = ${code('Modus melden', JS.modus)};
// status
const status = ${db('Status setzen', AD + '.status')};
const statusOk = ${code('Status melden', JS.status)};
// benachrichtigung_aus
const abwaehlen = ${db('WhatsApp abwählen', AD + '.abwahl')};
const abwaehlenOk = ${code('Abwahl melden', JS.abwahl)};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, gespraeche.to(letzte).to(liste).to(antwort))
		.onCase(1, gespraech.to(nachrichten).to(verlauf).to(antwort))
		.onCase(2, gespraechSenden.to(sendenPruefen).to(darfRaus.onTrue(senden.to(auswerten).to(gesendet.onTrue(speichern.to(fertig).to(antwort)).onFalse(antwort))).onFalse(antwort)))
		.onCase(3, modus.to(modusOk).to(antwort))
		.onCase(4, status.to(statusOk).to(antwort))
		.onCase(5, antwort)
		.onCase(6, abwaehlen.to(abwaehlenOk).to(antwort)));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Inbox-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

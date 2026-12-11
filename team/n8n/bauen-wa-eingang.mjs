// Baut die n8n-SDK-Dateien für „KOM: WhatsApp Eingang (Workflow A)“, eine je Datenbank-Variante (bis 04.12.2026 kommunikation/n8n/bauen.mjs):
//   supabase:  Webhook wa-eingang-sb  → team/n8n/wa-eingang.workflow.gen.js
//   postgre:   Webhook wa-eingang-pg  → team/n8n/wa-eingang.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-eingang   (schreibt zusätzlich team/n8n/out/wa-eingang.<variante>.workflow.json zum Import)
//
// Gruppe D (11.12.2026): Die feste Adresse wa-eingang, die bei Meta eingetragen ist, gehört jetzt dem Verteiler
// (team/n8n/bauen-verteiler.mjs). Er reicht jeden Aufruf unverändert an wa-eingang-sb oder wa-eingang-pg weiter, je nach Datenbank-Wahl.
// Beide Varianten haben hinter jedem Auslöser eine Webhook-Weiche („… (GET)“, „… (POST)“): Aufruf der nicht gewählten Variante → 409,
// Wahl fehlt → 503 und Abbruch. Importiert wird für Supabase NICHT der Bau aus dem SDK (VORLÄUFIG gesperrt), sondern der Live-Workflow
// ogODRRnEHNP5yg4B (Sicherung n8n-sicherung/ogODRRnEHNP5yg4B.json) mit neuer Adresse wa-eingang-sb und den beiden Weichen.
//
// GET  (Meta richtet den Webhook ein): Verify vorbereiten → Verify-Token prüfen (kom_wa_verify_ok) → Token auswerten → Token und Modus ok?
//      → Challenge zurück (200) bzw. 403 Verifizierung
// POST (Nachrichten, Status): Einstellungen → Rohdaten lesen → Signatur prüfen (kom_wa_signatur_ok) → Signatur auswerten → Signatur gültig?
//      → 200 an Meta → Normalisieren → Nachricht oder Status?
//        Nachricht: Nachricht speichern (kom_eingang, je Nachricht) → Neue Nachrichten → Workflow B starten (je neue Nachricht, ohne zu warten)
//        Status:    Status speichern (kom_status, je Status) → Status geprüft
//      ungültige Signatur → 401 Signatur
// Fehler der Datenbank brechen den Lauf ab (der Fehler-Workflow meldet sie), wie in der Fassung vom 27.10.2026.
// Die Supabase-Variante aus dem SDK ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“ (Referenz team/n8n/wa-eingang.supabase.vorlage.json).
// Die PostgreSQL-Variante prüft die Signatur mit dem App-Secret aus ihrer Datenbank (portal_dev: TEST-App-Secret, Testnachrichten mit
// team/server/wa-test.mjs); echte Meta-Aufrufe kommen erst an, wenn dort das echte App-Secret steht.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { PNID } from './bauen-wa-inbox.mjs';
import { WABA } from './bauen-wa-team.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

// workflowB: Workflow „KOM: WhatsApp Antwort (Workflow B)“ der Variante (ID in n8n). Für postgre nach dem Import von B eintragen.
export const VARIANTEN = {
	// webhookIds bis 11.12.2026 (Adresse wa-eingang): cd5a3b19-8bd9-4f86-bc04-74b29a0bfb6a / 3c4b1d5c-17be-40c9-bc72-1bfbb5a062bb
	supabase: { db: 'supabase', name: 'KOM: WhatsApp Eingang (Workflow A)', webhook: 'wa-eingang-sb', gen: 'wa-eingang.workflow.gen.js', json: 'wa-eingang.supabase.workflow.json',
		webhookIds: { get: '9367c118-3620-4c25-b790-417479fd86ff', post: 'cf3817e4-c2b4-483e-b515-c8ba9121e791' }, workflowB: 'DVGX3cltu2qbqLJE', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'KOM: WhatsApp Eingang (Workflow A, PostgreSQL)', webhook: 'wa-eingang-pg', gen: 'wa-eingang.postgre.workflow.gen.js', json: 'wa-eingang.postgre.workflow.json',
		webhookIds: { get: '5b1e7c20-3f4a-4d86-9a0b-c2e8f6d41a93', post: 'e9a40d6c-1b7f-4c35-8e2a-7d05f3b9c618' }, workflowB: 'atNrfXEKXtqFeCnB', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live: erfolgreiche Läufe nicht speichern (Nachrichteninhalte), Fehlerläufe ganz, höchstens 60 s
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveManualExecutions: true, saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none', executionTimeout: 60 };

// Auslöser und Namenszusatz ihrer Weiche
export const AUSLOESER = [{ name: 'WA Verifizierung (GET)', zusatz: ' (GET)', id: 'wg' }, { name: 'WA Eingang (POST)', zusatz: ' (POST)', id: 'wp' }];
// Live-Workflow (ohne Geheimnisse, deshalb im Repo) → Supabase-Fassung zum Import
export const LIVE = join(hier, '..', '..', 'n8n-sicherung', 'ogODRRnEHNP5yg4B.json');

/** Supabase-Fassung zum Import: Live-Workflow mit Adresse wa-eingang-sb und Weiche hinter beiden Auslösern. */
export function supabaseAusLive(live = JSON.parse(readFileSync(LIVE, 'utf8'))) {
	const v = VARIANTEN.supabase;
	return C_DataBaseKnoten.liveMitWebhookWeiche(live, 'supabase', { pfad: v.webhook, einstellungen: { timezone: 'Europe/Berlin' },
		ausloeser: AUSLOESER.map((a, i) => ({ name: a.name, zusatz: a.zusatz, webhookId: i ? v.webhookIds.post : v.webhookIds.get })) });
}

// Lage im Editor (wie live, neue Knoten dazwischen)
export const POSITIONEN = {
	'WA Verifizierung (GET)': [0, 96], 'Verify vorbereiten': [224, 96], 'Verify-Token prüfen': [448, 96], 'Token auswerten': [672, 96], 'Token und Modus ok?': [896, 96],
	'Challenge zurück': [1120, 0], '403 Verifizierung': [1120, 192],
	'WA Eingang (POST)': [0, 704], 'Einstellungen': [224, 704], 'Rohdaten lesen': [448, 704], 'Signatur prüfen': [672, 704], 'Signatur auswerten': [896, 704],
	'Signatur gültig?': [1120, 704], '200 an Meta': [1344, 608], '401 Signatur': [1344, 800], 'Normalisieren': [1568, 608], 'Nachricht oder Status?': [1792, 608],
	'Nachricht speichern (kom_eingang)': [2016, 512], 'Neue Nachrichten': [2240, 512], 'Workflow B starten': [2464, 512],
	'Status speichern (kom_status)': [2016, 704], 'Status geprüft': [2240, 704]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-eingang.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
// Ergebnis eines einzelnen Items (Datenbank-Knoten, der je Item läuft)
const E1 = (item, auftrag) => dataBase.ergebnis([item.json], auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-eingang: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WhatsAppEingang'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const [wg, wp] = AUSLOESER.map(a => C_DataBaseKnoten.webhookWeiche(v.db, [a.name], { id: a.id, zusatz: a.zusatz }));
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js, mitLib = true) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle((mitLib ? LIB + '\n' : '') + js)} } } })`;
	const db = (name, auftrag, opt) => C_DataBaseKnoten.db(v.db, name, auftrag, opt);
	const wenn = name => `ifElse({ version: 2.2, config: { name: ${JSON.stringify(name)}, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.ok }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } })`;
	const antwort = (name, text, codeNr) => `node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(name)}, parameters: { respondWith: 'text', responseBody: ${text}, options: { responseCode: ${codeNr} } } } })`;

	const JS = {
		verify: `return [{ json: { db: C_WhatsAppEingang.verifyAuftrag(dataBase, ($('WA Verifizierung (GET)').first().json.query || {})['hub.verify_token']) } }];`,
		token: `const r = E('Verify-Token prüfen', $('Verify vorbereiten').first().json.db);
if (!r.ok) throw new Error('Verify-Token prüfen: ' + r.fehler);
return [{ json: { ok: !!(r.wert && r.wert.ok === true) } }];`,
		// wie live; dazu der Auftrag für die Signaturprüfung
		rohdaten: `// Roher Body (für die HMAC-Prüfung byte-genau) und Signatur-Header. Ohne Rohdaten bleibt roh leer → Prüfung schlägt fehl.
// Die Binärdaten hängen am Webhook-Eintrag (nicht am Eingang dieses Knotens), deshalb direkt von dort dekodieren.
const it = $('WA Eingang (POST)').first();
const h = it.json.headers || {};
const b = it.binary && it.binary.data;
let roh = '';
if (b) {
	if (b.id) throw new Error('Rohdaten liegen im n8n-Dateispeicher (binaryDataMode filesystem/s3). Knoten "Rohdaten lesen" muss dann per Helper lesen.');
	roh = Buffer.from(String(b.data || ''), 'base64').toString('utf8');
}
const signatur = String(h['x-hub-signature-256'] || '');
return [{ json: { roh, signatur, db: C_WhatsAppEingang.signaturAuftrag(dataBase, roh, signatur) } }];`,
		signatur: `const r = E('Signatur prüfen', $('Rohdaten lesen').first().json.db);
if (!r.ok) throw new Error('Signatur prüfen: ' + r.fehler);
return [{ json: { ok: !!(r.wert && r.wert.ok === true) } }];`,
		normalisieren: `const S = $('Einstellungen').first().json;
let body;
try { body = JSON.parse($('Rohdaten lesen').first().json.roh); } catch (e) { return []; }
const r = C_WhatsAppEingang.normalisiere(body, S.phone_number_id, Date.now());
return [...r.nachrichten.map(n => ({ ...n, db: C_WhatsAppEingang.eingangAuftrag(dataBase, n) })), ...r.status.map(s => ({ ...s, db: C_WhatsAppEingang.statusAuftrag(dataBase, s) }))].map(json => ({ json }));`,
		// je gespeicherte Nachricht ein Ergebnis (gleiche Reihenfolge); weiter an Workflow B nur, was neu ist (wie live: { nachricht, eingang })
		neu: `const N = $('Normalisieren').all().filter(i => i.json.art === 'nachricht');
return $input.all().map((it, i) => {
	const { db, ...nachricht } = N[i].json;
	const r = E1(it, db);
	if (!r.ok) throw new Error('Nachricht speichern: ' + r.fehler);
	return { nachricht, eingang: r.wert || {} };
}).filter(x => x.eingang.neu === true).map(json => ({ json }));`,
		status: `const S = $('Normalisieren').all().filter(i => i.json.art === 'status');
$input.all().forEach((it, i) => { const r = E1(it, S[i].json.db); if (!r.ok) throw new Error('Status speichern: ' + r.fehler); });
return [];`
	};

	return `// GENERIERT von team/n8n/bauen-wa-eingang.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Meta-Webhook ${v.webhook} (GET Verifizierung, POST Nachrichten und Status), Signatur prüft die Datenbank.
// Neue Nachrichten gehen an Workflow B (${v.workflowB || 'ID noch eintragen'}).
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_WhatsAppEingang.js.
import { workflow, node, trigger, ifElse, switchCase, expr } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

// ---------- GET: Verifizierung ----------
const verifizierung = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'WA Verifizierung (GET)', parameters: { httpMethod: 'GET', path: '${v.webhook}', responseMode: 'responseNode', options: {} } } });
const verifyVorb = ${code('Verify vorbereiten', JS.verify)};
const tokenPruefen = ${db('Verify-Token prüfen', "$('Verify vorbereiten').first().json.db")};
const tokenAuswerten = ${code('Token auswerten', JS.token)};
const tokenOk = ifElse({ version: 2.2, config: { name: 'Token und Modus ok?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [
	{ leftValue: expr('{{ $json.ok }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } },
	{ leftValue: expr('{{ $("WA Verifizierung (GET)").first().json.query["hub.mode"] }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'subscribe' }
], combinator: 'and' } } } });
const challenge = ${antwort('Challenge zurück', "expr('{{ String($(\"WA Verifizierung (GET)\").first().json.query[\"hub.challenge\"] || \"\") }}')", 200)};
const verboten = ${antwort('403 Verifizierung', "'forbidden'", 403)};

// ---------- POST: Nachrichten und Status ----------
const eingang = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'WA Eingang (POST)', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { rawBody: true } } } });
const einstellungen = node({ type: 'n8n-nodes-base.set', version: 3.4, config: { name: 'Einstellungen', parameters: { mode: 'manual', includeOtherFields: false, assignments: { assignments: [
	{ id: 'pnid', name: 'phone_number_id', value: '${PNID}', type: 'string' },
	{ id: 'waba', name: 'waba_id', value: '${WABA}', type: 'string' }
] } } } });
const rohdaten = ${code('Rohdaten lesen', JS.rohdaten)};
const signaturPruefen = ${db('Signatur prüfen', "$('Rohdaten lesen').first().json.db")};
const signaturAuswerten = ${code('Signatur auswerten', JS.signatur)};
const signaturOk = ${wenn('Signatur gültig?')};
const ok200 = ${antwort('200 an Meta', "'EVENT_RECEIVED'", 200)};
const abgelehnt = ${antwort('401 Signatur', "'invalid signature'", 401)};
const normalisieren = ${code('Normalisieren', JS.normalisieren)};
const art = switchCase({ version: 3.2, config: { name: 'Nachricht oder Status?', parameters: { rules: { values: [
	{ outputKey: 'nachricht', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.art }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'nachricht' }], combinator: 'and' } },
	{ outputKey: 'status', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.art }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'status' }], combinator: 'and' } }
] }, options: {} } } });
const speichern = ${db('Nachricht speichern (kom_eingang)', '$json.db', { jeItem: true })};
const neu = ${code('Neue Nachrichten', JS.neu)};
const workflowB = node({ type: 'n8n-nodes-base.executeWorkflow', version: 1.3, config: { name: 'Workflow B starten', parameters: { mode: 'each', options: { waitForSubWorkflow: false }, source: 'database', workflowId: { __rl: true, mode: 'id', value: '${v.workflowB}' } } } });
const statusSpeichern = ${db('Status speichern (kom_status)', '$json.db', { jeItem: true })};
const statusGeprueft = ${code('Status geprüft', JS.status)};

// ---------- Datenbank-Weiche je Auslöser (409 nicht gewählte Variante, 503 Wahl fehlt) ----------
${wg.kopf}
${wp.kopf}

export default workflow('kom-${v.webhook}', '${v.name}')
	.add(verifizierung).to(${wg.kette('verifyVorb')})
	.add(verifyVorb).to(tokenPruefen).to(tokenAuswerten).to(tokenOk.onTrue(challenge).onFalse(verboten))
	.add(eingang).to(${wp.kette('einstellungen')})
	.add(einstellungen).to(rohdaten).to(signaturPruefen).to(signaturAuswerten)
	.to(signaturOk
		.onTrue(ok200.to(normalisieren).to(art
			.onCase(0, speichern.to(neu).to(workflowB))
			.onCase(1, statusSpeichern.to(statusGeprueft))))
		.onFalse(abgelehnt));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	// Lage: beide Auslöser stehen in Spalte 0, eine Verschiebung um 3 Spalten reicht für beide Weichen
	const LAGE = Object.assign({}, ...AUSLOESER.map(a => C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, [a.name], { zusatz: a.zusatz })));
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		if (kennung === 'supabase') {
			// Import: Live-Workflow mit neuer Adresse und Weichen (der SDK-Bau bleibt bis zum Test gegen Supabase gesperrt)
			const wf = supabaseAusLive();
			writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
			console.log('geschrieben: team/n8n/' + v.gen + ' (SDK, VORLÄUFIG gesperrt) und team/n8n/out/' + v.json + ' (Live + Weichen, Adresse ' + v.webhook + ', ' + wf.nodes.length + ' Knoten)');
			continue;
		}
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		wf.nodes.find(n => n.name === 'WA Verifizierung (GET)').webhookId = v.webhookIds.get;
		wf.nodes.find(n => n.name === 'WA Eingang (POST)').webhookId = v.webhookIds.post;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (v.workflowB ? '' : '  ⚠ ID von Workflow B fehlt noch'));
	}
}

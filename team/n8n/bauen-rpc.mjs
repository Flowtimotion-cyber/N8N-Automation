// Gemeinsamer Bau für Portal-Workflows nach dem Muster „Anfrage → eine SQL-Funktion → Antwort“ (Nachrichten, Chat, …).
// Benutzt von team/n8n/bauen-nachrichten.mjs und bauen-chat.mjs. Läuft nur beim Bauen (Node).
//
// Die Bereichsklasse (z. B. C_Nachrichten, C_Chat, Namespace-Klasse in team/n8n) liefert:
//   mitgliedLesen(dataBase, token)    Leseauftrag „Mitglied prüfen“
//   anfrage(ich, aktion, daten)       { aktion: 'rpc', was, fn, body } oder { aktion: 'antwort', code, antwort }
//   auftrag(a, dataBase)              Datenbank-Auftrag zur Anfrage (dataBase.funktion …)
//   antwort(a, ergebnis, dataBase)    { code, antwort } aus dataBase.ergebnis(…)
// Ablauf im Workflow: Webhook → Eingang → Mitglied prüfen → Anfrage prüfen → (rpc) Datenbank → Antwort bauen → Antwort senden.
// Fehler beim Festlegen oder Auswerten (z. B. „VORLÄUFIG gesperrt“) gehen als Antwort (500) ans Portal, statt den Workflow abzubrechen.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';

export const ORIGIN = 'https://flowtimotion-cyber.github.io';
export const FEHLER_WORKFLOW = 'pka7MaqDJwuhjHpY';

const HILFEN = `// ===== Hilfen (team/n8n/bauen-rpc.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const dbFehler = e => { const f = dataBase.fehlerAntwortVon(e); return [{ json: { aktion: 'antwort', code: f.code, antwort: f.antwort } }]; };`;

// bereich: { klasse, api (Name des Webhook-Knotens), beschreibung: [Zeilen für den Kopf der Datei] }
// v: Variante { db, name, webhook }
export function rpcLib(bereich, v, { ungetestetErlauben = false } = {}) {
	return C_DataBaseKnoten.lib({ db: v.db, klassen: [bereich.klasse], hilfen: HILFEN, ungetestetErlauben });
}

export function rpcSdk(bereich, kennung, v, optionen = {}) {
	const K = bereich.klasse;
	const LIB = rpcLib(bereich, v, optionen);
	// Datenbank-Weiche hinter dem Webhook: nicht gewählte Variante → HTTP 409, Wahl fehlt → HTTP 503 (C_DataBaseKnoten.webhookWeiche)
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, [bereich.api]);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	const fall = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;
	const A = "$('Anfrage prüfen').first().json";

	const eingangJs = `${LIB}
// Anfrage des Portals lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht.
let b = $(${JSON.stringify(bereich.api)}).first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
return [{ json: { token, aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {}, db: ${K}.mitgliedLesen(dataBase, token) } }];`;
	const anfrageJs = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) return dbFehler(m);
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const a = ${K}.anfrage(ich, E0.aktion, E0.daten);
	if (a.aktion === 'rpc') a.db = ${K}.auftrag(a, dataBase);
	return [{ json: a }];
} catch (e) {
	return [{ json: { aktion: 'antwort', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const antwortJs = `${LIB}
const a = ${A};
try {
	const r = ${K}.antwort(a, E('Datenbank', a.db), dataBase);
	return [{ json: { aktion: 'antwort', code: r.code, antwort: r.antwort } }];
} catch (e) {
	return [{ json: { aktion: 'antwort', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;

	return `// GENERIERT von ${bereich.generator} (Variante „${kennung}“, Bau: team/n8n/bauen-rpc.mjs) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}. ${bereich.beschreibung.join('\n// ')}
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/${K}.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: ${JSON.stringify(bereich.api)}, parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', eingangJs)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', anfrageJs)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${fall('rpc')}, ${fall('antwort')}] } } } });
const datenbank = ${C_DataBaseKnoten.db(v.db, 'Datenbank', A + '.db')};
const antwortBauen = ${code('Antwort bauen', antwortJs)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, datenbank.to(antwortBauen).to(antwort))
		.onCase(1, antwort));
`;
}

// Alle Varianten schreiben: <hier>/<gen> und <hier>/out/<json>
export async function rpcSchreiben(bereich, varianten, hier) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(varianten)) {
		writeFileSync(join(hier, v.gen), rpcSdk(bereich, kennung, v));
		const wf = sdkNachJson(join(hier, v.gen), { executionOrder: 'v1', availableInMCP: true, errorWorkflow: FEHLER_WORKFLOW });
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

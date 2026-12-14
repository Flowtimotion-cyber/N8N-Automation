// Baut die n8n-SDK-Dateien für „TEAM: Chat-Helfer (Portal)“, eine je Datenbank-Variante (nur „Mitglied prüfen“ braucht die Datenbank):
//   supabase:  Webhook team-chat-helfer     → team/n8n/chat-helfer.workflow.gen.js
//   postgre:   Webhook team-chat-helfer-pg  → team/n8n/chat-helfer.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: node team/n8n/bauen-chat-helfer.mjs   (schreibt zusätzlich team/n8n/out/chat-helfer.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Register Chat) schickt multipart: token, aktion (transkribieren | korrigieren), text, dauer_sek, datei (Audio)
//   → Eingang → Mitglied prüfen (C_DataBase) → Anfrage prüfen (C_ChatHelfer.anfrage: alle aktiven Menschen, keine Agenten)
//   → transkribieren: OpenAI gpt-4o-mini-transcribe → Text  |  korrigieren: OpenAI gpt-6.1-terra (JSON) → korrigierter Text
//   → JSON ans Portal. Speichert nichts. Credentials: Datenbank (siehe C_DataBaseKnoten) und „OpenAI account“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 23.11.2026
// (gebaut vom früheren chat/n8n/bauen-helfer.mjs).
// Datenbank-Weiche hinter dem Webhook „Helfer-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { C_ChatHelfer } from './C_ChatHelfer.js';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
// newCredential('Name') statt fester ID: Der n8n-MCP-Import übernimmt nur diese Form.
const CRED_OPENAI = "{ openAiApi: newCredential('OpenAI account') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Chat-Helfer (Portal)', webhook: 'team-chat-helfer', gen: 'chat-helfer.workflow.gen.js', json: 'chat-helfer.supabase.workflow.json', webhookId: null },
	postgre:  { db: 'postgre',  name: 'TEAM: Chat-Helfer (Portal, PostgreSQL)', webhook: 'team-chat-helfer-pg', gen: 'chat-helfer.postgre.workflow.gen.js', json: 'chat-helfer.postgre.workflow.json', webhookId: '5d2a7c94-1e63-4b8f-a0c7-6e9b3d5f8a12' }
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-chat-helfer.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-chat-helfer: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_ChatHelfer'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Helfer-API"]);
	const LIB = libFuer(kennung, optionen);
	const M = C_ChatHelfer.TRANSKRIPTION_MODELL;
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	const regel = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;

	const eingangJs = `${LIB}
// Formularfelder (oder JSON) und die Audiodatei aus dem Webhook holen. Die Datei liegt im ersten Binärfeld (Name je nach n8n-Version datei, datei0 oder data0).
let b = $('Helfer-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const bin = $('Helfer-API').first().binary || {};
const key = Object.keys(bin)[0] || null;
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
const groesse = f => Number(f.fileSize) || (f.fileSize && String(f.fileSize).match(/[\\d.]+/) ? Math.round(parseFloat(f.fileSize) * (/MB/i.test(f.fileSize) ? 1048576 : /kB/i.test(f.fileSize) ? 1024 : 1)) : 0);
return [{ json: { token, felder: { aktion: String(b.aktion || ''), text: typeof b.text === 'string' ? b.text : '', dauer_sek: b.dauer_sek }, binaerfeld: key, datei: key ? { mimeType: bin[key].mimeType, fileSize: groesse(bin[key]), fileName: bin[key].fileName } : null, db: C_ChatHelfer.mitgliedLesen(dataBase, token) } }];`;
	// Zugang und Eingaben prüfen; bei „transkribieren“ die Audiodatei unter festem Namen weiterreichen (der HTTP-Knoten liest das Feld „datei“).
	// Fehler der Datenbank oder beim Prüfen (z. B. „VORLÄUFIG gesperrt“) gehen als Antwort ans Portal.
	const anfrageJs = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) { const f = dataBase.fehlerAntwortVon(m); return [{ json: { aktion: 'fehler', code: f.code, antwort: f.antwort } }]; }
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const r = C_ChatHelfer.anfrage(ich, E0.felder, E0.datei);
	if (r.aktion !== 'transkribieren') return [{ json: r }];
	const bin = $('Helfer-API').first().binary || {};
	return [{ json: r, binary: { datei: bin[E0.binaerfeld] } }];
} catch (e) {
	return [{ json: { aktion: 'fehler', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const transkriptJs = `${LIB}
// Antwort der Spracherkennung auswerten
const a = $('Anfrage prüfen').first().json;
const r = $input.first().json || {};
const erg = C_ChatHelfer.transkriptAntwort({ statusCode: r.statusCode, body: r.body }, a.dauer_sek);
return [{ json: { aktion: 'antwort', code: erg.code, antwort: erg.antwort } }];`;
	const korrekturJs = `${LIB}
// Antwort der Korrektur auswerten (Sicherheitsnetz: im Zweifel bleibt der Originaltext)
const a = $('Anfrage prüfen').first().json;
const r = $input.first().json || {};
const erg = C_ChatHelfer.korrekturAntwort(a.original, { statusCode: r.statusCode, body: r.body });
return [{ json: { aktion: 'antwort', code: erg.code, antwort: erg.antwort } }];`;

	return `// GENERIERT von team/n8n/bauen-chat-helfer.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Register Chat: 🎙️ Sprachnachricht, Haken „KI korrigieren“).
// Eingabe multipart oder JSON: token, aktion (transkribieren | korrigieren), text, dauer_sek, datei (Audio). Zugriff: aktive Menschen im Team, keine Agenten.
// Ablauf: Mitglied prüfen (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → OpenAI-Transkription (${M}) bzw. Korrektur (${C_ChatHelfer.KORREKTUR_MODELL}) → JSON-Antwort. Speichert nichts.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Helfer-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}', binaryData: true, binaryPropertyName: 'datei' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', eingangJs)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', anfrageJs)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${regel('transkribieren')}, ${regel('korrigieren')}, ${regel('fehler')}] }, options: {} } } });
const transkribieren = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Transkribieren (OpenAI)', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.openai.com/v1/audio/transcriptions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi', sendBody: true, contentType: 'multipart-form-data', bodyParameters: { parameters: [{ parameterType: 'formBinaryData', name: 'file', inputDataFieldName: 'datei' }, { parameterType: 'formData', name: 'model', value: '${M}' }, { parameterType: 'formData', name: 'language', value: 'de' }, { parameterType: 'formData', name: 'response_format', value: 'json' }, { parameterType: 'formData', name: 'prompt', value: expr('{{ $json.prompt }}') }] }, options: { timeout: 120000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_OPENAI} } });
const transkript = ${code('Transkript auswerten', transkriptJs)};
const korrigieren = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Korrigieren (OpenAI)', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify({ model: $json.modell, messages: [{ role: "system", content: $json.system }, { role: "user", content: $json.user }], response_format: { type: "json_object" }, reasoning_effort: "low" }) }}'), options: { timeout: 60000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_OPENAI} } });
const korrektur = ${code('Korrektur auswerten', korrekturJs)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, transkribieren.to(transkript).to(antwort))
		.onCase(1, korrigieren.to(korrektur).to(antwort))
		.onCase(2, antwort));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), { executionOrder: 'v1', availableInMCP: true, errorWorkflow: FEHLER_WORKFLOW });
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

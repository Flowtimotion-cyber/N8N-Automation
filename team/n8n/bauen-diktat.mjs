// Baut die n8n-SDK-Dateien für „TEAM: Diktat“, eine je Datenbank-Variante (bis 03.12.2026 vertrieb/n8n/bauen-diktat.mjs):
//   supabase:  Webhook team-diktat     → team/n8n/diktat.workflow.gen.js
//   postgre:   Webhook team-diktat-pg  → team/n8n/diktat.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-diktat   (schreibt zusätzlich team/n8n/out/diktat.<variante>.workflow.json zum Import)
//
// Ablauf: Browser (Team-Portal, Register Diktat und Dialog „Verkaufschance“) schickt multipart: datei (Audio), token, chance_id,
// chance_name, kontakt_name, art, modus, dauer_sek, teil, pc_ton, ki_lesen, vorlage … oder eine Verwaltungsaktion (aktion=liste|lesen|ki|zuordnen|loeschen,
// für KI-Agenten ki_liste|ki_lesen)
//   → Mitglied prüfen (C_DataBase) → Anfrage prüfen (C_Diktat.anfrage)
//   → transkribieren: OpenAI gpt-4o-mini-transcribe → Transkript prüfen → Bereinigen und zusammenfassen (gpt-6.1-terra, JSON)
//     → Antwort bauen → fertige Aufnahme: Diktate (Datenbank) speichern → Ergebnis → Antwort
//   → zusammenfassen (lange Aufnahme, Text ohne Audio): direkt zu „Bereinigen und zusammenfassen“
//   → db: Diktate (Datenbank) → Ergebnis → Antwort
// In Twenty speichert der Workflow nichts; die Aktivität legt das Portal erst nach Klick über die Vertriebs-API ab.
// Credentials: Datenbank (siehe C_DataBaseKnoten) und „OpenAI account“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 24.11.2026
// (gebaut vom früheren vertrieb/n8n/bauen-diktat.mjs, in n8n von Hand um das Feld „vorlage“ ergänzt).
// Datenschutz: Erfolgreiche Ausführungen speichert n8n nicht (Audio wird nur durchgereicht), siehe EINSTELLUNGEN.
// Datenbank-Weiche hinter dem Webhook „Diktat-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { C_Diktat } from './C_Diktat.js';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
// newCredential('Name') statt fester ID: Der n8n-MCP-Import übernimmt nur diese Form.
const CRED_OPENAI = "{ openAiApi: newCredential('OpenAI account') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Diktat', webhook: 'team-diktat', gen: 'diktat.workflow.gen.js', json: 'diktat.supabase.workflow.json', webhookId: null, fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: Diktat (PostgreSQL)', webhook: 'team-diktat-pg', gen: 'diktat.postgre.workflow.gen.js', json: 'diktat.postgre.workflow.json', webhookId: '8c3f1e27-5b9d-4a60-b2e4-7d1a9c6f0e35', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live („TEAM: Diktat“, Stand 24.11.2026): erfolgreiche Ausführungen nicht speichern (Audio), Fehler schon
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none', executionTimeout: 300 };

const DB_KNOTEN = 'Diktate (Datenbank)';
// Lage im Editor (wie live, Datenbank-Zweig oben, Antwort ganz rechts)
export const POSITIONEN = {
	'Diktat-API': [0, 144], 'Eingang': [224, 144], 'Mitglied prüfen': [448, 144], 'Anfrage prüfen': [672, 144], 'Was tun?': [896, 144],
	'Transkribieren (OpenAI)': [1120, 80], 'Transkript prüfen': [1344, 80], 'Transkript da?': [1568, 80],
	'Bereinigen und zusammenfassen (OpenAI)': [1792, 0], 'Antwort bauen': [2016, 0], 'Speichern?': [2240, 0],
	[DB_KNOTEN]: [2464, -144], 'Ergebnis (Diktate)': [2688, -144], 'Antwort senden': [2912, 144]
};
const HILFEN = `// ===== Hilfen (team/n8n/bauen-diktat.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-diktat: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_Diktat'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Diktat-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	const regel = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;
	const jaNein = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.db ? "ja" : "nein" }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;

	const eingangJs = `${LIB}
// Formularfelder und die Audiodatei aus dem Webhook holen. Die Datei liegt im ersten Binärfeld (Name je nach n8n-Version datei, datei0 oder data0).
let b = $('Diktat-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const bin = $('Diktat-API').first().binary || {};
const key = Object.keys(bin)[0] || null;
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
const groesse = f => Number(f.fileSize) || (f.fileSize && String(f.fileSize).match(/[\\d.]+/) ? Math.round(parseFloat(f.fileSize) * (/MB/i.test(f.fileSize) ? 1048576 : /kB/i.test(f.fileSize) ? 1024 : 1)) : 0);
const FELDER = ['chance_id', 'chance_name', 'kontakt_name', 'art', 'modus', 'dauer_sek', 'teil', 'pc_ton', 'aktion', 'transkript', 'roh', 'ki_lesen', 'diktat_id', 'ziel', 'text', 'vorlage'];
const felder = {};
for (const k of FELDER) felder[k] = b[k];
return [{ json: { token, felder, binaerfeld: key, datei: key ? { mimeType: bin[key].mimeType, fileSize: groesse(bin[key]), fileName: bin[key].fileName } : null, db: C_Diktat.mitgliedLesen(dataBase, token) } }];`;

	// Zugang und Eingaben prüfen. Fehler der Datenbank oder beim Festlegen (z. B. „VORLÄUFIG gesperrt“) gehen als Antwort ans Portal.
	const anfrageJs = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) { const f = dataBase.fehlerAntwortVon(m); return [{ json: { aktion: 'fehler', code: f.code, antwort: f.antwort } }]; }
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const r = C_Diktat.anfrage(dataBase, ich, E0.felder, E0.datei, new Date().toISOString());
	// Lange Aufnahme, letzter Schritt: Text ist schon da, nur noch zusammenfassen (direkt zum OpenAI-Knoten „Bereinigen und zusammenfassen“)
	if (r.aktion === 'zusammenfassen') { const p = C_Diktat.zusammenfassungsPrompt(r.kontext, r.transkript); return [{ json: { aktion: 'bereinigen', kontext: r.kontext, transkript: r.transkript, system: p.system, user: p.user, modell: C_Diktat.BEREINIGUNG_MODELL, aufwand: 'medium' } }]; }
	if (r.aktion !== 'transkribieren') return [{ json: r }];
	// Binärdatei unter festem Namen weiterreichen (der HTTP-Knoten liest das Feld „datei“)
	const bin = $('Diktat-API').first().binary || {};
	return [{ json: { aktion: 'transkribieren', kontext: r.kontext, prompt: C_Diktat.transkriptionsPrompt(r.kontext) }, binary: { datei: bin[E0.binaerfeld] } }];
} catch (e) {
	return [{ json: { aktion: 'fehler', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;

	const transkriptJs = `${LIB}
const r = $input.first().json || {};
const a = $('Anfrage prüfen').first().json;
const status = Number(r.statusCode) || 0;
const body = r.body || {};
if (status >= 300 || !body || typeof body.text !== 'string') {
	const grund = (body && body.error && body.error.message) ? String(body.error.message).slice(0, 200) : ('HTTP ' + (status || 'ohne Antwort'));
	return [{ json: { aktion: 'fehler', code: 502, antwort: { ok: false, fehler: 'Die Transkription hat nicht geklappt: ' + grund + '. Bitte gleich noch einmal versuchen.' } } }];
}
// Bei Stille oder Musik gibt die Spracherkennung oft nur den Prompt zurück: entfernen
const t = C_Diktat.transkriptSaeubern(body.text);
if (!t) return [{ json: { aktion: 'fehler', code: 422, antwort: { ok: false, fehler: 'In der Aufnahme wurde keine Sprache erkannt (nur Stille oder Musik?). Kommt beim Balken Ton an?' } } }];
const p = C_Diktat.bereinigungsPrompt(a.kontext, t);
return [{ json: { aktion: 'bereinigen', transkript: t, system: p.system, user: p.user, modell: C_Diktat.BEREINIGUNG_MODELL } }];`;

	const antwortJs = `${LIB}
const a = $('Anfrage prüfen').first().json;
const r = $input.first().json || {};
let llm = '';
try { llm = (Number(r.statusCode) < 300 && r.body && r.body.choices && r.body.choices[0] && r.body.choices[0].message) ? String(r.body.choices[0].message.content || '') : ''; } catch (e) { llm = ''; }
const jetzt = new Date().toISOString();
let erg;
if (a.aktion === 'bereinigen') {
	// aktion=zusammenfassen: „Transkript prüfen“ ist nicht gelaufen, der Text kommt aus „Anfrage prüfen“
	erg = C_Diktat.gesamtAntwort(a.transkript, llm, a.kontext, jetzt);
	if (!llm) erg.antwort.hinweis = 'Die KI-Zusammenfassung war nicht erreichbar; du siehst den Text ohne Zusammenfassung.';
} else {
	const tp = $('Transkript prüfen').first().json;
	erg = a.kontext && a.kontext.teil ? C_Diktat.teilAntwort(tp.transkript, llm, a.kontext) : C_Diktat.antwort(tp.transkript, llm, a.kontext, jetzt);
	if (!llm) erg.antwort.hinweis = 'Die KI-Bereinigung war nicht erreichbar; du siehst das Rohtranskript.';
}
// Fertige Aufnahme (kein Stück) in „Letzte Diktate“ speichern (Tabelle team_diktate). Geht das Festlegen schief, kommt der Text trotzdem an.
if (erg.code === 200 && erg.antwort && erg.antwort.ok && !erg.antwort.teil) {
	try { erg.db = C_Diktat.speichernAuftrag(dataBase, erg.antwort, a.kontext, jetzt); }
	catch (e) { erg = C_Diktat.gespeichertAntwort(erg, { ok: false, zeilen: [], fehler: String(e.message || e) }); }
}
return [{ json: erg }];`;

	const ergebnisJs = `${LIB}
// Nach der Datenbank: Verwaltungsaktion beantworten oder die Speicher-ID an das fertige Transkript hängen
const a = $('Anfrage prüfen').first().json;
if (a.aktion === 'db') {
	try { return [{ json: C_Diktat.dbAntwort(a.art, E(${JSON.stringify(DB_KNOTEN)}, a.db)) }]; }
	catch (e) { return [{ json: { code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }]; }
}
const ab = $('Antwort bauen').first().json;
let e;
try { e = E(${JSON.stringify(DB_KNOTEN)}, ab.db); } catch (x) { e = { ok: false, zeilen: [], fehler: String(x.message || x) }; }
return [{ json: C_Diktat.gespeichertAntwort(ab, e) }];`;

	return `// GENERIERT von team/n8n/bauen-diktat.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Register Diktat, Dialog „Verkaufschance“ im Register Vertrieb).
// Eingabe multipart: datei (Audio), token, chance_id, chance_name, kontakt_name, art, modus, dauer_sek, teil, pc_ton, ki_lesen, vorlage …
// Zugriff: aktive Menschen mit Rolle admin, dozent, vertrieb; KI-Agenten lesen nur freigegebene Aufnahmen (ki_liste, ki_lesen).
// Ablauf: Mitglied prüfen (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → OpenAI-Transkription (${C_Diktat.TRANSKRIPTION_MODELL}) → Bereinigung und Zusammenfassung (${C_Diktat.BEREINIGUNG_MODELL}) → JSON-Antwort.
// Ablage: fertige Aufnahmen → Tabelle team_diktate (Liste „Letzte Diktate“, Haken „KI darf lesen“); Verwaltung über aktion=liste|lesen|ki|zuordnen|loeschen.
// Lange Aufnahmen: Stücke mit teil=1 (nur Text, keine Zusammenfassung), danach aktion=zusammenfassen mit dem ganzen Text ohne Audio (springt direkt zum Zusammenfassen).
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Diktat-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}', binaryData: true, binaryPropertyName: 'datei' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', eingangJs)};
const mitglied = ${C_DataBaseKnoten.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', anfrageJs)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${regel('transkribieren')}, ${regel('fehler')}, ${regel('bereinigen')}, ${regel('db')}] }, options: {} } } });
const transkribieren = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Transkribieren (OpenAI)', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.openai.com/v1/audio/transcriptions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi', sendBody: true, contentType: 'multipart-form-data', bodyParameters: { parameters: [{ parameterType: 'formBinaryData', name: 'file', inputDataFieldName: 'datei' }, { parameterType: 'formData', name: 'model', value: '${C_Diktat.TRANSKRIPTION_MODELL}' }, { parameterType: 'formData', name: 'language', value: 'de' }, { parameterType: 'formData', name: 'response_format', value: 'json' }, { parameterType: 'formData', name: 'prompt', value: expr('{{ $json.prompt }}') }] }, options: { timeout: 180000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_OPENAI} } });
const transkriptPruefen = ${code('Transkript prüfen', transkriptJs)};
const transkriptDa = switchCase({ version: 3.2, config: { name: 'Transkript da?', parameters: { rules: { values: [${regel('bereinigen')}, ${regel('fehler')}] }, options: {} } } });
const bereinigen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Bereinigen und zusammenfassen (OpenAI)', executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify({ model: $json.modell, messages: [{ role: "system", content: $json.system }, { role: "user", content: $json.user }], response_format: { type: "json_object" }, reasoning_effort: $json.aufwand || "low" }) }}'), options: { timeout: 120000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_OPENAI} } });
const antwortBauen = ${code('Antwort bauen', antwortJs)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });
const speichernJa = switchCase({ version: 3.2, config: { name: 'Speichern?', parameters: { rules: { values: [${jaNein('ja')}, ${jaNein('nein')}] }, options: {} } } });
const diktateDb = ${C_DataBaseKnoten.db(v.db, DB_KNOTEN, '$json.db')};
const ergebnis = ${code('Ergebnis (Diktate)', ergebnisJs)};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, transkribieren.to(transkriptPruefen).to(transkriptDa
			.onCase(0, bereinigen.to(antwortBauen).to(speichernJa
				.onCase(0, diktateDb.to(ergebnis).to(antwort))
				.onCase(1, antwort)))
			.onCase(1, antwort)))
		.onCase(1, antwort)
		.onCase(2, bereinigen)
		.onCase(3, diktateDb));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Diktat-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

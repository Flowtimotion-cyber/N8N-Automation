// Baut die n8n-SDK-Dateien für „KOM: WhatsApp Antwort (Workflow B)“, eine je Datenbank-Variante (Datenbank bisher fest Supabase in
// kommunikation/n8n/bauen-antwort.mjs; dieser Generator ersetzt dessen Datenbank-Knoten durch C_DataBase, die Logik bleibt gleich):
//   supabase:  → team/n8n/wa-antwort.workflow.gen.js
//   postgre:   → team/n8n/wa-antwort.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-antwort   (schreibt zusätzlich team/n8n/out/wa-antwort.<variante>.workflow.json zum Import)
//
// Aufruf durch Workflow A (je neue Nachricht, ohne zu warten) mit { nachricht, eingang }.
// Ablauf: Einstellungen → Kurz sammeln → Daten vorbereiten → Team-Kontakt, Konversation laden, Verlauf laden → Weg bestimmen → Welcher Weg?
//   kunde:  Bot-Wissen laden → Kunde vorbereiten → Nur Begrüßung? → Begrüßung bauen | KI fragen (OpenAI) → Antwort prüfen
//   team:   Team-Zugang (kom_team_token) → Team-Frage → Portal-Assistent fragen → Team-Antwort
//   befehl: Ansicht setzen → Befehl-Antwort
//   → Modus nochmal prüfen → Senden vorbereiten → WhatsApp senden → Versand auswerten → Ausgang speichern (kom_ausgang) → Nachbereitung
//   → Konversation aktualisieren → Übergabe? → KI pausieren;  Hinweis an Timo? → Telegram;  CRM-Übergabe? → Twenty (Vertriebs-Pipeline)
// Logik: kommunikation/lib/antwort.js und kommunikation/lib/crm.js (unverändert, getestet), Datenbank über C_DataBase.
// Varianten: postgre hat die Übergabe an Twenty ausgeschaltet (Einstellung crm_aus, Entscheidung Kurt 04.12.2026: Tests sollen kein
// echtes Twenty füllen); Telegram-Hinweise gehen wie live an Timo. Die Supabase-Variante ist bis zum Test gegen Supabase
// „VORLÄUFIG gesperrt“; live läuft bis dahin DVGX3cltu2qbqLJE (gebaut von kommunikation/n8n/bauen-antwort.mjs).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { PNID } from './bauen-wa-inbox.mjs';
import { CRM_KNOTEN, CRM_VERBINDUNGEN, EINSTELLUNGEN as EINSTELLUNGEN_LIVE } from '../../kommunikation/n8n/bauen-antwort.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const lies = p => readFileSync(join(hier, '..', '..', 'kommunikation', p), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
// Logik des Assistenten und der Übergabe an Twenty (getestet in kommunikation/test)
export const LIB = lies('lib/antwort.js');
export const CRM = lies('lib/crm.js');

// Portal-Assistent (Team-Weg) je Variante aus docs/team/konfig.js (n8n.assistentApis; Workflow: team/n8n/bauen-portal-assistent.mjs)
const KONFIG = runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8') + '\n;teamPortalKonfig()');

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'KOM: WhatsApp Antwort (Workflow B)', kennung: 'kom-wa-antwort', gen: 'wa-antwort.workflow.gen.js', json: 'wa-antwort.supabase.workflow.json', crmAus: false, fehlerWorkflow: FEHLER_WORKFLOW, assistent: KONFIG.n8n.assistentApis.supabase.url },
	postgre:  { db: 'postgre',  name: 'KOM: WhatsApp Antwort (Workflow B, PostgreSQL)', kennung: 'kom-wa-antwort-pg', gen: 'wa-antwort.postgre.workflow.gen.js', json: 'wa-antwort.postgre.workflow.json', crmAus: true, fehlerWorkflow: FEHLER_WORKFLOW_PG, assistent: KONFIG.n8n.assistentApis.postgre.url }
};

// Einstellungen des Workflows wie live (Stand 13.11.2026): erfolgreiche Läufe nicht speichern, höchstens 240 s, nur von Workflow A aufrufbar.
// callerIds je Variante (aufrufender Workflow A); ohne ID (PostgreSQL vor dem Import von A) dürfen Workflows desselben Besitzers aufrufen.
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, saveManualExecutions: true, saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none', executionTimeout: 240 };
export const AUFRUFER = { supabase: 'ogODRRnEHNP5yg4B', postgre: '' };	// postgre: ID von A nach dessen Import eintragen

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-antwort.mjs) =====
// Ergebnis eines Datenbank-Knotens (E heißt in diesem Workflow schon die Einstellungen)
const DB = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-antwort: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};

// optionen.crmAus: für Tests die Übergabe an Twenty abweichend von der Variante ein- oder ausschalten
export function sdkBauen(kennung, { ungetestetErlauben = false, crmAus } = {}) {
	const v = variante(kennung);
	const DBLIB = C_DataBaseKnoten.lib({ db: v.db, klassen: [], hilfen: HILFEN, ungetestetErlauben });
	const BIB = { DBLIB, LIB, CRM };
	// Quelltext eines Code-Knotens: Bibliotheken als Konstanten (kürzer), dann der eigene Teil
	const jsQuelle = (teile, js) => teile.map(t => t + " + '\\n' + ").join('') + JSON.stringify(js);
	const code = (name, teile, js, extra = '') => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)},${extra} parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(teile, js)} } } })`;
	const db = (name, auftrag, opt) => C_DataBaseKnoten.db(v.db, name, auftrag, opt);
	const e = s => `expr(${JSON.stringify(s)})`;
	const wenn = (name, links) => `ifElse({ version: 2.2, config: { name: ${JSON.stringify(name)}, parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: ${e(links)}, operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } })`;
	const W = "$('Weg bestimmen').first().json";
	const aus = crmAus === undefined ? v.crmAus : crmAus;
	// wie live: crm_test steht dort auf true (kommunikation/n8n/bauen-antwort.mjs lässt die Einstellungen beim Einspielen unberührt)
	const einstellungen = EINSTELLUNGEN_LIVE.map(x => x.name === 'crm_test' ? { ...x, value: true } : x).concat(aus ? [{ id: 'ca', name: 'crm_aus', value: true, type: 'boolean' }] : []);

	const JS = {
		daten: `// Datenbank-Aufträge für die ersten Abfragen (alle hängen nur an der Nachricht)
const S = $('Start').first().json;
const K = String(S.nachricht.konversation_id);
return [{ json: { db: {
	team: dataBase.funktion('kom_team_kontakt', { p_wa: S.nachricht.kontakt_extern }),
	konv: dataBase.lesen('kom_konversationen', { wo: [['konversation_id', '=', K]] }),
	verlauf: dataBase.lesen('kom_nachrichten', { spalten: ['nachricht_id', 'richtung', 'absender', 'typ', 'text', 'zeit'], wo: [['konversation_id', '=', K]], sortierung: ['zeit desc'], limit: 25 })
} } }];`,
		weg: `// ===== Weg bestimmen =====
const S = $('Start').first().json;
const E = $('Einstellungen').first().json;
const D = $('Daten vorbereiten').first().json.db;
const rt = DB('Team-Kontakt', D.team), rk = DB('Konversation laden', D.konv), rv = DB('Verlauf laden', D.verlauf);
for (const [n, r] of [['Konversation laden', rk], ['Verlauf laden', rv]]) if (!r.ok) throw new Error(n + ': ' + r.fehler);
const konv = rk.zeilen[0] || {};
// wie live: Fehler beim Team-Kontakt brechen nicht ab, der Absender gilt dann als Kunde
const team = (rt.ok && rt.wert) || {};
const verlauf = rv.zeilen.filter(x => x && x.nachricht_id);
const w = wegBestimmen({ nachricht: S.nachricht, eingang: S.eingang, konv, team, testmodus: E.testmodus === true, testNummern: String(E.test_nummern || '').split(',').map(x => x.trim()).filter(Boolean), verlauf });
// Aufträge für die Zweige
const K = [['konversation_id', '=', String(w.konversation_id || S.nachricht.konversation_id)]];
const db = {
	wissen: dataBase.lesen('kom_einstellungen', { spalten: ['schluessel', 'wert'], wo: [['schluessel', 'in', ['wa_prompt', 'wa_wissen']]] }),
	modus: dataBase.lesen('kom_konversationen', { spalten: ['modus'], wo: K })
};
if (w.weg === 'team') db.teamToken = dataBase.funktion('kom_team_token', { p_mitglied_id: w.team && w.team.mitglied_id });
if (w.weg === 'befehl') db.ansicht = dataBase.aendernWo('kom_konversationen', K, { ansicht: w.ansicht === undefined ? null : w.ansicht, modus: 'ki' });
return [{ json: { ...w, konv, verlauf, nachricht: S.nachricht, eingang: S.eingang, db } }];`,
		kunde: `// ===== Kunde: Begrüßung oder KI. Prompt und Wissen kommen aus kom_einstellungen (Workflow „KOM: Bot-Wissen laden“). =====
const W = $('Weg bestimmen').first().json;
const rw = DB('Bot-Wissen laden', W.db.wissen);
if (!rw.ok) throw new Error('Bot-Wissen laden: ' + rw.fehler);
const cfg = {}; for (const z of rw.zeilen) if (z && z.schluessel) cfg[z.schluessel] = z.wert;
const PROMPT = cfg.wa_prompt, WISSEN = cfg.wa_wissen;
if (!PROMPT || !WISSEN) throw new Error('Bot-Wissen fehlt in kom_einstellungen. Workflow „KOM: Bot-Wissen laden“ ausführen.');
// Erstkontakt: A = nur Gruß, C = neutraler Webseiten-Text → feste Antwort; B = Anliegen → KI mit Regel „Erste Antwort“
const fall = erstkontaktFall(W.eingang, W.nachricht);
if (fall === 'A' || fall === 'C') return [{ json: { nur_begruessung: true, fall, payload: begruessung(W.wa, fall) } }];
return [{ json: { nur_begruessung: false, body: kundenAnfrage(PROMPT, WISSEN, { nachricht: W.nachricht, eingang: W.eingang, konv: W.konv, verlauf: W.verlauf }) } }];`,
		begruessung: `return [{ json: $('Kunde vorbereiten').first().json.payload }];`,
		pruefen: `// ===== KI-Antwort prüfen =====
const W = $('Weg bestimmen').first().json;
const r = $input.first().json || {};
const ok = Number(r.statusCode || 0) >= 200 && Number(r.statusCode || 0) < 300;
const p = antwortPruefen(ok ? r.body : null, W.wa, !!(W.eingang && W.eingang.erstkontakt));
if (!ok) p.meta.pruefung = 'ki_fehler_' + (r.statusCode || 'unbekannt');
return [{ json: p }];`,
		teamFrage: `// ===== Team: Zugang und Frage für den Portal-Assistenten =====
const W = $('Weg bestimmen').first().json;
const r = DB('Team-Zugang', W.db.teamToken);
if (!r.ok) throw new Error('Team-Zugang: ' + r.fehler);
const verlauf = verlaufAlsChat(W.verlauf, W.nachricht_id, 10).map(m => ({ rolle: m.role, text: m.content }));
return [{ json: { token: (r.wert || {}).token, frage: textFuerKi(W.nachricht) || 'Hallo', verlauf } }];`,
		teamAntwort: `// ===== Team: Antwort des Portal-Assistenten für WhatsApp =====
const W = $('Weg bestimmen').first().json;
const r = $input.first().json || {};
const b = r.body || {};
let text = b.ok && b.text ? String(b.text) : (b.fehler ? String(b.fehler) : 'Der Team-Assistent konnte gerade nicht antworten. Bitte versuch es gleich noch einmal oder frag im Portal.');
text = text.replace(/\\*\\*(.+?)\\*\\*/g, '*$1*').replace(/^#+\\s*/gm, '');
if (text.length > 3500) text = text.slice(0, 3500).replace(/\\s+\\S*$/, '') + ' … (mehr im Portal-Assistenten)';
return [{ json: { art: 'team', to: W.wa, text, buttons: [], meta: { pruefung: b.ok ? 'ok' : 'fehler' } } }];`,
		befehl: `// ===== Team: Ansicht umgeschaltet =====
const W = $('Weg bestimmen').first().json;
const r = DB('Ansicht setzen', W.db.ansicht);
if (!r.ok) throw new Error('Ansicht setzen: ' + r.fehler);
const text = W.ansicht === 'kunde'
	? 'Kundenansicht an: Du schreibst jetzt mit dem Kunden-Bot, so wie ein Interessent. Zurück zum Team-Assistenten mit /team.'
	: 'Teamansicht an: Ich beantworte deine Fragen wieder mit dem Firmenwissen aus dem Portal. Zum Testen des Kunden-Bots: /kunde.';
return [{ json: { art: 'befehl', to: W.wa, text, buttons: [], meta: {} } }];`,
		senden: `// ===== Senden vorbereiten: Antwort aus dem gelaufenen Zweig holen, Übernahme durch Menschen respektieren =====
const quellen = ['Begrüßung bauen', 'Antwort prüfen', 'Team-Antwort', 'Befehl-Antwort'];
const n = quellen.find(q => { try { return $(q).isExecuted; } catch (e) { return false; } });
if (!n) return [];
const p = $(n).first().json;
const rm = DB('Modus nochmal prüfen', $('Weg bestimmen').first().json.db.modus);
if (!rm.ok) throw new Error('Modus nochmal prüfen: ' + rm.fehler);
const modus = (rm.zeilen[0] || {}).modus;
if (p.art === 'kunde' && modus === 'mensch') return [];
return [{ json: { payload: p, wa_body: waNachricht(p) } }];`,
		auswerten: `const V = $('Senden vorbereiten').first().json;
const W = $('Weg bestimmen').first().json;
const x = { ...versandAuswerten($input.first().json), payload: V.payload, typ: V.wa_body.type };
// Ausgang ablegen (auch fehlgeschlagene Sendungen, damit sie im Verlauf stehen)
x.db = dataBase.funktion('kom_ausgang', { p: { konversation_id: W.konversation_id, nachricht_id: x.nachricht_id, absender: 'ki', typ: x.typ === 'interactive' ? 'interactive' : 'text', text: x.payload.text, medien: (x.payload.buttons || []).length ? { buttons: x.payload.buttons } : null, status: x.ok ? 'gesendet' : 'fehlgeschlagen' } });
return [{ json: x }];`,
		nachbereitung: `// ===== Nachbereitung: Konversation, Übergabe, Hinweis an Timo, Plan für die Vertriebs-Pipeline (Twenty) =====
const W = $('Weg bestimmen').first().json;
const E = $('Einstellungen').first().json;
const V = $('Versand auswerten').first().json;
const p = V.payload || {}; const m = p.meta || {};
const esc = s => String(s || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const name = esc(W.nachricht.kontakt_name || 'Unbekannt');
const patch = { geaendert: new Date().toISOString(), fehler: V.ok ? null : JSON.stringify(V.fehler).slice(0, 500) };
if (p.art === 'kunde') {
	if (m.marke && m.marke !== 'offen') patch.marke = m.marke;
	if (m.zusammenfassung) patch.zusammenfassung = m.zusammenfassung;
	if (m.uebergabe) patch.status = 'wartet_auf_team';
}
let telegram = '';
if (!V.ok) telegram = '⚠️ <b>WhatsApp-Antwort nicht zugestellt</b>\\nAn: ' + name + '\\nFehler: ' + esc((V.fehler && V.fehler.titel) || '');
else if (p.art === 'kunde' && m.uebergabe) telegram = '🙋 <b>WhatsApp: Mensch gewünscht</b> (' + esc(m.uebergabe_grund || 'Übergabe') + ')\\n' + name + ' · +' + esc(W.wa) + '\\nKurz: ' + esc(m.zusammenfassung || W.nachricht.text || '').slice(0, 400) + '\\nDer Bot ist für diesen Kontakt pausiert.';
else if (p.art === 'kunde' && W.eingang && W.eingang.erstkontakt) telegram = '💬 <b>Neue WhatsApp-Anfrage</b>\\n' + name + ': „' + esc(String(W.nachricht.text || '').slice(0, 200)) + '“\\nDer Bot hat geantwortet.';
// CRM: nur Kundengespräche (kein Team, kein Testmodus), eine Chance je Konversation. Fehler hier dürfen die Antwort nicht stören.
let crm;
try { crm = crmPlan({ W, E, V, p }); } catch (err) { crm = { aktion: 'nichts', grund: 'Planungsfehler: ' + String(err && err.message || err).slice(0, 200) }; }
// Variante ohne Twenty (crm_aus): Plan nur festhalten, nichts übergeben
if (E.crm_aus === true && crm.aktion !== 'nichts') crm = { aktion: 'nichts', grund: 'Übergabe an Twenty in dieser Variante ausgeschaltet (crm_aus)', geplant: crm };
const K = [['konversation_id', '=', String(W.konversation_id)]];
const db = { konv: dataBase.aendernWo('kom_konversationen', K, patch), pausieren: dataBase.funktion('kom_modus_setzen', { p_konversation: W.konversation_id, p_modus: 'mensch', p_wer: 'ki' }) };
return [{ json: { patch, uebergabe: p.art === 'kunde' && m.uebergabe === true && V.ok, telegram, hat_telegram: telegram.length > 0, crm, db } }];`
	};

	// CRM-Knoten aus kommunikation/n8n/bauen-antwort.mjs übernehmen; die beiden Supabase-Patches werden Datenbank-Knoten, die
	// Code-Knoten davor legen den Auftrag fest (CRM-Ergebnis, CRM-Fehler vermerken)
	const PATCH_VON = { 'CRM-Stand speichern': 'CRM-Ergebnis', 'CRM-Fehler speichern': 'CRM-Fehler vermerken' };
	const sdkWert = w => {
		if (w && typeof w === 'object' && '__expr' in w) return e(w.__expr);
		if (Array.isArray(w)) return '[' + w.map(sdkWert).join(', ') + ']';
		if (w && typeof w === 'object') return '{ ' + Object.entries(w).map(([k, x]) => JSON.stringify(k) + ': ' + sdkWert(x)).join(', ') + ' }';
		return JSON.stringify(w);
	};
	const crmKnoten = k => {
		if (PATCH_VON[k.name]) return db(k.name, '$json.db');
		const zugang = k.credentials ? Object.fromEntries(Object.entries(k.credentials).map(([t, c]) => [t, '__CRED__' + c.name])) : null;
		let js = null;
		if (k.type === 'n8n-nodes-base.code') {
			js = k.parameters.jsCode.__js;
			if (!js.startsWith(CRM)) throw new Error('CRM-Knoten ohne CRM-Bibliothek: ' + k.name);
			js = js.slice(CRM.length);
			// Auftrag für die Konversation an die Ergebnisse hängen
			if (k.name === 'CRM-Ergebnis' || k.name === 'CRM-Fehler vermerken') {
				js = js.replace(/return \[\{ json: (crm(?:Ergebnis|FehlerPatch)\(([\s\S]*)\)) \}\];\s*$/, (_, aufruf) =>
					`const x = ${aufruf};\nx.db = dataBase.aendernWo('kom_konversationen', [['konversation_id', '=', String($('Weg bestimmen').first().json.konversation_id)]], x.patch);\nreturn [{ json: x }];`);
				if (!js.includes('x.db = dataBase.aendernWo')) throw new Error('CRM-Knoten nicht umgebaut: ' + k.name);
			}
		}
		const parameters = js === null ? k.parameters : { ...k.parameters, jsCode: '__JS__' };
		const config = { name: k.name, ...k.settings, parameters, ...(zugang ? { credentials: zugang } : {}) };
		let s = sdkWert(config).replace(/"__CRED__([^"]+)"/g, (_, n) => `newCredential(${JSON.stringify(n)})`);
		if (js !== null) s = s.replace('"__JS__"', jsQuelle(['DBLIB', 'CRM'], js));
		if (k.typ === 'if') return `ifElse({ version: ${k.version}, config: ${s} })`;
		if (k.typ === 'switch') return `switchCase({ version: ${k.version}, config: ${s} })`;
		return `node({ type: ${JSON.stringify(k.type)}, version: ${k.version}, config: ${s} })`;
	};
	const VAR = Object.fromEntries(CRM_KNOTEN.map(k => [k.name, k.v]));
	VAR['Konversation aktualisieren'] = 'konvAkt';
	const TYP = Object.fromEntries(CRM_KNOTEN.map(k => [k.name, k.typ]));
	const verbindung = ([a, i, b], n) => {
		if (TYP[a] === 'if') {
			if (CRM_VERBINDUNGEN.findIndex(([s]) => s === a) !== n) return '';
			return `.add(${VAR[a]}` + CRM_VERBINDUNGEN.filter(([s]) => s === a).map(([, j, z]) => `.${j === 0 ? 'onTrue' : 'onFalse'}(${VAR[z]})`).join('') + ')';
		}
		if (TYP[a] === 'switch') return '';
		if (TYP[b] === 'switch') return `.add(${VAR[a]}).to(${VAR[b]}` + CRM_VERBINDUNGEN.filter(([s]) => s === b).map(([, j, z]) => `.onCase(${j}, ${VAR[z]})`).join('') + ')';
		return `.add(${VAR[a]}.output(${i}).to(${VAR[b]}))`;
	};

	return `// GENERIERT von team/n8n/bauen-wa-antwort.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Wird von Workflow A je neuer Kundennachricht aufgerufen (nicht wartend).
// Wege: Kunde (Begrüßung oder KI-Vertriebsassistent), Team (Portal-Assistent mit Firmenwissen, rollengerecht),
// Befehl (/kunde, /team für Teammitglieder), still (Mensch hat übernommen, Testmodus, neuere Nachricht folgt).
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: kommunikation/lib/antwort.js, kommunikation/lib/crm.js.
// Übergabe an Twenty: ${aus ? 'AUS (Einstellung crm_aus)' : 'an'}. Telegram-Hinweise an Timo.
import { workflow, node, trigger, ifElse, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Bibliotheken, in den Code-Knoten vorangestellt: Datenbank (team/n8n), Assistent und Übergabe an Twenty (kommunikation/lib)
const DBLIB = ${JSON.stringify(BIB.DBLIB)};
const LIB = ${JSON.stringify(BIB.LIB)};
const CRM = ${JSON.stringify(BIB.CRM)};

const start = trigger({ type: 'n8n-nodes-base.executeWorkflowTrigger', version: 1.2, config: { name: 'Start', parameters: { inputSource: 'passthrough' } } });
const einstellungen = node({ type: 'n8n-nodes-base.set', version: 3.4, config: { name: 'Einstellungen', parameters: { mode: 'manual', includeOtherFields: false, assignments: { assignments: ${JSON.stringify(einstellungen)} } } } });
const sammeln = node({ type: 'n8n-nodes-base.wait', version: 1.1, config: { name: 'Kurz sammeln', parameters: { resume: 'timeInterval', amount: 4, unit: 'seconds' } } });
const daten = ${code('Daten vorbereiten', ['DBLIB'], JS.daten)};
const teamKontakt = ${db('Team-Kontakt', "$('Daten vorbereiten').first().json.db.team")};
const konvLaden = ${db('Konversation laden', "$('Daten vorbereiten').first().json.db.konv")};
const verlaufLaden = ${db('Verlauf laden', "$('Daten vorbereiten').first().json.db.verlauf")};
const weg = ${code('Weg bestimmen', ['DBLIB', 'LIB'], JS.weg, ' executeOnce: true,')};
const wegSwitch = switchCase({ version: 3.2, config: { name: 'Welcher Weg?', parameters: { rules: { values: [
	{ outputKey: 'kunde', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.weg }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'kunde' }], combinator: 'and' } },
	{ outputKey: 'team', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.weg }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'team' }], combinator: 'and' } },
	{ outputKey: 'befehl', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.weg }}'), operator: { type: 'string', operation: 'equals' }, rightValue: 'befehl' }], combinator: 'and' } }
] }, options: {} } } });

// Kunde
const wissenLaden = ${db('Bot-Wissen laden', W + '.db.wissen')};
const kundeVorb = ${code('Kunde vorbereiten', ['DBLIB', 'LIB'], JS.kunde)};
const nurGruss = ${wenn('Nur Begrüßung?', '{{ $json.nur_begruessung }}')};
const begruessung = ${code('Begrüßung bauen', [], JS.begruessung)};
const kiFragen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'KI fragen', parameters: { method: 'POST', url: 'https://api.openai.com/v1/chat/completions', authentication: 'predefinedCredentialType', nodeCredentialType: 'openAiApi', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.body) }}'), options: { timeout: 90000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: { openAiApi: newCredential('OpenAI account') }, retryOnFail: true, maxTries: 2, waitBetweenTries: 2000 } });
const pruefen = ${code('Antwort prüfen', ['LIB'], JS.pruefen)};

// Team
const teamToken = ${db('Team-Zugang', W + '.db.teamToken')};
const teamFrage = ${code('Team-Frage', ['DBLIB', 'LIB'], JS.teamFrage)};
const teamAssistent = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Portal-Assistent fragen', parameters: { method: 'POST', url: '${v.assistent}', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify({ token: $json.token, frage: $json.frage, verlauf: $json.verlauf }) }}'), options: { timeout: 120000, response: { response: { fullResponse: true, neverError: true } } } } } });
const teamAntwort = ${code('Team-Antwort', [], JS.teamAntwort)};

// Befehl
const ansichtSetzen = ${db('Ansicht setzen', W + '.db.ansicht')};
const befehlAntwort = ${code('Befehl-Antwort', ['DBLIB'], JS.befehl)};

// Gemeinsam: senden, speichern, nachbereiten
const modusPruefen = ${db('Modus nochmal prüfen', W + '.db.modus')};
const sendenVorb = ${code('Senden vorbereiten', ['DBLIB', 'LIB'], JS.senden)};
const senden = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'WhatsApp senden', parameters: { method: 'POST', url: 'https://graph.facebook.com/v26.0/${PNID}/messages', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.wa_body) }}'), options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: { httpHeaderAuth: newCredential('Whatsapp Momentum') }, retryOnFail: true, maxTries: 2, waitBetweenTries: 2000 } });
const auswerten = ${code('Versand auswerten', ['DBLIB', 'LIB'], JS.auswerten)};
const speichern = ${db('Ausgang speichern', "$('Versand auswerten').first().json.db")};
const nachbereitung = ${code('Nachbereitung', ['DBLIB', 'CRM'], JS.nachbereitung)};
const konvAkt = ${db('Konversation aktualisieren', "$('Nachbereitung').first().json.db.konv")};
const uebergabe = ${wenn('Übergabe?', "{{ $('Nachbereitung').first().json.uebergabe }}")};
const pausieren = ${db('KI pausieren', "$('Nachbereitung').first().json.db.pausieren")};
const telegramNoetig = ${wenn('Hinweis an Timo?', "{{ $('Nachbereitung').first().json.hat_telegram }}")};
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Telegram an Timo', onError: 'continueRegularOutput', parameters: { resource: 'message', operation: 'sendMessage', chatId: expr("{{ $('Einstellungen').first().json.telegram_chat }}"), text: expr("{{ $('Nachbereitung').first().json.telegram }}"), additionalFields: { appendAttribution: false, parse_mode: 'HTML', disable_web_page_preview: true } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });

// Übergabe an die Vertriebs-Pipeline (Twenty). Läuft erst NACH dem Senden; jeder Twenty-Fehler geht in „CRM-Fehler vermerken“.
${CRM_KNOTEN.map(k => `const ${k.v} = ${crmKnoten(k)};`).join('\n')}

export default workflow('${v.kennung}', '${v.name}')
	.add(start).to(einstellungen).to(sammeln).to(daten).to(teamKontakt).to(konvLaden).to(verlaufLaden).to(weg)
	.to(wegSwitch
		.onCase(0, wissenLaden.to(kundeVorb).to(nurGruss.onTrue(begruessung.to(modusPruefen)).onFalse(kiFragen.to(pruefen).to(modusPruefen))))
		.onCase(1, teamToken.to(teamFrage).to(teamAssistent).to(teamAntwort).to(modusPruefen))
		.onCase(2, ansichtSetzen.to(befehlAntwort).to(modusPruefen)))
	.add(modusPruefen).to(sendenVorb).to(senden).to(auswerten).to(speichern).to(nachbereitung).to(konvAkt)
	.to(uebergabe.onTrue(pausieren))
	.add(konvAkt).to(telegramNoetig.onTrue(telegram))
	${CRM_VERBINDUNGEN.map(verbindung).filter(Boolean).join('\n\t')};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const aufruf = AUFRUFER[kennung] ? { callerPolicy: 'workflowsFromAList', callerIds: AUFRUFER[kennung] } : { callerPolicy: 'workflowsFromSameOwner' };
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, aufruf, { errorWorkflow: v.fehlerWorkflow }));
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

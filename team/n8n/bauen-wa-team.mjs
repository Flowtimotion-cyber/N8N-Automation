// Baut die n8n-SDK-Dateien für „KOM: WhatsApp an Team bei neuer Aufgabe“, eine je Datenbank-Variante:
//   supabase:  → team/n8n/wa-team.workflow.gen.js
//   postgre:   → team/n8n/wa-team.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-team   (schreibt zusätzlich team/n8n/out/wa-team.<variante>.workflow.json zum Import)
//
// Ablauf jede Minute: Weiche (Datenbank-Wahl lesen → Gewählte Variante?; nur die in docs/team/konfig.js gewählte Variante
//   läuft weiter, die andere endet still) → Vorlage geprüft? (Graph API) → Vorlage freigegeben? → Holen vorbereiten → Warteschlange holen
//   (kom_benachrichtigungen_holen) → Aufteilen → Vorlage senden (je Nachricht) → Ergebnis bauen → Ergebnis melden
//   (kom_benachrichtigung_ergebnis, je Nachricht).
// Logik: team/n8n/C_WhatsAppTeam.js. Credentials: Datenbank (siehe C_DataBaseKnoten) und „Whatsapp Momentum“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 23.11.2026
// (QG7TlVF1CzjlmnDf, nur in n8n gebaut).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { PNID } from './bauen-wa-inbox.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
// WhatsApp-Konto (WABA) mit den Vorlagen; Zugang wie in der Inbox
export const WABA = '1681755303343172';
const CRED_WA = "{ httpHeaderAuth: newCredential('Whatsapp Momentum') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'KOM: WhatsApp an Team bei neuer Aufgabe', kennung: 'kom-wa-team', gen: 'wa-team.workflow.gen.js', json: 'wa-team.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'KOM: WhatsApp an Team bei neuer Aufgabe (PostgreSQL)', kennung: 'kom-wa-team-pg', gen: 'wa-team.postgre.workflow.gen.js', json: 'wa-team.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live: erfolgreiche Läufe nicht speichern (sonst jede Minute ein Eintrag)
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataSuccessExecution: 'none' };

export const POSITIONEN = {
	'Jede Minute': [0, 0], [C_DataBaseKnoten.WEICHE_LESEN]: [224, 0], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 0],
	'Vorlage geprüft?': [672, 0], 'Vorlage freigegeben?': [896, 0], 'Holen vorbereiten': [1120, 0], 'Warteschlange holen': [1344, 0],
	'Aufteilen': [1568, 0], 'Vorlage senden': [1792, 0], 'Ergebnis bauen': [2016, 0], 'Ergebnis melden': [2240, 0]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-team.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-team: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WhatsAppTeam'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	// Weiche direkt hinter dem Takt, noch vor der Abfrage bei Meta: die nicht gewählte Variante fragt gar nichts ab
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Jede Minute']);

	const JS = {
		vorbereiten: `return [{ json: { db: C_WhatsAppTeam.holenAuftrag(dataBase) } }];`,
		// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es); keine Einträge → Lauf endet hier
		aufteilen: `const r = E('Warteschlange holen', $('Holen vorbereiten').first().json.db);
if (!r.ok) throw new Error('Warteschlange holen: ' + r.fehler);
return C_WhatsAppTeam.aufteilen((r.wert || {}).liste).map(json => ({ json }));`,
		ergebnis: `return C_WhatsAppTeam.ergebnisse($('Aufteilen').all(), $input.all()).map(e => ({ json: { ...e, db: C_WhatsAppTeam.ergebnisAuftrag(dataBase, e) } }));`
	};

	return `// GENERIERT von team/n8n/bauen-wa-team.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Jede Minute, nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): offene Einträge aus kom_benachrichtigungen (neue Aufgabe, Erwähnung im Team-Chat) als Meta-Vorlage per WhatsApp senden.
// Nur an aktive Menschen mit WhatsApp-Einwilligung und Nummer (prüft die Datenbank). Wartet, bis Meta die Vorlage neue_aufgabe freigegeben hat.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_WhatsAppTeam.js.
import { workflow, node, trigger, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Jede Minute', parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 1 }] } } } });
${weiche.kopf}
const vorlage = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Vorlage geprüft?', parameters: { method: 'GET', url: 'https://graph.facebook.com/v26.0/${WABA}/message_templates?name=neue_aufgabe&fields=name,status,language', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', options: { timeout: 15000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_WA} } });
const frei = ifElse({ version: 2.2, config: { name: 'Vorlage freigegeben?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr("{{ (($json.body || {}).data || []).some(t => t.name === 'neue_aufgabe' && t.status === 'APPROVED') }}"), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
const vorbereiten = ${code('Holen vorbereiten', JS.vorbereiten)};
const holen = ${C_DataBaseKnoten.db(v.db, 'Warteschlange holen', "$('Holen vorbereiten').first().json.db")};
const aufteilen = ${code('Aufteilen', JS.aufteilen)};
const senden = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Vorlage senden', parameters: { method: 'POST', url: 'https://graph.facebook.com/v26.0/${PNID}/messages', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.wa_body) }}'), options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_WA} } });
const ergebnis = ${code('Ergebnis bauen', JS.ergebnis)};
const melden = ${C_DataBaseKnoten.db(v.db, 'Ergebnis melden', '$json.db', { jeItem: true })};

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(vorlage).to(frei.onTrue(vorbereiten.to(holen).to(aufteilen).to(senden).to(ergebnis).to(melden)));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		for (const n of wf.nodes) if (POSITIONEN[n.name]) n.position = POSITIONEN[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

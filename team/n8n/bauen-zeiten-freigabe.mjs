// Baut die n8n-SDK-Dateien für „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe“, eine je Datenbank-Variante:
//   supabase:  team/n8n/zeiten-freigabe.workflow.gen.js
//   postgre:   team/n8n/zeiten-freigabe.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-zeiten-freigabe   (schreibt zusätzlich team/n8n/out/zeiten-freigabe.<variante>.workflow.json zum Import)
//
// Ablauf: Freitags 16 Uhr → Weiche (Datenbank-Wahl lesen → Gewählte Variante?; nur die in docs/team/konfig.js gewählte Variante
//   läuft weiter, die andere endet still) → Daten-Auftrag → Team-Daten laden (team_laden) → Übersicht bauen → Telegram an Timo (bis WhatsApp läuft)
//   → WhatsApp an Timo (ausgeschaltet wie live, Vorlage zeiten_freigabe vorbereitet)
// Logik: team/n8n/C_ZeitenFreigabe.js. Den Workflow gab es bis 08.12.2026 nur in n8n (QwVgLNfbjDtUOPqD, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/zeiten-freigabe.supabase.vorlage.json. Neu gegenüber live: Knoten „Daten-Auftrag“; „Übersicht bauen“
// bricht ab, wenn die Datenbank einen Fehler meldet (der Fehler-Workflow meldet es; live wurde der Fehler im HTTP-Knoten gemeldet).
// Achtung: Ist die PostgreSQL-Variante veröffentlicht, solange die Supabase-Fassung vom 31.10.2026 (ohne Weiche) noch läuft, bekommt
// Timo freitags zwei Nachrichten. Die generierten Varianten haben beide die Weiche; von ihnen sendet immer nur die gewählte.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { TELEGRAM_CHAT } from './bauen-wochenstand.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', kennung: 'team-zeiten-freigabe', name: 'TEAM: Arbeitszeiten – Freitag Bitte um Freigabe', gen: 'zeiten-freigabe.workflow.gen.js', json: 'zeiten-freigabe.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  kennung: 'team-zeiten-freigabe-pg', name: 'TEAM: Arbeitszeiten – Freitag Bitte um Freigabe (PostgreSQL)', gen: 'zeiten-freigabe.postgre.workflow.gen.js', json: 'zeiten-freigabe.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none' };

export const POSITIONEN = {
	'Freitags 16 Uhr': [0, 0], [C_DataBaseKnoten.WEICHE_LESEN]: [224, 0], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 0],
	'Daten-Auftrag': [672, 0], 'Team-Daten laden': [896, 0], 'Übersicht bauen': [1120, 0],
	'Telegram an Timo (bis WhatsApp läuft)': [1344, 0], 'WhatsApp an Timo': [1568, 0]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-zeiten-freigabe.mjs) =====
const Z = C_ZeitenFreigabe;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-zeiten-freigabe: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_ZeitenFreigabe'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	// Weiche direkt hinter dem Takt (gilt auch beim Handstart): die nicht gewählte Variante liest nichts und sendet nichts
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Freitags 16 Uhr']);

	const JS = {
		auftrag: `return [{ json: { db: Z.datenAuftrag(dataBase) } }];`,
		// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es)
		uebersicht: `// Sammelt alle Arbeitszeiten, die noch nicht freigegeben sind, und baut die Nachricht an Timo
const r = dataBase.ergebnis($('Team-Daten laden').all().map(i => i.json), $('Daten-Auftrag').first().json.db);
if (!r.ok) throw new Error('Team-Daten laden: ' + r.fehler);
const u = Z.uebersicht(r.wert, Date.now());
return u ? [{ json: u }] : [];`
	};
	const ue = feld => 'expr(' + JSON.stringify("{{ $('Übersicht bauen').first().json." + feld + ' }}') + ')';

	return `// GENERIERT von team/n8n/bauen-zeiten-freigabe.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Freitags 16 Uhr, nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): Übersicht der nicht freigegebenen Arbeitszeiten an Timo (Telegram; WhatsApp vorbereitet, ausgeschaltet).
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_ZeitenFreigabe.js.
import { workflow, node, trigger, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.3, config: { name: 'Freitags 16 Uhr', parameters: { rule: { interval: [{ field: 'weeks', triggerAtDay: [5], triggerAtHour: 16 }] } } } });
${weiche.kopf}
const auftrag = ${code('Daten-Auftrag', JS.auftrag)};
const laden = ${C_DataBaseKnoten.db(v.db, 'Team-Daten laden', "$('Daten-Auftrag').first().json.db")};
const uebersicht = ${code('Übersicht bauen', JS.uebersicht)};
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Telegram an Timo (bis WhatsApp läuft)', onError: 'continueRegularOutput', parameters: { resource: 'message', operation: 'sendMessage', chatId: '${TELEGRAM_CHAT}', text: expr('{{ $json.text }}'), additionalFields: { appendAttribution: false } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });
// Wie live ausgeschaltet, bis die WhatsApp-Vorlage zeiten_freigabe freigegeben und die Telefonnummern-ID eingetragen ist
const whatsapp = node({ type: 'n8n-nodes-base.whatsApp', version: 1.1, config: { name: 'WhatsApp an Timo', onError: 'continueRegularOutput', disabled: true, parameters: { resource: 'message', operation: 'sendTemplate', phoneNumberId: 'HIER_PHONE_NUMBER_ID_EINTRAGEN', recipientPhoneNumber: ${ue('an')}, template: 'zeiten_freigabe|de', components: { component: [{ type: 'body', bodyParameters: { parameter: [{ type: 'text', text: ${ue('kw')} }, { type: 'text', text: ${ue('kurz')} }] } }] } } } });

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(auftrag).to(laden).to(uebersicht).to(telegram).to(whatsapp);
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

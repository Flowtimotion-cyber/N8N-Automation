// Baut die n8n-SDK-Dateien für „TEAM: Wochenstand für den Portal-Assistenten“, eine je Datenbank-Variante:
//   supabase:  → team/n8n/wochenstand.workflow.gen.js
//   postgre:   → team/n8n/wochenstand.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wochenstand   (schreibt zusätzlich team/n8n/out/wochenstand.<variante>.workflow.json zum Import)
//
// Ablauf: Montags 7 Uhr → Weiche (Datenbank-Wahl lesen → Gewählte Variante?; nur die in docs/team/konfig.js gewählte Variante
//   läuft weiter, die andere endet still) → Daten-Auftrag → Team-Daten laden (team_laden) → Wochenstand bauen → In Datenbank schreiben (je Item)
//   → Schreiben prüfen → Kurs-Hinweise vorhanden? → Telegram an Timo (nur montags und nur mit Hinweisen aus dem Kurs).
// Logik: team/n8n/C_Wochenstand.js. Neu gegenüber live (f0AG5NxtwzSyDr2c): Knoten „Daten-Auftrag“ und „Schreiben prüfen“; der Schreibknoten
// heißt „In Datenbank schreiben“ statt „In Supabase schreiben“, weil er je Variante wechselt.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: Wochenstand für den Portal-Assistenten', kennung: 'team-wochenstand', gen: 'wochenstand.workflow.gen.js', json: 'wochenstand.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: Wochenstand für den Portal-Assistenten (PostgreSQL)', kennung: 'team-wochenstand-pg', gen: 'wochenstand.postgre.workflow.gen.js', json: 'wochenstand.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataErrorExecution: 'all' };

export const POSITIONEN = {
	'Montags 7 Uhr': [0, 0], [C_DataBaseKnoten.WEICHE_LESEN]: [224, 0], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 0],
	'Daten-Auftrag': [672, 0], 'Team-Daten laden': [896, 0], 'Wochenstand bauen': [1120, 0], 'In Datenbank schreiben': [1344, 0],
	'Schreiben prüfen': [1568, 0], 'Kurs-Hinweise vorhanden?': [1792, 0], 'Telegram an Timo': [2016, 0]
};

// Empfänger der Montags-Nachricht wie live (Timo)
export const TELEGRAM_CHAT = '1535402553';

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wochenstand.mjs) =====
const W = C_Wochenstand;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wochenstand: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_Wochenstand'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	// Weiche direkt hinter dem Takt (gilt auch beim Handstart): die nicht gewählte Variante liest und schreibt nichts
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Montags 7 Uhr']);

	const JS = {
		auftrag: `return [{ json: { db: W.datenAuftrag(dataBase) } }];`,
		// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es)
		bauen: `const r = dataBase.ergebnis($('Team-Daten laden').all().map(i => i.json), $('Daten-Auftrag').first().json.db);
if (!r.ok) throw new Error('Team-Daten laden: ' + r.fehler);
const w = W.bauen(r.wert, Date.now());
return w.ops.map((o, i) => ({ json: Object.assign({ tab: o.tab, notiz_id: o.row.notiz_id || null, db: W.auftrag(dataBase, o) }, i === 0 ? { kurs_telegram: w.kursTelegram } : {}) }));`,
		pruefen: `const auftraege = $('Wochenstand bauen').all().map(i => i.json.db);
$input.all().forEach((it, i) => {
	const r = dataBase.ergebnis([it.json], auftraege[Math.min(i, auftraege.length - 1)]);
	if (!r.ok) throw new Error('In Datenbank schreiben: ' + r.fehler);
});
return [{ json: { geschrieben: auftraege.length } }];`,
		telegram: `const t = W.telegram($('Wochenstand bauen').first().json.kurs_telegram, Date.now());
return t ? [{ json: t }] : [];`
	};

	return `// GENERIERT von team/n8n/bauen-wochenstand.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): schreibt jeden Montag 7 Uhr den Wochenstand der Vorwoche als Notiz ins Projekt Firmenwissen (Wissen für den Portal-Assistenten);
// von Hand gestartet an anderen Tagen: Zwischenstand der laufenden Woche.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_Wochenstand.js.
import { workflow, node, trigger, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.3, config: { name: 'Montags 7 Uhr', parameters: { rule: { interval: [{ field: 'weeks', triggerAtDay: [1], triggerAtHour: 7 }] } } } });
${weiche.kopf}
const auftrag = ${code('Daten-Auftrag', JS.auftrag)};
const laden = ${C_DataBaseKnoten.db(v.db, 'Team-Daten laden', "$('Daten-Auftrag').first().json.db")};
const bauen = ${code('Wochenstand bauen', JS.bauen)};
const schreiben = ${C_DataBaseKnoten.db(v.db, 'In Datenbank schreiben', '$json.db', { jeItem: true })};
const pruefen = ${code('Schreiben prüfen', JS.pruefen)};
const hinweise = ${code('Kurs-Hinweise vorhanden?', JS.telegram)};
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Telegram an Timo', onError: 'continueRegularOutput', parameters: { resource: 'message', operation: 'sendMessage', chatId: '${TELEGRAM_CHAT}', text: expr('{{ $json.text }}'), additionalFields: { appendAttribution: false } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(auftrag).to(laden).to(bauen).to(schreiben).to(pruefen).to(hinweise).to(telegram);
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

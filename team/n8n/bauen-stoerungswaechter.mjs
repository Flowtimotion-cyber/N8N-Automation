// Baut die n8n-SDK-Dateien für „KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe)“, eine je Datenbank-Variante:
//   supabase:  team/n8n/stoerungswaechter.workflow.gen.js
//   postgre:   team/n8n/stoerungswaechter.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-stoerungswaechter   (schreibt zusätzlich team/n8n/out/stoerungswaechter.<variante>.workflow.json zum Import)
//
// Ablauf (täglich 8 Uhr): Weiche (Datenbank-Wahl lesen → Gewählte Variante?; nur die in docs/team/konfig.js gewählte Variante
//   läuft weiter, die andere endet still) → Chatfragen lesen (n8n-Data-Table Kurs_Chatfragen, wie live) → Störungen erkennen (C_StoerungsWaechter.pruefen,
//   Stand in den statischen Daten) → Telegram an Timo → Aufgaben vorbereiten → Aufgabe im Portal anlegen (C_DataBase) → Schreiben prüfen
// Logik: team/n8n/C_StoerungsWaechter.js. Den Workflow gab es bis 08.12.2026 nur in n8n (aZgKgrnuzjmG9Mjr, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/stoerungswaechter.supabase.vorlage.json.
// Neu gegenüber live:
//   - Von Hand gestartet (Editor) prüft er die Chatfragen der letzten C_StoerungsWaechter.TEST_STUNDEN Stunden und lässt den gemerkten
//     Stand unberührt (n8n speichert die statischen Daten bei Handstarts ohnehin nicht; live meldete ein Handstart darum nie etwas).
//   - Weiche: Die nicht gewählte Variante liest nichts und rückt darum auch ihren Stand (letzteId) nicht vor. Wird später zu ihr
//     zurückgewechselt, prüft ihr erster Lauf alle Fragen seit ihrem letzten eigenen Lauf (auch die, die die andere Variante schon gemeldet hat).
//   - „Schreiben prüfen“ bricht mit der Meldung der Datenbank ab, so dass der Fehler-Workflow Bescheid gibt (live: Abbruch im HTTP-Knoten).
// Achtung: Ist die PostgreSQL-Variante veröffentlicht, solange die Supabase-Variante noch läuft, bekommt Timo jede Meldung doppelt
// (jede Variante merkt sich ihren eigenen Stand). Darum erst beim Umschalten veröffentlichen, bis dahin nur von Hand testen.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { TELEGRAM_CHAT } from './bauen-wochenstand.mjs';
import { C_StoerungsWaechter } from './C_StoerungsWaechter.js';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', kennung: 'stoerungswaechter', name: 'KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe)', gen: 'stoerungswaechter.workflow.gen.js', json: 'stoerungswaechter.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  kennung: 'stoerungswaechter-pg', name: 'KURS: Störungswächter (Chat → Telegram + Portal-Aufgabe, PostgreSQL)', gen: 'stoerungswaechter.postgre.workflow.gen.js', json: 'stoerungswaechter.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none' };

// Lage im Editor wie live (neuer Knoten dahinter)
export const POSITIONEN = {
	'Täglich 8 Uhr': [0, 0], [C_DataBaseKnoten.WEICHE_LESEN]: [224, 0], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 0],
	'Chatfragen lesen': [672, 0], 'Störungen erkennen': [896, 0], 'Telegram an Timo': [1120, 0],
	'Aufgaben vorbereiten': [1344, 0], 'Aufgabe im Portal anlegen': [1568, 0], 'Schreiben prüfen': [1792, 0]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-stoerungswaechter.mjs) =====
const S = C_StoerungsWaechter;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-stoerungswaechter: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_StoerungsWaechter'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	// Weiche direkt hinter dem Takt (gilt auch beim Handstart): die nicht gewählte Variante liest, meldet und schreibt nichts
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Täglich 8 Uhr']);

	const JS = {
		erkennen: `// Neue Fragen im Kurs-Chat auf Störungen und Verbesserungsideen prüfen; der Stand (letzteId) steht in den statischen Daten.
// Von Hand gestartet: Fragen der letzten S.TEST_STUNDEN Stunden, Stand bleibt unberührt.
const st = $getWorkflowStaticData('global');
const zeilen = $('Chatfragen lesen').all().map(i => i.json);
const vonHand = $execution.mode === 'test';	// n8n: 'test' (Editor) bzw. 'production'
const e = S.pruefen(zeilen, vonHand ? S.testStand(zeilen, Date.now()) : st.letzteId);
if (!vonHand) st.letzteId = e.letzteId;
return e.meldungen.map(m => ({ json: m }));`,
		vorbereiten: `// Je Op ein Schreibauftrag (Aufgabe vor ihrem Verlauf)
return $('Störungen erkennen').all().flatMap(i => (i.json.ops || []).map(o => ({ json: { pfad: o.pfad, db: S.auftrag(dataBase, o) } })));`,
		pruefen: `// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es)
const A = $('Aufgaben vorbereiten').all().map(i => i.json);
$input.all().forEach((it, i) => {
	const a = A[Math.min(i, A.length - 1)];
	const r = dataBase.ergebnis([it.json], a.db);
	if (!r.ok) throw new Error('Im Portal anlegen (' + a.pfad + '): ' + r.fehler);
});
return [{ json: { geschrieben: A.length } }];`
	};

	return `// GENERIERT von team/n8n/bauen-stoerungswaechter.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Täglich 8 Uhr, nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): neue Fragen im Kurs-Chat (Data Table Kurs_Chatfragen) auf Störungen und Ideen prüfen,
// Telegram an Timo, Aufgabe für Claude bzw. Vorschlag im Team-Portal (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase).
// Logik: team/n8n/C_StoerungsWaechter.js.
import { workflow, node, trigger, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.3, config: { name: 'Täglich 8 Uhr', parameters: { rule: { interval: [{ field: 'days', triggerAtHour: 8 }] } } } });
${weiche.kopf}
const lesen = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'Chatfragen lesen', alwaysOutputData: true, parameters: { resource: 'row', operation: 'get', dataTableId: { __rl: true, mode: 'id', value: '${C_StoerungsWaechter.CHATFRAGEN}', cachedResultName: 'Kurs_Chatfragen' }, returnAll: true } } });
const erkennen = ${code('Störungen erkennen', JS.erkennen)};
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Telegram an Timo', onError: 'continueRegularOutput', parameters: { resource: 'message', operation: 'sendMessage', chatId: '${TELEGRAM_CHAT}', text: expr('{{ $json.text }}'), additionalFields: { appendAttribution: false } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });
const vorbereiten = ${code('Aufgaben vorbereiten', JS.vorbereiten)};
const anlegen = ${C_DataBaseKnoten.db(v.db, 'Aufgabe im Portal anlegen', '$json.db', { jeItem: true })};
const pruefen = ${code('Schreiben prüfen', JS.pruefen)};

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(lesen).to(erkennen).to(telegram).to(vorbereiten).to(anlegen).to(pruefen);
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

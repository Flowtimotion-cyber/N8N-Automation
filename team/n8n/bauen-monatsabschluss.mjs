// Baut die n8n-SDK-Dateien für „TEAM: Monatsabschluss Arbeitszeit“, eine je Datenbank-Variante:
//   supabase:  team/n8n/monatsabschluss.workflow.gen.js
//   postgre:   team/n8n/monatsabschluss.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-monatsabschluss   (schreibt zusätzlich team/n8n/out/monatsabschluss.<variante>.workflow.json zum Import)
//
// Ablauf (täglich 8 Uhr, wirkt nur an Tag 1–10): Weiche (Datenbank-Wahl lesen → Gewählte Variante?; nur die in docs/team/konfig.js
//   gewählte Variante läuft weiter, die andere endet still) → Daten-Auftrag → Team-Daten laden (team_laden) → Monat prüfen → Monate abzuschließen?
//   ja:   Abschlüsse vorbereiten → Abschlüsse speichern (je Abschluss eine Zeile in team_abrechnung) → Speichern prüfen → Telegram
//   nein: Telegram (nur Hinweis, was noch freizugeben ist)
//   → Telegram an Timo (bis WhatsApp läuft) → WhatsApp an Timo (ausgeschaltet wie live)
// Logik: team/n8n/C_Monatsabschluss.js. Den Workflow gab es bis 08.12.2026 nur in n8n (gV6jrDNtJhgKbqpp, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/monatsabschluss.supabase.vorlage.json.
// Neu gegenüber live:
//   - Knoten „Daten-Auftrag“, „Abschlüsse vorbereiten“ und „Speichern prüfen“; gespeichert wird je Abschluss statt als ein Sammel-POST.
//   - Scheitert das Speichern, bricht der Lauf mit dem Grund ab (Fehler-Workflow meldet es). Live lief er weiter und meldete Timo
//     „Abgeschlossen“, obwohl nichts gespeichert war. Am nächsten Morgen wird der Abschluss neu versucht (er fehlt ja noch).
// Achtung: Ist die PostgreSQL-Variante veröffentlicht, solange die Supabase-Fassung vom 31.10.2026 (ohne Weiche) noch läuft, bekommt
// Timo an Tag 1–10 zwei Nachrichten. Die generierten Varianten haben beide die Weiche; von ihnen läuft immer nur die gewählte.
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
	supabase: { db: 'supabase', kennung: 'team-monatsabschluss', name: 'TEAM: Monatsabschluss Arbeitszeit', gen: 'monatsabschluss.workflow.gen.js', json: 'monatsabschluss.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  kennung: 'team-monatsabschluss-pg', name: 'TEAM: Monatsabschluss Arbeitszeit (PostgreSQL)', gen: 'monatsabschluss.postgre.workflow.gen.js', json: 'monatsabschluss.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live (erfolgreiche Läufe werden hier gespeichert)
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', saveDataErrorExecution: 'all', saveDataSuccessExecution: 'all' };

export const POSITIONEN = {
	'Täglich 8 Uhr (Tag 1–10)': [0, 80], [C_DataBaseKnoten.WEICHE_LESEN]: [224, 80], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 80],
	'Daten-Auftrag': [672, 80], 'Team-Daten laden': [896, 80], 'Monat prüfen': [1120, 80], 'Monate abzuschließen?': [1344, 80],
	'Abschlüsse vorbereiten': [1568, 0], 'Abschlüsse speichern': [1792, 0], 'Speichern prüfen': [2016, 0],
	'Telegram an Timo (bis WhatsApp läuft)': [2240, 80], 'WhatsApp an Timo': [2464, 80]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-monatsabschluss.mjs) =====
const M = C_Monatsabschluss;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-monatsabschluss: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_Monatsabschluss'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	// Weiche direkt hinter dem Takt (gilt auch beim Handstart): die nicht gewählte Variante liest, speichert und sendet nichts
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Täglich 8 Uhr (Tag 1–10)']);
	const mp = feld => 'expr(' + JSON.stringify("{{ $('Monat prüfen').first().json." + feld + ' }}') + ')';

	const JS = {
		auftrag: `return [{ json: { db: M.datenAuftrag(dataBase) } }];`,
		// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es)
		pruefen: `// Monatsende: schließt den Vormonat für alle mit Vertrag ab, sobald alle Stunden freigegeben sind.
// Wirkt an den ersten 10 Tagen eines Monats. Fehlen Freigaben, bekommt Timo jeden Morgen einen Hinweis.
const r = dataBase.ergebnis($('Team-Daten laden').all().map(i => i.json), $('Daten-Auftrag').first().json.db);
if (!r.ok) throw new Error('Team-Daten laden: ' + r.fehler);
const e = M.pruefen(r.wert, Date.now());
return e ? [{ json: e }] : [];`,
		vorbereiten: `// Je Abschluss ein Schreibauftrag
return $('Monat prüfen').first().json.abschluesse.map(a => ({ json: { abrechnung_id: a.abrechnung_id, db: M.auftrag(dataBase, a) } }));`,
		speichernPruefen: `const A = $('Abschlüsse vorbereiten').all().map(i => i.json);
$input.all().forEach((it, i) => {
	const a = A[Math.min(i, A.length - 1)];
	const r = dataBase.ergebnis([it.json], a.db);
	if (!r.ok) throw new Error('Abschlüsse speichern (' + a.abrechnung_id + '): ' + r.fehler);
});
return [{ json: { gespeichert: A.length } }];`
	};

	return `// GENERIERT von team/n8n/bauen-monatsabschluss.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Täglich 8 Uhr an Tag 1–10, nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): Vormonat je Person mit Vertrag abschließen (team_abrechnung), sonst Hinweis an Timo.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_Monatsabschluss.js.
import { workflow, node, trigger, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.3, config: { name: 'Täglich 8 Uhr (Tag 1–10)', parameters: { rule: { interval: [{ field: 'days', triggerAtHour: 8 }] } } } });
${weiche.kopf}
const auftrag = ${code('Daten-Auftrag', JS.auftrag)};
const laden = ${C_DataBaseKnoten.db(v.db, 'Team-Daten laden', "$('Daten-Auftrag').first().json.db")};
const pruefen = ${code('Monat prüfen', JS.pruefen)};
const abschliessen = ifElse({ version: 2.2, config: { name: 'Monate abzuschließen?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.anzahl }}'), operator: { type: 'number', operation: 'gt' }, rightValue: 0 }], combinator: 'and' } } } });
const vorbereiten = ${code('Abschlüsse vorbereiten', JS.vorbereiten)};
const speichern = ${C_DataBaseKnoten.db(v.db, 'Abschlüsse speichern', '$json.db', { jeItem: true })};
const speichernPruefen = ${code('Speichern prüfen', JS.speichernPruefen)};
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Telegram an Timo (bis WhatsApp läuft)', executeOnce: true, onError: 'continueRegularOutput', parameters: { resource: 'message', operation: 'sendMessage', chatId: '${TELEGRAM_CHAT}', text: ${mp('text')}, additionalFields: { appendAttribution: false } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });
// Wie live ausgeschaltet, bis die WhatsApp-Vorlage monatsabschluss freigegeben und die Telefonnummern-ID eingetragen ist
const whatsapp = node({ type: 'n8n-nodes-base.whatsApp', version: 1.1, config: { name: 'WhatsApp an Timo', executeOnce: true, onError: 'continueRegularOutput', disabled: true, parameters: { resource: 'message', operation: 'sendTemplate', phoneNumberId: 'HIER_PHONE_NUMBER_ID_EINTRAGEN', recipientPhoneNumber: ${mp('an')}, template: 'monatsabschluss|de', components: { component: [{ type: 'body', bodyParameters: { parameter: [{ type: 'text', text: ${mp('monat')} }, { type: 'text', text: ${mp('kurz')} }] } }] } } } });

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(auftrag).to(laden).to(pruefen).to(abschliessen
		.onTrue(vorbereiten.to(speichern).to(speichernPruefen).to(telegram))
		.onFalse(telegram))
	.add(telegram).to(whatsapp);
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

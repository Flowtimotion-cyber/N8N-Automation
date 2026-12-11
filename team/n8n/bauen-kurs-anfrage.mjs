// Baut die n8n-SDK-Dateien für „KURS: Anfragen von der Kursseite (Zugang + Angebot)“, eine je Datenbank-Variante:
//   supabase:  Webhook kurs-anfrage     → team/n8n/kurs-anfrage.workflow.gen.js
//   postgre:   Webhook kurs-anfrage-pg  → team/n8n/kurs-anfrage.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-kurs-anfrage   (schreibt zusätzlich team/n8n/out/kurs-anfrage.<variante>.workflow.json zum Import)
//
// Ablauf: Kursseite (Modul 1.2 und 1.3: „Zugang anfordern“, „Persönliches Angebot“) schickt die Anfrage, bekommt sofort { ok: true }
//   → Kurscode prüfen und aufbereiten (C_KursAnfrage.pruefen) → In Anfragen-Tabelle speichern (n8n-Data-Table Kurs_Anfragen, wie live)
//      → Kursleitung per Telegram informieren
//      → Portal-Aufgabe anlegen (C_DataBase) → Aufgabe prüfen → Portal-Verlauf anlegen (C_DataBase) → Verlauf prüfen
// Welche Variante die Kursseiten ansprechen, steht in docs/team/konfig.js (DATENBANK, KURS_ANFRAGE_API).
// Logik: team/n8n/C_KursAnfrage.js. Den Workflow gab es bis 08.12.2026 nur in n8n (Hlmy8QVmG3qoztMW, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/kurs-anfrage.supabase.vorlage.json.
// Neu gegenüber live: Scheitert das Anlegen der Aufgabe, wird kein Verlauf mehr versucht; „Aufgabe prüfen“ bzw. „Verlauf prüfen“
// brechen mit der Meldung der Datenbank ab, so dass der Fehler-Workflow Bescheid gibt (live: Abbruch im HTTP-Knoten, ebenso gemeldet).
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
// Datenbank-Weiche hinter dem Webhook (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409, Wahl fehlt
// oder ungültig → HTTP 503 und Abbruch. Seit dem Einbau (10.12.2026) antwortet der Webhook nicht mehr sofort (onReceived), sondern
// „Eingang bestätigen“ sendet direkt hinter der Weiche {"ok":true} wie bisher; danach läuft der Rest wie gehabt.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { TELEGRAM_CHAT } from './bauen-wochenstand.mjs';
import { C_KursAnfrage } from './C_KursAnfrage.js';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'KURS: Anfragen von der Kursseite (Zugang + Angebot)', webhook: 'kurs-anfrage', gen: 'kurs-anfrage.workflow.gen.js', json: 'kurs-anfrage.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'KURS: Anfragen von der Kursseite (Zugang + Angebot, PostgreSQL)', webhook: 'kurs-anfrage-pg', gen: 'kurs-anfrage.postgre.workflow.gen.js', json: 'kurs-anfrage.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, saveDataSuccessExecution: 'none' };

// Lage im Editor wie live (neue Knoten dahinter)
export const POSITIONEN = {
	'Anfrage von der Kursseite': [0, 300], 'Kurscode prüfen und aufbereiten': [240, 300], 'In Anfragen-Tabelle speichern': [480, 300],
	'Kursleitung per Telegram informieren': [720, 300], 'Portal-Aufgabe anlegen': [720, 500], 'Aufgabe prüfen': [960, 500],
	'Portal-Verlauf anlegen': [1200, 500], 'Verlauf prüfen': [1440, 500]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-kurs-anfrage.mjs) =====
const K = C_KursAnfrage;
// Ergebnisse eines Schreibknotens (je Anfrage ein Auftrag) prüfen; bei einem Fehler abbrechen, damit der Fehler-Workflow meldet
const pruefenOderAbbrechen = (knoten, feld, was) => {
	const A = $('Kurscode prüfen und aufbereiten').all();
	$(knoten).all().forEach((it, i) => {
		const a = A[Math.min(i, A.length - 1)].json;
		const m = dataBase.ergebnis([it.json], a[feld]);
		if (!m.ok) throw new Error(was + ' (' + a.email + ') konnte nicht angelegt werden: ' + m.fehler);
	});
	return A.map(a => ({ json: a.json }));
};`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-kurs-anfrage: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_KursAnfrage'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ['Anfrage von der Kursseite']);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const spalten = '{ ' + C_KursAnfrage.SPALTEN.map(s => s + ": expr('{{ $json." + s + " }}')").join(', ') + ' }';

	const JS = {
		pruefen: `// Kurscode, Typ, Einwilligung und E-Mail prüfen; ungültige Anfragen fallen weg. Dazu die Aufträge für Aufgabe und Verlauf.
return K.pruefen($input.all().map(i => i.json)).map(r => ({ json: { ...r, db_aufgabe: K.aufgabeAnlegen(dataBase, r), db_verlauf: K.verlaufAnlegen(dataBase, r) } }));`,
		aufgabe: `return pruefenOderAbbrechen('Portal-Aufgabe anlegen', 'db_aufgabe', 'Portal-Aufgabe');`,
		verlauf: `return pruefenOderAbbrechen('Portal-Verlauf anlegen', 'db_verlauf', 'Portal-Verlauf');`
	};

	return `// GENERIERT von team/n8n/bauen-kurs-anfrage.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen von den Kursseiten Modul 1.2 und 1.3 („Zugang anfordern“, „Persönliches Angebot“).
// Eingabe: { kurscode, typ: 'zugang' | 'angebot', einwilligung: true, email, name, … }. Antwort sofort { ok: true }.
// Ablauf: prüfen → Data Table Kurs_Anfragen → Telegram an Timo; Portal-Aufgabe und Verlauf (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase).
// Logik: team/n8n/C_KursAnfrage.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Anfrage von der Kursseite', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '*' } } } });
${weiche.kopf}
const bestaetigen = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Eingang bestätigen', parameters: { respondWith: 'json', responseBody: '{"ok":true}', options: { responseCode: 200 } } } });
const pruefen = ${code('Kurscode prüfen und aufbereiten', JS.pruefen)};
const tabelle = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: 'In Anfragen-Tabelle speichern', parameters: { resource: 'row', operation: 'insert', dataTableId: { __rl: true, mode: 'id', value: '${C_KursAnfrage.ANFRAGEN}', cachedResultName: 'Kurs_Anfragen' }, columns: { mappingMode: 'defineBelow', value: ${spalten}, matchingColumns: [], schema: [] } } } });
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Kursleitung per Telegram informieren', parameters: { resource: 'message', operation: 'sendMessage', chatId: '${TELEGRAM_CHAT}', text: expr("{{ $('Kurscode prüfen und aufbereiten').item.json.telegram_text }}"), additionalFields: { appendAttribution: false, parse_mode: 'HTML' } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });
const aufgabe = ${C_DataBaseKnoten.db(v.db, 'Portal-Aufgabe anlegen', "$('Kurscode prüfen und aufbereiten').item.json.db_aufgabe", { jeItem: true })};
const aufgabePruefen = ${code('Aufgabe prüfen', JS.aufgabe)};
const verlauf = ${C_DataBaseKnoten.db(v.db, 'Portal-Verlauf anlegen', '$json.db_verlauf', { jeItem: true })};
const verlaufPruefen = ${code('Verlauf prüfen', JS.verlauf)};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('bestaetigen')})
	.add(bestaetigen).to(pruefen).to(tabelle)
	.to(telegram)
	.add(tabelle).to(aufgabe).to(aufgabePruefen).to(verlauf).to(verlaufPruefen);
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(Object.fromEntries(Object.entries({ ...POSITIONEN, 'Eingang bestätigen': [0, 300] }).map(([k, p]) => [k, k === 'Anfrage von der Kursseite' ? p : [p[0] + 240, p[1]]])), ['Anfrage von der Kursseite']);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

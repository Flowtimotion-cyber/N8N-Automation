// Baut die n8n-SDK-Dateien für „TEAM: WhatsApp-Nachfassen (automatisch)“, eine je Datenbank-Variante:
//   supabase:  → team/n8n/wa-nachfassen.workflow.gen.js
//   postgre:   → team/n8n/wa-nachfassen.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-nachfassen   (schreibt zusätzlich team/n8n/out/wa-nachfassen.<variante>.workflow.json zum Import)
//
// Ablauf werktags 10:30: Weiche (Datenbank-Wahl lesen → Gewählte Variante?; nur die in docs/team/konfig.js gewählte Variante
//   läuft weiter, die andere endet still) → Abfragen vorbereiten → Gespräche holen → Kandidaten → Nachrichten holen → Protokoll holen → Fällige bestimmen
//   → Was tun?  senden:    WhatsApp senden (je Lead) → Versand auswerten → Versand speichern (Ausgang + Protokoll) → Versand prüfen
//               sperren:   Lead sperren (Sperre + Protokoll) → Sperre prüfen
//               vorschlag: Vertrieb holen → Hinweis bauen → Hinweis in Posteingang (Nachricht + Protokoll) → Hinweis prüfen
// Anders als live (4cUBIoGJ8PtlwRK4, nur in n8n gebaut, wörtlich gesichert in wa-nachfassen.supabase.vorlage.json): Je Zweig führt
// EIN Datenbank-Knoten alle Schreib-Aufträge nacheinander aus (je Item einer), ein Prüfknoten danach bricht bei einem Fehler der
// Datenbank ab (live brach der HTTP-Knoten selbst ab). Der Zweig „Gesendet?“ entfällt: Versand auswerten legt die Aufträge passend an.
// Logik: team/n8n/C_WhatsAppNachfassen.js. Credentials: Datenbank (siehe C_DataBaseKnoten) und „Whatsapp Momentum“.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 24.11.2026.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { PNID } from './bauen-wa-inbox.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const CRED_WA = "{ httpHeaderAuth: newCredential('Whatsapp Momentum') }";

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'TEAM: WhatsApp-Nachfassen (automatisch)', kennung: 'team-wa-nachfassen', gen: 'wa-nachfassen.workflow.gen.js', json: 'wa-nachfassen.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'TEAM: WhatsApp-Nachfassen (automatisch, PostgreSQL)', kennung: 'team-wa-nachfassen-pg', gen: 'wa-nachfassen.postgre.workflow.gen.js', json: 'wa-nachfassen.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, binaryMode: 'separate', timezone: 'Europe/Berlin', saveManualExecutions: true };

export const POSITIONEN = {
	'Werktags 10:30': [0, 288], [C_DataBaseKnoten.WEICHE_LESEN]: [224, 288], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 288],
	'Abfragen vorbereiten': [672, 288], 'Gespräche holen': [896, 288], 'Kandidaten': [1120, 288], 'Nachrichten holen': [1344, 288],
	'Protokoll holen': [1568, 288], 'Fällige bestimmen': [1792, 288], 'Was tun?': [2016, 272],
	'WhatsApp senden': [2240, 96], 'Versand auswerten': [2464, 96], 'Versand speichern': [2688, 96], 'Versand prüfen': [2912, 96],
	'Lead sperren': [2240, 288], 'Sperre prüfen': [2464, 288],
	'Vertrieb holen': [2240, 480], 'Hinweis bauen': [2464, 480], 'Hinweis in Posteingang': [2688, 480], 'Hinweis prüfen': [2912, 480]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-nachfassen.mjs) =====
const N = C_WhatsAppNachfassen;
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const V = () => $('Abfragen vorbereiten').first().json;
const ok = (knoten, r) => { if (!r.ok) throw new Error(knoten + ': ' + r.fehler); return r; };`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-nachfassen: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WhatsAppNachfassen'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const db = (name, auftrag, o) => C_DataBaseKnoten.db(v.db, name, auftrag, o);
	// Weiche direkt hinter dem Takt: die nicht gewählte Variante liest nichts und sendet nichts
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Werktags 10:30']);
	const fall = wert => `{ outputKey: '${wert}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.art }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${wert}' }], combinator: 'and' } }`;

	const JS = {
		// jetzt einmal je Lauf festhalten: alle Zeitgrenzen und „fällig“ beziehen sich darauf
		vorbereiten: `const jetzt = Date.now();
return [{ json: { jetzt, db: N.abfragen(dataBase, jetzt) } }];`,
		kandidaten: `const konvs = N.kandidaten(ok('Gespräche holen', E('Gespräche holen', V().db.gespraeche)).zeilen);
return [{ json: { konvs, anzahl: konvs.length, db: N.nachrichtenAuftrag(dataBase, konvs, V().jetzt) } }];`,
		faellig: `const k = $('Kandidaten').first().json;
const nachrichten = ok('Nachrichten holen', E('Nachrichten holen', k.db)).zeilen;
const protokoll = ok('Protokoll holen', E('Protokoll holen', V().db.protokoll)).zeilen;
return N.mitAuftraegen(dataBase, N.faellige(k.konvs, nachrichten, protokoll, V().jetzt), V().jetzt).map(json => ({ json }));`,
		versand: `const quelle = $('Fällige bestimmen').all().map(i => i.json).filter(x => x.art === 'senden');
return N.versand(dataBase, quelle, $input.all()).map(json => ({ json }));`,
		versandPruefen: `const n = N.pruefen(dataBase, 'Versand speichern', $input.all().map(i => i.json), $('Versand auswerten').all().map(i => i.json.db));
return [{ json: { ok: true, auftraege: n } }];`,
		sperrePruefen: `const n = N.pruefen(dataBase, 'Lead sperren', $input.all().map(i => i.json), $('Fällige bestimmen').all().map(i => i.json).filter(x => x.art === 'sperren').map(x => x.db));
return [{ json: { ok: true, auftraege: n } }];`,
		hinweis: `const team = ok('Vertrieb holen', E('Vertrieb holen', V().db.vertrieb)).zeilen;
return N.hinweise(dataBase, team, $('Fällige bestimmen').all().map(i => i.json)).map(json => ({ json }));`,
		hinweisPruefen: `const n = N.pruefen(dataBase, 'Hinweis in Posteingang', $input.all().map(i => i.json), $('Hinweis bauen').all().map(i => i.json.db));
return [{ json: { ok: true, auftraege: n } }];`
	};

	return `// GENERIERT von team/n8n/bauen-wa-nachfassen.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Werktags 10:30, nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): still gewordene WhatsApp-Leads (Momentum) nachfassen. Stufe 1 nach 14 Tagen, Stufe 2 nach 21 Tagen
// per Meta-Vorlage, Stufe 3 (70 Tage) nur Hinweis ans Vertriebsteam. Sperre bei Nein/Stop.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_WhatsAppNachfassen.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Werktags 10:30', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '30 10 * * 1-5' }] } } } });
${weiche.kopf}
const vorbereiten = ${code('Abfragen vorbereiten', JS.vorbereiten)};
const gespraeche = ${db('Gespräche holen', "$('Abfragen vorbereiten').first().json.db.gespraeche")};
const kandidaten = ${code('Kandidaten', JS.kandidaten)};
const nachrichten = ${db('Nachrichten holen', "$('Kandidaten').first().json.db")};
const protokoll = ${db('Protokoll holen', "$('Abfragen vorbereiten').first().json.db.protokoll")};
const faellig = ${code('Fällige bestimmen', JS.faellig)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [
	${fall('senden')},
	${fall('sperren')},
	${fall('vorschlag')}
] }, options: {} } } });
const senden = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'WhatsApp senden', parameters: { method: 'POST', url: 'https://graph.facebook.com/v26.0/${PNID}/messages', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.wa_body) }}'), options: { batching: { batch: { batchSize: 1, batchInterval: 1500 } }, timeout: 20000, response: { response: { fullResponse: true, neverError: true } } } }, credentials: ${CRED_WA} } });
const versand = ${code('Versand auswerten', JS.versand)};
const versandSpeichern = ${db('Versand speichern', '$json.db', { jeItem: true })};
const versandPruefen = ${code('Versand prüfen', JS.versandPruefen)};
const sperren = ${db('Lead sperren', '$json.db', { jeItem: true })};
const sperrePruefen = ${code('Sperre prüfen', JS.sperrePruefen)};
const vertrieb = ${db('Vertrieb holen', "$('Abfragen vorbereiten').first().json.db.vertrieb")};
const hinweis = ${code('Hinweis bauen', JS.hinweis)};
const posteingang = ${db('Hinweis in Posteingang', '$json.db', { jeItem: true })};
const hinweisPruefen = ${code('Hinweis prüfen', JS.hinweisPruefen)};

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(vorbereiten).to(gespraeche).to(kandidaten).to(nachrichten).to(protokoll).to(faellig).to(wasTun
		.onCase(0, senden.to(versand).to(versandSpeichern).to(versandPruefen))
		.onCase(1, sperren.to(sperrePruefen))
		.onCase(2, vertrieb.to(hinweis).to(posteingang).to(hinweisPruefen)));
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

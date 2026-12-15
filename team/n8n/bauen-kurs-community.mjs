// Baut die n8n-SDK-Dateien für „KURS: Community (Fragen, Antworten, Nachricht an Dozent)“, eine je Datenbank-Variante:
//   supabase:  Webhook kurs-community     → team/n8n/kurs-community.workflow.gen.js
//   postgre:   Webhook kurs-community-pg  → team/n8n/kurs-community.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-kurs-community   (schreibt zusätzlich team/n8n/out/kurs-community.<variante>.workflow.json zum Import)
//
// Ablauf: Kursseite (docs/community/, docs/index.html, Modul-Seiten, Unternehmer-Modul) schickt { aktion, teilnehmer_id, kurscode, … }
//   → Eingang → Community laden (C_DataBase) → Anfrage prüfen (C_KursCommunity.pruefen) → Was ist zu tun?
//      0: Fehler melden;  1: Liste senden;
//      2: Beitrag speichern (C_DataBase) → Speichern prüfen → Gespeichert?  0: Speichern fehlgeschlagen;  1: Telegram an Timo → Gespeichert
// Welche Variante die Kursseiten ansprechen, steht in docs/team/konfig.js (DATENBANK, KURS_COMMUNITY_API).
// Logik: team/n8n/C_KursCommunity.js. Den Workflow gab es bis 08.12.2026 nur in n8n (Ada8rALcoZZDCEKp, live seit 31.10.2026);
// wörtlich gesichert als team/n8n/kurs-community.supabase.vorlage.json.
// Neu gegenüber live: Fehler der Datenbank beim Laden oder Speichern gehen als verständliche Meldung an die Kursseite
// (live: Abbruch ohne Antwort). Die Telegram-Nachricht geht erst, wenn der Beitrag wirklich gespeichert ist.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 31.10.2026.
// Datenbank-Weiche hinter dem Webhook „Community-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { TELEGRAM_CHAT } from './bauen-wochenstand.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'KURS: Community (Fragen, Antworten, Nachricht an Dozent)', webhook: 'kurs-community', gen: 'kurs-community.workflow.gen.js', json: 'kurs-community.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'KURS: Community (Fragen, Antworten, Nachricht an Dozent, PostgreSQL)', webhook: 'kurs-community-pg', gen: 'kurs-community.postgre.workflow.gen.js', json: 'kurs-community.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, saveDataErrorExecution: 'all', saveDataSuccessExecution: 'none' };

// Lage im Editor wie live (neue Knoten dazwischen bzw. dahinter)
export const POSITIONEN = {
	'Community-API': [0, 192], 'Eingang': [224, 192], 'Community laden': [448, 192], 'Anfrage prüfen': [672, 192], 'Was ist zu tun?': [896, 176],
	'Fehler melden': [1120, 0], 'Liste senden': [1120, 192], 'Beitrag speichern': [1120, 384], 'Speichern prüfen': [1344, 384], 'Gespeichert?': [1568, 384],
	'Speichern fehlgeschlagen': [1792, 288], 'Telegram an Timo': [1792, 480], 'Gespeichert': [2016, 480]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-kurs-community.mjs) =====
const C = C_KursCommunity;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-kurs-community: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_KursCommunity'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Community-API"]);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const antwortKnoten = (name, mitCode, body = '{{ JSON.stringify($json.antwort) }}') => `node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(name)}, parameters: { respondWith: 'json', responseBody: expr(${JSON.stringify(body)}), options: ${mitCode ? "{ responseCode: expr('{{ $json.code }}') }" : '{}'} } } })`;
	const fehlerAus = `{ const f = dataBase.fehlerAntwortVon(m); return [{ json: { weiter: 0, code: f.code, antwort: f.antwort } }]; }`;

	const JS = {
		eingang: `// Alle Einträge der Community lesen (älteste zuerst)
return [{ json: { db: C.laden(dataBase) } }];`,
		// Fehler der Datenbank gehen verständlich an die Kursseite
		pruefen: `// Kurs-Community: prüft Anfragen der Teilnehmenden und bereitet Antwort oder Speichern vor
const m = dataBase.ergebnis($('Community laden').all().map(i => i.json), $('Eingang').first().json.db);
if (!m.ok) ${fehlerAus}
const p = C.pruefen($('Community-API').first().json.body, m.zeilen);
if (p.weiter === 2) p.db = C.speichern(dataBase, p);
return [{ json: p }];`,
		gespeichert: `const m = dataBase.ergebnis($('Beitrag speichern').all().map(i => i.json), $('Anfrage prüfen').first().json.db);
if (!m.ok) ${fehlerAus}
return [{ json: { weiter: 1 } }];`
	};

	return `// GENERIERT von team/n8n/bauen-kurs-community.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen von den Kursseiten (Community, Startseite, „Verbesserung vorschlagen“).
// Eingabe: { aktion, teilnehmer_id, kurscode, name, text, modul, frage_id, art, schritt, seite }. Zugriff: Teilnehmer-ID und Kurscode.
// Ablauf: Community laden (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) → prüfen → Liste senden oder Beitrag speichern
// (kurs_community bzw. team_vorschlaege) → Telegram an Timo. Logik: team/n8n/C_KursCommunity.js.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Community-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS.eingang)};
const laden = ${C_DataBaseKnoten.db(v.db, 'Community laden', "$('Eingang').first().json.db")};
const pruefen = ${code('Anfrage prüfen', JS.pruefen)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was ist zu tun?', parameters: { mode: 'expression', numberOutputs: 3, output: expr('{{ $json.weiter }}') } } });
const fehler = ${antwortKnoten('Fehler melden', true)};
const liste = ${antwortKnoten('Liste senden', false)};
const speichern = ${C_DataBaseKnoten.db(v.db, 'Beitrag speichern', "$('Anfrage prüfen').first().json.db")};
const speichernPruefen = ${code('Speichern prüfen', JS.gespeichert)};
const gespeichertOk = switchCase({ version: 3.2, config: { name: 'Gespeichert?', parameters: { mode: 'expression', numberOutputs: 2, output: expr('{{ $json.weiter ? 1 : 0 }}') } } });
const fehlgeschlagen = ${antwortKnoten('Speichern fehlgeschlagen', true)};
const telegram = node({ type: 'n8n-nodes-base.telegram', version: 1.2, config: { name: 'Telegram an Timo', onError: 'continueRegularOutput', parameters: { resource: 'message', operation: 'sendMessage', chatId: '${TELEGRAM_CHAT}', text: expr("{{ $('Anfrage prüfen').first().json.melden }}"), additionalFields: { appendAttribution: false } }, credentials: { telegramApi: newCredential('Telegram Dialyse') } } });
const gespeichert = ${antwortKnoten('Gespeichert', false, "{{ JSON.stringify($('Anfrage prüfen').first().json.antwort) }}")};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(laden).to(pruefen)
	.to(wasTun
		.onCase(0, fehler)
		.onCase(1, liste)
		.onCase(2, speichern.to(speichernPruefen).to(gespeichertOk
			.onCase(0, fehlgeschlagen)
			.onCase(1, telegram.to(gespeichert)))));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		const LAGE = C_DataBaseKnoten.webhookWeicheLage(POSITIONEN, ["Community-API"]);
		for (const n of wf.nodes) if (LAGE[n.name]) n.position = LAGE[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

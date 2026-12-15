// Baut die n8n-SDK-Dateien für „TEAM: Anhänge (Portal)“ (Dateien im Team-Chat), eine je Variante (Datenbank + Speicher):
//   supabase:  Supabase-Datenbank + Supabase-Storage          Webhook team-anhang     → team/n8n/chat-anhaenge.workflow.gen.js
//   postgre:   eigenes PostgreSQL + S3 (rclone, Hetzner)       Webhook team-anhang-pg  → team/n8n/chat-anhaenge.postgre.workflow.gen.js
// Start: node team/n8n/bauen-chat-anhaenge.mjs   (schreibt zusätzlich team/n8n/out/chat-anhaenge.<variante>.workflow.json zum Import)
//
// Ablauf A (Webhook): Browser schickt { token, aktion, daten }
//   → Mitglied prüfen → Anfrage prüfen (C_ChatAnhaenge) → SQL-Funktion team_anhang_* → Nach Datenbank
//   → vorbereiten: Upload-Adresse signieren → Antwort  |  links: je Datei Lese-Adresse und Download-Adresse signieren → Antwort
// Ablauf B (täglich 03:40): Weiche (nur die in docs/team/konfig.js gewählte Variante läuft, C_DatenbankWahl) → fällige Dateien (entfernt seit 30 Tagen, abgebrochene Uploads seit 1 Tag) holen → je Datei im Speicher
//   löschen → als gelöscht vermerken. Fehler lassen den Lauf scheitern (n8n meldet über den Fehler-Workflow).
// Alles über C_DataBase / C_MedienSpeicher (team/n8n/C_DataBaseKnoten.mjs). Die Supabase-Variante ist bis zum Test gegen Supabase
// „VORLÄUFIG gesperrt“; live läuft bis dahin die Fassung vom 25.11.2026 (gebaut vom früheren chat/n8n/bauen-anhaenge.mjs).
// Getestet: team/test/chat-anhaenge.test.mjs (Logik, Workflow beider Varianten im Simulator, PostgreSQL gegen PGlite).
// Datenbank-Weiche hinter dem Webhook „Anhang-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { ORIGIN, FEHLER_WORKFLOW } from './bauen-rpc.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

// Bereich im S3-Speicher (rclone serve s3, team/server/): privat, verschlüsselt
export const S3_BEREICHE = { 'team-anhaenge': { oeffentlich: false, bucket: 'privat' } };

export const VARIANTEN = {
	supabase: { db: 'supabase', speicher: 'supabase', name: 'TEAM: Anhänge (Portal)', webhook: 'team-anhang', gen: 'chat-anhaenge.workflow.gen.js', json: 'chat-anhaenge.supabase.workflow.json', webhookId: null },
	postgre:  { db: 'postgre',  speicher: 's3',       name: 'TEAM: Anhänge (Portal, PostgreSQL, S3)', webhook: 'team-anhang-pg', gen: 'chat-anhaenge.postgre.workflow.gen.js', json: 'chat-anhaenge.postgre.workflow.json', webhookId: '7e1b4d93-2c5a-4f86-b0d7-3a9e6c1f5b28' }
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-chat-anhaenge.mjs) =====
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const SE = (knoten, auftrag) => medienSpeicher.ergebnis($(knoten).all().map(i => i.json), auftrag, 'speicher');
// je Item: Ergebnis des Speicher-Knotens zum Auftrag mit demselben Index
const SEje = (knoten, auftraege) => $(knoten).all().map((it, i) => medienSpeicher.ergebnis([it.json], auftraege[i], 'speicher'));
const dbFehler = e => { const f = dataBase.fehlerAntwortVon(e); return [{ json: { aktion: 'antwort', code: f.code, antwort: f.antwort } }]; };`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-chat-anhaenge: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};

export function libFuer(kennung, { ungetestetErlauben = false } = {}) {
	const v = variante(kennung);
	const sp = C_DataBaseKnoten.speicherVariante(v.speicher);
	const neu = v.speicher === 's3' ? 'new C_MedienSpeicher_S3(' + JSON.stringify(S3_BEREICHE) + ')' : 'new ' + sp.klasse + '(' + JSON.stringify(sp.basis) + ', C_ChatAnhaenge.BEREICHE)';
	return C_DataBaseKnoten.lib({ db: v.db, speicher: { kennung: v.speicher, neu }, klassen: ['C_ChatAnhaenge'], hilfen: HILFEN, ungetestetErlauben });
}

// Knoten, deren Ausgabe ein Speicher-Ergebnis ist (S3 mit Abruf: der zweite Knoten)
const ausgabe = (v, name, abruf) => v.speicher === 's3' && abruf ? name + ': abrufen' : name;

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const wh = C_DataBaseKnoten.webhookWeiche(v.db, ["Anhang-API"], { id: 'wh', zusatz: ' (API)' });
	const LIB = libFuer(kennung, optionen);
	const K = C_DataBaseKnoten;
	const weiche = K.weiche(v.db, ['Täglich 03:40']);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	const fall = key => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${key}' }], combinator: 'and' } }`;
	const A = "$('Anfrage prüfen').first().json";
	const N = "$('Nach Datenbank').first().json";
	const upSign = K.speicher(v.speicher, 'Upload-Adresse signieren', 'uploadSign');
	const linkSign = K.speicher(v.speicher, 'Links signieren', 'linkSign', { jeItem: true });
	const ladeSign = K.speicher(v.speicher, 'Download-Links signieren', 'ladeSign', { jeItem: true });
	const loeschen = K.speicher(v.speicher, 'Dateien löschen', 'loeschen', { jeItem: true, abruf: true });

	const eingangJs = `${LIB}
// Anfrage des Portals lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht.
let b = $('Anhang-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
return [{ json: { token, aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {}, db: C_ChatAnhaenge.mitgliedLesen(dataBase, token) } }];`;
	const anfrageJs = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) return dbFehler(m);
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const a = C_ChatAnhaenge.anfrage(ich, E0.aktion, E0.daten);
	if (a.aktion === 'rpc') a.db = C_ChatAnhaenge.auftrag(a, dataBase);
	return [{ json: a }];
} catch (e) {
	return [{ json: { aktion: 'antwort', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const nachDbJs = `${LIB}
// Antwort der Datenbank auswerten; bei vorbereiten den Upload-Auftrag, bei links die Liste der Dateien festlegen
const a = ${A};
try {
	return [{ json: C_ChatAnhaenge.nachDb(a, E('Datenbank', a.db), medienSpeicher, dataBase) }];
} catch (e) {
	return [{ json: { aktion: 'antwort', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const uploadJs = `${LIB}
// Upload-Adresse ans Portal (2 Stunden), mit den Kopfzeilen, die der Browser beim Hochladen setzen muss
const n = ${N};
const r = C_ChatAnhaenge.uploadAntwort(n, SE(${JSON.stringify(ausgabe(v, 'Upload-Adresse signieren', false))}, n.speicher), medienSpeicher);
return [{ json: { code: r.code, antwort: r.antwort } }];`;
	const linksJs = `${LIB}
// Je Datei ein Auftrag „Lese-Adresse“ (ansehen, 60 Minuten)
return C_ChatAnhaenge.linkAuftraege(${N}.liste, medienSpeicher, false).map(x => ({ json: x }));`;
	const ladeJs = `${LIB}
// Je Datei ein Auftrag „Lese-Adresse zum Herunterladen“ (mit Dateinamen)
return C_ChatAnhaenge.linkAuftraege(${N}.liste, medienSpeicher, true).map(x => ({ json: x }));`;
	const linksMeldenJs = `${LIB}
// Links zusammenstellen (Reihenfolge wie die Liste aus der Datenbank)
const n = ${N};
const ansehen = SEje(${JSON.stringify(ausgabe(v, 'Links signieren', false))}, $('Links vorbereiten').all().map(i => i.json.speicher));
const laden = SEje(${JSON.stringify(ausgabe(v, 'Download-Links signieren', false))}, $('Download vorbereiten').all().map(i => i.json.speicher));
const r = C_ChatAnhaenge.linksAntwort(n.liste, ansehen, laden);
return [{ json: { code: r.code, antwort: r.antwort } }];`;

	const aufrVorbJs = `${LIB}
return [{ json: { db: dataBase.funktion('team_anhang_aufraeumen_liste', {}) } }];`;
	const planJs = `${LIB}
// Aufräumen: was ist fällig? Je Datei ein Lösch-Auftrag an den Speicher
const e = E('Aufräumen: fällige holen', $('Aufräumen vorbereiten').first().json.db);
if (!e.ok || !e.wert || !Array.isArray(e.wert.anhaenge)) throw new Error('Aufräumen: Liste nicht lesbar (' + (e.fehler || 'keine Liste') + '). Ist supabase/team_chat_anhaenge.sql eingespielt?');
const auftraege = C_ChatAnhaenge.aufraeumenAuftraege(e.wert.anhaenge, medienSpeicher);
if (!auftraege.length) return [{ json: { faellig: false } }];
return auftraege.map(x => ({ json: { faellig: true, ...x } }));`;
	const gemeldetJs = `${LIB}
// Was hat der Speicher gelöscht? (auch Dateien, die nie fertig hochgeladen wurden, zählen als erledigt)
const auftraege = $('Aufräumen planen').all().map(i => i.json);
const ergebnisse = SEje(${JSON.stringify(ausgabe(v, 'Dateien löschen', true))}, auftraege.map(x => x.speicher));
const r = C_ChatAnhaenge.aufraeumenErledigt(auftraege, ergebnisse);
if (!r.ids.length) throw new Error('Aufräumen: Speicher hat nichts gelöscht, ' + auftraege.length + ' Dateien bleiben bis morgen (' + JSON.stringify(r.offen.slice(0, 3)) + ').');
return [{ json: { ids: r.ids, offen: r.offen, db: dataBase.funktion('team_anhang_aufraeumen_fertig', { p_ids: C_DataBase.liste(r.ids) }) } }];`;
	const fertigJs = `${LIB}
// Ergebnis prüfen und zählen („success“ ist kein Beleg)
const g = $('Löschen gemeldet').first().json;
const e = E('Als gelöscht vermerken', g.db);
if (!e.ok || !e.wert || typeof e.wert.geloescht !== 'number') throw new Error('Aufräumen: Datenbank hat das Löschen nicht vermerkt (' + (e.fehler || 'keine Zahl') + ').');
if (g.offen.length) throw new Error('Aufräumen: ' + e.wert.geloescht + ' Dateien gelöscht, ' + g.offen.length + ' nicht (' + JSON.stringify(g.offen.slice(0, 3)) + '); sie kommen morgen wieder dran.');
return [{ json: { geloescht: g.ids.length, vermerkt: e.wert.geloescht } }];`;

	const dbName = v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL';
	const spName = v.speicher === 'supabase' ? 'Supabase-Storage, privater Bucket team-anhaenge' : 'S3 (rclone auf dem Hetzner-Server), privater Bereich team-anhaenge (verschlüsselt)';
	return `// GENERIERT von team/n8n/bauen-chat-anhaenge.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (Register „Chat“, Dateien anhängen).
// Eingabe: { token, aktion: vorbereiten | senden | links | entfernen | wiederherstellen, daten }. Zugriff: nicht gesperrte Menschen, nur in Chats, in denen sie Mitglied sind.
// Datenbank: ${dbName} (supabase/team_chat_anhaenge.sql). Speicher: ${spName}. Der Browser bekommt nur signierte Adressen, nie einen Schlüssel.
// Dazu täglich 03:40: entfernte Dateien nach 30 Tagen und abgebrochene Uploads nach 1 Tag aus dem Speicher löschen.
import { workflow, node, trigger, switchCase, ifElse, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Anhang-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: '${ORIGIN}' } } } });
${wh.kopf}
const eingang = ${code('Eingang', eingangJs)};
const mitglied = ${K.db(v.db, 'Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', anfrageJs)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${fall('rpc')}, ${fall('antwort')}] } } } });
const datenbank = ${K.db(v.db, 'Datenbank', A + '.db')};
const nachDb = ${code('Nach Datenbank', nachDbJs)};
const wieWeiter = switchCase({ version: 3.2, config: { name: 'Wie weiter?', parameters: { rules: { values: [${fall('upload')}, ${fall('links')}, ${fall('antwort')}] } } } });
${upSign.kopf}
const uploadMelden = ${code('Upload-Adresse melden', uploadJs)};
const linksVorbereiten = ${code('Links vorbereiten', linksJs)};
${linkSign.kopf}
const ladeVorbereiten = ${code('Download vorbereiten', ladeJs)};
${ladeSign.kopf}
const linksMelden = ${code('Links melden', linksMeldenJs)};
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

${weiche.kopf}
const taeglich = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.2, config: { name: 'Täglich 03:40', parameters: { rule: { interval: [{ field: 'cronExpression', expression: '40 3 * * *' }] } } } });
const aufrVorb = ${code('Aufräumen vorbereiten', aufrVorbJs)};
const liste = ${K.db(v.db, 'Aufräumen: fällige holen', "$('Aufräumen vorbereiten').first().json.db")};
const plan = ${code('Aufräumen planen', planJs)};
const faellig = ifElse({ version: 2.2, config: { name: 'Etwas fällig?', parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose' }, conditions: [{ leftValue: expr('{{ $json.faellig }}'), operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' } } } });
${loeschen.kopf}
const gemeldet = ${code('Löschen gemeldet', gemeldetJs)};
const vermerken = ${K.db(v.db, 'Als gelöscht vermerken', "$('Löschen gemeldet').first().json.db")};
const fertig = ${code('Aufräumen fertig', fertigJs)};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${wh.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, datenbank.to(nachDb).to(wieWeiter
			.onCase(0, ${upSign.kette}.to(uploadMelden).to(antwort))
			.onCase(1, linksVorbereiten.to(${linkSign.kette}).to(ladeVorbereiten).to(${ladeSign.kette}).to(linksMelden).to(antwort))
			.onCase(2, antwort)))
		.onCase(1, antwort))
	.add(taeglich).to(${weiche.kette}).to(aufrVorb).to(liste).to(plan).to(faellig.onTrue(${loeschen.kette}.to(gemeldet).to(vermerken).to(fertig)));
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', errorWorkflow: FEHLER_WORKFLOW });
		if (v.webhookId) wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = [C_DataBaseKnoten.datenbank(v.db).klasse, C_DataBaseKnoten.speicherVariante(v.speicher).klasse].filter(k => C_DataBaseKnoten.ungetestet(k));
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen.length ? '  ⚠ VORLÄUFIG gesperrt bis zum Test: ' + offen.join(', ') : ''));
	}
}

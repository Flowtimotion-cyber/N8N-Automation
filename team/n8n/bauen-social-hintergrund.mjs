// Baut die PostgreSQL-Varianten der Social-Hintergrundläufe aus ihren Supabase-Quellen (SDK-Dateien in team/n8n, unverändert):
//   social-freigabe-erinnerung.workflow.js       → out/social-freigabe-erinnerung.postgre.workflow.json
//   social-plan-luecken.workflow.js              → out/social-plan-luecken.postgre.workflow.json      (Webhook …-pg)
//   social-veroeffentlicher-instagram.vorlage.json → out/social-veroeffentlicher-instagram.postgre.workflow.json
//     (Vorlage = Export der Live-Fassung aus n8n, p6DSEWCr344R0Nlt: Die SDK-Datei im Repo ist älter, ihr fehlen Takt und Sicherheit vom 13.11.)
// Start: node team/n8n/bauen-social-hintergrund.mjs
//
// Umbau je Workflow (auf dem n8n-JSON):
//   - Jeder Supabase-Aufruf einer SQL-Funktion (HTTP-Knoten „…/rest/v1/rpc/<fn>“) wird zu drei Knoten:
//       „X: Auftrag“   (Code)      Funktion und Parameter wie im Original (gleiche Ausdrücke) → dataBase.funktion(…)
//       „X: Datenbank“ (Postgres)  führt den Auftrag aus (Credential laut docs/team/konfig.js)
//       „X“            (Code)      gibt die Antwort in derselben Form weiter wie PostgREST (Liste → Items, Objekt → ein Item),
//                                  übernimmt Fehlerverhalten des Originals (onError / neverError)
//     Der letzte Knoten behält den Namen des Originals, damit alle Ausdrücke $("X") weiter stimmen.
//     Ebenso die direkten Zugriffe auf team_social (PostgREST) im Veröffentlicher, siehe TABELLEN_UMBAU (lesen/aendern statt funktion).
//     Die drei Knoten stehen nebeneinander an der Stelle des Originals; alles rechts davon rückt dafür nach rechts.
//   - Name „… (PostgreSQL)“, eigener Webhook-Pfad „…-pg“, Fehler-Workflow der PostgreSQL-Entwicklung.
//   - Sperre: Solange ein Workflow in UNGETESTET steht, folgt jedem Trigger ein Knoten „VORLÄUFIG gesperrt“, der mit einer
//     Fehlermeldung abbricht (Fehler-Workflow meldet per E-Mail). So darf der Workflow aktiv sein, tut aber nichts.
//     Nach dem Test gegen portal_dev hier austragen und neu bauen.
// Achtung beim späteren Test: Der Veröffentlicher postet auf das ECHTE Instagram-Konto und meldet per Telegram (wie das Original).
// Getestet: team/test/social-hintergrund.test.mjs
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { sdkNachJson } from './bauen-testkopien.mjs';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

// Fehler-Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“ (team/n8n/bauen-fehler-meldung.mjs)
export const FEHLER_WORKFLOW_PG = 'wmaJLBzQVG17KRny';

export const WORKFLOWS = {
	erinnerung:      { quelle: 'social-freigabe-erinnerung.workflow.js',        json: 'social-freigabe-erinnerung.postgre.workflow.json' },
	planLuecken:     { quelle: 'social-plan-luecken.workflow.js',               json: 'social-plan-luecken.postgre.workflow.json' },
	veroeffentlicher: { vorlage: 'social-veroeffentlicher-instagram.vorlage.json', json: 'social-veroeffentlicher-instagram.postgre.workflow.json' }
};

// Zeitgesteuerte Läufe bekommen vorne die Datenbank-Weiche (C_DataBaseKnoten.weicheKnoten): Sie laufen nur, wenn die Datenbank-Wahl
// in n8n (npm run team:datenbank-wahl) „postgre“ ist, auch beim Handstart. Plan & Änderungen hat nur einen Webhook (von Claude gerufen).
export const MIT_WEICHE = ['erinnerung', 'veroeffentlicher'];

// Noch nicht gegen PostgreSQL (portal_dev) getestet → gesperrt (Grund steht in der Meldung)
export const UNGETESTET = {
	erinnerung:       'noch kein Lauf gegen portal_dev',
	planLuecken:      'noch kein Lauf gegen portal_dev',
	veroeffentlicher: 'noch kein Lauf gegen portal_dev; postet auf das echte Instagram-Konto'
};

// SQL-Funktionen, die Zeilen liefern (returns setof …): SELECT * FROM f(…) statt SELECT f(…) AS wert
const ZEILEN = ['social_faellig'];
const RPC = /^=?https:\/\/[a-z0-9]+\.supabase\.co\/rest\/v1\/rpc\/(.+)$/;
const TRIGGER = /(scheduleTrigger|manualTrigger|webhook|errorTrigger)$/;

// n8n-Ausdruck „={{ X }}“ → JavaScript X; fester Text → JSON-Literal
function alsJs(wert, { json = false } = {}) {
	const s = String(wert === undefined ? '' : wert);
	const m = /^=\{\{\s*([\s\S]*?)\s*\}\}$/.exec(s);
	if (m) return m[1];
	if (s.startsWith('=')) throw new Error('bauen-social-hintergrund: gemischter Ausdruck wird nicht umgebaut: ' + s);
	return json ? '(' + JSON.stringify(JSON.parse(s)) + ')' : JSON.stringify(s);
}
// Ausdruck für den Funktionsnamen aus der URL (…/rpc/<fn> oder …/rpc/{{ $json.fn }})
function fnJs(url) {
	const rest = RPC.exec(String(url))[1];
	const m = /^\{\{\s*([\s\S]*?)\s*\}\}$/.exec(rest);
	return m ? m[1] : JSON.stringify(rest);
}

function lib(ungetestetErlauben) {
	return C_DataBaseKnoten.lib({ db: 'postgre', ungetestetErlauben });
}

// Knoten der Live-Fassung, die nicht eine SQL-Funktion aufrufen, sondern team_social direkt über PostgREST lesen oder ändern
// (Veröffentlicher: Takt und Sicherheitssperre, Timo 13.11.2026). auftrag: JavaScript-Ausdruck mit $json (Eingang) und $now (Luxon)
// → C_DataBase-Auftrag; jeItem: je Eingangs-Item ein Auftrag (wie der HTTP-Knoten ohne executeOnce); nachher: Filter auf zeilen.
// Die URL des Originals muss zu muster passen, sonst bricht der Bau ab (dann hat sich die Live-Fassung geändert: hier nachziehen).
export const TABELLEN_UMBAU = {
	'Takt: freigegebene holen': {
		muster: /team_social\?select=post_id,format,datum,uhrzeit,status,freigegeben_am,plattform_id,veroeffentlicht_am&kanal=eq\.Instagram&freigegeben_von=not\.is\.null&or=.*status\.eq\.Geplant,and\(status\.eq\.Veröffentlicht,veroeffentlicht_am\.gte\..*minus\(\{ days: 30 \}\).*&order=datum\.asc,uhrzeit\.asc/,
		auftrag: `dataBase.lesen('team_social', { spalten: ['post_id', 'format', 'datum', 'uhrzeit', 'status', 'freigegeben_am', 'plattform_id', 'veroeffentlicht_am'],
	wo: [['kanal', '=', 'Instagram'], ['freigegeben_von', 'nicht leer'], ['status', 'in', ['Geplant', 'Veröffentlicht']]], sortierung: ['datum asc', 'uhrzeit asc'] })`,
		// „oder“ gibt es in C_DataBase nicht: veröffentlichte nur aus den letzten 30 Tagen (wie im Original)
		nachher: `zeilen = zeilen.filter(p => p.status === 'Geplant' || Date.parse(p.veroeffentlicht_am || '') >= Date.now() - 30 * 86400e3);`
	},
	'Takt: neues Datum speichern': {
		muster: /team_social\?post_id=eq\.\{\{ encodeURIComponent\(\$json\.post_id\) \}\}&status=eq\.Geplant$/,
		// Abweichung: Die Bedingung status = 'Geplant' entfällt (C_DataBase.aendern kennt nur den Schlüssel). Die Zeilen kommen
		// Sekunden vorher aus „Takt: freigegebene holen“ mit Status „Geplant“; geändert werden nur Datum und Uhrzeit.
		auftrag: `dataBase.aendern('team_social', 'post_id', $json.post_id, { datum: $json.datum, uhrzeit: $json.uhrzeit, geaendert: $now.toISO() })`,
		jeItem: true
	},
	'Sicherheit: Portal heute': {
		muster: /team_social\?select=post_id,veroeffentlicht_am&kanal=eq\.Instagram&veroeffentlicht_am=gte\.' \+ encodeURIComponent\(\$now\.setZone\('Europe\/Berlin'\)\.startOf\('day'\)\.toUTC\(\)\.toISO\(\)\)/,
		auftrag: `dataBase.lesen('team_social', { spalten: ['post_id', 'veroeffentlicht_am'],
	wo: [['kanal', '=', 'Instagram'], ['veroeffentlicht_am', '>=', $now.setZone('Europe/Berlin').startOf('day').toUTC().toISO()]] })`
	}
};

// Ein Supabase-Knoten → drei Knoten: „X: Auftrag“ (Code), „X: Datenbank“ (Postgres), „X“ (Code, Antwort wie PostgREST).
// Positionen: nebeneinander ab der Stelle des Originals (Platz schafft pgVariante). Liefert { knoten, ein, mitte, aus }.
function umbauen(n, LIB, abstand) {
	const p = n.parameters || {};
	const tabelle = TABELLEN_UMBAU[n.name];
	let auftragJs, nachher = '', jeItem = false, neverError = false;
	if (tabelle) {
		if (!tabelle.muster.test(String(p.url))) throw new Error('bauen-social-hintergrund: „' + n.name + '“ passt nicht mehr zum Umbau (Adresse geändert?): ' + p.url);
		jeItem = !!tabelle.jeItem;
		nachher = tabelle.nachher || '';
		auftragJs = jeItem
			? `${LIB}
// Ersatz für den PostgREST-Aufruf im Supabase-Original (${n.name}), je Item
const db = (($json) => ${tabelle.auftrag})($input.item.json);
return { json: { db } };`
			: `${LIB}
// Ersatz für den PostgREST-Aufruf im Supabase-Original (${n.name})
const db = (($json) => ${tabelle.auftrag})($input.first().json);
return [{ json: { db } }];`;
	} else {
		const fn = fnJs(p.url);
		// jsonBody „={{ JSON.stringify(X) }}“ → X (das Objekt selbst), fester Text → JSON-Literal
		const body = p.sendBody ? alsJs(p.jsonBody, { json: true }).replace(/^JSON\.stringify\(([\s\S]*)\)$/, '($1)') : '({})';
		neverError = !!(p.options && p.options.response && p.options.response.response && p.options.response.response.neverError);
		auftragJs = `${LIB}
// Funktion und Parameter wie im Supabase-Original (${n.name}); Listen sind text[]-Parameter, Objekte jsonb
// $json als Parameter (nicht als Variable): so kollidiert nichts mit dem $json, das n8n je nach Modus selbst anbietet
const { fn, roh } = (($json) => ({ fn: ${fn}, roh: ${body} }))($input.first().json);
const body = Object.assign({}, roh);
for (const k of Object.keys(body)) if (Array.isArray(body[k])) body[k] = C_DataBase.liste(body[k]);
return [{ json: { db: dataBase.funktion(fn, body, { zeilen: ${JSON.stringify(ZEILEN)}.includes(fn) }) } }];`;
	}
	const AUFTRAG = JSON.stringify(n.name + ': Auftrag');
	const antwortJs = jeItem
		? `${LIB}
// je Item ein Auftrag und eine Antwort (gleiche Reihenfolge); ein Fehler bricht ab wie im Original
const A = $(${AUFTRAG}).all(), E = $input.all();
E.forEach((x, i) => { const e = dataBase.ergebnis([x.json], (A[i] || A[0]).json.db); if (!e.ok) throw new Error(e.fehler); });
return A.map(() => ({ json: {} }));`
		: `${LIB}
// Antwort in derselben Form wie PostgREST: Zeilen bzw. Liste → je ein Item, Objekt → ein Item
const a = $(${AUFTRAG}).first().json.db;
const e = dataBase.ergebnis($input.all().map(i => i.json), a);
if (!e.ok) ${neverError ? 'return [{ json: { message: e.fehler, code: e.code } }];' : 'throw new Error(e.fehler);'}
if (a.zeilen || a.art === 'lesen') {
	let zeilen = e.zeilen.filter(z => Object.keys(z).length);
	${nachher}
	return zeilen.map(json => ({ json }));
}
const w = e.wert;
if (Array.isArray(w)) return w.map(json => ({ json }));
return [{ json: w && typeof w === 'object' ? w : {} }];`;
	const [x, y] = n.position || [0, 0];
	const auftrag = { id: randomUUID(), name: n.name + ': Auftrag', type: 'n8n-nodes-base.code', typeVersion: 2, position: [x, y],
		parameters: { mode: jeItem ? 'runOnceForEachItem' : 'runOnceForAllItems', jsCode: auftragJs } };
	const zugang = C_DataBaseKnoten.POSTGRE.zugang;
	const datenbank = { id: randomUUID(), name: n.name + ': Datenbank', type: 'n8n-nodes-base.postgres', typeVersion: 2.6, position: [x + abstand, y],
		...(jeItem ? {} : { executeOnce: true }), alwaysOutputData: true, onError: 'continueRegularOutput',
		parameters: { operation: 'executeQuery', query: '={{ $json.db.sql }}', options: { queryReplacement: '={{ $json.db.params }}' } },
		credentials: { postgres: { id: C_DataBaseKnoten.ZUGANG_IDS[zugang] || '', name: zugang } } };
	if (n.retryOnFail) Object.assign(datenbank, { retryOnFail: true, maxTries: n.maxTries || 3, waitBetweenTries: n.waitBetweenTries || 1000 });
	const antwort = { id: randomUUID(), name: n.name, type: 'n8n-nodes-base.code', typeVersion: 2, position: [x + 2 * abstand, y], parameters: { mode: 'runOnceForAllItems', jsCode: antwortJs } };
	if (n.onError) antwort.onError = n.onError;
	if (n.alwaysOutputData) antwort.alwaysOutputData = true;
	return { knoten: [auftrag, datenbank, antwort], ein: auftrag.name, aus: antwort.name, mitte: datenbank.name };
}

// Alle Verbindungen, die auf „alt“ zeigen, auf „neu“ umhängen
function umhaengen(connections, alt, neu) {
	for (const quelle of Object.values(connections)) for (const ausgang of quelle.main || []) for (const z of ausgang || []) if (z.node === alt) z.node = neu;
}

// Platz schaffen: alle Knoten rechts von x um breite nach rechts schieben (eingefügte Knoten überdecken nichts)
const SPALTE = 220;
function verschieben(nodes, x, breite) {
	for (const n of nodes) if (n.position && n.position[0] > x) n.position = [n.position[0] + breite, n.position[1]];
}

/** PostgreSQL-Variante eines Social-Hintergrundlaufs als n8n-JSON. gesperrt: Sperre einbauen (Standard: laut UNGETESTET). */
export function pgVariante(kennung, { gesperrt = Object.prototype.hasOwnProperty.call(UNGETESTET, kennung), ungetestetErlauben = false } = {}) {
	const w = WORKFLOWS[kennung];
	if (!w) throw new Error('bauen-social-hintergrund: unbekannt „' + kennung + '“');
	const einstellungen = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin', errorWorkflow: FEHLER_WORKFLOW_PG };
	let wf;
	if (w.vorlage) {
		// Export aus n8n: nur Name, Knoten, Verbindungen übernehmen (keine IDs, kein Status)
		const v = JSON.parse(readFileSync(join(hier, w.vorlage), 'utf8'));
		wf = { name: v.name, nodes: JSON.parse(JSON.stringify(v.nodes)), connections: JSON.parse(JSON.stringify(v.connections)), settings: einstellungen };
		for (const n of wf.nodes) n.id = randomUUID();
	} else wf = sdkNachJson(join(hier, w.quelle), einstellungen);
	const LIB = lib(ungetestetErlauben);
	wf.name = wf.name.replace(/\)$/, ', PostgreSQL)').replace(/^([^(]*[^)])$/, '$1 (PostgreSQL)');
	const umzubauen = n => n.type === 'n8n-nodes-base.httpRequest' &&
		(RPC.test(String((n.parameters || {}).url)) || (n.credentials && n.credentials.supabaseApi && TABELLEN_UMBAU[n.name]));
	for (const n of wf.nodes) {
		if (umzubauen(n)) continue;
		if (n.type === 'n8n-nodes-base.webhook') {
			n.parameters = { ...n.parameters, path: n.parameters.path + '-pg' };
			n.webhookId = randomUUID();
		}
		if (n.credentials && n.credentials.supabaseApi) throw new Error('bauen-social-hintergrund: Supabase-Knoten ohne Umbau: ' + n.name);
	}
	let nodes = [...wf.nodes];
	const xVon = n => (n.position || [0, 0])[0];
	const alle = wf.nodes.filter(umzubauen);
	// je Spalte (von rechts nach links) zwei Spalten Platz rechts davon, dann Auftrag → Datenbank → Antwort an der Stelle des Originals
	for (const x of [...new Set(alle.map(xVon))].sort((a, b) => b - a)) {
		verschieben(nodes, x, 2 * SPALTE);
		for (const n of alle.filter(k => xVon(k) === x)) {
			const u = umbauen(n, LIB, SPALTE);
			// eingehende Verbindungen → Auftrag; Auftrag → Datenbank → Antwort (Name des Originals, ausgehende bleiben)
			umhaengen(wf.connections, n.name, u.ein);
			wf.connections[u.ein] = { main: [[{ node: u.mitte, type: 'main', index: 0 }]] };
			wf.connections[u.mitte] = { main: [[{ node: u.aus, type: 'main', index: 0 }]] };
			nodes.splice(nodes.indexOf(n), 1, ...u.knoten);
		}
	}
	wf.nodes = nodes;
	let vorne = nodes.filter(n => TRIGGER.test(n.type));
	if (MIT_WEICHE.includes(kennung)) {
		// Auslöser → Datenbank-Wahl lesen → Gewählte Variante? → bisheriges Ziel der Auslöser (alle Auslöser haben dasselbe Ziel)
		const ziele = new Set(vorne.map(t => JSON.stringify((wf.connections[t.name] || { main: [[]] }).main[0])));
		if (ziele.size !== 1) throw new Error('bauen-social-hintergrund: Auslöser von „' + kennung + '“ haben verschiedene Ziele');
		const xMax = Math.max(...vorne.map(xVon));
		verschieben(nodes, xMax, 2 * SPALTE);
		const y = (vorne[0].position || [0, 0])[1];
		const [lesen, pruefen] = C_DataBaseKnoten.weicheKnoten('postgre', vorne.map(t => t.name));
		Object.assign(lesen, { id: randomUUID(), position: [xMax + SPALTE, y] });
		Object.assign(pruefen, { id: randomUUID(), position: [xMax + 2 * SPALTE, y] });
		nodes.push(lesen, pruefen);
		wf.connections[pruefen.name] = { main: [JSON.parse([...ziele][0])] };
		wf.connections[lesen.name] = { main: [[{ node: pruefen.name, type: 'main', index: 0 }]] };
		for (const t of vorne) wf.connections[t.name] = { main: [[{ node: lesen.name, type: 'main', index: 0 }]] };
		vorne = [pruefen];
	}
	if (gesperrt) {
		const grund = UNGETESTET[kennung] || 'ungetestet';
		// Sperre direkt hinter jedem Auslöser bzw. hinter der Weiche
		const trigger = vorne;
		// eine Spalte Platz rechts von den Triggern, die Sperre steht direkt rechts neben ihrem Trigger
		for (const x of [...new Set(trigger.map(t => (t.position || [0, 0])[0]))].sort((a, b) => b - a)) verschieben(nodes, x, SPALTE);
		for (const t of trigger) {
			const name = 'VORLÄUFIG gesperrt' + (t.type.endsWith('manualTrigger') ? ' (manuell)' : '');
			const [x, y] = t.position || [0, 0];
			nodes.push({ id: randomUUID(), name, type: 'n8n-nodes-base.code', typeVersion: 2, position: [x + SPALTE, y],
				parameters: { mode: 'runOnceForAllItems', jsCode: 'throw new Error(' + JSON.stringify('VORLÄUFIG gesperrt: „' + wf.name + '“ ist die PostgreSQL-Variante und noch ungetestet (' + grund +
					'). Freischalten: in team/n8n/bauen-social-hintergrund.mjs aus UNGETESTET austragen, neu bauen, importieren.') + ');' } });
			wf.connections[name] = wf.connections[t.name] || { main: [[]] };
			wf.connections[t.name] = { main: [[{ node: name, type: 'main', index: 0 }]] };
		}
	}
	return wf;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, w] of Object.entries(WORKFLOWS)) {
		if (w.vorlage && !existsSync(join(hier, w.vorlage))) { console.log('übersprungen: ' + kennung + ' – Vorlage team/n8n/' + w.vorlage + ' fehlt (Export der Live-Fassung aus n8n)'); continue; }
		const wf = pgVariante(kennung);
		writeFileSync(join(hier, 'out', w.json), JSON.stringify(wf, null, '\t') + '\n');
		console.log('geschrieben: team/n8n/out/' + w.json + ' („' + wf.name + '“, ' + wf.nodes.length + ' Knoten)' + (UNGETESTET[kennung] ? '  ⚠ VORLÄUFIG gesperrt' : ''));
	}
}

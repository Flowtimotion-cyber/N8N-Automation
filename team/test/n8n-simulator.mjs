// Kleiner Simulator für n8n-SDK-Dateien (*.workflow.gen.js) in Tests: führt einen Workflow ohne n8n aus.
//   - lädt die SDK-Datei mit nachgebauten SDK-Funktionen (workflow, node, trigger, switchCase, expr, newCredential)
//   - Code-Knoten laufen in vm (wie im n8n-Code-Knoten: $, $input; kein require, kein URL)
//   - HTTP-Knoten werden nicht ausgeführt: Methode, Adresse, Body und Prefer-Kopfzeile werden ausgewertet und mitgeschrieben,
//     die Antwort liefert der Test (antworten[Knotenname](anfrage) → Liste von json-Objekten). Bei Knoten mit voller Antwort
//     (fullResponse, wie C_DataBaseKnoten sie baut) wird daraus { statusCode, body } wie bei n8n: Hat das erste Objekt ein
//     statusCode, gilt es als Fehlerantwort; Tabellen-Abfragen (rest/v1/<tabelle>) bekommen die Liste als body, sonst das erste Objekt.
//   - Postgres-Knoten: führt SQL und Parameter mit datenbank(sql, params) aus (z. B. PGlite), mit executeOnce einmal, sonst je Item;
//     Zeilen als Items, ohne Zeilen ein leeres Item, Fehler als { error } (wie onError: continueRegularOutput)
//   - Knoten „Medienspeicher: Adresse signieren“ (CUSTOM.medienSpeicherS3): signiert mit s3.klasse.signierteAdresse und s3.zugang
//   - HTTP-Knoten ohne executeOnce laufen je Item (eine Anfrage und eine Testantwort je Item), wie in n8n; Ergebnisse mit pairedItem
//     (mehrere Objekte in der Testantwort = mehrere Seiten bzw. Items zu diesem Eingangs-Item)
//   - Switch-Knoten: Regeln „$json.aktion equals …“; Wenn-Knoten (ifElse): Bedingung „boolean true“ auf dem ersten Item
//   - Respond-to-Webhook beendet den Lauf; ohne Antwort-Knoten (z. B. zeitgesteuert, Option start) endet er am letzten Knoten
// Abgebildet ist nur, was die Team-Workflows benutzen (executeOnce, alwaysOutputData, onError continueRegularOutput).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// n8n-JSON → Struktur, die der Simulator ausführt (wie workflowLaden: knoten mit weiter/faelle)
export function simulierbar(wf) {
	const knoten = new Map();
	const wert = v => typeof v === 'string' && v.startsWith('=') ? { ausdruck: v.slice(1) } : (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wert(x)])) : v);
	for (const n of wf.nodes) {
		const { name, type, typeVersion, parameters, ...rest } = n;
		knoten.set(name, { name, type, version: typeVersion, config: { name, parameters: wert(parameters), ...rest }, weiter: [], faelle: [] });
	}
	for (const [von, c] of Object.entries(wf.connections)) {
		const n = knoten.get(von);
		const aus = (c.main || []).map(a => (a || []).map(z => knoten.get(z.node)));
		if (/\.(if|switch|splitInBatches)$/.test(n.type)) aus.forEach((a, i) => { n.faelle[i] = a[0]; });
		else n.weiter.push(...(aus[0] || []));
	}
	return { name: wf.name, knoten };
}

export function workflowLaden(datei) {
	const quelle = readFileSync(datei, 'utf8').replace(/\r\n/g, '\n')
		.replace(/^import .*from '@n8n\/workflow-sdk';$/m, '')
		.replace(/^export (const|function|class) /gm, '$1 ')
		.replace(/^export default /m, 'return ');
	const knoten = new Map();
	let kopfdaten = {};
	const kopf = x => x.kopf || x;
	const ende = x => x.ende || x;
	const kette = (k, e) => ({ kopf: k, ende: e, to(x) { ende(e).weiter.push(kopf(x)); return kette(k, ende(x)); }, add: n => kette(n, n) });
	const neu = def => {
		const n = { name: def.config.name, type: def.type, version: def.version, config: def.config, weiter: [], faelle: [] };
		n.to = x => { n.weiter.push(kopf(x)); return kette(n, ende(x)); };
		n.onCase = (i, x) => { n.faelle[i] = kopf(x); return n; };
		n.onTrue = x => { n.faelle[0] = kopf(x); return n; };
		n.onFalse = x => { n.faelle[1] = kopf(x); return n; };
		// Fehlerausgang (onError: 'continueErrorOutput'): zweiter Ausgang des Knotens
		n.onError = x => { n.fehler = kopf(x); return n; };
		// Schleife (splitInBatches v3): Ausgang 0 = fertig, Ausgang 1 = je Durchgang
		n.onEachBatch = x => { n.faelle[1] = kopf(x); return n; };
		n.onDone = x => { n.faelle[0] = kopf(x); return n; };
		// Ausgang i eines Knotens: 0 = normaler Ausgang, 1 = Fehlerausgang (onError: 'continueErrorOutput')
		n.output = i => ({ to: x => { if (i === 0) n.weiter.push(kopf(x)); else n.fehler = kopf(x); return kette(n, ende(x)); } });
		knoten.set(n.name, n);
		return n;
	};
	let notizen = 0;
	const sdk = {
		workflow: (id, name) => { kopfdaten = { id, name }; return { add: n => kette(n, n) }; },
		node: neu,
		trigger: neu,
		switchCase: def => neu({ type: 'n8n-nodes-base.switch', ...def }),
		ifElse: def => neu({ type: 'n8n-nodes-base.if', ...def }),
		splitInBatches: def => neu({ type: 'n8n-nodes-base.splitInBatches', ...def }),
		// nächster Durchgang: Verbindung zurück zum Eingang der Schleife
		nextBatch: n => n,
		// Notizzettel (nur für den Bau von Workflow-JSON; ohne Verbindungen)
		sticky: (text, _knoten, opt) => neu({ type: 'n8n-nodes-base.stickyNote', version: 1, config: { name: 'Notiz' + (++notizen > 1 ? ' ' + notizen : ''), parameters: { content: text, ...(opt && opt.color ? { color: opt.color } : {}) } } }),
		expr: s => ({ ausdruck: s }),
		newCredential: name => ({ neu: name })
	};
	new Function(...Object.keys(sdk), quelle)(...Object.values(sdk));
	return { id: kopfdaten.id, name: kopfdaten.name, knoten };
}

// Läuft den Workflow ab dem Knoten nach dem Trigger. kontext: zusätzliche Globale für vm (z. B. festes Date, Math).
// datenbank: async (sql, params) → Zeilen (für Postgres-Knoten); s3: { klasse, zugang, jetzt } (für den Signier-Knoten)
// start: Name des Triggers, an dem der Lauf beginnt (Standard: der Webhook)
// binaer: Binärdaten des Webhooks (wie n8n: { feldname: { mimeType, fileSize, fileName, data } }), z. B. für Audio-Uploads
// headers, query: weitere Felder des Webhook-Eintrags (wie n8n: json.headers, json.query)
// items: Eingang eines Start-Knotens „Execute Workflow Trigger“ (Liste von json-Objekten, wie vom aufrufenden Workflow)
export async function ausfuehren(wf, { body, antworten = {}, kontext = {}, datenbank = null, s3 = null, start = null, binaer = null, headers = undefined, query = undefined, items = null }) {
	const ausgaben = {};
	const anfragen = [];
	const trigger = start ? wf.knoten.get(start) : [...wf.knoten.values()].find(n => /webhook$/.test(n.type));
	if (!trigger) throw new Error('Trigger „' + start + '“ gibt es nicht');
	const kopfJson = Object.assign(start && body === undefined ? {} : { body }, headers ? { headers } : {}, query ? { query } : {});
	ausgaben[trigger.name] = items ? items.map(json => ({ json })) : [Object.assign({ json: kopfJson }, binaer ? { binary: binaer } : {})];
	// $('Knoten'): first, all; item = das Item mit derselben Nummer wie das gerade bearbeitete (vereinfachtes pairedItem)
	const $fuer = (i = 0) => name => {
		// Wie n8n: isExecuted ist auch für nicht gelaufene Knoten abfragbar; first/all/item brechen dann ab
		if (!ausgaben[name]) {
			const nein = () => { throw new Error('Knoten „' + name + '“ ist (noch) nicht gelaufen'); };
			return { isExecuted: false, first: nein, all: nein, get item() { return nein(); } };
		}
		return { first: () => ausgaben[name][0], all: () => ausgaben[name], isExecuted: true, get item() { return ausgaben[name][Math.min(i, ausgaben[name].length - 1)]; } };
	};
	const $ = $fuer(0);
	// Wie im n8n-Code-Knoten: kein URL (Fehler 21.11.2026), kein require; Buffer gibt es
	const globale = { encodeURIComponent, Buffer, ...kontext };
	const auswerten = (wert, eingabe, i = 0) => {
		const s = wert && wert.ausdruck !== undefined ? wert.ausdruck : wert;
		if (typeof s !== 'string' || !s.includes('{{')) return s;
		const ctx = vm.createContext({ ...globale, $: $fuer(i), $json: (eingabe[i] || { json: {} }).json });
		const teile = s.split(/\{\{([\s\S]*?)\}\}/);
		if (teile.length === 3 && teile[0] === '' && teile[2] === '') return vm.runInContext(teile[1], ctx);
		return teile.map((t, i) => i % 2 ? String(vm.runInContext(t, ctx)) : t).join('');
	};

	// Ablauf wie n8n (executionOrder v1): ein Knoten nach dem anderen, Zweige der Reihe nach (Ausgang 0 vor 1, je Ausgang in
	// der Reihenfolge der Verbindungen) und jeweils bis zum Ende. Ohne Items läuft ein Zweig nicht weiter (außer alwaysOutputData).
	// Die erste Webhook-Antwort wird gemerkt; der Lauf geht danach weiter (wie n8n), endet also erst, wenn kein Zweig mehr offen ist.
	let antwort = null, schritte = 0, letzter = null;
	const nachfolger = (n, ausgang) => ausgang === 0 ? n.weiter : (n.fehler && ausgang === 1 ? [n.fehler] : []);
	const laufen = async (n, eingabe) => {
		if (++schritte > 500) throw new Error('Simulator: zu viele Schritte');
		const p = n.config.parameters || {};
		letzter = n.name;
		// je Ausgang die Items; für if/switch steht der Index des gewählten Falls in fall
		let aus = null, fall = null, fehlerAus = null;
		if (n.config.disabled) {
			// Ausgeschalteter Knoten (disabled): reicht die Items unverändert weiter, wie n8n
			aus = eingabe;
		} else if (n.type === 'n8n-nodes-base.code') {
			const ctx = vm.createContext({ ...globale, $, $input: { first: () => eingabe[0], all: () => eingabe } });
			aus = JSON.parse(JSON.stringify(vm.runInContext('(function(){\n' + p.jsCode + '\n})()', ctx)));
		} else if (n.type === 'n8n-nodes-base.httpRequest') {
			const f = antworten[n.name];
			if (!f) throw new Error('Keine Testantwort für HTTP-Knoten „' + n.name + '“');
			const voll = !!(p.options && p.options.response && p.options.response.response && p.options.response.response.fullResponse);
			// Antwortformat Text (C_DataBaseKnoten): body als Text; sonst wie n8n bei JSON-Antworten als Objekt
			const alsText = !!(voll && p.options.response.response.responseFormat === 'text');
			const koerper = x => alsText ? JSON.stringify(x) : x;
			// executeOnce: einmal mit dem ersten Item; sonst je Item (n8n-Standard)
			const indizes = n.config.executeOnce ? [0] : eingabe.map((x, i) => i);
			aus = [];
			for (const i of indizes) {
				const anfrage = { knoten: n.name, methode: auswerten(p.method, eingabe, i), url: auswerten(p.url, eingabe, i) };
				if (p.sendBody) anfrage.body = auswerten(p.jsonBody !== undefined ? p.jsonBody : p.body, eingabe, i);	// body: Rohtext (contentType raw)
				const prefer = ((p.headerParameters && p.headerParameters.parameters) || []).find(h => h.name === 'Prefer');
				if (prefer) anfrage.prefer = auswerten(prefer.value, eingabe, i);
				// Kopfzeilen als JSON (specifyHeaders json) und Binär-Body (contentType binaryData) festhalten (Verteiler)
				if (p.sendHeaders && p.specifyHeaders === 'json') anfrage.kopf = JSON.parse(auswerten(p.jsonHeaders, eingabe, i));
				if (p.sendBody && p.contentType === 'binaryData') anfrage.binaer = ((eingabe[i] && eingabe[i].binary) || {})[p.inputDataFieldName || 'data'] || null;
				anfragen.push(anfrage);
				const liste = f(anfrage);
				// Fehlerausgang (onError: continueErrorOutput): Testantwort [{ $fehler: 'Text' }] geht an Ausgang 1
				if (n.config.onError === 'continueErrorOutput' && liste[0] && liste[0].$fehler) {
					(fehlerAus = fehlerAus || []).push({ json: { error: { message: String(liste[0].$fehler) } }, pairedItem: { item: i } });
					continue;
				}
				// onError continueRegularOutput: Testantwort [{ $fehler: 'Text' }] wird wie in n8n zu { error } am normalen Ausgang (Ziel nicht erreichbar)
				if (n.config.onError === 'continueRegularOutput' && liste[0] && liste[0].$fehler) { aus.push({ json: { error: { message: String(liste[0].$fehler) } }, pairedItem: { item: i } }); continue; }
				// Rohantwort mit Kopfzeilen: Testantwort [{ statusCode, $roh: 'Text', $kopf: { … } }] (Verteiler)
				if (voll && liste[0] && liste[0].$roh !== undefined) { aus.push({ json: { statusCode: Number(liste[0].statusCode), data: liste[0].$roh, headers: liste[0].$kopf || {} } }); continue; }
				if (voll) {
					const erstes = liste[0];
					if (erstes && erstes.statusCode !== undefined) {
						const { statusCode, ...rest } = erstes;
						aus.push({ json: { statusCode: Number(statusCode), body: Object.keys(rest).length ? koerper(rest) : '' } });
					} else {
						const tabelle = /\/rest\/v1\/(?!rpc\/)/.test(String(anfrage.url));
						aus.push({ json: { statusCode: 200, body: koerper(tabelle ? liste : (erstes === undefined ? null : erstes)) } });
					}
				} else {
					// pairedItem wie in n8n: jedes Ergebnis (auch jede Seite bei seitenweisem Abruf) zeigt auf sein Eingangs-Item
					const L = liste.map(json => ({ json, pairedItem: { item: i } }));
					aus.push(...(L.length || !n.config.alwaysOutputData ? L : [{ json: {}, pairedItem: { item: i } }]));
				}
			}
		} else if (n.type === 'n8n-nodes-base.postgres') {
			if (!datenbank) throw new Error('Postgres-Knoten „' + n.name + '“: keine Testdatenbank (Option datenbank)');
			// executeOnce: einmal mit dem ersten Item; sonst je Item (n8n-Standard), Ergebnisse mit pairedItem
			const indizes = n.config.executeOnce ? [0] : eingabe.map((x, i) => i);
			aus = [];
			for (const i of indizes) {
				const sql = auswerten(p.query, eingabe, i), params = auswerten(p.options && p.options.queryReplacement, eingabe, i) || [];
				anfragen.push({ knoten: n.name, sql, params });
				try {
					const zeilen = await datenbank(sql, params);
					aus.push(...(zeilen.length ? zeilen.map(z => ({ json: JSON.parse(JSON.stringify(z)), pairedItem: { item: i } })) : [{ json: {}, pairedItem: { item: i } }]));
				} catch (e) {
					if (n.config.onError !== 'continueRegularOutput') throw e;
					// wie n8n (Postgres-Knoten v2): Text der Datenbank in message, error.description nur „Failed query: …“
					aus.push({ json: { message: e.message, error: { description: 'Failed query: ' + sql, level: 'warning' } }, pairedItem: { item: i } });
				}
			}
		} else if (n.type === 'CUSTOM.medienSpeicherS3') {
			if (!s3) throw new Error('Signier-Knoten „' + n.name + '“: keine S3-Testzugangsdaten (Option s3)');
			const feld = p.feld || 'speicher';
			aus = eingabe.map(item => {
				const json = item.json || {};
				const auftrag = json[feld];
				if (!auftrag || typeof auftrag !== 'object' || !auftrag.signieren) return item;
				anfragen.push({ knoten: n.name, signieren: auftrag.signieren });
				try {
					const url = s3.klasse.signierteAdresse(auftrag.signieren, { ...s3.zugang, extern: p.extern }, s3.jetzt || new Date());
					return { json: { ...json, [feld]: { ...auftrag, url, antwort: { url } } } };
				} catch (e) {
					if (n.config.onError !== 'continueRegularOutput') throw e;
					return { json: { ...json, fehler: e.message } };
				}
			});
		} else if (n.type === 'n8n-nodes-base.set') {
			// Felder setzen (mode manual): je Item die Zuweisungen auswerten; includeOtherFields übernimmt die übrigen Felder
			const zuw = (p.assignments && p.assignments.assignments) || [];
			aus = eingabe.map((item, i) => ({ json: Object.assign(p.includeOtherFields ? { ...item.json } : {}, Object.fromEntries(zuw.map(z => [z.name, auswerten(z.value, eingabe, i)]))), pairedItem: { item: i } }));
		} else if (n.type === 'n8n-nodes-base.wait' || n.type === 'n8n-nodes-base.noOp') {
			// Warten (im Test ohne Pause) und „nichts tun“ geben die Items unverändert weiter
			aus = eingabe;
		} else if (n.type === 'n8n-nodes-base.dataTable') {
			// n8n-Data-Table. Zeilen lesen (row/get): Zeilen aus antworten[Name]({ tabelle }); leer mit alwaysOutputData → ein leeres Item.
			// Zeile einfügen (row/insert): je Item die Spalten auswerten und mitschreiben ({ knoten, tabelle, zeile }); Ausgabe wie n8n die
			// eingefügte Zeile (mit id), oder was antworten[Name]({ tabelle, zeile }) liefert (z. B. [{ $fehler }] → Abbruch)
			if (p.resource === 'row' && p.operation === 'insert') {
				const tabelle = p.dataTableId && p.dataTableId.value !== undefined ? p.dataTableId.value : p.dataTableId;
				const spalten = (p.columns && p.columns.value) || {};
				aus = eingabe.map((item, i) => {
					const zeile = Object.fromEntries(Object.entries(spalten).map(([k, v]) => [k, auswerten(v, eingabe, i)]));
					anfragen.push({ knoten: n.name, tabelle, zeile });
					const a = antworten[n.name] ? antworten[n.name]({ tabelle, zeile }) : null;
					if (a && a[0] && a[0].$fehler) throw new Error(String(a[0].$fehler));
					return { json: (a && a[0]) || { id: i + 1, ...zeile }, pairedItem: { item: i } };
				});
				ausgaben[n.name] = aus;
				for (const z of nachfolger(n, 0)) if (aus.length) await laufen(z, aus);
				return;
			}
			if (p.resource === 'row' && p.operation === 'upsert') {
				// Zeile einfügen oder ändern (row/upsert): je Item die Zeile (autoMapInputData: das ganze Item, sonst columns.value) und
				// die Bedingungen (filters) auswerten und mitschreiben ({ knoten, tabelle, zeile, wo }); Ausgabe wie insert
				const tabelle = p.dataTableId && p.dataTableId.value !== undefined ? p.dataTableId.value : p.dataTableId;
				const auto = p.columns && p.columns.mappingMode === 'autoMapInputData';
				const spalten = (p.columns && p.columns.value) || {};
				const bed = (p.filters && p.filters.conditions) || [];
				aus = eingabe.map((item, i) => {
					const zeile = auto ? { ...item.json } : Object.fromEntries(Object.entries(spalten).map(([k, v]) => [k, auswerten(v, eingabe, i)]));
					const wo = Object.fromEntries(bed.map(b => [b.keyName, auswerten(b.keyValue, eingabe, i)]));
					anfragen.push({ knoten: n.name, tabelle, zeile, wo });
					const a = antworten[n.name] ? antworten[n.name]({ tabelle, zeile, wo }) : null;
					if (a && a[0] && a[0].$fehler) throw new Error(String(a[0].$fehler));
					return { json: (a && a[0]) || { id: i + 1, ...zeile }, pairedItem: { item: i } };
				});
				ausgaben[n.name] = aus;
				for (const z of nachfolger(n, 0)) if (aus.length) await laufen(z, aus);
				return;
			}
			if (p.resource !== 'row' || p.operation !== 'get') throw new Error('Simulator: Data-Table-Knoten „' + n.name + '“ kann nur row/get, row/insert und row/upsert');
			const f = antworten[n.name];
			if (!f) throw new Error('Keine Testantwort für Data-Table-Knoten „' + n.name + '“');
			const tabelle = p.dataTableId && p.dataTableId.value !== undefined ? p.dataTableId.value : p.dataTableId;
			// Bedingungen (filters, nur „eq“ abgebildet) gehen als wo mit; die Testantwort liefert die passenden Zeilen
			const bed = (p.filters && p.filters.conditions) || [];
			const wo = bed.length ? Object.fromEntries(bed.map(b => [b.keyName, auswerten(b.keyValue, eingabe, 0)])) : null;
			anfragen.push(Object.assign({ knoten: n.name, tabelle }, wo ? { wo } : {}));
			const zeilen = f(Object.assign({ tabelle }, wo ? { wo } : {})) || [];
			aus = zeilen.length ? zeilen.map(json => ({ json, pairedItem: { item: 0 } })) : (n.config.alwaysOutputData ? [{ json: {}, pairedItem: { item: 0 } }] : []);
		} else if (n.type === 'n8n-nodes-base.notion') {
			// Notion, nur Seiten einer Datenbank lesen (databasePage/getAll): Seiten aus antworten[Name]({ quelle }); leer mit alwaysOutputData → ein leeres Item
			if (p.resource !== 'databasePage' || p.operation !== 'getAll') throw new Error('Simulator: Notion-Knoten „' + n.name + '“ kann nur databasePage/getAll');
			const f = antworten[n.name];
			if (!f) throw new Error('Keine Testantwort für Notion-Knoten „' + n.name + '“');
			const quelle = p.dataSourceId && p.dataSourceId.value !== undefined ? p.dataSourceId.value : p.dataSourceId;
			anfragen.push({ knoten: n.name, quelle });
			const seiten = f({ quelle }) || [];
			aus = seiten.length ? seiten.map(json => ({ json, pairedItem: { item: 0 } })) : (n.config.alwaysOutputData ? [{ json: {}, pairedItem: { item: 0 } }] : []);
		} else if (n.type === 'n8n-nodes-base.executeWorkflow') {
			// Unter-Workflow starten: wird nur mitgeschrieben (Test kann ihn mit items selbst laufen lassen); ohne Warten gehen die Items weiter
			anfragen.push({ knoten: n.name, workflowId: p.workflowId && p.workflowId.value !== undefined ? p.workflowId.value : p.workflowId, items: eingabe.map(i => i.json) });
			aus = eingabe;
		} else if (n.type === 'n8n-nodes-base.telegram') {
			// Telegram-Nachricht: wird mitgeschrieben; Antwort aus antworten[Name] oder { ok: true }
			aus = eingabe.map((item, i) => {
				const anfrage = { knoten: n.name, chatId: auswerten(p.chatId, eingabe, i), text: auswerten(p.text, eingabe, i) };
				anfragen.push(anfrage);
				return { json: (antworten[n.name] ? antworten[n.name](anfrage)[0] : null) || { ok: true }, pairedItem: { item: i } };
			});
		} else if (n.type === 'n8n-nodes-base.if') {
			// Bedingungen „boolean true“, „string equals“ und „number gt“, auf dem ersten Item
			const c = p.conditions;
			const wahr = x => {
				const op = x.operator || {};
				if (op.type === 'boolean' && op.operation === 'true') return auswerten(x.leftValue, eingabe) === true;
				if (op.type === 'string' && op.operation === 'equals') return String(auswerten(x.leftValue, eingabe)) === String(auswerten(x.rightValue, eingabe));
				if (op.type === 'number' && op.operation === 'gt') return Number(auswerten(x.leftValue, eingabe)) > Number(auswerten(x.rightValue, eingabe));
				throw new Error('Simulator: Bedingung nicht abgebildet');
			};
			const ja = c.combinator === 'or' ? c.conditions.some(wahr) : c.conditions.every(wahr);
			aus = eingabe;
			fall = ja ? 0 : 1;
		} else if (n.type === 'n8n-nodes-base.switch') {
			// Regeln vergleichen einen Ausdruck (meist $json.aktion) mit festen Werten; mehrere Bedingungen mit „or“ oder „and“ verknüpft.
			// Gilt für das erste Item; geht es um mehrere Items (z. B. Nachrichten und Status), werden sie je Item verteilt.
			const passtFuer = i => r => {
				const links = x => { const v = auswerten(x.leftValue, eingabe, i); return typeof v === 'string' && v.startsWith('=') ? v.slice(1) : v; };
				const c = r.conditions; const t = x => x.rightValue === links(x);
				return c.combinator === 'or' ? c.conditions.some(t) : c.conditions.every(t);
			};
			ausgaben[n.name] = eingabe;
			const gruppen = [];
			// Modus „expression“: der Ausdruck in output liefert die Nummer des Ausgangs
			const ausgang = i => p.mode === 'expression' ? Number(auswerten(p.output, eingabe, i)) : p.rules.values.findIndex(passtFuer(i));
			eingabe.forEach((item, i) => { const k = ausgang(i); if (k >= 0) (gruppen[k] = gruppen[k] || []).push(item); });
			for (let k = 0; k < gruppen.length; k++) if (gruppen[k] && n.faelle[k]) await laufen(n.faelle[k], gruppen[k]);
			return;
		} else if (n.type === 'n8n-nodes-base.respondToWebhook') {
			const roh = auswerten(p.responseBody, eingabe);
			const a = { code: Number(auswerten(p.options.responseCode, eingabe)), antwort: p.respondWith === 'text' ? String(roh) : JSON.parse(roh) };
			const kopf = p.options.responseHeaders && p.options.responseHeaders.entries;
			if (kopf) a.kopf = Object.fromEntries(kopf.map(k => [k.name, auswerten(k.value, eingabe)]));
			if (!antwort) antwort = a;
			aus = eingabe;
		} else if (n.type === 'n8n-nodes-base.stopAndError') {
			// wie n8n: Lauf bricht mit der Meldung ab; eine schon gesendete Antwort hängt am Fehler (code, antwort)
			const e = new Error(String(auswerten(p.errorMessage, eingabe)));
			if (antwort) Object.assign(e, antwort);
			throw e;
		} else {
			throw new Error('Simulator kennt Knotentyp ' + n.type + ' nicht');
		}
		ausgaben[n.name] = aus;
		if (fall !== null) {
			const z = n.faelle[fall];
			if (z && aus.length) await laufen(z, aus);
			return;
		}
		if (aus.length || n.config.alwaysOutputData) for (const z of nachfolger(n, 0)) await laufen(z, aus.length ? aus : [{ json: {} }]);
		if (fehlerAus) for (const z of nachfolger(n, 1)) await laufen(z, fehlerAus);
	};
	for (const z of trigger.weiter) await laufen(z, ausgaben[trigger.name]);
	if (!antwort && !start) throw new Error('Workflow endet ohne Antwort');
	return { anfragen, code: antwort ? antwort.code : null, antwort: antwort ? antwort.antwort : null, kopf: antwort ? antwort.kopf : undefined, ausgaben, ende: letzter };
}

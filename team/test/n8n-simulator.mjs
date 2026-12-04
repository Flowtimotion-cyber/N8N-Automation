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
export async function ausfuehren(wf, { body, antworten = {}, kontext = {}, datenbank = null, s3 = null, start = null, binaer = null }) {
	const ausgaben = {};
	const anfragen = [];
	const trigger = start ? wf.knoten.get(start) : [...wf.knoten.values()].find(n => /webhook$/.test(n.type));
	if (!trigger) throw new Error('Trigger „' + start + '“ gibt es nicht');
	ausgaben[trigger.name] = [Object.assign({ json: start && body === undefined ? {} : { body } }, binaer ? { binary: binaer } : {})];
	const $ = name => {
		if (!ausgaben[name]) throw new Error('Knoten „' + name + '“ ist (noch) nicht gelaufen');
		return { first: () => ausgaben[name][0], all: () => ausgaben[name], isExecuted: true };
	};
	// Wie im n8n-Code-Knoten: kein URL (Fehler 21.11.2026), kein require
	const globale = { encodeURIComponent, ...kontext };
	const auswerten = (wert, eingabe, i = 0) => {
		const s = wert && wert.ausdruck !== undefined ? wert.ausdruck : wert;
		if (typeof s !== 'string' || !s.includes('{{')) return s;
		const ctx = vm.createContext({ ...globale, $, $json: (eingabe[i] || { json: {} }).json });
		const teile = s.split(/\{\{([\s\S]*?)\}\}/);
		if (teile.length === 3 && teile[0] === '' && teile[2] === '') return vm.runInContext(teile[1], ctx);
		return teile.map((t, i) => i % 2 ? String(vm.runInContext(t, ctx)) : t).join('');
	};

	let n = trigger.weiter[0], eingabe = ausgaben[trigger.name];
	for (let schritte = 0; n && schritte < 100; schritte++) {
		const p = n.config.parameters || {};
		let aus;
		if (n.type === 'n8n-nodes-base.code') {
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
				if (p.sendBody) anfrage.body = auswerten(p.jsonBody, eingabe, i);
				const prefer = ((p.headerParameters && p.headerParameters.parameters) || []).find(h => h.name === 'Prefer');
				if (prefer) anfrage.prefer = auswerten(prefer.value, eingabe, i);
				anfragen.push(anfrage);
				const liste = f(anfrage);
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
		} else if (n.type === 'n8n-nodes-base.if') {
			// Bedingungen „boolean true“ (wie im Aufräumlauf der Anhänge), auf dem ersten Item
			const c = p.conditions;
			const wahr = x => x.operator && x.operator.type === 'boolean' && x.operator.operation === 'true' ? auswerten(x.leftValue, eingabe) === true : (() => { throw new Error('Simulator: Bedingung nicht abgebildet'); })();
			const ja = c.combinator === 'or' ? c.conditions.some(wahr) : c.conditions.every(wahr);
			ausgaben[n.name] = eingabe;
			n = n.faelle[ja ? 0 : 1] || null;
			if (!n) return { anfragen, code: null, antwort: null, ausgaben };
			continue;
		} else if (n.type === 'n8n-nodes-base.switch') {
			// Regeln vergleichen einen Ausdruck (meist $json.aktion) mit festen Werten; mehrere Bedingungen mit „or“ oder „and“ verknüpft
			const links = x => { const v = auswerten(x.leftValue, eingabe); return typeof v === 'string' && v.startsWith('=') ? v.slice(1) : v; };
			const passt = r => { const c = r.conditions; const t = x => x.rightValue === links(x); return c.combinator === 'or' ? c.conditions.some(t) : c.conditions.every(t); };
			const i = p.rules.values.findIndex(passt);
			ausgaben[n.name] = eingabe;
			n = i >= 0 ? n.faelle[i] : null;
			continue;
		} else if (n.type === 'n8n-nodes-base.respondToWebhook') {
			return { anfragen, code: auswerten(p.options.responseCode, eingabe), antwort: JSON.parse(auswerten(p.responseBody, eingabe)), ausgaben };
		} else {
			throw new Error('Simulator kennt Knotentyp ' + n.type + ' nicht');
		}
		ausgaben[n.name] = aus;
		eingabe = aus;
		const naechster = n.weiter[0];
		if (!naechster && start) return { anfragen, code: null, antwort: null, ausgaben, ende: n.name };
		n = naechster;
	}
	throw new Error('Workflow endet ohne Antwort');
}

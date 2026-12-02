// Kleiner Simulator für n8n-SDK-Dateien (*.workflow.gen.js) in Tests: führt einen Workflow ohne n8n aus.
//   - lädt die SDK-Datei mit nachgebauten SDK-Funktionen (workflow, node, trigger, switchCase, expr, newCredential)
//   - Code-Knoten laufen in vm (wie im n8n-Code-Knoten: $, $input; kein require, kein URL)
//   - HTTP-Knoten werden nicht ausgeführt: Methode, Adresse, Body und Prefer-Kopfzeile werden ausgewertet und mitgeschrieben,
//     die Antwort liefert der Test (antworten[Knotenname](anfrage) → Liste von json-Objekten). Bei Knoten mit voller Antwort
//     (fullResponse, wie C_DataBaseKnoten sie baut) wird daraus { statusCode, body } wie bei n8n: Hat das erste Objekt ein
//     statusCode, gilt es als Fehlerantwort; Tabellen-Abfragen (rest/v1/<tabelle>) bekommen die Liste als body, sonst das erste Objekt.
//   - Postgres-Knoten: führt SQL und Parameter mit datenbank(sql, params) aus (z. B. PGlite); Zeilen als Items, ohne Zeilen ein
//     leeres Item, Fehler als { error } (wie onError: continueRegularOutput)
//   - Knoten „Medienspeicher: Adresse signieren“ (CUSTOM.medienSpeicherS3): signiert mit s3.klasse.signierteAdresse und s3.zugang
//   - Switch-Knoten: Regeln „$json.aktion equals …“; Respond-to-Webhook beendet den Lauf
// Abgebildet ist nur, was die Team-Workflows benutzen (executeOnce, alwaysOutputData, onError continueRegularOutput).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

export function workflowLaden(datei) {
	const quelle = readFileSync(datei, 'utf8').replace(/\r\n/g, '\n')
		.replace(/^import .*from '@n8n\/workflow-sdk';$/m, '')
		.replace(/^export default /m, 'return ');
	const knoten = new Map();
	let kopfdaten = {};
	const kopf = x => x.kopf || x;
	const ende = x => x.ende || x;
	const kette = (k, e) => ({ kopf: k, ende: e, to(x) { ende(e).weiter.push(kopf(x)); return kette(k, ende(x)); } });
	const neu = def => {
		const n = { name: def.config.name, type: def.type, version: def.version, config: def.config, weiter: [], faelle: [] };
		n.to = x => { n.weiter.push(kopf(x)); return kette(n, ende(x)); };
		n.onCase = (i, x) => { n.faelle[i] = kopf(x); return n; };
		knoten.set(n.name, n);
		return n;
	};
	const sdk = {
		workflow: (id, name) => { kopfdaten = { id, name }; return { add: n => kette(n, n) }; },
		node: neu,
		trigger: neu,
		switchCase: def => neu({ type: 'n8n-nodes-base.switch', ...def }),
		expr: s => ({ ausdruck: s }),
		newCredential: name => ({ neu: name })
	};
	new Function(...Object.keys(sdk), quelle)(...Object.values(sdk));
	return { id: kopfdaten.id, name: kopfdaten.name, knoten };
}

// Läuft den Workflow ab dem Knoten nach dem Trigger. kontext: zusätzliche Globale für vm (z. B. festes Date, Math).
// datenbank: async (sql, params) → Zeilen (für Postgres-Knoten); s3: { klasse, zugang, jetzt } (für den Signier-Knoten)
export async function ausfuehren(wf, { body, antworten = {}, kontext = {}, datenbank = null, s3 = null }) {
	const ausgaben = {};
	const anfragen = [];
	const trigger = [...wf.knoten.values()].find(n => /webhook$/.test(n.type));
	ausgaben[trigger.name] = [{ json: { body } }];
	const $ = name => {
		if (!ausgaben[name]) throw new Error('Knoten „' + name + '“ ist (noch) nicht gelaufen');
		return { first: () => ausgaben[name][0], all: () => ausgaben[name] };
	};
	// Wie im n8n-Code-Knoten: kein URL (Fehler 21.11.2026), kein require
	const globale = { encodeURIComponent, ...kontext };
	const auswerten = (wert, eingabe) => {
		const s = wert && wert.ausdruck !== undefined ? wert.ausdruck : wert;
		if (typeof s !== 'string' || !s.includes('{{')) return s;
		const ctx = vm.createContext({ ...globale, $, $json: (eingabe[0] || { json: {} }).json });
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
			const anfrage = { knoten: n.name, methode: auswerten(p.method, eingabe), url: auswerten(p.url, eingabe) };
			if (p.sendBody) anfrage.body = auswerten(p.jsonBody, eingabe);
			const prefer = ((p.headerParameters && p.headerParameters.parameters) || []).find(h => h.name === 'Prefer');
			if (prefer) anfrage.prefer = auswerten(prefer.value, eingabe);
			anfragen.push(anfrage);
			const f = antworten[n.name];
			if (!f) throw new Error('Keine Testantwort für HTTP-Knoten „' + n.name + '“');
			const liste = f(anfrage);
			const voll = !!(p.options && p.options.response && p.options.response.response && p.options.response.response.fullResponse);
			if (voll) {
				const erstes = liste[0];
				if (erstes && erstes.statusCode !== undefined) {
					const { statusCode, ...rest } = erstes;
					aus = [{ json: { statusCode: Number(statusCode), body: Object.keys(rest).length ? JSON.stringify(rest) : '' } }];
				} else {
					const tabelle = /\/rest\/v1\/(?!rpc\/)/.test(String(anfrage.url));
					aus = [{ json: { statusCode: 200, body: JSON.stringify(tabelle ? liste : (erstes === undefined ? null : erstes)) } }];
				}
			} else {
				aus = liste.map(json => ({ json }));
				if (!aus.length && n.config.alwaysOutputData) aus = [{ json: {} }];
			}
		} else if (n.type === 'n8n-nodes-base.postgres') {
			if (!datenbank) throw new Error('Postgres-Knoten „' + n.name + '“: keine Testdatenbank (Option datenbank)');
			const sql = auswerten(p.query, eingabe), params = auswerten(p.options && p.options.queryReplacement, eingabe) || [];
			anfragen.push({ knoten: n.name, sql, params });
			try {
				const zeilen = await datenbank(sql, params);
				aus = zeilen.length ? zeilen.map(z => ({ json: JSON.parse(JSON.stringify(z)) })) : [{ json: {} }];
			} catch (e) {
				if (n.config.onError !== 'continueRegularOutput') throw e;
				aus = [{ json: { error: e.message } }];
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
		} else if (n.type === 'n8n-nodes-base.switch') {
			const wert = eingabe[0].json.aktion;
			// Regeln vergleichen $json.aktion mit festen Werten; mehrere Bedingungen mit „or“ oder „and“ verknüpft
			const passt = r => { const c = r.conditions; const t = x => x.rightValue === wert; return c.combinator === 'or' ? c.conditions.some(t) : c.conditions.every(t); };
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
		n = n.weiter[0];
	}
	throw new Error('Workflow endet ohne Antwort');
}

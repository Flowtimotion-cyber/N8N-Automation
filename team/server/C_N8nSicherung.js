// Sicherung der n8n-Workflows (team/server/n8n-sichern.mjs): Einordnung und Schwärzen, ohne Dateien und Netz (testbar).
//
// Einordnung: Workflows des Team-Portals, der Kurse und von Momentum gehen ins (öffentliche) Repo, geschwärzt; alles andere
// (Kunden, Privates, Versuche) nur in die vollständige Sicherung außerhalb des Repos. Maßgeblich ist der Name (REPO_NAMEN).
//
// Schwärzen: Geheimnisse, die direkt in Knoten stehen (nicht in n8n-Credentials, die ein Workflow ohnehin nur als Verweis enthält),
// werden durch PLATZHALTER ersetzt. Gefunden werden sie
//   - an Feldnamen (GEHEIME_FELDER), auch in Name/Wert-Paaren wie Header-Parametern,
//   - an Mustern (MUSTER: Bearer-Token, OpenAI-, Telegram-, Meta-, GitHub-, AWS-Schlüssel, JWT, lange Hex-Werte),
//   - an Konstanten und Eigenschaften im Code mit sprechendem Namen (CODE_GEHEIM: const APP_SECRET = '…', verifyToken: '…'),
//   - an bekannten Werten (z. B. aus den lokalen *.hide.*-Dateien).
// E-Mail-Adressen werden zu EMAIL_PLATZHALTER, außer denen, die ohnehin öffentlich sind (Liste beim Aufruf).
// Angeheftete Testdaten (pinData) und gespeicherter Zustand (staticData) fallen weg, weil sie echte Daten enthalten können.
// Das ist eine Mustersuche, keine Garantie: Die Fundstellen kommen in einen Bericht (ohne Werte) zum Prüfen vor dem Commit.

export class C_N8nSicherung {
	static PLATZHALTER = '«GESCHWÄRZT»';

	// Namen, die ins Repo gehören (Anfang des Workflow-Namens)
	static REPO_NAMEN = /^(?:KURS|SOCIAL|TEAM|KOM|PORTAL|KLASSENBUCH|Klassenbuch|LEADMAGNET|WEB|VERTRIEB|SEO|WÄCHTER|WA PRÜFUNG|TEST|PILOT|ChatGPT Ads)(?=[\s:–(-])|^(?:⚠️ Überwacher|🛑 Schutzschalter|🩺 Wächter)/u;

	// Feldnamen, deren Wert ein Geheimnis sein kann
	static GEHEIME_FELDER = /^(?:authorization|proxy-authorization|x-api-key|api[-_ ]?key|apikey|access[-_]?token|refresh[-_]?token|token|secret|client[-_]?secret|password|passwort|passwd|geheim\w*|.*[-_](?:key|token|secret|geheim))$/i;

	// Muster für Geheimnisse in beliebigem Text (auch in Code)
	static MUSTER = [
		['Bearer-Token', /Bearer\s+[A-Za-z0-9._~+/=-]{16,}/g],
		['OpenAI-Schlüssel', /\bsk-[A-Za-z0-9_-]{16,}/g],
		['Telegram-Token', /(?<![0-9])\d{8,10}:[A-Za-z0-9_-]{30,}/g],
		['Meta-Token', /\bEAA[A-Za-z0-9]{40,}/g],
		['GitHub-Token', /\bgh[pousr]_[A-Za-z0-9]{30,}/g],
		['Slack-Token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
		['AWS-Schlüssel', /\bAKIA[0-9A-Z]{16}\b/g],
		['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
		['langer Hex-Wert', /\b[0-9a-f]{32,}\b/gi]
	];

	// Geheime Konstanten und Eigenschaften im Code: const APP_SECRET = '…', verifyToken: "…" (Wert ohne Leerzeichen, mindestens 6 Zeichen)
	static CODE_GEHEIM = [
		/((?:const|let|var)\s+\w*(?:KEY|SECRET|TOKEN|GEHEIM|PASS|PASSWORT|SCHLUESSEL)\w*\s*=\s*)(["'`])([^"'`\s]{6,})\2/gi,
		// nur Eigenschaften in Objekt-Literalen (nach „{“ oder „,“), nicht „? token : '…'“
		/((?<=[{,]\s*)["']?\w*(?:secret|token|api_?key|passw\w*|geheim)\w*["']?\s*:\s*)(["'`])([^"'`\s]{8,})\2/gi
	];

	static EMAIL_PLATZHALTER = '«E-MAIL»';
	static EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}/gi;

	/** Gehört der Workflow ins Repo? */
	static insRepo(name) {
		return C_N8nSicherung.REPO_NAMEN.test(String(name || ''));
	}

	/** Teile eines Werts außerhalb von n8n-Ausdrücken {{ … }} (dort stehen Verweise, keine Geheimnisse) */
	static ausserhalbAusdruck(s) {
		return String(s).replace(/\{\{[\s\S]*?\}\}/g, ' ');
	}

	/** Sieht der Wert eines geheimen Felds nach einem echten Geheimnis aus (nicht leer, kein reiner Ausdruck, kein Platzhalter)? */
	static feldwertGeheim(wert) {
		if (typeof wert !== 'string') return false;
		const rest = C_N8nSicherung.ausserhalbAusdruck(wert.startsWith('=') ? wert.slice(1) : wert).trim();
		if (!rest || rest === C_N8nSicherung.PLATZHALTER || /^__[A-Z0-9_]+__$/.test(rest)) return false;
		return /[A-Za-z0-9_\-+/=.:]{8,}/.test(rest.replace(/^Bearer\s+/i, ''));
	}

	/**
	 * Schwärzt einen Workflow (Kopie). bekannte: Liste bekannter geheimer Werte (mindestens 8 Zeichen).
	 * oeffentlich: E-Mail-Adressen, die bleiben dürfen (stehen schon öffentlich); alle anderen werden zu EMAIL_PLATZHALTER.
	 * Ergebnis: { workflow, funde: [{ knoten, pfad, regel }] } – funde ohne Werte.
	 */
	static schwaerzen(wf, bekannte = [], { oeffentlich = [] } = {}) {
		const P = C_N8nSicherung.PLATZHALTER;
		const erlaubt = new Set(oeffentlich.map(a => a.toLowerCase()));
		const werte = [...new Set(bekannte.filter(b => typeof b === 'string' && b.length >= 8))].sort((a, b) => b.length - a.length);
		const funde = [];
		const kopie = JSON.parse(JSON.stringify(wf));
		delete kopie.pinData;
		delete kopie.staticData;

		const text = (s, ort) => {
			let t = s;
			for (const w of werte) if (t.includes(w)) { t = t.split(w).join(P); funde.push({ ...ort, regel: 'bekannter Wert' }); }
			for (const [regel, re] of C_N8nSicherung.MUSTER) {
				const neu = t.replace(re, m => m === P ? m : P);
				if (neu !== t) { funde.push({ ...ort, regel }); t = neu; }
			}
			for (const re of C_N8nSicherung.CODE_GEHEIM) {
				const neu = t.replace(re, (m, vor, q, wert) => wert === P || /^__[A-Z0-9_]+__$/.test(wert) ? m : vor + q + P + q);
				if (neu !== t) { funde.push({ ...ort, regel: 'geheime Konstante im Code' }); t = neu; }
			}
			const neu = t.replace(C_N8nSicherung.EMAIL, m => erlaubt.has(m.toLowerCase()) || /\.invalid$/i.test(m) ? m : C_N8nSicherung.EMAIL_PLATZHALTER);
			if (neu !== t) { funde.push({ ...ort, regel: 'E-Mail-Adresse' }); t = neu; }
			return t;
		};
		const geheimFeld = name => C_N8nSicherung.GEHEIME_FELDER.test(String(name));
		const gehen = (x, ort, pfad) => {
			if (typeof x === 'string') return text(x, { ...ort, pfad });
			if (Array.isArray(x)) return x.map((v, i) => gehen(v, ort, pfad + '[' + i + ']'));
			if (!x || typeof x !== 'object') return x;
			// Name/Wert-Paar (z. B. Header-Parameter { name: 'Authorization', value: 'Bearer …' })
			const paarName = typeof x.name === 'string' ? x.name : typeof x.key === 'string' ? x.key : null;
			const out = {};
			for (const [k, v] of Object.entries(x)) {
				const p = pfad ? pfad + '.' + k : k;
				const wertFeld = (k === 'value' || k === 'wert') && paarName !== null && geheimFeld(paarName);
				if ((geheimFeld(k) || wertFeld) && C_N8nSicherung.feldwertGeheim(v)) {
					out[k] = P;
					funde.push({ ...ort, pfad: p, regel: 'Feld ' + (wertFeld ? paarName : k) });
				} else out[k] = gehen(v, ort, p);
			}
			return out;
		};
		kopie.nodes = (kopie.nodes || []).map(n => gehen(n, { knoten: n.name }, ''));
		for (const k of Object.keys(kopie)) if (k !== 'nodes' && k !== 'name' && k !== 'id') kopie[k] = gehen(kopie[k], { knoten: '(Workflow)' }, k);
		return { workflow: kopie, funde };
	}

	/** Bekannte Geheimnisse aus Dateitexten (*.hide.*): alle JSON-Textwerte bzw. Wörter ohne Leerraum, mindestens 12 Zeichen */
	static bekannteAus(texte) {
		const aus = new Set();
		const json = x => {
			if (typeof x === 'string') { if (x.length >= 12 && !/\s/.test(x) && !/^https?:\/\//.test(x)) aus.add(x); }
			else if (x && typeof x === 'object') for (const v of Object.values(x)) json(v);
		};
		for (const t of texte) {
			let j;
			try { j = JSON.parse(t); } catch { j = undefined; }
			if (j !== undefined) { json(j); continue; }
			// Wörter mit Ziffern und Buchstaben, aber keine Adressen, Pfade und Dateinamen (z. B. C_MedienSpeicher_S3.js)
			for (const w of String(t).split(/[\s"'=,;]+/)) if (w.length >= 12 && /[0-9]/.test(w) && /[A-Za-z]/.test(w) && !/^https?:\/\//.test(w) && !w.includes('/') &&
				!/\.(?:m?js|json|sql|md|sh|txt|conf|ya?ml|html?|css|png|jpe?g|pdf)$/i.test(w)) aus.add(w);
		}
		return [...aus];
	}

	/** Gespeicherte Form eines Workflows (sortierte, stabile Felder) */
	static form(wf) {
		const f = { id: wf.id, name: wf.name, active: !!wf.active, isArchived: !!wf.isArchived, versionId: wf.versionId, updatedAt: wf.updatedAt,
			tags: (wf.tags || []).map(t => t.name || t).sort(), settings: wf.settings || {}, nodes: wf.nodes || [], connections: wf.connections || {} };
		if (wf.pinData && Object.keys(wf.pinData).length) f.pinData = wf.pinData;
		if (wf.staticData) f.staticData = wf.staticData;
		return f;
	}
}

// Schnittstelle zwischen der Geschäftslogik (Portal-API, Social, Chat, …) und der Datenbank.
// Die Logik beschreibt nur, WAS gelesen oder geschrieben werden soll; die abgeleitete Klasse (C_DataBase_Supabase, C_DataBase_Postgre)
// macht daraus Aufträge in der Form, die die Ausführungsknoten ihres Workflows verstehen, und liest deren Antwort wieder
// in eine gemeinsame Form zurück (ergebnis). Ob Supabase oder PostgreSQL dahintersteht, sieht die Logik nicht.
// Im Betrieb gibt es genau ein Objekt „dataBase“; die Generatoren (team/n8n/bauen*.mjs) setzen die passende Klasse in die Code-Knoten ein.
// Die Ausführungsknoten selbst baut C_DataBaseKnoten (team/n8n/C_DataBaseKnoten.mjs) je Variante.
//
// Ablauf im Workflow:  Code-Knoten  auftrag = dataBase.lesen(…)   →   Ausführungsknoten   →   Code-Knoten  dataBase.ergebnis(items)
class C_DataBase {
	constructor(kennung) {
		if (new.target === C_DataBase) throw new Error('C_DataBase ist nur die Schnittstelle. Bitte C_DataBase_Supabase oder C_DataBase_Postgre verwenden.');
		this.kennung = kennung;
	}

	// Neue Zeile in Tabelle „tab“ anlegen. row: ein Objekt oder eine Liste von Objekten (mehrere Zeilen auf einmal).
	// optionen.zurueck: true → das Ergebnis enthält die angelegten Zeilen (mit Defaults, z. B. erzeugten IDs)
	neu(tab, row, optionen) { this.fehlt('neu'); }

	// Eine Zeile ändern, gefunden über Primärschlüssel „pk“ = id
	aendern(tab, pk, id, row) { this.fehlt('aendern'); }

	// Mehrere Zeilen gleich ändern, gefunden über „pk“ in ids
	aendernViele(tab, pk, ids, row) { this.fehlt('aendernViele'); }

	// Alle Zeilen ändern, für die alle Bedingungen „wo“ gelten (Schreibweise wie bei lesen(), z. B. [['diktat_id', '=', id], ['geloescht_am', 'leer']]).
	// Ohne Bedingung geht es nicht (Schutz vor „alles ändern“). optionen.zurueck: true → das Ergebnis enthält die geänderten Zeilen
	// (keine Zeile geändert: zeilen = [])
	aendernWo(tab, wo, row, optionen) { this.fehlt('aendernWo'); }

	// Eine Zeile löschen, gefunden über „pk“ = id
	loeschen(tab, pk, id) { this.fehlt('loeschen'); }

	// Zeilen anlegen oder, wenn es sie schon gibt (gleicher Wert in den Spalten „konflikt“), ändern („Upsert“).
	// row: Objekt oder Liste; konflikt: Spaltenname oder Liste von Spaltennamen (eindeutiger Schlüssel)
	ersetzen(tab, row, konflikt) { this.fehlt('ersetzen'); }

	// SQL-Funktion in der Datenbank aufrufen, params = { p_name: wert, … }.
	// Werte: Text, Zahl, true/false, null, Objekt (→ json/jsonb). Für Parameter vom Typ text[], int[] … die Liste mit
	// C_DataBase.liste([…]) einpacken; eine einfache Liste geht als JSON (für jsonb-Parameter).
	// optionen.zeilen: true, wenn die Funktion Zeilen liefert (RETURNS SETOF / TABLE) → ergebnis().zeilen, sonst ergebnis().wert
	funktion(name, params, optionen) { this.fehlt('funktion'); }

	// Zeilen aus Tabelle „tab“ lesen. Alle Angaben in „abfrage“ sind freiwillig:
	//   spalten:    ['a', 'b']                      (fehlt: alle Spalten)
	//   wo:         [['status', '<>', 'geloescht'], ['id', 'in', ['a', 'b']], ['permalink', 'nicht leer']]
	//               (alle Bedingungen müssen gelten). Vergleiche: = <> < <= > >= in, ohne Wert: leer, nicht leer (IS NULL / IS NOT NULL)
	//   sortierung: ['erstellt desc', 'name']       (asc, wenn nichts angegeben)
	//   limit:      50
	// Ergebnis ist ein Leseauftrag; ausgeführt liefert ergebnis().zeilen die Zeilen.
	lesen(tab, abfrage) { this.fehlt('lesen'); }

	// Antwort des Ausführungsknotens (alle Items als json, also $('Knoten').all().map(i => i.json)) in die gemeinsame Form:
	//   { ok: true,  zeilen: [ … ], wert }      zeilen: gelesene bzw. zurückgegebene Zeilen; wert: Rückgabe einer Funktion (sonst null)
	//   { ok: false, zeilen: [], wert: null, fehler: 'Text', status, code }   bei einem Fehler der Datenbank (code: Fehlercode der Datenbank, z. B.
	//                                                                         P0001 = raise exception, 42883 = Funktion fehlt; null, wenn unbekannt)
	ergebnis(items, auftrag) { this.fehlt('ergebnis'); }

	// Liste für einen Array-Parameter einer SQL-Funktion (text[], int[] …), siehe funktion()
	static liste(werte) {
		if (!Array.isArray(werte)) throw new Error('C_DataBase.liste: Liste erwartet');
		return { __liste: werte.map(w => w === null || w === undefined ? null : String(w)) };
	}
	static istListe(v) {
		return !!(v && typeof v === 'object' && Array.isArray(v.__liste));
	}

	// Prüft eine Abfrage für lesen() und bringt sie in eine feste Form. Wirft bei allem, was nicht passt.
	// Namen von Tabellen und Spalten kommen aus dem Code, nie aus dem Browser; geprüft wird trotzdem.
	static abfrage(tab, abfrage) {
		const a = abfrage || {};
		const name = n => {
			if (!/^[a-z_][a-z0-9_]*$/.test(String(n))) throw new Error('C_DataBase.lesen: ungültiger Name „' + n + '“');
			return String(n);
		};
		const wo = (a.wo || []).map(([spalte, vergleich, wert]) => {
			if (!C_DataBase.VERGLEICHE.includes(vergleich)) throw new Error('C_DataBase.lesen: unbekannter Vergleich „' + vergleich + '“');
			if (C_DataBase.OHNE_WERT.includes(vergleich)) {
				if (wert !== undefined) throw new Error('C_DataBase.lesen: „' + vergleich + '“ hat keinen Wert (' + spalte + ')');
				return [name(spalte), vergleich];
			}
			if (vergleich === 'in' ? !Array.isArray(wert) : (wert === null || wert === undefined || typeof wert === 'object')) {
				throw new Error('C_DataBase.lesen: ungültiger Wert für ' + spalte + ' ' + vergleich);
			}
			return [name(spalte), vergleich, vergleich === 'in' ? wert.map(String) : String(wert)];
		});
		const sortierung = (a.sortierung || []).map(s => {
			const [spalte, richtung = 'asc', rest] = String(s).trim().split(/\s+/);
			if (rest !== undefined || !['asc', 'desc'].includes(richtung)) throw new Error('C_DataBase.lesen: ungültige Sortierung „' + s + '“');
			return [name(spalte), richtung];
		});
		if (a.limit !== undefined && a.limit !== null && !(Number.isInteger(a.limit) && a.limit > 0)) throw new Error('C_DataBase.lesen: ungültiges Limit „' + a.limit + '“');
		return { tab: name(tab), spalten: (a.spalten || []).map(name), wo, sortierung, limit: a.limit || null };
	}

	static VERGLEICHE = ['=', '<>', '<', '<=', '>', '>=', 'in', 'leer', 'nicht leer'];
	static OHNE_WERT = ['leer', 'nicht leer'];

	// Name einer Tabelle, Spalte oder Funktion: nur einfache Bezeichner (Kleinbuchstaben, Ziffern, _)
	static name(n) {
		if (!/^[a-z_][a-z0-9_]*$/.test(String(n))) throw new Error('C_DataBase: ungültiger Name „' + n + '“');
		return String(n);
	}

	// Zeilen für neu/ersetzen: ein Objekt oder eine nicht leere Liste von Objekten → Liste
	static zeilen(tab, row) {
		const L = Array.isArray(row) ? row : [row];
		if (!L.length || L.some(z => !z || typeof z !== 'object' || Array.isArray(z) || !Object.keys(z).length)) {
			throw new Error('C_DataBase: Zeilen für ' + tab + ' fehlen oder sind leer');
		}
		return L;
	}

	// Konflikt-Spalten für ersetzen(): Name oder Liste → Liste
	static konflikt(konflikt) {
		const L = (Array.isArray(konflikt) ? konflikt : [konflikt]).map(C_DataBase.name);
		if (!L.length) throw new Error('C_DataBase.ersetzen: Konflikt-Spalte fehlt');
		return L;
	}

	// Antwort an das Portal, wenn die Datenbank selbst nicht antwortet (Fehlerausgang des Lese-Knotens, siehe team/n8n/bauen.mjs).
	// Ohne sie meldet n8n dem Browser nur „Error in workflow“ (HTTP 500), und das Portal zeigt „Keine Verbindung“.
	// fehler: was n8n am Fehlerausgang liefert (Form je nach Knoten verschieden, darum wird nur nach Merkmalen gesucht).
	// anbieter: Name für die Meldung, z. B. 'Supabase' oder 'PostgreSQL'.
	// Ergebnis: { code: 503, antwort: { ok: false, grund, fehler } } mit grund
	//   datenbank_gesperrt          Anbieter hat den Zugang gesperrt (Supabase: HTTP 402, z. B. Kontingent überschritten, 01.12.2026)
	//   datenbank_nicht_erreichbar  keine Verbindung, Zeitüberschreitung, Server-Fehler des Anbieters
	//   datenbank_fehler            alles andere
	static fehlerAntwort(fehler, anbieter) {
		let t = '';
		try { t = typeof fehler === 'string' ? fehler : JSON.stringify(fehler); } catch (e) { t = String(fehler); }
		t = String(t || '');
		const wer = anbieter || 'Datenbank';
		const antwort = (grund, text) => ({ code: 503, antwort: { ok: false, grund, fehler: 'Datenbank: ' + text } });
		if (/exceed_\w*quota|restricted due to|payment required|(status code|httpCode\W{0,4})\s*402\b|"402\b|"statusCode"\s*:\s*402\b/i.test(t)) {
			const quota = /exceed_\w*quota/i.exec(t);
			return antwort('datenbank_gesperrt', 'Der Anbieter (' + wer + ') hat den Zugang zur Datenbank gesperrt' + (quota ? ' (' + quota[0] + ')' : '') +
				'. Das Portal kann gerade nichts laden oder speichern. Bitte Timo Bescheid geben.');
		}
		if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|socket hang up|timeout|timed out|connection terminated|(status code|httpCode\W{0,4})\s*5\d\d\b|"5\d\d"|"statusCode"\s*:\s*5\d\d\b/i.test(t)) {
			return antwort('datenbank_nicht_erreichbar', 'Die Datenbank (' + wer + ') ist gerade nicht erreichbar. Bitte versuch es in ein paar Minuten noch einmal.');
		}
		// Text des Fehlers: aus dataBase.ergebnis (fehler) oder aus der Antwort der Datenbank (message)
		const m = /"(?:fehler|message)"\s*:\s*"([^"]{1,200})/.exec(t);
		return antwort('datenbank_fehler', 'Die Datenbank (' + wer + ') hat mit einem Fehler geantwortet' + (m ? ': ' + m[1] : '.'));
	}

	// Aus einem fehlgeschlagenen ergebnis() die Antwort an das Portal machen (wie fehlerAntwort, mit dem Namen der Variante)
	fehlerAntwortVon(e) {
		return C_DataBase.fehlerAntwort(e, this.constructor.ANBIETER || this.kennung);
	}

	fehlt(methode) {
		throw new Error(this.constructor.name + ' implementiert ' + methode + '() nicht.');
	}

	// Sperre für Funktionen einer Variante, die noch nicht gegen die echte Datenbank getestet sind (Liste UNGETESTET der Variante).
	// Absichtlich ein Fehler statt eines stillen Versuchs: So fällt sofort auf, was noch nachzutesten ist.
	vorlaeufig(methode) {
		const liste = this.constructor.UNGETESTET || {};
		if (!Object.prototype.hasOwnProperty.call(liste, methode)) return;
		throw new Error('VORLÄUFIG gesperrt: ' + this.constructor.name + '.' + methode + ' ist noch nicht gegen ' + (this.constructor.ANBIETER || this.kennung) +
			' getestet (' + liste[methode] + '). Nach dem Test aus ' + this.constructor.name + '.UNGETESTET entfernen.');
	}
}

// PostgreSQL-Variante von C_DataBase: Schreibaufträge für den Postgres-Knoten von n8n („Execute Query“).
//
// Jeder Auftrag enthält die Beschreibung  { art, tab, pk, id | ids, body, … }  und schon fertig  { sql, params }  für den
// Ausführungsknoten (C_DataBaseKnoten, Variante postgre). Wer den body eines Auftrags nachträglich ändert (Portal-API:
// „Social-Felder ergänzen“ zwischen „Anfrage prüfen“ und dem Schreiben), lässt sql/params mit C_DataBase_Postgre.sql(auftrag)
// neu erzeugen (Code-Knoten „Schreibaufträge“).
//
// Typumwandlung wie bei PostgREST: Die Zeile geht als JSON-Text in json_populate_record(null::<tabelle>, $1::json),
// so kommen Arrays, Datum und jsonb-Spalten genauso an wie bei Supabase. Nur die Spalten aus body werden geschrieben,
// alle anderen behalten ihren Default bzw. bisherigen Wert. Werte gehen nie in den SQL-Text, nur als Parameter.
class C_DataBase_Postgre extends C_DataBase {
	constructor() {
		super('postgre');
	}

	static ANBIETER = 'PostgreSQL';
	static UNGETESTET = {};

	// Beschreibung + fertiges { sql, params }
	static mitSql(op) {
		return Object.assign(op, C_DataBase_Postgre.sql(op));
	}

	neu(tab, row, optionen) {
		C_DataBase.zeilen(tab, row);
		return C_DataBase_Postgre.mitSql({ art: 'neu', tab, body: row, zurueck: !!(optionen && optionen.zurueck) });
	}

	aendern(tab, pk, id, row) {
		return C_DataBase_Postgre.mitSql({ art: 'aendern', tab, pk, id: String(id), body: row });
	}

	aendernViele(tab, pk, ids, row) {
		return C_DataBase_Postgre.mitSql({ art: 'aendernViele', tab, pk, ids: ids.map(String), body: row });
	}

	aendernWo(tab, wo, row, optionen) {
		const a = C_DataBase.abfrage(tab, { wo });
		if (!a.wo.length) throw new Error('C_DataBase.aendernWo: Bedingung fehlt');
		return C_DataBase_Postgre.mitSql({ art: 'aendernWo', tab: a.tab, wo: a.wo, body: row, zurueck: !!(optionen && optionen.zurueck) });
	}

	loeschen(tab, pk, id) {
		return C_DataBase_Postgre.mitSql({ art: 'loeschen', tab, pk, id: String(id), body: {} });
	}

	ersetzen(tab, row, konflikt) {
		C_DataBase.zeilen(tab, row);
		return C_DataBase_Postgre.mitSql({ art: 'ersetzen', tab, body: row, konflikt: C_DataBase.konflikt(konflikt) });
	}

	funktion(name, params, optionen) {
		return C_DataBase_Postgre.mitSql({ art: 'funktion', tab: name, body: params || {}, zeilen: !!(optionen && optionen.zeilen) });
	}

	// Leseauftrag: die geprüfte Abfrage + SQL
	lesen(tab, abfrage) {
		return C_DataBase_Postgre.mitSql(Object.assign({ art: 'lesen' }, C_DataBase.abfrage(tab, abfrage)));
	}

	// items: Ausgabe des Postgres-Knotens (eine Zeile je Item; ohne Zeilen ein leeres Item; bei Fehler { error })
	ergebnis(items, auftrag) {
		const L = (items || []).filter(j => j && typeof j === 'object');
		const fehlerFelder = ['error', 'message', 'description', 'stack', 'code', 'name', 'context', 'httpCode'];
		const f = L.find(j => j.error !== undefined && Object.keys(j).every(k => fehlerFelder.includes(k)));
		if (f) {
			// Postgres-Knoten mit onError continueRegularOutput liefert { message, error: {…} }: Der Text der Datenbank (z. B. aus
			// raise exception) steht in message; error.description ist nur „Failed query: SELECT …“ (für Menschen unbrauchbar).
			const e = f.error;
			const text = (typeof f.message === 'string' && f.message) ||
				(e && typeof e === 'object' ? (e.message || e.description || JSON.stringify(e)) : String(e));
			return { ok: false, zeilen: [], wert: null, fehler: String(text).slice(0, 500), status: 0, code: (e && typeof e === 'object' && e.code) || f.code ? String((e && typeof e === 'object' && e.code) || f.code) : null };
		}
		const zeilen = L.filter(j => Object.keys(j).length);
		if (auftrag && auftrag.art === 'funktion' && !auftrag.zeilen) {
			const w = zeilen.length ? zeilen[0].wert : null;
			return { ok: true, zeilen: [], wert: w === undefined || w === '' ? null : w, status: 200 };
		}
		return { ok: true, zeilen, wert: null, status: 200 };
	}

	// Wert für einen Parameter: Liste (C_DataBase.liste) → Array-Literal {…}, Objekt/Liste → JSON, true/false und Zahlen bleiben,
	// sonst Text. (Wahrheitswerte als Text 'true' nimmt nicht jeder Treiber für boolean-Parameter an, z. B. PGlite.)
	static wert(v) {
		if (v === null || v === undefined) return null;
		if (C_DataBase.istListe(v)) return '{' + v.__liste.map(x => x === null ? 'NULL' : '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"').join(',') + '}';
		if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) return v;
		return typeof v === 'object' ? JSON.stringify(v) : String(v);
	}

	// Name von Tabelle, Spalte oder Funktion: nur einfache Bezeichner, in Anführungszeichen gesetzt
	static name(n) {
		if (!/^[a-z_][a-z0-9_]*$/.test(String(n))) throw new Error('C_DataBase_Postgre: ungültiger Name „' + n + '“');
		return '"' + n + '"';
	}

	// Spalten aller Zeilen (bei einer Liste die Vereinigung, in der Reihenfolge des ersten Auftretens)
	static spaltenVon(body) {
		const s = [];
		for (const z of Array.isArray(body) ? body : [body || {}]) for (const k of Object.keys(z || {})) if (!s.includes(k)) s.push(k);
		return s;
	}

	// Bedingungen (Form aus C_DataBase.abfrage) → SQL-Text mit AND; Werte hinten an params (Nummern $n laufen weiter).
	// Vergleiche ohne Typumwandlung: PostgreSQL leitet den Typ des Parameters aus der Spalte ab (wie PostgREST).
	// NULL erfüllt keinen Vergleich, auch nicht <> (wie PostgREST neq). praefix: z. B. 'z.' für die Tabelle in UPDATE … FROM.
	static bedingungen(wo, params, praefix) {
		const N = s => (praefix || '') + C_DataBase_Postgre.name(s);
		return wo.map(([spalte, vergleich, wert]) => {
			if (!C_DataBase.VERGLEICHE.includes(vergleich)) throw new Error('C_DataBase_Postgre: unbekannter Vergleich „' + vergleich + '“');
			if (vergleich === 'leer') return N(spalte) + ' IS NULL';
			if (vergleich === 'nicht leer') return N(spalte) + ' IS NOT NULL';
			params.push(vergleich === 'in' ? JSON.stringify(wert) : wert);
			return vergleich === 'in'
				? N(spalte) + '::text IN (SELECT json_array_elements_text($' + params.length + '::json))'
				: N(spalte) + ' ' + vergleich + ' $' + params.length;
		}).join(' AND ');
	}

	// Beschreibung → { sql, params } für den Postgres-Knoten
	static sql(op) {
		const N = C_DataBase_Postgre.name;
		const body = op.body || {};
		const spalten = C_DataBase_Postgre.spaltenVon(body).map(N);
		const zeile = 'json_populate_record(null::' + N(op.tab) + ', $1::json)';
		// neu/ersetzen nehmen auch eine Liste von Zeilen (json_populate_recordset)
		const quelle = Array.isArray(body) ? 'json_populate_recordset(null::' + N(op.tab) + ', $1::json)' : zeile;
		switch (op.art) {
			case 'neu':
				if (!spalten.length) throw new Error('C_DataBase_Postgre: neue Zeile in ' + op.tab + ' ohne Spalten');
				return { sql: 'INSERT INTO ' + N(op.tab) + ' (' + spalten.join(', ') + ') SELECT ' + spalten.join(', ') + ' FROM ' + quelle + (op.zurueck ? ' RETURNING *' : ''), params: [JSON.stringify(body)] };
			case 'ersetzen': {
				if (!spalten.length) throw new Error('C_DataBase_Postgre: Zeile für ' + op.tab + ' ohne Spalten');
				const k = (op.konflikt || []).map(N);
				if (!k.length) throw new Error('C_DataBase_Postgre: ersetzen ohne Konflikt-Spalte');
				const rest = spalten.filter(x => !k.includes(x));
				return {
					sql: 'INSERT INTO ' + N(op.tab) + ' (' + spalten.join(', ') + ') SELECT ' + spalten.join(', ') + ' FROM ' + quelle + ' ON CONFLICT (' + k.join(', ') + ') ' +
						(rest.length ? 'DO UPDATE SET ' + rest.map(x => x + ' = EXCLUDED.' + x).join(', ') : 'DO NOTHING'),
					params: [JSON.stringify(body)]
				};
			}
			case 'aendern':
			case 'aendernViele': {
				if (!spalten.length) throw new Error('C_DataBase_Postgre: Änderung an ' + op.tab + ' ohne Spalten');
				const wo = op.art === 'aendern'
					? 'z.' + N(op.pk) + '::text = $2'
					: 'z.' + N(op.pk) + '::text IN (SELECT json_array_elements_text($2::json))';
				return {
					sql: 'UPDATE ' + N(op.tab) + ' AS z SET ' + spalten.map(s => s + ' = r.' + s).join(', ') + ' FROM ' + zeile + ' AS r WHERE ' + wo,
					params: [JSON.stringify(body), op.art === 'aendern' ? op.id : JSON.stringify(op.ids)]
				};
			}
			case 'aendernWo': {
				if (!spalten.length) throw new Error('C_DataBase_Postgre: Änderung an ' + op.tab + ' ohne Spalten');
				if (!(op.wo || []).length) throw new Error('C_DataBase_Postgre: aendernWo ohne Bedingung');
				const params = [JSON.stringify(body)];
				const wo = C_DataBase_Postgre.bedingungen(op.wo, params, 'z.');
				return {
					sql: 'UPDATE ' + N(op.tab) + ' AS z SET ' + spalten.map(s => s + ' = r.' + s).join(', ') + ' FROM ' + zeile + ' AS r WHERE ' + wo + (op.zurueck ? ' RETURNING z.*' : ''),
					params
				};
			}
			case 'loeschen':
				return { sql: 'DELETE FROM ' + N(op.tab) + ' WHERE ' + N(op.pk) + '::text = $1', params: [op.id] };
			case 'funktion': {
				// Benannte Parameter wie bei PostgREST-rpc; Werte als Text, PostgreSQL wandelt sie in die Parametertypen der Funktion
				// Ergebnis: eine Zeile { wert } (einzelner Rückgabewert) bzw. die Zeilen der Funktion (optionen.zeilen)
				const namen = Object.keys(body);
				const aufruf = N(op.tab) + '(' + namen.map((p, i) => N(p) + ' := $' + (i + 1)).join(', ') + ')';
				return {
					sql: op.zeilen ? 'SELECT * FROM ' + aufruf : 'SELECT ' + aufruf + ' AS wert',
					params: namen.map(p => C_DataBase_Postgre.wert(body[p]))
				};
			}
			case 'lesen': {
				// Bedingungen: siehe bedingungen(). op kommt aus lesen() (schon geprüft); Namen, Vergleich und Limit werden hier noch einmal geprüft.
				const a = op;
				if (a.limit && !Number.isInteger(a.limit)) throw new Error('C_DataBase_Postgre: ungültiges Limit „' + a.limit + '“');
				const params = [];
				return {
					sql: 'SELECT ' + (a.spalten.length ? a.spalten.map(N).join(', ') : '*') + ' FROM ' + N(a.tab)
						+ (a.wo.length ? ' WHERE ' + C_DataBase_Postgre.bedingungen(a.wo, params, '') : '')
						+ (a.sortierung.length ? ' ORDER BY ' + a.sortierung.map(([spalte, richtung]) => N(spalte) + (richtung === 'desc' ? ' DESC' : ' ASC')).join(', ') : '')
						+ (a.limit ? ' LIMIT ' + a.limit : ''),
					params
				};
			}
			default:
				throw new Error('C_DataBase_Postgre: unbekannte Auftragsart „' + op.art + '“');
		}
	}
}

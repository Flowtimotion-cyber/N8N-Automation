// Supabase-Variante von C_DataBase: Aufträge in PostgREST-Schreibweise.
// Ausgeführt werden sie von einem HTTP-Knoten (C_DataBaseKnoten, Variante supabase):
//   { methode, pfad, body, kopf }  →  methode  <Supabase-URL>/rest/v1/<pfad>  mit body als JSON und den Kopfzeilen aus kopf
// Der Knoten liefert die ganze Antwort als Text ({ statusCode, body }); ergebnis() liest sie.
// (Die Portal-API hat noch eigene Ausführungsknoten mit fester Kopfzeile „Prefer: return=minimal“; dort wird kopf nicht gebraucht.)
class C_DataBase_Supabase extends C_DataBase {
	constructor() {
		super('supabase');
	}

	static ANBIETER = 'Supabase';

	// Noch nicht gegen Supabase getestet (Supabase war ab 01.12.2026 gesperrt). Aufrufe brechen mit „VORLÄUFIG gesperrt“ ab.
	// Nach dem Test gegen Supabase den Eintrag hier löschen (und im Test team/test/datenbank.test.mjs die Erwartung anpassen).
	static UNGETESTET = {
		'neu mit Liste/zurueck': 'mehrere Zeilen in einem POST bzw. Prefer: return=representation',
		'ersetzen': 'POST mit on_conflict und Prefer: resolution=merge-duplicates',
		'funktion zeilen': 'rpc mit Zeilen als Ergebnis (RETURNS SETOF)',
		'lesen leer': 'Vergleiche is.null / not.is.null',
		'aendernWo': 'PATCH mit Filtern wie bei lesen (ggf. Prefer: return=representation)',
		'ergebnis': 'Antwort des allgemeinen HTTP-Ausführungsknotens (fullResponse, Text) auswerten'
	};

	static enc(v) {
		return encodeURIComponent(String(v));
	}

	neu(tab, row, optionen) {
		const mehr = Array.isArray(row) || !!(optionen && optionen.zurueck);
		if (mehr) this.vorlaeufig('neu mit Liste/zurueck');
		C_DataBase.zeilen(tab, row);
		// Ohne kopf setzt der Ausführungsknoten „Prefer: return=minimal“ (wie bisher in der Portal-API)
		return mehr ? { methode: 'POST', pfad: tab, body: row, kopf: { Prefer: optionen && optionen.zurueck ? 'return=representation' : 'return=minimal' } } : { methode: 'POST', pfad: tab, body: row };
	}

	aendern(tab, pk, id, row) {
		return { methode: 'PATCH', pfad: tab + '?' + pk + '=eq.' + C_DataBase_Supabase.enc(id), body: row };
	}

	aendernViele(tab, pk, ids, row) {
		return { methode: 'PATCH', pfad: tab + '?' + pk + '=in.(' + ids.map(C_DataBase_Supabase.enc).join(',') + ')', body: row };
	}

	aendernWo(tab, wo, row, optionen) {
		this.vorlaeufig('aendernWo');
		const a = C_DataBase.abfrage(tab, { wo });
		if (!a.wo.length) throw new Error('C_DataBase.aendernWo: Bedingung fehlt');
		const filter = this.lesen(tab, { wo }).pfad.replace(/^[^?]*\?select=\*&?/, '');
		const zurueck = !!(optionen && optionen.zurueck);
		return { methode: 'PATCH', pfad: a.tab + '?' + filter, body: row, kopf: { Prefer: zurueck ? 'return=representation' : 'return=minimal' } };
	}

	loeschen(tab, pk, id) {
		return { methode: 'DELETE', pfad: tab + '?' + pk + '=eq.' + C_DataBase_Supabase.enc(id), body: {} };
	}

	ersetzen(tab, row, konflikt) {
		this.vorlaeufig('ersetzen');
		const z = C_DataBase.zeilen(tab, row);
		return { methode: 'POST', pfad: C_DataBase.name(tab) + '?on_conflict=' + C_DataBase.konflikt(konflikt).join(','), body: Array.isArray(row) ? z : row,
			kopf: { Prefer: 'resolution=merge-duplicates,return=minimal' } };
	}

	funktion(name, params, optionen) {
		if (optionen && optionen.zeilen) this.vorlaeufig('funktion zeilen');
		// PostgREST wandelt JSON-Listen selbst in text[] usw.; C_DataBase.liste wird darum einfach ausgepackt
		const p = {};
		for (const [k, v] of Object.entries(params || {})) p[k] = C_DataBase.istListe(v) ? v.__liste : v;
		return optionen && optionen.zeilen ? { methode: 'POST', pfad: 'rpc/' + name, body: p, zeilen: true } : { methode: 'POST', pfad: 'rpc/' + name, body: p };
	}

	// Leseauftrag { methode: 'GET', pfad } in PostgREST-Schreibweise:  tab?select=…&spalte=eq.wert&order=…&limit=…
	lesen(tab, abfrage) {
		const a = C_DataBase.abfrage(tab, abfrage);
		const enc = C_DataBase_Supabase.enc;
		const teile = ['select=' + (a.spalten.length ? a.spalten.join(',') : '*')];
		for (const [spalte, vergleich, wert] of a.wo) {
			if (C_DataBase.OHNE_WERT.includes(vergleich)) {
				this.vorlaeufig('lesen leer');
				teile.push(spalte + '=' + (vergleich === 'leer' ? 'is.null' : 'not.is.null'));
				continue;
			}
			teile.push(spalte + '=' + (vergleich === 'in' ? 'in.(' + wert.map(enc).join(',') + ')' : C_DataBase_Supabase.VERGLEICH[vergleich] + '.' + enc(wert)));
		}
		if (a.sortierung.length) teile.push('order=' + a.sortierung.map(([spalte, richtung]) => spalte + '.' + richtung).join(','));
		if (a.limit) teile.push('limit=' + a.limit);
		return { methode: 'GET', pfad: a.tab + '?' + teile.join('&') };
	}

	static VERGLEICH = { '=': 'eq', '<>': 'neq', '<': 'lt', '<=': 'lte', '>': 'gt', '>=': 'gte' };

	// items: Ausgabe des HTTP-Knotens mit fullResponse und Antwortformat Text → [{ statusCode, body }]
	ergebnis(items, auftrag) {
		this.vorlaeufig('ergebnis');
		const r = (items || [])[0] || {};
		const status = Number(r.statusCode) || 0;
		let daten = null;
		if (typeof r.body === 'string' && r.body.trim()) { try { daten = JSON.parse(r.body); } catch (e) { daten = r.body; } }
		else if (r.body !== undefined && typeof r.body !== 'string') daten = r.body;
		if (!status || status >= 300) {
			const text = daten && typeof daten === 'object' ? (daten.message || daten.error || JSON.stringify(daten)) : (daten || r.error || r.message || 'keine Antwort');
			return { ok: false, zeilen: [], wert: null, fehler: String(text).slice(0, 500), status, code: daten && typeof daten === 'object' && daten.code ? String(daten.code) : null };
		}
		const rpc = !!(auftrag && /^rpc\//.test(String(auftrag.pfad || '')));
		if (rpc && !(auftrag && auftrag.zeilen)) return { ok: true, zeilen: [], wert: daten === '' ? null : daten, status };
		return { ok: true, zeilen: Array.isArray(daten) ? daten : (daten && typeof daten === 'object' ? [daten] : []), wert: null, status };
	}
}

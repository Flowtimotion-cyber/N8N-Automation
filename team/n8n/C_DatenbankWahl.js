// Datenbank-Wahl (Weiche) für n8n-Workflows, die es in zwei Varianten gibt (Supabase / PostgreSQL), Beschluss 09.12.2026:
// Es läuft immer nur die Variante, die docs/team/konfig.js (DATENBANK) wählt; die andere bricht als Erstes ab – auch beim Handstart.
//
// n8n kann die lokale konfig.js nicht lesen. Darum steht die Wahl in der n8n-Datentabelle Portal_Einstellungen (Spalten
// schluessel, wert, gesetzt_am; Zeile schluessel = 'DATENBANK'). Gesetzt wird sie mit
//	npm run team:datenbank-wahl            (liest DATENBANK aus der lokalen konfig.js und schickt sie an n8n)
// über den Workflow „PORTAL: Datenbank-Wahl setzen“ (team/n8n/bauen-datenbank-wahl.mjs), im Notfall auch von Hand in der Tabelle.
//
// In den Workflows: C_DataBaseKnoten.weiche(…) setzt direkt hinter den Auslöser die Knoten „Datenbank-Wahl lesen“ (Datentabelle)
// und „Gewählte Variante?“ (Code mit dieser Klasse). Läuft in Node (Tests) und eingebettet in n8n-Code-Knoten: kein require, kein URL.

export class C_DatenbankWahl {
	// n8n-Datentabelle Portal_Einstellungen (angelegt 09.12.2026; Spalten schluessel, wert, gesetzt_am, alle Text)
	static TABELLE = 'PGjb65LEpOSRWxqS';
	static TABELLEN_NAME = 'Portal_Einstellungen';
	static SCHLUESSEL = 'DATENBANK';
	static WERTE = ['supabase', 'postgre'];

	/** Gewählte Datenbank aus den Zeilen der Datentabelle: 'supabase' | 'postgre' | null (fehlt oder ungültig). */
	static gewaehlt(zeilen) {
		const z = (zeilen || []).find(x => x && x.schluessel === C_DatenbankWahl.SCHLUESSEL);
		const w = z ? String(z.wert == null ? '' : z.wert).trim() : '';
		return C_DatenbankWahl.WERTE.includes(w) ? w : null;
	}

	/**
	 * Darf die Variante laufen?
	 *   zeilen:   Zeilen der Datentabelle (Knoten „Datenbank-Wahl lesen“)
	 *   variante: 'supabase' | 'postgre' (die Variante des Workflows)
	 * Ergebnis: { weiter, gewaehlt, fehler }. fehler (Text) heißt: Wahl fehlt oder ist ungültig → Abbruch MIT Fehlermeldung
	 * (beide Varianten stehen dann still, das soll auffallen); weiter false ohne fehler → still abbrechen (andere Variante gewählt).
	 */
	static pruefen(zeilen, variante) {
		if (!C_DatenbankWahl.WERTE.includes(variante)) throw new Error('C_DatenbankWahl: unbekannte Variante „' + variante + '“');
		const gewaehlt = C_DatenbankWahl.gewaehlt(zeilen);
		if (!gewaehlt) return { weiter: false, gewaehlt: null, fehler: 'Datenbank-Wahl fehlt oder ist ungültig (n8n-Datentabelle ' + C_DatenbankWahl.TABELLEN_NAME + ', Zeile ' + C_DatenbankWahl.SCHLUESSEL + ': ' + C_DatenbankWahl.WERTE.join(' oder ') + '). Setzen mit: npm run team:datenbank-wahl' };
		return { weiter: gewaehlt === variante, gewaehlt, fehler: '' };
	}

	/**
	 * Anfrage an den Workflow „PORTAL: Datenbank-Wahl setzen“ prüfen.
	 *   eintrag: json des Webhooks ({ headers, body })
	 *   geheim:  erwartetes Geheimwort (Kopfzeile x-wahl-geheim)
	 *   zeilen:  bisherige Zeilen der Datentabelle
	 *   jetzt:   Zeitpunkt (ms)
	 * Ergebnis: { speichern, code, antwort, zeile? }. Ohne body.wert wird nur gelesen.
	 */
	static anfrage(eintrag, geheim, zeilen, jetzt) {
		const e = eintrag || {};
		const kopf = e.headers || {};
		const body = e.body && typeof e.body === 'object' ? e.body : {};
		const bisher = C_DatenbankWahl.gewaehlt(zeilen);
		if (!geheim || String(kopf['x-wahl-geheim'] || '') !== geheim) return { speichern: false, code: 401, antwort: { ok: false, fehler: 'Geheimwort fehlt oder falsch' } };
		if (body.wert === undefined) return { speichern: false, code: 200, antwort: { ok: true, bisher, jetzt: bisher } };
		const wert = String(body.wert).trim();
		if (!C_DatenbankWahl.WERTE.includes(wert)) return { speichern: false, code: 400, antwort: { ok: false, fehler: 'Ungültiger Wert „' + wert + '“ (erlaubt: ' + C_DatenbankWahl.WERTE.join(', ') + ')', bisher } };
		return { speichern: true, code: 200, antwort: { ok: true, bisher, jetzt: wert }, zeile: { schluessel: C_DatenbankWahl.SCHLUESSEL, wert, gesetzt_am: new Date(jetzt).toISOString() } };
	}
}

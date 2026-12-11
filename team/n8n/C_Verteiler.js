// Verteiler für Webhooks mit fester Adresse (Gruppe D, Beschluss 11.12.2026): Meta (wa-eingang) und GoHighLevel
// (vertrieb-reaktivierung-antwort) kennen nur eine Adresse und lesen docs/team/konfig.js nicht. Der Verteiler-Workflow
// (team/n8n/bauen-verteiler.mjs) übernimmt die feste Adresse, liest die Datenbank-Wahl (C_DatenbankWahl) und reicht den Aufruf
// unverändert an die gewählte Variante weiter: <pfad>-sb (Supabase) oder <pfad>-pg (PostgreSQL). Deren Antwort gibt er unverändert zurück.
// Der Body geht byte-genau weiter (Binärdaten des Webhooks, rawBody), dazu die nötigen Kopfzeilen (z. B. die Meta-Signatur);
// jede Variante prüft Signatur bzw. Secret also weiter selbst.
// Läuft in Node (Tests) und eingebettet in den n8n-Code-Knoten (nach C_DatenbankWahl): kein require, kein URL.

export class C_Verteiler {
	static ENDUNG = { supabase: '-sb', postgre: '-pg' };
	static TEXT_WAHL_FEHLT = 'Die Datenbank-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.';

	/**
	 * Wohin geht der Aufruf?
	 *   zeilen:    Zeilen der Datentabelle Portal_Einstellungen (Knoten „Datenbank-Wahl lesen“)
	 *   basis:     Webhook-Basis der Instanz, z. B. 'https://n8n.hm-storage.de/webhook/'
	 *   pfad:      feste Adresse, z. B. 'wa-eingang'
	 *   eintrag:   json des Webhooks ({ headers, query })
	 *   kopfNamen: Kopfzeilen, die weitergehen (klein geschrieben, wie n8n sie liefert)
	 * Ergebnis: { weiter: true, gewaehlt, url, kopf: { name: wert } }
	 *        oder { weiter: false, code: 503, typ, text, intern } (Wahl fehlt: Antwort an den Aufrufer, danach Abbruch mit intern)
	 */
	static auftrag(zeilen, basis, pfad, eintrag, kopfNamen) {
		const gewaehlt = C_DatenbankWahl.gewaehlt(zeilen);
		if (!gewaehlt) {
			return { weiter: false, code: 503, typ: 'application/json; charset=utf-8', text: JSON.stringify({ ok: false, fehler: C_Verteiler.TEXT_WAHL_FEHLT }),
				intern: C_DatenbankWahl.pruefen(zeilen, 'postgre').fehler + ' (Verteiler ' + pfad + ')' };
		}
		const e = eintrag || {};
		const q = e.query && typeof e.query === 'object' ? e.query : {};
		const qs = Object.keys(q).map(k => encodeURIComponent(k) + '=' + encodeURIComponent(String(q[k] == null ? '' : q[k]))).join('&');
		const h = e.headers || {};
		const kopf = {};
		for (const n of kopfNamen || []) if (h[n] !== undefined && h[n] !== null && h[n] !== '') kopf[n] = String(h[n]);
		return { weiter: true, gewaehlt, url: String(basis).replace(/\/+$/, '') + '/' + pfad + C_Verteiler.ENDUNG[gewaehlt] + (qs ? '?' + qs : ''), kopf };
	}

	/**
	 * Antwort der Variante (HTTP-Knoten mit fullResponse, neverError, Antwort als Text) → Antwort an den Aufrufer.
	 * Ergebnis: { code, typ, text, fehler } – fehler (Text) bei nicht erreichbarer Variante (502) oder Antwort 5xx: Lauf danach abbrechen,
	 * damit der Fehler-Workflow meldet.
	 */
	static antwort(http) {
		const r = http || {};
		const code = Number(r.statusCode) || 0;
		if (!code) {
			const grund = (r.error && (r.error.message || r.error.description)) || r.message || 'keine Antwort';
			return { code: 502, typ: 'text/plain; charset=utf-8', text: 'bad gateway', fehler: 'Verteiler: Variante nicht erreichbar (' + String(grund).slice(0, 200) + ')' };
		}
		// n8n legt den Text bei responseFormat text unter data ab (Zahlen-/JSON-Text dabei schon geparst, z. B. 12345 als Zahl)
		const b = r.data !== undefined ? r.data : r.body;
		const text = typeof b === 'string' ? b : (b === undefined || b === null ? '' : JSON.stringify(b));
		const h = r.headers || {};
		return { code, typ: String(h['content-type'] || 'text/plain; charset=utf-8'), text, fehler: code >= 500 ? 'Verteiler: Variante antwortet mit HTTP ' + code : '' };
	}
}

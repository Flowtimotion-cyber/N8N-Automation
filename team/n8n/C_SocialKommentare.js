// Kommentare und Änderungswünsche zu Social-Beiträgen im Portal-Kalender (30.11.2026):
// Logik des n8n-Workflows „TEAM: Social-Kommentare (Portal)“ (gebaut von team/n8n/bauen-social-kommentare.mjs) als Namespace-Klasse.
// Bis 03.12.2026: team/n8n/social-kommentare.js. Kein Netz, kein Schlüssel, kein URL/require: läuft im n8n-Code-Knoten und in Node (Tests).
// SQL: supabase/team_social_kommentare.sql. Getestet: team/test/social-kommentare.test.mjs, team/test/social-kommentare.workflow.test.mjs
//
// Ablauf je Anfrage { token, aktion, daten } (gemeinsamer Bau team/n8n/bauen-rpc.mjs):
//   1. C_SocialKommentare.mitgliedLesen(dataBase, token)            → Leseauftrag „Mitglied prüfen“
//   2. C_SocialKommentare.anfrage(ich, aktion, daten)               → { aktion: 'rpc', was, fn, body } oder { aktion: 'antwort', code, antwort }
//      C_SocialKommentare.auftrag(a, dataBase)                      → Datenbank-Auftrag (social_kommentare_liste / social_kommentar_speichern)
//   3. C_SocialKommentare.antwort(a, dataBase.ergebnis(…), dataBase) → { code, antwort }
//
// Lesen dürfen alle (auch Agenten), speichern nur Menschen; wer schreibt, steht im Token, nie in den Daten des Browsers.
export class C_SocialKommentare {
	static AKTIONEN = ['liste', 'speichern'];
	static POST_ID  = /^p_[A-Za-z0-9_]{3,40}$/;
	static TEXT_MAX = 2000;
	/** Meldung, wenn supabase/team_social_kommentare.sql in der Datenbank noch fehlt. */
	static NICHT_EINGERICHTET = 'Kommentare sind noch nicht eingerichtet: Die Datei supabase/team_social_kommentare.sql fehlt in der Datenbank. Bitte gib Timo Bescheid.';

	static fehler(code, text) { return { aktion: 'antwort', code, antwort: { ok: false, fehler: text } }; }

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/** Anfrage aus dem Portal prüfen. ich = Zeile aus team_mitglieder (oder null). */
	static anfrage(ich, aktion, daten) {
		const K = C_SocialKommentare;
		const d = daten && typeof daten === 'object' && !Array.isArray(daten) ? daten : {};
		if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return K.fehler(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		if (!K.AKTIONEN.includes(aktion)) return K.fehler(400, 'Unbekannte Aktion.');
		if (aktion === 'liste') return { aktion: 'rpc', was: aktion, fn: 'social_kommentare_liste', body: {} };
		if (ich.typ === 'agent' || ich.rolle === 'agent') return K.fehler(403, 'Agenten antworten über die interne Schnittstelle.');
		const post_id = String(d.post_id || '');
		if (!K.POST_ID.test(post_id)) return K.fehler(400, 'Beitrag nicht gefunden.');
		const text = String(d.text === null || d.text === undefined ? '' : d.text).replace(/\r\n/g, '\n').trim().slice(0, K.TEXT_MAX);
		if (text.length < 2) return K.fehler(400, 'Bitte einen Kommentar schreiben.');
		return { aktion: 'rpc', was: aktion, fn: 'social_kommentar_speichern', body: { p_post: post_id, p_text: text, p_aenderung: d.aenderung === true, p_von: String(ich.mitglied_id) } };
	}

	/** Datenbank-Auftrag zur Anfrage: SQL-Funktion mit benannten Parametern. */
	static auftrag(a, dataBase) {
		return dataBase.funktion(a.fn, { ...a.body });
	}

	/** Datenbank noch nicht eingerichtet: Funktion oder Tabelle fehlt (Supabase: PGRST202/404, PostgreSQL: 42883/42P01). */
	static fehltDb(e) {
		const code = String((e && e.code) || '');
		return ['PGRST202', '42P01', '42883'].includes(code) || (e && e.status === 404 && !code) ||
			/Could not find the function|function .* does not exist|relation .* does not exist/i.test(String((e && e.fehler) || ''));
	}

	/** Kommentar fürs Portal: nur die bekannten Felder. */
	static kommentar(k) {
		return { kommentar_id: k.kommentar_id, post_id: k.post_id, art: k.art, text: k.text, von: k.von, status: k.status, erstellt: k.erstellt, erledigt_am: k.erledigt_am || null };
	}

	/**
	 * Antwort der Datenbank auswerten. e = dataBase.ergebnis(…) { ok, wert, fehler, status, code }.
	 * Gesperrte oder nicht erreichbare Datenbank: Antwort wie überall (dataBase.fehlerAntwortVon, 503 mit grund).
	 * Fehler aus den SQL-Funktionen (raise exception) sind für Menschen geschrieben und gehen unverändert durch (400).
	 */
	static antwort(anfrage, e, dataBase) {
		const K = C_SocialKommentare;
		const was = anfrage && anfrage.was;
		const w = e && e.ok ? e.wert : null;
		if (e && e.ok && was === 'liste' && Array.isArray(w)) {
			return { code: 200, antwort: { ok: true, kommentare: w.filter(k => k && k.post_id).map(K.kommentar) } };
		}
		if (e && e.ok && was === 'speichern' && w && w.ok === true) {
			return { code: 200, antwort: { ok: true, kommentar_id: w.kommentar_id, status: w.status } };
		}
		if (e && !e.ok && K.fehltDb(e)) return { code: 503, antwort: { ok: false, fehler: K.NICHT_EINGERICHTET } };
		if (e && !e.ok) {
			const f = dataBase ? dataBase.fehlerAntwortVon(e) : null;
			if (f && f.antwort.grund !== 'datenbank_fehler') return { code: f.code, antwort: f.antwort };
			if (e.fehler && (e.code === 'P0001' || (f && !e.code))) return { code: 400, antwort: { ok: false, fehler: String(e.fehler).slice(0, 300) } };
		}
		return was === 'liste'
			? { code: 502, antwort: { ok: false, fehler: 'Kommentare konnten nicht geladen werden. Bitte gleich noch einmal versuchen.' } }
			: { code: 502, antwort: { ok: false, fehler: 'Speichern hat nicht geklappt. Bitte gleich noch einmal versuchen.' } };
	}
}

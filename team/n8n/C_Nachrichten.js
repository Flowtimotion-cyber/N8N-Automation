// Nachrichten im Team-Portal (Posteingang „Messaging“): Logik des n8n-Workflows „TEAM: Nachrichten (Portal)“ (Webhook team-msgs,
// gebaut von team/n8n/bauen-nachrichten.mjs) als Namespace-Klasse. Bis 02.12.2026: nachrichten/lib/nachrichten.js.
// Kein Netz, kein Schlüssel, kein URL/require: läuft im n8n-Code-Knoten (eingebettet) und in Node (Tests, Testserver).
// Getestet: team/test/nachrichten.test.mjs, team/test/nachrichten.workflow.test.mjs
//
// Ablauf je Anfrage { token, aktion, daten }:
//   1. C_Nachrichten.mitgliedLesen(dataBase, token)         → Leseauftrag „Mitglied prüfen“
//   2. C_Nachrichten.anfrage(ich, aktion, daten)            → { aktion: 'rpc', was, fn, body } oder { aktion: 'antwort', code, antwort }
//      C_Nachrichten.auftrag(a, dataBase)                   → Datenbank-Auftrag (SQL-Funktion team_msgs_*, supabase/team_nachrichten.sql)
//   3. C_Nachrichten.antwort(a, dataBase.ergebnis(…), dataBase) → { code, antwort }
export class C_Nachrichten {
	static AKTIONEN       = ['laden', 'senden', 'oeffnen', 'ungelesen', 'gesendet', 'bearbeiten'];
	static TEXT_MAX       = 20000;
	static EMPFAENGER_MAX = 50;
	static LADEN_MAX      = 300;
	static GESENDET_MAX   = 100;
	static ID             = /^[\w:.-]{1,80}$/;
	/** Meldung, wenn der Dienst noch nicht eingerichtet ist. Derselbe Text steht in docs/team/index.html (MSGS_NICHT_EINGERICHTET); ein Test hält beide gleich. */
	static NICHT_EINGERICHTET = 'Der Nachrichtendienst ist noch nicht eingerichtet. Wie das geht, steht im Repo N8N-Automation in der Datei nachrichten/README.md, Abschnitt „Einrichten“. Bitte gib Timo Bescheid.';
	/** Meldung, wenn supabase/team_bearbeiten.sql noch fehlt (Nachrichtendienst läuft, Bearbeiten noch nicht). */
	static BEARBEITEN_FEHLT = 'Bearbeiten ist noch nicht eingerichtet: Die Datei supabase/team_bearbeiten.sql muss noch in Supabase ausgeführt werden. Bitte gib Timo Bescheid.';

	static gueltigeId(v) { return typeof v === 'string' && C_Nachrichten.ID.test(v); }
	static fehler(code, text) { return { aktion: 'antwort', code, antwort: { ok: false, fehler: text } }; }

	/** Empfängerliste: nur gültige IDs, ohne Doppelte, Reihenfolge bleibt. */
	static empfaengerLesen(v) {
		const liste = Array.isArray(v) ? v : (typeof v === 'string' && v ? [v] : []);
		const aus = [];
		for (const e of liste) {
			const id = String(e === null || e === undefined ? '' : e).trim();
			if (C_Nachrichten.ID.test(id) && !aus.includes(id)) aus.push(id);
		}
		return aus;
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/**
	 * Zugang und Eingaben prüfen, den Aufruf der Datenbank beschreiben.
	 * ich = Zeile aus team_mitglieder (oder null). Der Absender ist immer das angemeldete Mitglied, nie eine Angabe aus dem Browser.
	 */
	static anfrage(ich, aktion, daten) {
		const N = C_Nachrichten;
		if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return N.fehler(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		const d = daten && typeof daten === 'object' && !Array.isArray(daten) ? daten : {};
		const wer = String(ich.mitglied_id);
		const text = () => typeof d.text === 'string' ? d.text.replace(/\r\n/g, '\n') : '';
		const msgId = () => String(d.msg_id === null || d.msg_id === undefined ? '' : d.msg_id);
		if (aktion === 'laden') return { aktion: 'rpc', was: aktion, fn: 'team_msgs_laden', body: { p_mitglied: wer, p_max: N.LADEN_MAX } };
		if (aktion === 'senden') {
			const empfaenger = N.empfaengerLesen(d.empfaenger), t = text();
			if (!empfaenger.length) return N.fehler(400, 'Bitte wähle mindestens einen Empfänger aus.');
			if (empfaenger.length > N.EMPFAENGER_MAX) return N.fehler(400, 'Höchstens ' + N.EMPFAENGER_MAX + ' Empfänger je Nachricht.');
			if (!t.trim()) return N.fehler(400, 'Die Nachricht ist leer.');
			if (t.length > N.TEXT_MAX) return N.fehler(400, 'Die Nachricht ist zu lang (höchstens ' + N.TEXT_MAX + ' Zeichen).');
			return { aktion: 'rpc', was: aktion, fn: 'team_msgs_senden', body: { p_absender: wer, p_empfaenger: empfaenger, p_text: t } };
		}
		if (aktion === 'gesendet') return { aktion: 'rpc', was: aktion, fn: 'team_msgs_gesendet', body: { p_mitglied: wer, p_max: N.GESENDET_MAX } };
		if (aktion === 'bearbeiten') {
			// Nur der Absender darf bearbeiten und nur 24 Stunden lang: Das prüft die Datenbank (team_msgs_bearbeiten), hier nur die Form
			const id = msgId(), t = text();
			if (!N.ID.test(id)) return N.fehler(400, 'Ungültige Nachricht.');
			if (!t.trim()) return N.fehler(400, 'Die Nachricht ist leer.');
			if (t.length > N.TEXT_MAX) return N.fehler(400, 'Die Nachricht ist zu lang (höchstens ' + N.TEXT_MAX + ' Zeichen).');
			return { aktion: 'rpc', was: aktion, fn: 'team_msgs_bearbeiten', body: { p_mitglied: wer, p_msg_id: id, p_text: t } };
		}
		if (aktion === 'oeffnen' || aktion === 'ungelesen') {
			const id = msgId();
			if (!N.ID.test(id)) return N.fehler(400, 'Ungültige Nachricht.');
			return { aktion: 'rpc', was: aktion, fn: aktion === 'oeffnen' ? 'team_msgs_oeffnen' : 'team_msgs_ungelesen', body: { p_mitglied: wer, p_msg_id: id } };
		}
		return N.fehler(400, 'Unbekannte Aktion.');
	}

	/** Datenbank-Auftrag zur Anfrage: SQL-Funktion mit benannten Parametern; die Empfänger sind ein text[]-Parameter. */
	static auftrag(a, dataBase) {
		const body = { ...a.body };
		if (Array.isArray(body.p_empfaenger)) body.p_empfaenger = C_DataBase.liste(body.p_empfaenger);
		return dataBase.funktion(a.fn, body);
	}

	/** Datenbank noch nicht eingerichtet: Funktion oder Tabelle fehlt (Supabase: PGRST202/404, PostgreSQL: 42883/42P01). */
	static fehltDb(e) {
		const code = String((e && e.code) || '');
		return ['PGRST202', '42P01', '42883'].includes(code) || (e && e.status === 404 && !code) ||
			/Could not find the function|function .* does not exist|relation .* does not exist/i.test(String((e && e.fehler) || ''));
	}

	/**
	 * Antwort der Datenbank auswerten. e = dataBase.ergebnis(…) { ok, wert, fehler, status, code }.
	 * Ohne eingerichtete Datenbank liefert „laden“ eine leere Liste (vorhanden: false), alles andere eine verständliche Meldung.
	 * Gesperrte oder nicht erreichbare Datenbank: Antwort wie überall (dataBase.fehlerAntwortVon, 503 mit grund).
	 * Fehler aus den SQL-Funktionen (raise exception) sind für Menschen geschrieben und gehen unverändert durch (400).
	 */
	static antwort(anfrage, e, dataBase) {
		const N = C_Nachrichten;
		const was = anfrage && anfrage.was;
		const b = e && e.ok ? e.wert : null;
		if (e && e.ok && b && typeof b === 'object' && !Array.isArray(b)) {
			if (was === 'laden') {
				const liste = (Array.isArray(b.liste) ? b.liste : []).filter(x => x && N.gueltigeId(x.msg_id)).map(x => ({ msg_id: String(x.msg_id), gelesen: x.gelesen === true }));
				const nachrichten = (Array.isArray(b.nachrichten) ? b.nachrichten : []).filter(m => m && N.gueltigeId(m.msg_id));
				return { code: 200, antwort: { ok: true, vorhanden: true, liste, nachrichten } };
			}
			if (was === 'gesendet') {
				const nachrichten = (Array.isArray(b.nachrichten) ? b.nachrichten : []).filter(m => m && N.gueltigeId(m.msg_id));
				return { code: 200, antwort: { ok: true, vorhanden: true, nachrichten } };
			}
			return { code: 200, antwort: Object.assign({ ok: true }, b) };
		}
		if (e && !e.ok && N.fehltDb(e)) {
			if (was === 'laden') return { code: 200, antwort: { ok: true, vorhanden: false, liste: [], nachrichten: [] } };
			if (was === 'gesendet') return { code: 200, antwort: { ok: true, vorhanden: false, nachrichten: [] } };
			if (was === 'bearbeiten') return { code: 503, antwort: { ok: false, fehler: N.BEARBEITEN_FEHLT } };
			return { code: 503, antwort: { ok: false, fehler: N.NICHT_EINGERICHTET } };
		}
		if (e && !e.ok) {
			const f = dataBase ? dataBase.fehlerAntwortVon(e) : null;
			if (f && f.antwort.grund !== 'datenbank_fehler') return { code: f.code, antwort: f.antwort };
			if (e.fehler && (e.code === 'P0001' || (f && !e.code))) return { code: 400, antwort: { ok: false, fehler: String(e.fehler).slice(0, 300) } };
		}
		return { code: 502, antwort: { ok: false, fehler: 'Die Nachrichten sind gerade nicht erreichbar. Bitte versuch es gleich noch einmal.' } };
	}
}

// Team-Chat im Team-Portal (Gruppen-, Direkt- und Projekt-Chats, @-Markierung, WhatsApp auf Wunsch, Antworten, Reaktionen):
// Logik des n8n-Workflows „TEAM: Chat (Portal)“ (Webhook team-chat, gebaut von team/n8n/bauen-chat.mjs) als Namespace-Klasse.
// Bis 02.12.2026: chat/lib/chat.js. Kein Netz, kein Schlüssel, kein URL/require: läuft im n8n-Code-Knoten und in Node (Tests, Testserver).
// Getestet: team/test/chat.test.mjs, team/test/chat.workflow.test.mjs
//
// Ablauf je Anfrage { token, aktion, daten } (gemeinsamer Bau team/n8n/bauen-rpc.mjs):
//   1. C_Chat.mitgliedLesen(dataBase, token)            → Leseauftrag „Mitglied prüfen“
//   2. C_Chat.anfrage(ich, aktion, daten)               → { aktion: 'rpc', was, fn, body } oder { aktion: 'antwort', code, antwort }
//      C_Chat.auftrag(a, dataBase)                      → Datenbank-Auftrag (SQL-Funktion team_chat_*, supabase/team_chat.sql)
//   3. C_Chat.antwort(a, dataBase.ergebnis(…), dataBase) → { code, antwort }
//
// Wer der Absender ist, steht immer im Token, nie in den Daten des Browsers. Agenten haben in Stufe 1 keinen Zugriff
// (die KI liest Chats nur auf Zuruf, das kommt in Stufe 2 mit eigenem Weg).
export class C_Chat {
	static AKTIONEN    = ['liste', 'verlauf', 'senden', 'anlegen', 'aendern', 'bearbeiten', 'reagieren'];
	/** Smiley-Reaktionen (Timo 24.11.2026: sechs feste). Dieselbe Liste steht in supabase/team_chat_reaktionen.sql und docs/team/index.html. */
	static REAKTIONEN  = ['👍', '❤️', '😂', '😮', '🙏', '✅'];
	static ARTEN       = ['gruppe', 'direkt', 'projekt'];
	static TEXT_MAX    = 8000;
	static PERSONEN_MAX = 50;
	static ID          = /^chat_[a-f0-9]{8,40}$/;
	static PERSON_ID   = /^[\w:.-]{1,80}$/;
	/** Meldung, wenn der Chat noch nicht eingerichtet ist. Derselbe Text steht in docs/team/index.html (CHAT_NICHT_EINGERICHTET). */
	static NICHT_EINGERICHTET = 'Der Team-Chat ist noch nicht eingerichtet. Wie das geht, steht im Repo N8N-Automation in der Datei chat/README.md, Abschnitt „Einrichten“. Bitte gib Timo Bescheid.';
	/** Meldung, wenn supabase/team_bearbeiten.sql noch fehlt (Chat läuft, Bearbeiten noch nicht). */
	static BEARBEITEN_FEHLT = 'Bearbeiten ist noch nicht eingerichtet: Die Datei supabase/team_bearbeiten.sql muss noch in Supabase ausgeführt werden. Bitte gib Timo Bescheid.';
	/** Meldung, wenn supabase/team_chat_reaktionen.sql noch fehlt (Chat läuft, Antworten und Reaktionen noch nicht). */
	static REAKTIONEN_FEHLT = 'Antworten und Reaktionen sind noch nicht eingerichtet: Die Datei supabase/team_chat_reaktionen.sql muss noch in Supabase ausgeführt werden. Bitte gib Timo Bescheid.';

	static fehler(code, text) { return { aktion: 'antwort', code, antwort: { ok: false, fehler: text } }; }

	/** Personenliste: nur gültige IDs, ohne Doppelte, Reihenfolge bleibt. */
	static personenLesen(v) {
		const liste = Array.isArray(v) ? v : (typeof v === 'string' && v ? [v] : []);
		const aus = [];
		for (const e of liste) {
			const id = String(e === null || e === undefined ? '' : e).trim();
			if (C_Chat.PERSON_ID.test(id) && !aus.includes(id)) aus.push(id);
		}
		return aus;
	}

	static text(v, n) {
		return String(v === null || v === undefined ? '' : v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, n);
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/**
	 * Zugang und Eingaben prüfen, den Aufruf der Datenbank beschreiben.
	 * ich = Zeile aus team_mitglieder (oder null).
	 */
	static anfrage(ich, aktion, daten) {
		const C = C_Chat, text = C.text, personenLesen = C.personenLesen;
		if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return C.fehler(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		if (ich.typ === 'agent' || ich.rolle === 'agent') return C.fehler(403, 'Agenten lesen Chats nur, wenn sie dort mit @ angesprochen werden.');
		const d = daten && typeof daten === 'object' && !Array.isArray(daten) ? daten : {};
		const wer = String(ich.mitglied_id);
		if (!C.AKTIONEN.includes(aktion)) return C.fehler(400, 'Unbekannte Aktion.');
		if (aktion === 'liste') return { aktion: 'rpc', was: aktion, fn: 'team_chat_liste', body: { p_mitglied: wer } };
		if (aktion === 'anlegen') {
			const art = C.ARTEN.includes(d.art) ? d.art : '';
			if (!art) return C.fehler(400, 'Bitte wähle Gruppe, Direktchat oder Projekt-Chat.');
			const personen = personenLesen(d.mitglieder).filter(x => x !== wer);
			if (!personen.length) return C.fehler(400, 'Bitte wähle mindestens eine weitere Person aus.');
			if (art === 'direkt' && personen.length !== 1) return C.fehler(400, 'Ein Direktchat ist genau zwischen dir und einer weiteren Person.');
			if (personen.length > C.PERSONEN_MAX) return C.fehler(400, 'Höchstens ' + C.PERSONEN_MAX + ' Personen je Chat.');
			const titel = text(d.titel, 80).trim();
			const projekt = text(d.projekt, 120).trim();
			if (art === 'gruppe' && titel.length < 2) return C.fehler(400, 'Bitte gib dem Chat einen Namen.');
			if (art === 'projekt' && !projekt) return C.fehler(400, 'Bitte wähle ein Projekt aus.');
			return { aktion: 'rpc', was: aktion, fn: 'team_chat_anlegen', body: { p_mitglied: wer, p_art: art, p_titel: titel, p_mitglieder: personen, p_projekt: projekt || null } };
		}
		const chat = String(d.chat_id === null || d.chat_id === undefined ? '' : d.chat_id);
		if (!C.ID.test(chat)) return C.fehler(400, 'Diesen Chat gibt es nicht.');
		if (aktion === 'verlauf') {
			const nach = Math.max(0, Math.floor(Number(d.nach) || 0));
			return { aktion: 'rpc', was: aktion, fn: 'team_chat_verlauf', body: { p_mitglied: wer, p_chat: chat, p_nach: nach, p_max: 200 } };
		}
		if (aktion === 'senden') {
			const t = text(d.text, C.TEXT_MAX + 1);
			if (!t.trim()) return C.fehler(400, 'Die Nachricht ist leer.');
			if (t.length > C.TEXT_MAX) return C.fehler(400, 'Die Nachricht ist zu lang (höchstens ' + C.TEXT_MAX + ' Zeichen).');
			const erwaehnt = personenLesen(d.erwaehnt).slice(0, C.PERSONEN_MAX);
			const whatsapp = personenLesen(d.whatsapp).filter(x => erwaehnt.includes(x));
			const body = { p_mitglied: wer, p_chat: chat, p_text: t, p_erwaehnt: erwaehnt, p_whatsapp: whatsapp };
			// Antwort auf eine Nachricht: nur mitschicken, wenn gesetzt (sonst bleibt der Aufruf wie vor team_chat_reaktionen.sql)
			const antw = Number(d.antwort_auf);
			if (Number.isSafeInteger(antw) && antw > 0) body.p_antwort_auf = antw;
			return { aktion: 'rpc', was: aktion, fn: 'team_chat_senden', body };
		}
		if (aktion === 'bearbeiten') {
			// Nur der Autor darf bearbeiten und nur 24 Stunden lang: Das prüft die Datenbank (team_chat_bearbeiten), hier nur die Form
			const nr = Number(d.nachricht_id);
			if (!Number.isSafeInteger(nr) || nr < 1) return C.fehler(400, 'Diese Nachricht gibt es nicht.');
			const t = text(d.text, C.TEXT_MAX + 1);
			if (!t.trim()) return C.fehler(400, 'Die Nachricht ist leer.');
			if (t.length > C.TEXT_MAX) return C.fehler(400, 'Die Nachricht ist zu lang (höchstens ' + C.TEXT_MAX + ' Zeichen).');
			const erwaehnt = personenLesen(d.erwaehnt).slice(0, C.PERSONEN_MAX);
			return { aktion: 'rpc', was: aktion, fn: 'team_chat_bearbeiten', body: { p_mitglied: wer, p_chat: chat, p_nachricht_id: nr, p_text: t, p_erwaehnt: erwaehnt } };
		}
		if (aktion === 'reagieren') {
			const nr = Number(d.nachricht_id);
			if (!Number.isSafeInteger(nr) || nr < 1) return C.fehler(400, 'Diese Nachricht gibt es nicht.');
			const emoji = String(d.emoji || '');
			if (!C.REAKTIONEN.includes(emoji)) return C.fehler(400, 'Diesen Smiley gibt es hier nicht.');
			return { aktion: 'rpc', was: aktion, fn: 'team_chat_reagieren', body: { p_mitglied: wer, p_chat: chat, p_nachricht_id: nr, p_emoji: emoji } };
		}
		// aendern: nur bekannte Felder, jedes für sich optional
		const a = {};
		if (typeof d.titel === 'string') a.titel = text(d.titel, 80).trim();
		if (d.projekt !== undefined) a.projekt = text(d.projekt, 120).trim();
		if (typeof d.ki_verlauf === 'boolean') a.ki_verlauf = d.ki_verlauf;
		if (d.hinzu !== undefined) a.hinzu = personenLesen(d.hinzu).slice(0, C.PERSONEN_MAX);
		if (d.weg !== undefined) a.weg = personenLesen(d.weg).slice(0, C.PERSONEN_MAX);
		if (!Object.keys(a).length) return C.fehler(400, 'Es gibt nichts zu ändern.');
		return { aktion: 'rpc', was: aktion, fn: 'team_chat_aendern', body: { p_mitglied: wer, p_chat: chat, p_aenderung: a } };
	}

	/** Datenbank-Auftrag zur Anfrage: SQL-Funktion mit benannten Parametern; Personenlisten sind text[]-Parameter (p_aenderung bleibt jsonb). */
	static auftrag(a, dataBase) {
		const body = { ...a.body };
		for (const k of ['p_mitglieder', 'p_erwaehnt', 'p_whatsapp']) if (Array.isArray(body[k])) body[k] = C_DataBase.liste(body[k]);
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
	 * Ohne eingerichtete Datenbank liefert „liste“ eine leere Liste (vorhanden: false), alles andere eine verständliche Meldung.
	 * Gesperrte oder nicht erreichbare Datenbank: Antwort wie überall (dataBase.fehlerAntwortVon, 503 mit grund).
	 * Fehler aus den SQL-Funktionen (raise exception) sind für Menschen geschrieben und gehen unverändert durch (400).
	 */
	static antwort(anfrage, e, dataBase) {
		const C = C_Chat;
		const was = anfrage && anfrage.was;
		const b = e && e.ok ? e.wert : null;
		if (e && e.ok && b && typeof b === 'object' && !Array.isArray(b)) {
			if (was === 'liste') {
				const chats = (Array.isArray(b.chats) ? b.chats : []).filter(c => c && C.ID.test(String(c.chat_id || '')));
				return { code: 200, antwort: { ok: true, vorhanden: true, chats } };
			}
			return { code: 200, antwort: Object.assign({ ok: true }, b) };
		}
		if (e && !e.ok && C.fehltDb(e)) {
			if (was === 'liste') return { code: 200, antwort: { ok: true, vorhanden: false, chats: [] } };
			if (was === 'bearbeiten') return { code: 503, antwort: { ok: false, fehler: C.BEARBEITEN_FEHLT } };
			if (was === 'reagieren' || (was === 'senden' && anfrage.body && anfrage.body.p_antwort_auf)) return { code: 503, antwort: { ok: false, fehler: C.REAKTIONEN_FEHLT } };
			return { code: 503, antwort: { ok: false, fehler: C.NICHT_EINGERICHTET } };
		}
		if (e && !e.ok) {
			const f = dataBase ? dataBase.fehlerAntwortVon(e) : null;
			if (f && f.antwort.grund !== 'datenbank_fehler') return { code: f.code, antwort: f.antwort };
			if (e.fehler && (e.code === 'P0001' || (f && !e.code))) return { code: 400, antwort: { ok: false, fehler: String(e.fehler).slice(0, 300) } };
		}
		return { code: 502, antwort: { ok: false, fehler: 'Der Chat ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal.' } };
	}
}

// Dateien im Team-Chat (Bilder, PDFs, Office, Text, Audio): Logik des n8n-Workflows „TEAM: Anhänge (Portal)“ (Webhook team-anhang,
// gebaut von team/n8n/bauen-chat-anhaenge.mjs) als Namespace-Klasse. Bis 02.12.2026: chat/lib/anhaenge.js.
// Kein Netz, kein Schlüssel, kein new URL(): läuft im n8n-Code-Knoten (eingebettet) und in Node (Tests, Testserver).
// Datenbank: supabase/team_chat_anhaenge.sql über C_DataBase; Dateien: Bereich „team-anhaenge“ (privat) über C_MedienSpeicher.
// Getestet: team/test/chat-anhaenge.test.mjs
//
// Ablauf je Anfrage { token, aktion, daten }:
//   1. mitgliedLesen(dataBase, token)                       → Leseauftrag „Mitglied prüfen“
//   2. anfrage(ich, aktion, daten)                          → { aktion: 'rpc', was, fn, body } oder { aktion: 'antwort', code, antwort }
//      auftrag(a, dataBase)                                 → Datenbank-Auftrag (SQL-Funktion team_anhang_*)
//   3. nachDb(a, e, medienSpeicher, dataBase)               → { aktion: 'antwort', … } | { aktion: 'upload', speicher } | { aktion: 'links', liste }
//   4a. upload: Speicher signiert die Upload-Adresse        → uploadAntwort(a, db, s, medienSpeicher)
//   4b. links:  je Datei zwei Lese-Adressen (ansehen, herunterladen) → linkAuftraege(liste, medienSpeicher, herunterladen) und linksAntwort(…)
// Aufräumen (täglich): aufraeumenAuftraege(liste, medienSpeicher) → je Datei ein Lösch-Auftrag → aufraeumenErledigt(…) → team_anhang_aufraeumen_fertig
//
// Der Browser lädt mit der signierten Upload-Adresse direkt in den privaten Bereich und liest mit signierten Links (60 Minuten).
// Er bekommt nie einen Schlüssel und nie den Pfad im Speicher als Dauer-Link.
export class C_ChatAnhaenge {
	static BUCKET       = 'team-anhaenge';
	static BEREICHE     = { 'team-anhaenge': { oeffentlich: false } };
	static MAX_BYTES    = 25 * 1024 * 1024;
	static JE_NACHRICHT = 10;
	static LINK_SEK     = 3600;
	static UPLOAD_SEK   = 7200;
	static AKTIONEN     = ['vorbereiten', 'senden', 'links', 'entfernen', 'wiederherstellen'];
	/** Erlaubte Endungen und ihr Typ. Dieselbe Liste (Typen) steht in supabase/team_chat_anhaenge.sql und docs/team/index.html. */
	static TYPEN = {
		jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', heic: 'image/heic', heif: 'image/heif',
		pdf: 'application/pdf',
		doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
		xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
		odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet', odp: 'application/vnd.oasis.opendocument.presentation',
		txt: 'text/plain', md: 'text/plain', csv: 'text/csv',   // Markdown als text/plain: der Browser zeigt es an, SQL-Liste und Bucket bleiben
		mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', weba: 'audio/webm', flac: 'audio/flac'
	};
	static ERLAUBT_TEXT = 'Erlaubt sind Bilder (jpg, png, webp, gif, heic), PDF, Word, Excel, PowerPoint, txt, md, csv und Audio.';
	/** Meldung, wenn Datenbank oder Workflow fehlen. Derselbe Text steht in docs/team/index.html (ANHANG_NICHT_EINGERICHTET). */
	static NICHT_EINGERICHTET = 'Dateien im Chat sind noch nicht eingerichtet. Wie das geht, steht im Repo N8N-Automation in der Datei chat/README.md, Abschnitt „Dateien im Chat“. Bitte gib Timo Bescheid.';
	static CHAT_ID   = /^chat_[a-f0-9]{8,40}$/;
	static ANHANG_ID = /^an_[a-f0-9]{16,40}$/;
	static PERSON_ID = /^[\w:.-]{1,80}$/;
	static TEXT_MAX  = 8000;

	static fehler(code, text) { return { aktion: 'antwort', code, antwort: { ok: false, fehler: text } }; }
	static text(v, n) { return String(v === null || v === undefined ? '' : v).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, n); }
	static liste(v, muster, max) {
		const aus = [];
		for (const e of (Array.isArray(v) ? v : [])) { const s = String(e === null || e === undefined ? '' : e).trim(); if (muster.test(s) && !aus.includes(s)) aus.push(s); }
		return aus.slice(0, max);
	}

	/** Typ einer Datei aus der Endung (der Browser meldet ihn oft gar nicht oder falsch, z. B. bei HEIC oder CSV). null = nicht erlaubt. */
	static typ(name) {
		const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || '').trim());
		return m ? (C_ChatAnhaenge.TYPEN[m[1].toLowerCase()] || null) : null;
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/** Zugang und Eingaben prüfen, Aufruf der Datenbank beschreiben. ich = Zeile aus team_mitglieder (oder null). */
	static anfrage(ich, aktion, daten) {
		const A = C_ChatAnhaenge;
		if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return A.fehler(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		if (ich.typ === 'agent' || ich.rolle === 'agent') return A.fehler(403, 'Agenten bekommen keine Dateien aus Chats.');
		const d = daten && typeof daten === 'object' && !Array.isArray(daten) ? daten : {};
		const wer = String(ich.mitglied_id);
		if (!A.AKTIONEN.includes(aktion)) return A.fehler(400, 'Unbekannte Aktion.');
		const chat = String(d.chat_id === null || d.chat_id === undefined ? '' : d.chat_id);
		if (!A.CHAT_ID.test(chat)) return A.fehler(400, 'Diesen Chat gibt es nicht.');
		if (aktion === 'vorbereiten') {
			const name = A.text(d.name, 400).replace(/[\\/]/g, '_').trim().slice(0, 180);
			if (!name) return A.fehler(400, 'Die Datei hat keinen Namen.');
			const mime = A.typ(name);
			if (!mime) return A.fehler(400, 'Diese Dateiart geht hier nicht. ' + A.ERLAUBT_TEXT);
			const groesse = Math.floor(Number(d.groesse) || 0);
			if (groesse < 1) return A.fehler(400, 'Die Datei ist leer.');
			if (groesse > A.MAX_BYTES) return A.fehler(400, 'Die Datei ist zu groß (höchstens 25 MB).');
			const mass = v => { const n = Math.floor(Number(v) || 0); return n >= 1 && n <= 20000 ? n : null; };
			return { aktion: 'rpc', was: aktion, fn: 'team_anhang_vorbereiten', body: { p_mitglied: wer, p_chat: chat, p_name: name, p_mime: mime, p_groesse: groesse, p_breite: mass(d.breite), p_hoehe: mass(d.hoehe) } };
		}
		if (aktion === 'senden') {
			const ids = A.liste(d.anhaenge, A.ANHANG_ID, A.JE_NACHRICHT + 1);
			if (!ids.length) return A.fehler(400, 'Es ist keine Datei angehängt.');
			if (ids.length > A.JE_NACHRICHT) return A.fehler(400, 'Höchstens ' + A.JE_NACHRICHT + ' Dateien je Nachricht.');
			const t = A.text(d.text, A.TEXT_MAX + 1);
			if (t.length > A.TEXT_MAX) return A.fehler(400, 'Die Nachricht ist zu lang (höchstens ' + A.TEXT_MAX + ' Zeichen).');
			const erwaehnt = A.liste(d.erwaehnt, A.PERSON_ID, 50);
			const whatsapp = A.liste(d.whatsapp, A.PERSON_ID, 50).filter(x => erwaehnt.includes(x));
			const antw = Number(d.antwort_auf);
			return { aktion: 'rpc', was: aktion, fn: 'team_anhang_senden', body: { p_mitglied: wer, p_chat: chat, p_text: t, p_anhaenge: ids, p_erwaehnt: erwaehnt, p_whatsapp: whatsapp, p_antwort_auf: Number.isSafeInteger(antw) && antw > 0 ? antw : null } };
		}
		if (aktion === 'links') {
			const ids = A.liste(d.anhaenge, A.ANHANG_ID, 60);
			if (!ids.length) return { aktion: 'antwort', code: 200, antwort: { ok: true, links: [], gueltig_sek: A.LINK_SEK } };
			return { aktion: 'rpc', was: aktion, fn: 'team_anhang_links', body: { p_mitglied: wer, p_chat: chat, p_ids: ids } };
		}
		// entfernen | wiederherstellen
		const id = String(d.anhang_id || '');
		if (!A.ANHANG_ID.test(id)) return A.fehler(400, 'Diese Datei gibt es nicht.');
		return { aktion: 'rpc', was: aktion, fn: 'team_anhang_entfernen', body: { p_mitglied: wer, p_chat: chat, p_anhang_id: id, p_zurueck: aktion === 'wiederherstellen' } };
	}

	/** Datenbank-Auftrag zur Anfrage: SQL-Funktion mit benannten Parametern; ID- und Personenlisten sind text[]-Parameter. */
	static auftrag(a, dataBase) {
		const body = { ...a.body };
		for (const k of ['p_anhaenge', 'p_erwaehnt', 'p_whatsapp', 'p_ids']) if (Array.isArray(body[k])) body[k] = C_DataBase.liste(body[k]);
		return dataBase.funktion(a.fn, body);
	}

	/** Datenbank noch nicht eingerichtet: Funktion oder Tabelle fehlt (Supabase: PGRST202/404, PostgreSQL: 42883/42P01). */
	static fehltDb(e) {
		const code = String((e && e.code) || '');
		return ['PGRST202', '42P01', '42883'].includes(code) || (e && e.status === 404 && !code) ||
			/Could not find the function|function .* does not exist|relation .* does not exist/i.test(String((e && e.fehler) || ''));
	}

	/**
	 * Antwort der Datenbank auswerten (e = dataBase.ergebnis …). Bei vorbereiten den Upload-Auftrag an den Speicher festlegen,
	 * bei links die Liste der Dateien, für die je zwei Lese-Adressen signiert werden.
	 */
	static nachDb(a, e, medienSpeicher, dataBase) {
		const A = C_ChatAnhaenge;
		const was = a && a.was;
		const b = e && e.ok ? e.wert : null;
		if (e && e.ok && b && typeof b === 'object' && !Array.isArray(b)) {
			if (was === 'vorbereiten') {
				if (!b.pfad || !b.anhang_id) return A.fehler(502, 'Die Datenbank hat keinen Speicherplatz vergeben. Bitte noch einmal versuchen.');
				return { aktion: 'upload', db: { anhang_id: b.anhang_id, mime: b.mime }, speicher: medienSpeicher.uploadAdresseHolen(A.BUCKET, b.pfad) };
			}
			if (was === 'links') {
				const liste = (Array.isArray(b.anhaenge) ? b.anhaenge : []).filter(x => x && x.pfad && A.ANHANG_ID.test(String(x.anhang_id || '')))
					.map(x => ({ anhang_id: x.anhang_id, name: x.name, mime: x.mime, pfad: x.pfad }));
				if (!liste.length) return { aktion: 'antwort', code: 200, antwort: { ok: true, links: [], gueltig_sek: A.LINK_SEK } };
				return { aktion: 'links', liste };
			}
			return { aktion: 'antwort', code: 200, antwort: Object.assign({ ok: true }, b) };
		}
		if (e && !e.ok && A.fehltDb(e)) return A.fehler(503, A.NICHT_EINGERICHTET);
		if (e && !e.ok) {
			const f = dataBase ? dataBase.fehlerAntwortVon(e) : null;
			if (f && f.antwort.grund !== 'datenbank_fehler') return { aktion: 'antwort', code: f.code, antwort: f.antwort };
			if (e.fehler && (e.code === 'P0001' || (f && !e.code))) return A.fehler(400, String(e.fehler).slice(0, 300));
		}
		return A.fehler(502, 'Dateien sind gerade nicht erreichbar. Bitte versuch es gleich noch einmal.');
	}

	/** Antwort ans Portal nach dem Signieren der Upload-Adresse. s = medienSpeicher.ergebnis(…). */
	static uploadAntwort(n, s, medienSpeicher) {
		if (!s || !s.ok || !s.url) return { code: 502, antwort: { ok: false, fehler: 'Der Dateispeicher hat keine Upload-Adresse ausgestellt' + (s && s.fehler ? ': ' + String(s.fehler).slice(0, 160) : '.') + ' Bitte noch einmal versuchen.' } };
		return { code: 200, antwort: { ok: true, anhang_id: n.db.anhang_id, mime: n.db.mime, url: s.url, kopf: medienSpeicher.uploadKopf(), gueltig_sek: C_ChatAnhaenge.UPLOAD_SEK } };
	}

	/**
	 * Je Datei ein Lese-Auftrag. herunterladen: mit Dateinamen, damit der Browser speichert statt anzeigt.
	 * Ansehen: Originalname als Anzeigename, damit „Speichern“ im PDF-/Bild-Viewer nicht den Pfadnamen (Umlaute → _) vorschlägt.
	 */
	static linkAuftraege(liste, medienSpeicher, herunterladen) {
		const A = C_ChatAnhaenge;
		return (liste || []).map(x => {
			const name = x.name || 'datei';
			const speicher = herunterladen
				? medienSpeicher.leseAdresseHolen(A.BUCKET, x.pfad, A.LINK_SEK, name)
				: medienSpeicher.leseAdresseHolen(A.BUCKET, x.pfad, A.LINK_SEK, undefined, name);
			return { anhang_id: x.anhang_id, speicher };
		});
	}

	/**
	 * Links zusammenstellen. liste = Dateien aus nachDb; ansehen/laden = je Datei medienSpeicher.ergebnis(…) in derselben Reihenfolge.
	 * Dateien ohne Adresse (z. B. im Speicher nicht gefunden) fehlen in der Antwort, wie bisher.
	 */
	static linksAntwort(liste, ansehen, laden) {
		const links = [];
		(liste || []).forEach((x, i) => {
			const s = ansehen[i], d = laden[i];
			if (!s || !s.ok || !s.url) return;
			links.push({ anhang_id: x.anhang_id, name: x.name, mime: x.mime, url: s.url, download: d && d.ok && d.url ? d.url : s.url });
		});
		return { code: 200, antwort: { ok: true, links, gueltig_sek: C_ChatAnhaenge.LINK_SEK } };
	}

	/** Aufräumlauf: aus der Liste der Datenbank (team_anhang_aufraeumen_liste) je Datei ein Lösch-Auftrag an den Speicher. */
	static aufraeumenAuftraege(liste, medienSpeicher) {
		const A = C_ChatAnhaenge;
		const L = (Array.isArray(liste) ? liste : []).filter(x => x && x.pfad && A.ANHANG_ID.test(String(x.anhang_id || '')));
		const auftraege = [];
		// Ein Pfad, den der Speicher ablehnt (kommt aus der Datenbank praktisch nicht vor), wird übersprungen
		for (const x of L) {
			try { auftraege.push({ anhang_id: x.anhang_id, speicher: medienSpeicher.loeschen(A.BUCKET, x.pfad) }); } catch (e) { /* überspringen */ }
		}
		return auftraege;
	}

	/**
	 * Welche Dateien sind weg? ergebnisse = je Auftrag medienSpeicher.ergebnis(…), in derselben Reihenfolge.
	 * Auch Dateien, die nie fertig hochgeladen wurden (Speicher: nicht gefunden), zählen als erledigt.
	 */
	static aufraeumenErledigt(auftraege, ergebnisse) {
		const ids = [], offen = [];
		(auftraege || []).forEach((a, i) => {
			const r = ergebnisse[i];
			if (r && (r.ok || r.status === 404 || r.status === 400)) ids.push(a.anhang_id);
			else offen.push({ anhang_id: a.anhang_id, fehler: r ? r.fehler : 'keine Antwort' });
		});
		return { ids, offen };
	}
}

// WhatsApp-Inbox im Team-Portal (Namespace-Klasse, bis 04.12.2026 kommunikation/lib/inbox.js): Gespräche auflisten, Verlauf lesen,
// als Mensch antworten (nur im 24-Stunden-Fenster), Bot an/aus, erledigt, automatische WhatsApp zu einer Aufgabe abwählen.
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: WhatsApp-Inbox (Portal)“ (Webhook team-inbox bzw. team-inbox-pg,
// gebaut von team/n8n/bauen-wa-inbox.mjs). Datenbank über C_DataBase (Tabellen kom_konversationen, kom_nachrichten,
// kom_benachrichtigungen; Funktionen kom_ausgang, kom_modus_setzen). Gesendet wird über die WhatsApp Cloud API (HTTP-Knoten).
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/wa-inbox.test.mjs
//
// Ablauf je Anfrage { token, aktion, daten }:
//   1. C_WhatsAppInbox.mitgliedLesen(dataBase, token)      → Leseauftrag „Mitglied prüfen“
//   2. C_WhatsAppInbox.anfrage(ich, aktion, daten)         → { aktion, … } oder { aktion: 'fehler', code, antwort }
//   3. C_WhatsAppInbox.auftraege(dataBase, a, jetzt)       → Datenbank-Aufträge der Aktion (a.db.<name>)
//   4. Datenbank-Knoten, dann liste / verlauf / sendenPruefen … → { code, antwort } fürs Portal
export class C_WhatsAppInbox {
	static ROLLEN    = ['admin', 'dozent', 'vertrieb'];
	static AKTIONEN  = ['liste', 'verlauf', 'senden', 'modus', 'status'];
	static FENSTER_MS = 24 * 60 * 60 * 1000;
	static fehler(code, text) { return { aktion: 'fehler', code, antwort: { ok: false, fehler: text } }; }

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'name', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/** Anfrage aus dem Portal prüfen. ich = Zeile aus team_mitglieder (oder null). */
	static anfrage(ich, aktion, daten) {
		const I = C_WhatsAppInbox;
		const d = daten && typeof daten === 'object' ? daten : {};
		if (!ich || !ich.mitglied_id || ich.status === 'gesperrt' || ich.typ === 'agent') return I.fehler(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		// Automatische WhatsApp zu einer Aufgabe abwählen: darf jedes aktive Teammitglied (wer zuweist, entscheidet).
		if (aktion === 'benachrichtigung_aus') {
			const aid = String(d.aufgabe_id || '');
			if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(aid)) return I.fehler(400, 'Aufgabe nicht gefunden.');
			return { aktion, aufgabe_id: aid, wer: 'mitglied:' + ich.mitglied_id, mitglied_id: ich.mitglied_id };
		}
		if (!I.ROLLEN.includes(ich.rolle)) return I.fehler(403, 'Die WhatsApp-Inbox sehen Timo, die Dozenten und das Vertriebsteam.');
		if (!I.AKTIONEN.includes(aktion)) return I.fehler(400, 'Unbekannte Aktion.');
		const konv = String(d.konversation_id || '');
		if (aktion !== 'liste' && !/^(wa|ig|web):[A-Za-z0-9_.-]{3,80}$/.test(konv)) return I.fehler(400, 'Gespräch nicht gefunden.');
		const r = { aktion, konversation_id: konv, wer: 'mitglied:' + ich.mitglied_id, mitglied_id: ich.mitglied_id, name: ich.name || '' };
		if (aktion === 'senden') r.text = String(d.text || '').replace(/\r\n/g, '\n').trim();
		if (aktion === 'modus') r.modus = d.modus === 'ki' ? 'ki' : 'mensch';
		if (aktion === 'status') r.status = d.status === 'erledigt' ? 'erledigt' : 'offen';
		return r;
	}

	/**
	 * Datenbank-Aufträge zur geprüften Anfrage (ohne „fehler“). Ergebnis: { <name>: Auftrag } für die Datenbank-Knoten des Zweigs.
	 *   liste:   konv (Gespräche), nachr (letzte Nachrichten)      verlauf: konv, nachr      senden: konv
	 *   modus:   modus (kom_modus_setzen)     status: status (Zeile ändern)     benachrichtigung_aus: abwahl (Warteschlange)
	 */
	static auftraege(dataBase, a, jetzt = new Date()) {
		const k = a.konversation_id;
		switch (a.aktion) {
			case 'liste': return {
				konv: dataBase.lesen('kom_konversationen', { spalten: ['konversation_id', 'kanal', 'kontakt_extern', 'kontakt_name', 'telefon_e164', 'marke', 'modus', 'status', 'zugewiesen', 'zusammenfassung', 'letzte_kunde_am', 'erstellt'], sortierung: ['geaendert desc'], limit: 200 }),
				nachr: dataBase.lesen('kom_nachrichten', { spalten: ['konversation_id', 'richtung', 'absender', 'typ', 'text', 'zeit'], sortierung: ['zeit desc'], limit: 1000 })
			};
			case 'verlauf': return {
				konv: dataBase.lesen('kom_konversationen', { wo: [['konversation_id', '=', k]] }),
				nachr: dataBase.lesen('kom_nachrichten', { spalten: ['nachricht_id', 'richtung', 'absender', 'typ', 'text', 'status', 'zeit'], wo: [['konversation_id', '=', k]], sortierung: ['zeit asc'], limit: 400 })
			};
			case 'senden': return {
				konv: dataBase.lesen('kom_konversationen', { spalten: ['konversation_id', 'kanal', 'kontakt_extern', 'letzte_kunde_am'], wo: [['konversation_id', '=', k]] })
			};
			case 'modus': return { modus: dataBase.funktion('kom_modus_setzen', { p_konversation: k, p_modus: a.modus, p_wer: a.wer }) };
			case 'status': return { status: dataBase.aendernWo('kom_konversationen', [['konversation_id', '=', k]], { status: a.status, geaendert: jetzt.toISOString() }) };
			case 'benachrichtigung_aus': return { abwahl: dataBase.aendernWo('kom_benachrichtigungen', [['status', '=', 'offen'], ['aufgabe_id', '=', a.aufgabe_id]], { status: 'uebersprungen', fehler: 'im Portal abgewählt von ' + a.wer }) };
		}
		return {};
	}

	/** Kurztext einer Nachricht für Liste und Verlauf. */
	static nachrichtKurz(n) {
		const t = String((n && n.text) || '').trim();
		const typ = (n && n.typ) || 'text';
		if (typ === 'text' || typ === 'interactive' || typ === 'button') return t;
		const art = { image: '📷 Bild', audio: '🎤 Sprachnachricht', video: '🎬 Video', document: '📄 Dokument', sticker: 'Sticker', location: '📍 Standort', contacts: 'Kontakt', reaction: 'Reaktion' }[typ] || 'Nachricht';
		return art + (t ? ': ' + t : '');
	}

	/** Ist das 24-Stunden-Fenster offen (freie Antworten erlaubt)? */
	static fensterOffen(letzteKundeAm, jetzt) {
		const t = Date.parse(letzteKundeAm || '');
		if (!t) return false;
		return (Number(jetzt) || Date.now()) - t < C_WhatsAppInbox.FENSTER_MS;
	}

	/** Gesprächsliste: Konversationen + letzte Nachrichten (neueste zuerst) → sortierte Liste. */
	static liste(konvs, nachrichten, jetzt) {
		const I = C_WhatsAppInbox;
		const letzte = {}, ungelesen = {}, gesehenAus = {};
		for (const n of nachrichten || []) {
			if (!n || !n.konversation_id) continue;
			const k = n.konversation_id;
			if (!letzte[k]) letzte[k] = n;
			if (n.richtung === 'aus') gesehenAus[k] = true;
			else if (!gesehenAus[k]) ungelesen[k] = (ungelesen[k] || 0) + 1;   // Kundennachrichten seit unserer letzten Antwort
		}
		return (konvs || []).filter(c => c && c.konversation_id).map(c => {
			const l = letzte[c.konversation_id];
			return {
				id: c.konversation_id, kanal: c.kanal, name: c.kontakt_name || '', telefon: c.telefon_e164 || (c.kanal === 'whatsapp' ? '+' + c.kontakt_extern : ''),
				marke: c.marke, modus: c.modus, status: c.status, zugewiesen: c.zugewiesen || null, zusammenfassung: c.zusammenfassung || '',
				fenster: I.fensterOffen(c.letzte_kunde_am, jetzt), letzte_kunde_am: c.letzte_kunde_am || null,
				letzte: l ? { text: I.nachrichtKurz(l).slice(0, 140), richtung: l.richtung, absender: l.absender, zeit: l.zeit } : null,
				zeit: (l && l.zeit) || c.letzte_kunde_am || c.erstellt || '',
				offen: c.modus === 'mensch' && c.status !== 'erledigt' ? (ungelesen[c.konversation_id] || 0) : 0,
				wartet: (ungelesen[c.konversation_id] || 0)
			};
		}).sort((a, b) => String(b.zeit).localeCompare(String(a.zeit)));
	}

	/** Verlauf einer Konversation (aufsteigend) für das Chatfenster. */
	static verlauf(konv, nachrichten, jetzt) {
		const I = C_WhatsAppInbox;
		const c = konv || {};
		return {
			gespraech: { id: c.konversation_id, kanal: c.kanal, name: c.kontakt_name || '', telefon: c.telefon_e164 || (c.kanal === 'whatsapp' && c.kontakt_extern ? '+' + c.kontakt_extern : ''), marke: c.marke, modus: c.modus, status: c.status, zusammenfassung: c.zusammenfassung || '', fenster: I.fensterOffen(c.letzte_kunde_am, jetzt), letzte_kunde_am: c.letzte_kunde_am || null },
			nachrichten: (nachrichten || []).filter(n => n && n.nachricht_id).map(n => ({ id: n.nachricht_id, richtung: n.richtung, absender: n.absender, typ: n.typ, text: I.nachrichtKurz(n), status: n.status, zeit: n.zeit }))
		};
	}

	/** Darf diese Antwort aus dem Portal raus? Liefert den Cloud-API-Body. */
	static sendenPruefen(konv, text, jetzt) {
		if (!konv || !konv.konversation_id) return { ok: false, fehler: 'Gespräch nicht gefunden.' };
		if (konv.kanal !== 'whatsapp') return { ok: false, fehler: 'Antworten aus dem Portal gehen bisher nur bei WhatsApp. Instagram bitte in der Instagram-App beantworten.' };
		if (!text) return { ok: false, fehler: 'Die Nachricht ist leer.' };
		if (text.length > 4000) return { ok: false, fehler: 'Die Nachricht ist zu lang (höchstens 4000 Zeichen).' };
		if (!C_WhatsAppInbox.fensterOffen(konv.letzte_kunde_am, jetzt)) return { ok: false, fehler: 'Die letzte Nachricht des Kontakts ist älter als 24 Stunden. WhatsApp erlaubt dann nur genehmigte Vorlagen, freie Antworten sind gesperrt.' };
		return { ok: true, wa_body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: String(konv.kontakt_extern), type: 'text', text: { preview_url: true, body: text } } };
	}

	/** Antwort der Cloud API (HTTP-Knoten mit voller Antwort) auswerten: { ok, nachricht_id } oder { ok: false, code, antwort }. */
	static versandAuswerten(r) {
		const http = r || {};
		const code = Number(http.statusCode || 0), b = http.body || {};
		const id = b.messages && b.messages[0] && b.messages[0].id;
		if (code >= 200 && code < 300 && id) return { ok: true, nachricht_id: String(id) };
		const f = b.error || {};
		const hinweis = f.code === 131047 ? 'Das 24-Stunden-Fenster ist abgelaufen, freie Antworten sind gesperrt.' : (f.message || 'WhatsApp hat die Nachricht nicht angenommen.');
		return { ok: false, code: 502, antwort: { ok: false, fehler: 'Nicht gesendet: ' + hinweis } };
	}

	/** Gesendete Nachricht ablegen (kom_ausgang pausiert dabei den Bot in diesem Gespräch). */
	static ausgangAuftrag(dataBase, a, nachricht_id) {
		return dataBase.funktion('kom_ausgang', { p: { konversation_id: a.konversation_id, nachricht_id, absender: a.wer, typ: 'text', text: a.text, status: 'gesendet' } });
	}

	/** Antwort nach dem Senden. Scheitert nur das Ablegen, ist die Nachricht trotzdem draußen (Hinweis statt Fehler). */
	static gesendetAntwort(a, nachricht_id, abgelegt, jetzt = new Date()) {
		return { code: 200, antwort: { ok: true, nachricht: { id: nachricht_id, richtung: 'aus', absender: a.wer, typ: 'text', text: a.text, status: 'gesendet', zeit: jetzt.toISOString() },
			hinweis: abgelegt ? 'Gesendet. Der Bot pausiert in diesem Gespräch, bis du ihn wieder einschaltest.' : 'Gesendet, aber nicht im Verlauf gespeichert (Datenbank). Der Bot ist in diesem Gespräch eventuell noch aktiv.' } };
	}
}

// WhatsApp-Vorlage senden (Namespace-Klasse): freigegebene Meta-Vorlage an ein WhatsApp-Gespräch schicken, dessen 24-Stunden-Fenster zu ist.
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: WhatsApp-Vorlage senden (App)“ (Webhook team-inbox-vorlage bzw. team-inbox-vorlage-pg,
// gebaut von team/n8n/bauen-wa-vorlage.mjs); aufgerufen vom Team-Portal (Register WhatsApp) und von der Handy-App.
// Bis 04.12.2026 stand die Logik nur im Live-Workflow (OsLyyXUA3G4WyETH); hier unverändert übernommen. Neu: Klappt nach dem Senden das
// Ablegen im Verlauf nicht, meldet der Workflow trotzdem „gesendet“ (mit Hinweis), statt mit einem Fehler abzubrechen – sonst würde doppelt gesendet.
// Datenbank über C_DataBase (team_mitglieder, kom_konversationen; Funktion kom_ausgang). Keine Abhängigkeiten, kein Netz, kein Schlüssel,
// kein new URL(), kein require. Getestet: team/test/wa-vorlage.test.mjs
//
// Ablauf je Anfrage { token, aktion: 'vorlage', daten: { konversation_id, vorlage, werte } }:
//   1. C_WhatsAppVorlage.eingang(body), mitgliedLesen(dataBase, token)  → „Mitglied prüfen“
//   2. C_WhatsAppVorlage.pruefen(ich, eingang)                          → { ok, konversation_id, vorlage, werte, text, wer } oder { ok: false, code, antwort }
//   3. C_WhatsAppVorlage.gespraechLesen(dataBase, konv) → nachrichtBauen(a, gespräch) → { ok, wa_body }
//   4. HTTP „WhatsApp senden“ → versandAuswerten(r) → ausgangAuftrag(dataBase, a, nachricht_id) → gesendetAntwort(a, id, abgelegt)
export class C_WhatsAppVorlage {
	// Freigegebene Vorlagen: Zahl der Felder und Text (wie bei Meta, im Portal und in der Handy-App)
	static VORLAGEN = {
		rueckfrage_offen: { n: 2, text: w => 'Hallo ' + w[0] + ', zu deiner Anfrage bei der Momentum KI Akademie zum Thema ' + w[1] + ' haben wir noch eine Rückfrage. Antworte kurz auf diese Nachricht, dann machen wir direkt weiter.' },
		nachfassen_interesse: { n: 3, text: w => 'Hallo ' + w[0] + ', du hast uns am ' + w[1] + ' wegen ' + w[2] + ' geschrieben. Wir haben dazu noch keine Antwort von dir gehört. Möchtest du, dass wir dir dazu weiterhelfen? Antworte mit Ja oder Nein.' },
		termin_angebot: { n: 2, text: w => 'Hallo ' + w[0] + ', zu deiner Anfrage zum Thema ' + w[1] + ' würden wir gern kurz mit dir telefonieren. Antworte mit einem Wunschtermin, zum Beispiel Dienstag, 10 Uhr. Dann bestätigen wir dir den Termin.' }
	};
	static ROLLEN = ['admin', 'dozent', 'vertrieb'];

	/** Body des Webhooks → { token (hex oder „ungueltig“), aktion, daten }. */
	static eingang(body) {
		let b = body || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const t = String(b.token || '');
		return { token: /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig', aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {} };
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token. */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'name', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/** Zugang und Vorlage prüfen. ich = Zeile aus team_mitglieder (oder null), e = Ergebnis von eingang(). */
	static pruefen(ich, e) {
		const V = C_WhatsAppVorlage;
		const raus = (code, fehler) => ({ ok: false, code, antwort: { ok: false, fehler } });
		if (!ich || ich.status === 'gesperrt' || ich.typ === 'agent') return raus(401, 'Dein Zugang ist ungültig. Bitte melde dich neu an.');
		if (!V.ROLLEN.includes(ich.rolle)) return raus(403, 'Die WhatsApp-Inbox sehen Timo, die Dozenten und das Vertriebsteam.');
		if (e.aktion !== 'vorlage') return raus(400, 'Unbekannte Aktion.');
		const d = e.daten || {};
		const konv = String(d.konversation_id || '');
		if (!/^wa:[A-Za-z0-9_.-]{3,80}$/.test(konv)) return raus(400, 'Vorlagen gehen nur bei WhatsApp-Gesprächen.');
		const v = V.VORLAGEN[String(d.vorlage || '')];
		if (!v) return raus(400, 'Diese Vorlage gibt es nicht.');
		const werte = (Array.isArray(d.werte) ? d.werte : []).map(x => String(x || '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim());
		if (werte.length !== v.n || werte.some(x => x.length < 1 || x.length > 60)) return raus(400, 'Bitte alle Felder der Vorlage ausfüllen (je höchstens 60 Zeichen).');
		return { ok: true, konversation_id: konv, vorlage: String(d.vorlage), werte, text: v.text(werte), wer: 'mitglied:' + ich.mitglied_id };
	}

	/** Leseauftrag „Gespräch laden“. */
	static gespraechLesen(dataBase, konv) {
		return dataBase.lesen('kom_konversationen', { spalten: ['konversation_id', 'kanal', 'kontakt_extern'], wo: [['konversation_id', '=', konv]] });
	}

	/** Nachricht für die Cloud API bauen. a = Ergebnis von pruefen(), k = Gespräch (oder null). */
	static nachrichtBauen(a, k) {
		if (!k) return { ok: false, code: 404, antwort: { ok: false, fehler: 'Gespräch nicht gefunden.' } };
		if (k.kanal !== 'whatsapp' || !/^[0-9]{8,15}$/.test(String(k.kontakt_extern || ''))) return { ok: false, code: 400, antwort: { ok: false, fehler: 'Vorlagen gehen nur bei WhatsApp-Gesprächen.' } };
		const wa_body = { messaging_product: 'whatsapp', to: String(k.kontakt_extern), type: 'template', template: { name: a.vorlage, language: { code: 'de' }, components: [{ type: 'body', parameters: a.werte.map(t => ({ type: 'text', text: t })) }] } };
		return { ok: true, wa_body };
	}

	/** Antwort der Cloud API (volle Antwort) → { ok, nachricht_id } oder { ok: false, code: 502, antwort }. */
	static versandAuswerten(r) {
		r = r || {};
		const code = Number(r.statusCode || 0), b = r.body || {};
		const id = b.messages && b.messages[0] && b.messages[0].id;
		if (code >= 200 && code < 300 && id) return { ok: true, nachricht_id: String(id) };
		const f = b.error || {};
		const hinweis = f.code === 132001 ? 'Diese Vorlage ist bei Meta (noch) nicht freigegeben.' : (f.message || 'WhatsApp hat die Vorlage nicht angenommen.');
		return { ok: false, code: 502, antwort: { ok: false, fehler: 'Nicht gesendet: ' + hinweis } };
	}

	/** Gesendete Vorlage im Verlauf ablegen (kom_ausgang pausiert dabei den Bot in diesem Gespräch). */
	static ausgangAuftrag(dataBase, a, nachricht_id) {
		return dataBase.funktion('kom_ausgang', { p: { konversation_id: a.konversation_id, nachricht_id, absender: a.wer, typ: 'text', text: a.text, status: 'gesendet' } });
	}

	/** Antwort fürs Portal nach dem Senden. */
	static gesendetAntwort(a, nachricht_id, abgelegt, jetzt = new Date()) {
		return { code: 200, antwort: { ok: true, nachricht: { id: nachricht_id, richtung: 'aus', absender: a.wer, typ: 'text', text: a.text, status: 'gesendet', zeit: jetzt.toISOString() },
			hinweis: abgelegt ? 'Vorlage gesendet. Sobald die Person antwortet, kannst du wieder frei schreiben.' : 'Vorlage gesendet, aber nicht im Verlauf gespeichert (Datenbank). Bitte nicht noch einmal senden.' } };
	}
}

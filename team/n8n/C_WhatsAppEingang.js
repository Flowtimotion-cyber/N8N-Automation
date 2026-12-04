// WhatsApp-Eingang (Namespace-Klasse, bis 04.12.2026 kommunikation/lib/whatsapp.js): Webhook der WhatsApp Cloud API in ein einheitliches
// Format bringen (Nachrichten und Statusmeldungen) und die Datenbank-Aufträge dazu festlegen.
// Läuft in den Code-Knoten des n8n-Workflows „KOM: WhatsApp Eingang (Workflow A)“ (Webhook wa-eingang bzw. wa-eingang-pg,
// gebaut von team/n8n/bauen-wa-eingang.mjs) und in Node (Tests). Die Signatur prüft die Datenbank (kom_wa_signatur_ok mit dem
// App-Secret aus kom_einstellungen), nicht dieser Code; das Secret erscheint nie in einer n8n-Ausführung.
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/wa-eingang.test.mjs
//
// Ablauf:
//   GET  (Meta richtet den Webhook ein): C_WhatsAppEingang.verifyAuftrag(dataBase, token) → kom_wa_verify_ok → hub.challenge oder 403
//   POST (Nachrichten, Status): Rohdaten + Signatur → signaturAuftrag (kom_wa_signatur_ok) → 200 an Meta (sonst 401)
//        → normalisiere(body, phoneNumberId, jetzt) → je Nachricht eingangAuftrag (kom_eingang, idempotent über wamid),
//          je Status statusAuftrag (kom_status) → neue Nachrichten gehen an Workflow B
export class C_WhatsAppEingang {
	static TYPEN_MIT_MEDIEN = ['image', 'audio', 'video', 'document', 'sticker'];
	static STATUS = { sent: 'gesendet', delivered: 'zugestellt', read: 'gelesen', failed: 'fehlgeschlagen' };

	/** wa_id (nur Ziffern, mit Ländervorwahl) → E.164 mit „+“. Ungültiges → null. */
	static e164(waId) {
		const z = String(waId || '').replace(/\D/g, '');
		return z.length >= 8 && z.length <= 15 ? '+' + z : null;
	}

	/** Unix-Sekunden von Meta → ISO-Zeit. Fehlt der Wert, gilt die Empfangszeit. */
	static zeit(sekunden, jetzt) {
		const n = Number(sekunden);
		return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : new Date(jetzt || Date.now()).toISOString();
	}

	/** Text und Medien einer eingehenden Nachricht lesen, je nach Typ. */
	static inhalt(m) {
		const typ = String(m.type || 'unsupported');
		if (typ === 'text') return { typ, text: String((m.text && m.text.body) || ''), medien: null };
		if (typ === 'interactive') {
			const i = m.interactive || {};
			const r = i.button_reply || i.list_reply || i.nfm_reply || {};
			return { typ, text: String(r.title || r.body || ''), medien: { auswahl_id: r.id || null, art: i.type || null } };
		}
		if (typ === 'button') return { typ, text: String((m.button && m.button.text) || ''), medien: { payload: (m.button && m.button.payload) || null } };
		if (C_WhatsAppEingang.TYPEN_MIT_MEDIEN.includes(typ)) {
			const d = m[typ] || {};
			return { typ, text: String(d.caption || ''), medien: { id: d.id || null, mime_type: d.mime_type || null, dateiname: d.filename || null, sha256: d.sha256 || null } };
		}
		if (typ === 'location') {
			const l = m.location || {};
			return { typ, text: [l.name, l.address].filter(Boolean).join(', '), medien: { lat: l.latitude, lon: l.longitude } };
		}
		if (typ === 'reaction') return { typ, text: String((m.reaction && m.reaction.emoji) || ''), medien: { auf: (m.reaction && m.reaction.message_id) || null } };
		if (typ === 'contacts') return { typ, text: '[Kontakt geteilt]', medien: { anzahl: Array.isArray(m.contacts) ? m.contacts.length : 0 } };
		return { typ: 'unsupported', text: '', medien: { original_typ: typ } };
	}

	/** Click-to-WhatsApp-Referral nur übernehmen, wenn Meta es wirklich mitschickt (keine erfundene Attribution). */
	static quelle(m) {
		const r = m && m.referral;
		if (!r || typeof r !== 'object') return null;
		const q = {};
		for (const k of ['source_type', 'source_id', 'source_url', 'headline', 'ctwa_clid']) if (r[k]) q[k] = String(r[k]);
		return Object.keys(q).length ? q : null;
	}

	/**
	 * Webhook-Body → { nachrichten, status, ignoriert }.
	 * Nur Änderungen für die eigene Nummer (phoneNumberId) werden übernommen; alles andere zählt als ignoriert.
	 */
	static normalisiere(body, phoneNumberId, jetzt) {
		const W = C_WhatsAppEingang;
		const out = { nachrichten: [], status: [], ignoriert: 0 };
		if (!body || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) { out.ignoriert++; return out; }
		for (const e of body.entry) {
			for (const c of (e && Array.isArray(e.changes) ? e.changes : [])) {
				const v = (c && c.value) || {};
				const nummer = v.metadata && String(v.metadata.phone_number_id || '');
				if (!c || c.field !== 'messages' || !nummer || (phoneNumberId && nummer !== String(phoneNumberId))) { out.ignoriert++; continue; }
				const namen = {};
				for (const k of (Array.isArray(v.contacts) ? v.contacts : [])) if (k && k.wa_id) namen[String(k.wa_id)] = (k.profile && k.profile.name) || null;
				for (const m of (Array.isArray(v.messages) ? v.messages : [])) {
					if (!m || !m.id || !m.from) { out.ignoriert++; continue; }
					const von = String(m.from);
					const i = W.inhalt(m);
					out.nachrichten.push({
						art: 'nachricht',
						kanal: 'whatsapp',
						konversation_id: 'wa:' + von.replace(/\D/g, ''),
						kontakt_extern: von,
						kontakt_name: namen[von] || null,
						telefon_e164: W.e164(von),
						nachricht_id: String(m.id),
						antwort_auf: (m.context && m.context.id) || null,
						typ: i.typ,
						text: i.text.slice(0, 4096),
						medien: i.medien,
						quelle: W.quelle(m),
						zeit: W.zeit(m.timestamp, jetzt)
					});
				}
				for (const s of (Array.isArray(v.statuses) ? v.statuses : [])) {
					const st = s && W.STATUS[s.status];
					if (!s || !s.id || !st) { out.ignoriert++; continue; }
					const fehler = Array.isArray(s.errors) && s.errors.length
						? s.errors.map(f => ({ code: f.code, titel: f.title || null, details: (f.error_data && f.error_data.details) || f.message || null }))
						: null;
					out.status.push({ art: 'status', nachricht_id: String(s.id), status: st, fehler, zeit: W.zeit(s.timestamp, jetzt) });
				}
			}
		}
		return out;
	}

	/** Auftrag: Verify-Token prüfen (GET beim Einrichten des Webhooks). Ergebnis der Funktion: { ok }. */
	static verifyAuftrag(dataBase, token) {
		return dataBase.funktion('kom_wa_verify_ok', { token: String(token || '') });
	}

	/** Auftrag: Signatur (X-Hub-Signature-256) über den rohen Body prüfen. Ergebnis der Funktion: { ok }. */
	static signaturAuftrag(dataBase, roh, signatur) {
		return dataBase.funktion('kom_wa_signatur_ok', { roh: String(roh || ''), signatur: String(signatur || '') });
	}

	/** Auftrag: eingehende Nachricht speichern (idempotent über nachricht_id). Ergebnis der Funktion: { neu, … }. */
	static eingangAuftrag(dataBase, nachricht) {
		return dataBase.funktion('kom_eingang', { p: nachricht });
	}

	/** Auftrag: Statusmeldung zu einer gesendeten Nachricht speichern. */
	static statusAuftrag(dataBase, status) {
		return dataBase.funktion('kom_status', { p: status });
	}
}

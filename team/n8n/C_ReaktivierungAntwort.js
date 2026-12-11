// Karsten-Brücke (Namespace-Klasse): Antwortet ein alter Tempakademie-Lead auf eine Reaktivierungs-Mail in GoHighLevel, ruft der
// GoHighLevel-Workflow „Reaktivierung: Antwort → Karsten“ den Webhook auf; daraus wird im Team-Portal eine Aufgabe für Karsten.
// Die WhatsApp an Karsten kommt danach vom Workflow „KOM: WhatsApp an Team bei neuer Aufgabe“ (Trigger kom_aufgabe_zugewiesen).
// Läuft in den Code-Knoten des n8n-Workflows „VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe“ (gebaut von
// team/n8n/bauen-reaktivierung-antwort.mjs). Bis 07.12.2026 stand die Logik nur in den Code-Knoten (vertrieb/n8n/reaktivierung-antwort-portal.*,
// live sJO0sRp9EZLpKtSV vom 01.12.2026); hier unverändert übernommen.
// Ins Portal gehen nur Vorname, Betrieb, Pipeline-Kürzel, Tag und der Link zum GoHighLevel-Kontakt (keine E-Mail, keine Telefonnummer).
// Keine Abhängigkeiten, kein Netz, kein Schlüssel (das Secret gibt der Code-Knoten mit), kein new URL(), kein require.
// Getestet: team/test/reaktivierung-antwort.test.mjs
//
// Ablauf:
//   0. secretWahl(zeilen, secrets)                 → welches Secret gilt: Name aus Portal_Einstellungen (Zeile GHL_SECRET, 11.12.2026)
//   1. eingang(webhook, secret, jetzt, speicher)  → { aktion: 'anlegen', daten } oder { aktion: 'fehler', code, antwort }
//   2. tokenAuftrag(dataBase)                      → Token des Agenten agent-claude lesen (so steht kein Token im Workflow)
//   3. HTTP „Aufgabe anlegen (Portal-API v2)“      → aufgabe_speichern mit dem Token
//   4. ergebnis(antwort)                           → { code, antwort } für den Aufrufer
export class C_ReaktivierungAntwort {
	static KARSTEN = 'm_karsten';
	static PROJEKT = 'Vertrieb';
	static AGENT = 'agent-claude';
	static GHL = 'https://ki.crm-assistent.com/v2/location/jwwcFqEXSvRwjVTJSSaM';
	static DOPPELT_MS = 12 * 3600000;    // dieselbe Kontakt-ID innerhalb von 12 Stunden nur einmal
	static SECRET_WAHL = 'GHL_SECRET';   // Zeile in der n8n-Datentabelle Portal_Einstellungen; wert = Name des gültigen Secrets

	/**
	 * Secret-Wahl: Welches der eingebauten Secrets gilt, steht als Name (z. B. „secret“ = TEST, „secret1“) in Portal_Einstellungen,
	 * Zeile GHL_SECRET; so lässt sich ohne neuen Import umschalten. zeilen: gelesene Zeilen der Datentabelle; secrets: { name: secret }
	 * (vom Generator eingesetzt; Platzhalter „__…“ = nicht eingerichtet).
	 * Ergebnis: { name, secret } oder { fehler } (Wahl fehlt, Name unbekannt oder kein Secret eingesetzt).
	 */
	static secretWahl(zeilen, secrets) {
		const R = C_ReaktivierungAntwort;
		const z = (zeilen || []).find(x => x && x.schluessel === R.SECRET_WAHL);
		const name = z ? String(z.wert || '').trim() : '';
		if (!name) return { fehler: 'Secret-Wahl fehlt: in Portal_Einstellungen die Zeile ' + R.SECRET_WAHL + ' mit dem Namen des Secrets eintragen.' };
		const s = secrets && typeof secrets === 'object' && Object.prototype.hasOwnProperty.call(secrets, name) ? secrets[name] : '';
		if (typeof s !== 'string' || !s || s.indexOf('__') === 0) return { fehler: 'Secret-Wahl: „' + name.slice(0, 40) + '“ ist kein eingebautes Secret.' };
		return { name: name, secret: s };
	}

	// Mailadressen und Telefonnummern werden entfernt, falls sie in einem Feld landen
	static saeubern(s, n) {
		return String(s || '').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '').replace(/\+?\d[\d\s\/-]{6,}\d/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
	}

	/**
	 * Eingang prüfen: Secret im Header, Felder aus dem GoHighLevel-Webhook lesen (direkt oder unter customData), nur Vorname und Betrieb weitergeben.
	 * w: Ausgabe des Webhook-Knotens ({ headers, body }); secret: erwartetes Secret (Platzhalter „__…“ = nicht eingerichtet);
	 * jetzt: Zeit in ms; speicher: Workflow-Speicher ($getWorkflowStaticData('global')) für die Dopplungssperre.
	 */
	static eingang(w, secret, jetzt, speicher) {
		const R = C_ReaktivierungAntwort;
		const h = (w && w.headers) || {};
		const gesendet = String(h['x-reakt-secret'] || '');
		if (!secret || secret.indexOf('__') === 0 || gesendet !== secret) return { aktion: 'fehler', code: 401, antwort: { ok: false, fehler: 'Kein gültiges Secret im Header x-reakt-secret.' } };
		let b = (w && w.body) || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const c = (b.customData && typeof b.customData === 'object') ? b.customData : b;
		const vorname = R.saeubern(c.vorname || c.first_name || b.first_name, 40) || 'Lead';
		const betrieb = R.saeubern(c.betrieb || c.company_name || b.company_name, 80) || 'ohne Betrieb';
		const tagsRoh = c.tags || b.tags || '';
		const tags = (Array.isArray(tagsRoh) ? tagsRoh : String(tagsRoh).split(',')).map(t => String(t).trim().toLowerCase()).filter(Boolean);
		const reaktTags = tags.filter(t => t.indexOf('reakt_2026-12_') === 0);
		if (reaktTags.indexOf('reakt_2026-12_gesperrt') >= 0) return { aktion: 'fehler', code: 200, antwort: { ok: true, uebersprungen: 'gesperrt' } };
		let pipeline = String(c.pipeline || '').toUpperCase().trim();
		if (pipeline !== 'QCG' && pipeline !== 'FBW') pipeline = reaktTags.some(t => /_s2a$|_a_fbw$/.test(t)) ? 'FBW' : (reaktTags.some(t => /_s1$|_a_qcg$/.test(t)) ? 'QCG' : '');
		const kontaktId = String(c.kontakt_id || c.contact_id || b.contact_id || b.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
		const link = /^https:\/\/ki\.crm-assistent\.com\//.test(String(c.link || '')) ? String(c.link).slice(0, 300) : (kontaktId ? R.GHL + '/contacts/detail/' + kontaktId : R.GHL + '/conversations/conversations');
		// Dopplung: dieselbe Kontakt-ID innerhalb von 12 Stunden nur einmal
		speicher.letzte = speicher.letzte || {};
		for (const k of Object.keys(speicher.letzte)) { if (jetzt - speicher.letzte[k] > R.DOPPELT_MS) delete speicher.letzte[k]; }
		if (kontaktId && speicher.letzte[kontaktId]) return { aktion: 'fehler', code: 200, antwort: { ok: true, uebersprungen: 'doppelt' } };
		if (kontaktId) speicher.letzte[kontaktId] = jetzt;
		const heute = new Date(jetzt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
		const titel = ('Reaktivierung: ' + vorname + ', ' + betrieb + ' hat geantwortet' + (pipeline ? ' (' + pipeline + ')' : '') + ' – anrufen').slice(0, 160);
		const beschreibung = 'Antwort auf die Reaktivierungs-Mail (Tag ' + (reaktTags.join(', ') || 'unbekannt') + ').\nKontakt in GoHighLevel öffnen: ' + link + '\n\nBitte innerhalb eines Werktags anrufen und das Ergebnis in GoHighLevel eintragen (Tag reakt_2026-12_treffer bei echtem Treffer). Keine weiteren Lead-Daten im Portal, alles Weitere steht in GoHighLevel.';
		return { aktion: 'anlegen', daten: { titel: titel, beschreibung: beschreibung, projekt: R.PROJEKT, bearbeiter: [R.KARSTEN], verantwortlich: R.KARSTEN, prio: 2, skala: 10, status: 'Offen', deadline: heute, agent_geeignet: false } };
	}

	/** Auftrag: Token des Agenten lesen, mit dem die Brücke die Portal-API aufruft. */
	static tokenAuftrag(dataBase) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'token'], wo: [['mitglied_id', '=', C_ReaktivierungAntwort.AGENT]] });
	}

	/** Gelesene Zeilen → Token (leer, wenn es den Agenten nicht gibt; dann lehnt die Portal-API ab und ergebnis() meldet es). */
	static token(zeilen) {
		const z = (zeilen || []).find(x => x && x.mitglied_id === C_ReaktivierungAntwort.AGENT);
		return (z && z.token) || '';
	}

	/** Antwort der Portal-API v2 (volle Antwort des HTTP-Knotens) → { code, antwort } für den Aufrufer. */
	static ergebnis(r) {
		r = r || {};
		let b = r.body || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const status = Number(r.statusCode) || 0;
		const ok = status >= 200 && status < 300 && b.ok === true;
		return { code: ok ? 200 : 502, antwort: ok ? { ok: true, aufgabe_id: b.id || null, zustaendig: C_ReaktivierungAntwort.KARSTEN } : { ok: false, fehler: 'Portal-API: ' + (b.fehler || ('HTTP ' + (status || 'ohne Antwort'))) } };
	}
}

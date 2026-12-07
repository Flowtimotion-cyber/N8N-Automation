// WhatsApp-Nachfassen (Namespace-Klasse): fasst still gewordene WhatsApp-Leads (Marke Momentum) automatisch nach.
// Stufe 1 nach 14 Tagen, Stufe 2 nach 21 Tagen per Meta-Vorlage; Stufe 3 (70 Tage) nur als Hinweis ans Vertriebsteam im Posteingang.
// Hat der Lead abgelehnt (Nein, Stop …), wird das Gespräch gesperrt (einwilligung = widerrufen).
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: WhatsApp-Nachfassen (automatisch)“ (werktags 10:30, gebaut von
// team/n8n/bauen-wa-nachfassen.mjs). Bis 07.12.2026 stand die Logik nur im Live-Workflow (4cUBIoGJ8PtlwRK4, Timos Entscheidungen
// vom 24.11.2026); hier übernommen. Einzige Änderung: Der Zeitpunkt letzte_kunde_am im Protokoll wird als Zeitpunkt verglichen,
// nicht als Text (Supabase liefert „…123456+00:00“, PostgreSQL über n8n „…123Z“; gleicher Zeitpunkt = dieselbe Anfrage).
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/wa-nachfassen.test.mjs
//
// Ablauf je Lauf:
//   1. abfragen(dataBase, jetzt)                       → Aufträge: Gespräche (gespraeche), Protokoll (protokoll), Vertriebsteam (vertrieb)
//   2. nachrichtenAuftrag(dataBase, konvs, jetzt)       → Auftrag: Nachrichten der Kandidaten
//   3. faellige(konvs, nachrichten, protokoll, jetzt)   → je Gespräch { art: senden | sperren | vorschlag | nichts, … }
//      mitAuftraegen(dataBase, faellige, jetzt)          → dazu die Schreib-Aufträge für „sperren“ (je Gespräch zwei Items)
//   4. senden:    HTTP „WhatsApp senden“ → versand(dataBase, quelle, antworten) → je Nachricht Ausgang + Protokoll bzw. Fehler-Protokoll
//      vorschlag: hinweise(dataBase, team, faellige)    → je Lead Nachricht in den Posteingang + Protokoll
//   5. pruefen(dataBase, items)                         → wirft, wenn die Datenbank einen Auftrag nicht ausgeführt hat
export class C_WhatsAppNachfassen {
	// ---- Einstellungen (Timos Entscheidung 24.11.2026) ----
	static TESTLAUF = false;          // Scharf seit 24.11.2026 (Timos Ja). true = nichts senden, nur anzeigen, wer fällig wäre.
	// Stufe 3 (10 Wochen) wird NIE automatisch gesendet (Timo 24.11.2026): Das Vertriebsteam bekommt einen Hinweis
	// im Posteingang und entscheidet je Lead selbst, ob es per „Vorlage senden“ in der App ein drittes Mal nachfasst.
	static STUFEN = [
		{ stufe: 1, ab_tagen: 14, vorlage: 'nachfassen_interesse' },
		{ stufe: 2, ab_tagen: 21, vorlage: 'termin_angebot' },
		{ stufe: 3, ab_tagen: 70, vorlage: 'nachfassen_interesse' }
	];
	static MAX_ALTER_STUFE1 = 45;     // Tage: ältere Leads beim Start nicht mehr anschreiben
	static MIN_ABSTAND_TAGE = 5;      // zwischen zwei Nachfass-Nachrichten
	static MAX_PRO_LAUF = 25;
	static TAG = 86400000;

	static STOPP = /\b(nein|stop|stopp|abmelden|abbestellen|kein(e|en)? interesse|keine (weiteren )?nachrichten|nicht mehr (schreiben|kontaktieren)|lass(t)? mich in ruhe)\b/i;
	static SENSIBEL = /(gesundheit|krank|reha|therap|diagnos|arbeitsagentur|agentur für arbeit|jobcenter|bildungsgutschein|arbeitslos|bürgergeld|beschwerde|anwalt|abmahn|kündig|rechnung|mahnung|zahlung|inkasso|schwanger|minderjährig|unter 18|schüler)/i;

	static WER = 'system:nachfassen';

	static iso(jetzt, minusTage) {
		return new Date(jetzt - minusTage * C_WhatsAppNachfassen.TAG).toISOString();
	}

	/** Leseaufträge zu Beginn: Gespräche (14 bis 100 Tage still), Protokoll der letzten 120 Tage, Vertriebsteam. */
	static abfragen(dataBase, jetzt) {
		const N = C_WhatsAppNachfassen;
		return {
			gespraeche: dataBase.lesen('kom_konversationen', {
				spalten: ['konversation_id', 'kanal', 'kontakt_extern', 'kontakt_name', 'telefon_e164', 'marke', 'status', 'einwilligung', 'zugewiesen', 'zusammenfassung', 'letzte_kunde_am'],
				wo: [['kanal', '=', 'whatsapp'], ['marke', '=', 'momentum'], ['status', '<>', 'erledigt'], ['einwilligung', '<>', 'widerrufen'],
					['letzte_kunde_am', '<', N.iso(jetzt, 14)], ['letzte_kunde_am', '>', N.iso(jetzt, 100)]],
				limit: 500
			}),
			protokoll: dataBase.lesen('kom_audit', {
				spalten: ['konversation_id', 'aktion', 'details', 'erstellt'],
				wo: [['aktion', 'in', ['nachfassen', 'nachfassen_vorschlag']], ['erstellt', '>', N.iso(jetzt, 120)]],
				limit: 5000
			}),
			vertrieb: dataBase.lesen('team_mitglieder', {
				spalten: ['mitglied_id'],
				wo: [['rolle', 'in', ['admin', 'vertrieb']], ['status', '=', 'aktiv'], ['typ', '<>', 'agent']]
			})
		};
	}

	/** Gelesene Gespräche → Kandidaten (nur Zeilen mit konversation_id). */
	static kandidaten(zeilen) {
		return (zeilen || []).filter(k => k && k.konversation_id);
	}

	/** Leseauftrag: Nachrichten der Kandidaten aus den letzten 120 Tagen, neueste zuerst (ohne Kandidaten: keine Treffer). */
	static nachrichtenAuftrag(dataBase, konvs, jetzt) {
		const ids = konvs.length ? konvs.map(k => String(k.konversation_id)) : ['-'];
		return dataBase.lesen('kom_nachrichten', {
			spalten: ['konversation_id', 'richtung', 'absender', 'typ', 'text', 'zeit'],
			wo: [['konversation_id', 'in', ids], ['zeit', '>', C_WhatsAppNachfassen.iso(jetzt, 120)]],
			sortierung: ['zeit desc'],
			limit: 5000
		});
	}

	/** Derselbe Zeitpunkt? (Text gleich, oder beide lesbar und auf die Millisekunde gleich) */
	static gleicheZeit(a, b) {
		if (a === b) return true;
		if (!a || !b) return false;
		const x = Date.parse(a), y = Date.parse(b);
		return !Number.isNaN(x) && x === y;
	}

	static vorname(k) {
		const v = String(k.kontakt_name || '').trim().split(/\s+/)[0] || '';
		return /^[\p{L}][\p{L}'-]{1,30}$/u.test(v) ? v : 'du';
	}

	static datum(iso) {
		const d = new Date(iso);
		return String(d.getDate()).padStart(2, '0') + '.' + String(d.getMonth() + 1).padStart(2, '0') + '.';
	}

	// Thema ohne KI: wenige feste Begriffe, sonst das Kernangebot der Akademie
	static thema(text) {
		const t = String(text || '').toLowerCase();
		if (/(mitarbeiter|team|firma|unternehmen|betrieb|belegschaft)/.test(t) && /(schul|weiterbild|training|kurs)/.test(t)) return 'Mitarbeiterschulung';
		if (/(corporate|eigene ki|interne ki|llm|chatbot)/.test(t)) return 'KI für dein Unternehmen';
		if (/(beratung|einführung|automatis)/.test(t)) return 'KI-Beratung';
		return 'KI-Weiterbildung';
	}

	/**
	 * Entscheidet je Gespräch: nachfassen (Stufe 1/2/3), sperren (Lead hat abgelehnt) oder nichts tun.
	 * konvs: Kandidaten; nachrichten, protokoll: gelesene Zeilen; jetzt: Zeit in ms. Ergebnis: Liste von json-Objekten
	 * (mindestens eins: { art: 'nichts' }).
	 */
	static faellige(konvs, nachrichten, protokoll, jetzt) {
		const N = C_WhatsAppNachfassen;
		const TESTLAUF = N.TESTLAUF;
		nachrichten = (nachrichten || []).filter(n => n && n.konversation_id);
		protokoll = (protokoll || []).filter(a => a && a.konversation_id);
		const fuerL = (k, aktion) => protokoll.filter(a => a.konversation_id === k.konversation_id && a.aktion === aktion && a.details && N.gleicheZeit(a.details.letzte_kunde_am, k.letzte_kunde_am));

		const aus = [];
		let gesendet = 0;
		for (const k of konvs || []) {
			if (!k.letzte_kunde_am) continue;
			const L = Date.parse(k.letzte_kunde_am);
			const tage = (jetzt - L) / N.TAG;
			const verlauf = nachrichten.filter(n => n.konversation_id === k.konversation_id).sort((a, b) => Date.parse(b.zeit) - Date.parse(a.zeit));
			if (!verlauf.length) continue;
			const letzteKunde = verlauf.find(n => n.richtung === 'ein');
			const kundenText = verlauf.filter(n => n.richtung === 'ein').map(n => n.text || '').join(' ');

			// Ablehnung → dauerhaft sperren, nie nachfassen
			if (letzteKunde && N.STOPP.test(String(letzteKunde.text || ''))) {
				aus.push({ art: TESTLAUF ? 'test' : 'sperren', wuerde: 'sperren', konversation_id: k.konversation_id, grund: 'Lead hat abgelehnt: ' + String(letzteKunde.text || '').slice(0, 60) });
				continue;
			}
			// Nur wenn wir zuletzt geschrieben haben (Lead ist still), nicht wenn der Lead auf uns wartet
			if (verlauf[0].richtung !== 'aus') continue;
			// Sensible Themen nie automatisch anschreiben
			if (N.SENSIBEL.test(kundenText + ' ' + (k.zusammenfassung || ''))) continue;

			const erledigt = fuerL(k, 'nachfassen');
			const anzahl = erledigt.length;
			const zuletzt = erledigt.reduce((m, a) => Math.max(m, Date.parse(a.erstellt) || 0), 0);
			const s = N.STUFEN[anzahl];
			if (!s || tage < s.ab_tagen) continue;
			if (s.stufe === 3) {
				// Nur Hinweis ans Team, einmal je Anfrage
				if (fuerL(k, 'nachfassen_vorschlag').length) continue;
				aus.push({ art: TESTLAUF ? 'test' : 'vorschlag', wuerde: 'Hinweis ans Team', konversation_id: k.konversation_id, stufe: 3, tage: Math.floor(tage),
					letzte_kunde_am: k.letzte_kunde_am, zugewiesen: k.zugewiesen || null, name: String(k.kontakt_name || '').trim() || 'Ohne Namen',
					telefon: k.telefon_e164 || ('+' + k.kontakt_extern), thema: N.thema(kundenText + ' ' + (k.zusammenfassung || '')) });
				continue;
			}
			if (s.stufe === 1 && tage > N.MAX_ALTER_STUFE1) continue;
			if (zuletzt && jetzt - zuletzt < N.MIN_ABSTAND_TAGE * N.TAG) continue;
			if (gesendet >= N.MAX_PRO_LAUF) break;

			const th = N.thema(kundenText + ' ' + (k.zusammenfassung || ''));
			const werte = s.vorlage === 'termin_angebot' ? [N.vorname(k), th] : [N.vorname(k), N.datum(k.letzte_kunde_am), th];
			const text = s.vorlage === 'termin_angebot'
				? 'Hallo ' + werte[0] + ', zu deiner Anfrage zum Thema ' + werte[1] + ' würden wir gern kurz mit dir telefonieren. Antworte mit einem Wunschtermin, zum Beispiel Dienstag, 10 Uhr. Dann bestätigen wir dir den Termin.'
				: 'Hallo ' + werte[0] + ', du hast uns am ' + werte[1] + ' wegen ' + werte[2] + ' geschrieben. Wir haben dazu noch keine Antwort von dir gehört. Möchtest du, dass wir dir dazu weiterhelfen? Antworte mit Ja oder Nein.';
			gesendet++;
			aus.push({
				art: TESTLAUF ? 'test' : 'senden',
				wuerde: 'senden',
				konversation_id: k.konversation_id,
				stufe: s.stufe,
				vorlage: s.vorlage,
				tage: Math.floor(tage),
				letzte_kunde_am: k.letzte_kunde_am,
				text,
				wa_body: { messaging_product: 'whatsapp', to: String(k.kontakt_extern), type: 'template',
					template: { name: s.vorlage, language: { code: 'de' }, components: [{ type: 'body', parameters: werte.map(t => ({ type: 'text', text: t })) }] } }
			});
		}
		if (!aus.length) aus.push({ art: 'nichts', hinweis: 'Heute ist niemand fällig.' });
		return aus;
	}

	static protokollZeile(konversation_id, aktion, details) {
		return { konversation_id, wer: C_WhatsAppNachfassen.WER, aktion, details };
	}

	/**
	 * Ausgabe von „Fällige bestimmen“: faellige() mit den Schreib-Aufträgen. Für „sperren“ zwei Items je Gespräch (Sperre, dann
	 * Protokoll), die derselbe Datenbank-Knoten nacheinander ausführt; alle anderen Einträge unverändert.
	 */
	static mitAuftraegen(dataBase, faellige, jetzt) {
		const N = C_WhatsAppNachfassen;
		const aus = [];
		for (const x of faellige) {
			if (x.art !== 'sperren') { aus.push(x); continue; }
			aus.push({ ...x, db: dataBase.aendern('kom_konversationen', 'konversation_id', x.konversation_id, { einwilligung: 'widerrufen', einwilligung_am: new Date(jetzt).toISOString() }) });
			aus.push({ ...x, db: dataBase.neu('kom_audit', N.protokollZeile(x.konversation_id, 'nachfassen_sperre', { grund: x.grund })) });
		}
		return aus;
	}

	/**
	 * Ergebnis des Versands. quelle: die gesendeten Einträge (art „senden“, gleiche Reihenfolge), antworten: Items aus „WhatsApp senden“
	 * (volle Antwort). Gesendet → zwei Items (Ausgang speichern, Nachfassen protokollieren); abgelehnt → ein Item (Fehler protokollieren).
	 */
	static versand(dataBase, quelle, antworten) {
		const N = C_WhatsAppNachfassen;
		const aus = [];
		(antworten || []).forEach((it, i) => {
			const r = (it && it.json) || {};
			const a = quelle[i];
			const code = Number(r.statusCode || 0), b = r.body || {};
			const id = b.messages && b.messages[0] && b.messages[0].id;
			if (code >= 200 && code < 300 && id) {
				const x = { ...a, ok: true, nachricht_id: String(id) };
				aus.push({ ...x, db: dataBase.funktion('kom_ausgang', { p: { konversation_id: x.konversation_id, nachricht_id: x.nachricht_id, absender: 'system', typ: 'text', text: x.text, status: 'gesendet' } }) });
				aus.push({ ...x, db: dataBase.neu('kom_audit', N.protokollZeile(x.konversation_id, 'nachfassen', { stufe: x.stufe, vorlage: x.vorlage, letzte_kunde_am: x.letzte_kunde_am, nachricht_id: x.nachricht_id })) });
				return;
			}
			const f = b.error || {};
			const x = { ...a, ok: false, fehler: { code: f.code || code, text: f.message || 'WhatsApp hat die Vorlage nicht angenommen.' } };
			aus.push({ ...x, db: dataBase.neu('kom_audit', N.protokollZeile(x.konversation_id, 'nachfassen_fehler', { stufe: x.stufe, vorlage: x.vorlage, letzte_kunde_am: x.letzte_kunde_am, fehler: x.fehler })) });
		});
		return aus;
	}

	/** Text des Hinweises (Stufe 3) ans Team. */
	static hinweisText(x) {
		return '**WhatsApp-Lead seit ' + Math.floor(x.tage / 7) + ' Wochen still:** ' + x.name + ' (' + x.telefon + '), Thema: ' + x.thema + '.\n\n'
			+ 'Wir haben schon zweimal automatisch nachgefasst. Ein drittes Mal geht nur, wenn ihr es für passend haltet.\n\n'
			+ '**Deine Einschätzung:** Passt ein letztes Nachfassen bei diesem Lead? Dann in der App: WhatsApp → Gespräch öffnen → „📋 Vorlage senden“ → „Nachfassen: noch Interesse?“.\n'
			+ 'Lieber lassen bei Beschwerden, unfreundlichem Ton oder heiklen Themen. Dann einfach das Gespräch auf „erledigt“ setzen.';
	}

	/** Hinweise (Stufe 3): team = Zeilen aus team_mitglieder, faellige = Ausgabe von faellige(). Je Lead zwei Items: Posteingang, Protokoll. */
	static hinweise(dataBase, team, faellige) {
		const N = C_WhatsAppNachfassen;
		const ids = (team || []).filter(m => m && m.mitglied_id).map(m => m.mitglied_id);
		const aus = [];
		for (const x of (faellige || []).filter(x => x.art === 'vorschlag')) {
			const an = x.zugewiesen ? [x.zugewiesen] : ids;
			const text = N.hinweisText(x);
			aus.push({ empfaenger: an, text, konversation_id: x.konversation_id, letzte_kunde_am: x.letzte_kunde_am,
				db: dataBase.funktion('team_msgs_senden', { p_absender: null, p_empfaenger: C_DataBase.liste(an), p_text: text }) });
			aus.push({ konversation_id: x.konversation_id, letzte_kunde_am: x.letzte_kunde_am,
				db: dataBase.neu('kom_audit', N.protokollZeile(x.konversation_id, 'nachfassen_vorschlag', { stufe: 3, letzte_kunde_am: x.letzte_kunde_am })) });
		}
		return aus;
	}

	/**
	 * Hat die Datenbank alle Aufträge ausgeführt? items: Ausgabe eines Datenbank-Knotens (je Item, json). Jedes Item wird für sich
	 * gelesen; das erste fehlerhafte wirft (der Lauf bricht ab, der Fehler-Workflow meldet es). Ergebnis: Anzahl der Items.
	 */
	static pruefen(dataBase, name, items, auftraege) {
		(items || []).forEach((j, i) => {
			const r = dataBase.ergebnis([j], auftraege[Math.min(i, auftraege.length - 1)]);
			if (!r.ok) throw new Error(name + ': ' + r.fehler);
		});
		return (items || []).length;
	}
}

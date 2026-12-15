// Störungswächter (Namespace-Klasse): prüft einmal täglich die neuen Fragen im Kurs-Chat (Setup-Assistent, n8n-Data-Table Kurs_Chatfragen)
// auf Störungsmeldungen und Verbesserungsideen. Läuft in den Code-Knoten des n8n-Workflows „KURS: Störungswächter (Chat → Telegram +
// Portal-Aufgabe)“ (gebaut von team/n8n/bauen-stoerungswaechter.mjs). Bis 08.12.2026 gab es den Workflow nur in n8n (aZgKgrnuzjmG9Mjr,
// gesichert als team/n8n/stoerungswaechter.supabase.vorlage.json); der Code von „Störungen erkennen“ ist hier unverändert übernommen
// (pruefen), Aufgaben, Verlauf und Vorschläge gehen jetzt über C_DataBase.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/stoerungswaechter.test.mjs
//
// Ablauf im Workflow:
//   1. Data Table Kurs_Chatfragen lesen (alle Zeilen)
//   2. pruefen(zeilen, letzteId, jetzt, zufall)  → { letzteId, meldungen: [{ text, ops: [{ pfad, body }] }] }
//        letzteId merkt sich der Workflow in seinen statischen Daten; beim allerersten Lauf (undefined) wird nur der Startpunkt gesetzt.
//        Von Hand gestartet (Editor) speichert n8n die statischen Daten nicht: dann gilt testStand() (Fragen der letzten TEST_STUNDEN).
//   3. Telegram an Timo (text) je Meldung
//   4. auftrag(dataBase, op) je Op → team_aufgaben + team_aufgaben_verlauf (Störung, für Claude, Prio 1) bzw. team_vorschlaege (Idee)
export class C_StoerungsWaechter {
	/** n8n-Data-Table Kurs_Chatfragen (Fragen an den Setup-Assistenten) */
	static CHATFRAGEN = 'qjLbab6hzlKE3Dh7';
	/** Von Hand gestartet: Fragen der letzten so vielen Stunden gelten als neu */
	static TEST_STUNDEN = 2;

	static STOERUNG = /(geht\s+nicht|funktioniert\s+nicht|klappt\s+nicht|l(ä|ae)dt\s+nicht|reagiert\s+nicht|nicht\s+m(ö|oe)glich|blockiert|gesperrt|ausgegraut|h(ä|ae)ngt|kaputt|fehler|error|bug|abgest(ü|ue)rzt|st(ü|ue)rzt|wei(ß|ss)e\s+seite|leere\s+seite|\b404\b|\b500\b|komm\w*\s+nicht\s+weiter|kann\s+(ich\s+)?(nicht|kein)|keine\s+reaktion|passiert\s+nichts|nichts\s+passiert|button\s+\w*\s*(geht|reagiert|blockiert)|zugang\s+\w*\s*(geht|funktioniert)\s+nicht|login\s+\w*\s*(geht|funktioniert)\s+nicht)/i;
	// Verbesserungsideen aus dem Chat (ohne Störungen) → Vorschlag im Team-Portal
	static IDEE = /(verbesser|vorschlag|optimier|tipp-?fehler|rechtschreib|schreibfehler|falsch geschrieben|unverst(ä|ae)ndlich|nicht verst(ä|ae)ndlich|unklar|besser w(ä|ae)re|w(ä|ae)re (gut|sch(ö|oe)n|hilfreich)|h(ä|ae)tte mir .* gew(ü|ue)nscht|feedback|anregung)/i;

	/** Schreibauftrag für eine Op aus pruefen() */
	static auftrag(dataBase, op) {
		return dataBase.neu(op.pfad, op.body);
	}

	/** Startpunkt für einen Handstart: größte id unter den Zeilen, die älter als TEST_STUNDEN sind (0, wenn es keine gibt) */
	static testStand(zeilen, jetzt = Date.now()) {
		const grenze = jetzt - C_StoerungsWaechter.TEST_STUNDEN * 3600e3;
		return (zeilen || []).filter(r => r && r.id != null && !(new Date(r.zeitpunkt).getTime() >= grenze))
			.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
	}

	/**
	 * Neue Chatfragen prüfen (Code von „Störungen erkennen“, live seit 31.10.2026). Pro Teilnehmer und Lauf eine Störungsmeldung
	 * (Telegram an Timo + Aufgabe im Team-Portal für Claude, Prio 1), je Idee ein Vorschlag.
	 * zeilen = Items von „Chatfragen lesen“, letzteId = gemerkter Stand (undefined beim ersten Lauf), jetzt = Zeit in ms,
	 * zufall = Zufallsquelle wie Math.random (für die IDs). Ergebnis: { letzteId (neuer Stand), meldungen }.
	 */
	static pruefen(zeilen, letzteId, jetzt = Date.now(), zufall = Math.random) {
		const S = C_StoerungsWaechter;
		const rows = (zeilen || []).filter(r => r && r.id != null);
		const maxId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0);
		if (letzteId === undefined) return { letzteId: maxId, meldungen: [] };
		const neu = rows.filter(r => Number(r.id) > letzteId).sort((a, b) => Number(a.id) - Number(b.id));
		letzteId = Math.max(letzteId, maxId);
		if (!neu.length) return { letzteId, meldungen: [] };

		const STOERUNG = S.STOERUNG, IDEE = S.IDEE;
		const treffer = neu.filter(r => STOERUNG.test(String(r.frage || '')));
		const ideen = neu.filter(r => !STOERUNG.test(String(r.frage || '')) && IDEE.test(String(r.frage || '')));
		if (!treffer.length && !ideen.length) return { letzteId, meldungen: [] };

		// Pro Teilnehmer bündeln, dazu alle seiner neuen Fragen als Zusammenhang
		const gruppen = {};
		for (const r of treffer) { const k = (r.teilnehmer_id || r.session_id || r.name || '?') + '|' + (r.kurs || ''); (gruppen[k] = gruppen[k] || { name: r.name || 'Unbekannt', kurs: r.kurs || '', schritt: r.schritt || '', ids: new Set() }).ids.add(r.id); }
		const zeit = ts => { const d = new Date(ts); return ts && !isNaN(d) ? d.toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''; };
		const kurzText = (t, n) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, n);
		const iso = new Date(jetzt).toISOString();
		const rnd = n => { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(zufall() * 16).toString(16); return s; };
		const out = [];
		for (const [k, g] of Object.entries(gruppen)) {
			const alle = neu.filter(r => ((r.teilnehmer_id || r.session_id || r.name || '?') + '|' + (r.kurs || '')) === k);
			const zeilenText = alle.map(r => '• ' + zeit(r.zeitpunkt) + ' (' + (r.schritt || '–') + '): ' + kurzText(r.frage, 300) + (g.ids.has(r.id) ? '  ⚠️' : ''));
			const antworten = alle.filter(r => g.ids.has(r.id)).map(r => '• Assistent: ' + kurzText(r.antwort, 400));
			const text = '⚠️ Mögliche Störung im Kurs\n' + g.name + ' · ' + (g.kurs || 'Kurs') + ' · Schritt: ' + (g.schritt || '–') + '\n\n' + zeilenText.join('\n') +
				(antworten.length ? '\n\nAntwort des Assistenten:\n' + antworten.join('\n') : '') + '\n\nAufgabe für Claude im Team-Portal angelegt.';
			const aid = 'a_' + jetzt.toString(36) + rnd(6);
			const beschreibung = 'Automatisch erkannt im Kurs-Chat (Setup-Assistent).\n\n**Teilnehmer:** ' + g.name + '\n**Kurs:** ' + (g.kurs || '–') + '\n**Schritt:** ' + (g.schritt || '–') + '\n\n**Nachrichten:**\n' + zeilenText.join('\n') +
				(antworten.length ? '\n\n**Antwort des Assistenten:**\n' + antworten.join('\n') : '') +
				'\n\n**Zu tun:** Ursache auf der Kursseite prüfen und beheben, testen, kurzen Bericht hier im Verlauf schreiben und eine Antwort an den Teilnehmer vorschlagen (Timo schickt sie).';
			out.push({ text, ops: [
				{ pfad: 'team_aufgaben', body: { aufgabe_id: aid, titel: 'Störung im Kurs: ' + kurzText(treffer.find(r => g.ids.has(r.id)).frage, 90) + ' (' + g.name + ')', beschreibung, status: 'Offen', prio: 1, label: '🔥 Hohe Prio', projekt: 'Kurs Modul 1', verantwortlich: 'agent-claude', deadline: '', agent_geeignet: true, erstellt: iso, erstellt_von: 'agent-claude', geaendert: iso } },
				{ pfad: 'team_aufgaben_verlauf', body: { aufgabe_id: aid, autor: 'agent-claude', art: 'status', text: 'Automatisch angelegt aus dem Kurs-Chat (Störungswächter)' } }
			] });
		}
		for (const r of ideen) {
			const vn = String(r.name || 'Teilnehmer').trim().split(/\s+/)[0] || 'Teilnehmer';
			const stelle = (r.kurs || 'Kurs') + ' · ' + (r.schritt || '–');
			out.push({ text: '💡 Verbesserungsidee aus dem Kurs-Chat\n' + vn + ' · ' + stelle + '\n\n' + kurzText(r.frage, 800) + '\n\nAls Vorschlag im Team-Portal angelegt.', ops: [
				{ pfad: 'team_vorschlaege', body: { vorschlag_id: 'v_' + jetzt.toString(36) + rnd(6), titel: '💡 Kurs-Idee (Chat): ' + kurzText(r.frage, 110), text: kurzText(r.frage, 3000) + '\n\n**Von:** ' + vn + ' (Teilnehmer)\n**Stelle:** ' + stelle + '\n**Antwort des Assistenten:** ' + kurzText(r.antwort, 600) + '\n\n_Automatisch aus dem Kurs-Chat (Störungswächter)._', bereich: 'Kurs & Teilnehmer', status: 'neu', autor: 'kurs:' + vn, stimmen: [], erstellt: iso, geaendert: iso } }
			] });
		}
		return { letzteId, meldungen: out };
	}
}

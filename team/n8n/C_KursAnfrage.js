// Kurs-Anfragen (Namespace-Klasse): Zugangs- und Angebotsanfragen von den Kursseiten (Modul 1.2 und 1.3). Läuft in den Code-Knoten des
// n8n-Workflows „KURS: Anfragen von der Kursseite (Zugang + Angebot)“ (gebaut von team/n8n/bauen-kurs-anfrage.mjs). Bis 08.12.2026 gab es
// den Workflow nur in n8n (Hlmy8QVmG3qoztMW, live seit 31.10.2026, gesichert als team/n8n/kurs-anfrage.supabase.vorlage.json); der Code von
// „Kurscode prüfen und aufbereiten“ ist hier unverändert übernommen (pruefen), die Portal-Aufgabe und ihr Verlauf gehen jetzt über C_DataBase.
// Die Anfrage selbst landet wie bisher in der n8n-Data-Table Kurs_Anfragen (ANFRAGEN), unabhängig von der Datenbank des Portals.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/kurs-anfrage.test.mjs
//
// Ablauf im Workflow (die Kursseite bekommt sofort { ok: true }):
//   1. pruefen(eingaben, jetzt)         → je gültiger Anfrage { typ, kurs, name, email, …, telegram_text, aufgabe, verlauf } (ungültige fallen weg)
//   2. Data Table Kurs_Anfragen         ← Zeile einfügen
//   3. Telegram an Timo (telegram_text)
//   4. aufgabeAnlegen(dataBase, r)      → Schreibauftrag team_aufgaben (erscheint im Portal unter „Für dich“ → „Wartet auf deine Freigabe“)
//   5. verlaufAnlegen(dataBase, r)      → Schreibauftrag team_aufgaben_verlauf (Kommentar „@Timo …“)
export class C_KursAnfrage {
	/** Kurscode der Schulungsklassen (für alle gleich) */
	static KURSCODE = 'MOMENTUM26';
	/** n8n-Data-Table Kurs_Anfragen */
	static ANFRAGEN = 'KSj3gpnV3CIDUslg';
	/** Spalten der Data Table (in dieser Reihenfolge wie live) */
	static SPALTEN = ['typ', 'kurs', 'name', 'email', 'firma', 'telefon', 'mitarbeitende', 'server', 'lokale_ki', 'betreuung', 'zeitrahmen', 'nachricht', 'teilnehmer_id', 'status', 'eingegangen'];

	/** Schreibauftrag „Portal-Aufgabe anlegen“ */
	static aufgabeAnlegen(dataBase, r) {
		return dataBase.neu('team_aufgaben', r.aufgabe);
	}

	/** Schreibauftrag „Portal-Verlauf anlegen“ */
	static verlaufAnlegen(dataBase, r) {
		return dataBase.neu('team_aufgaben_verlauf', r.verlauf);
	}

	/**
	 * Anfragen prüfen und aufbereiten (Code von „Kurscode prüfen und aufbereiten“, live seit 31.10.2026).
	 * eingaben = json der Webhook-Items ({ body }), jetzt = Zeit in ms (Standard: jetzt). Ergebnis: Liste der gültigen Anfragen.
	 */
	static pruefen(eingaben, jetzt = Date.now()) {
		const KURSCODE = C_KursAnfrage.KURSCODE;
		const cut = (s, n) => String(s ?? '').replace(/[<>]/g, '').trim().slice(0, n);
		const out = [];
		let nr = 0;
		for (const json of eingaben || []) {
			const b = json.body ?? json ?? {};
			if (cut(b.kurscode, 40).toUpperCase() !== KURSCODE) continue;
			const typ = ['zugang', 'angebot'].includes(b.typ) ? b.typ : null;
			if (!typ) continue;
			// Ohne Einwilligung auf der Kursseite wird nichts gespeichert
			if (b.einwilligung !== true) continue;
			const email = cut(b.email, 200).toLowerCase();
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) continue;
			const r = {
				typ, kurs: cut(b.kurs, 60), name: cut(b.name, 100), email, firma: cut(b.firma, 150), telefon: cut(b.telefon, 40),
				mitarbeitende: cut(b.mitarbeitende, 20), server: cut(b.server, 80), lokale_ki: cut(b.lokale_ki, 20), betreuung: cut(b.betreuung, 60),
				zeitrahmen: cut(b.zeitrahmen, 40), nachricht: cut(b.nachricht, 1500), teilnehmer_id: cut(b.teilnehmer_id, 64), status: 'neu',
				eingegangen: new Date(jetzt).toISOString()
			};
			// Telegram (Timos Wunsch 19.10.2026): E-Mail-Adresse ja, Namen und Telefonnummern weiterhin nicht. Alle Details stehen in Kurs_Anfragen und in der Portal-Aufgabe.
			r.telegram_text = (typ === 'zugang' ? '🔑 Neue Zugangsanfrage' : '🖥️ Neue Angebotsanfrage (eigener Server)') +
				'\nKurs: ' + (r.kurs || '–') + '\nE-Mail: ' + email +
				(typ === 'zugang' ? '\nIn der Kurs-Instanz einladen: Settings → Users → Invite.' : '') +
				'\nFreigabe im Team-Portal unter „Für dich“.';
			// Aufgabe für Timo im Team-Portal: erscheint unter „Für dich → Wartet auf deine Freigabe“
			const aid = 'a_' + jetzt.toString(36) + (nr++) + 'kurs';
			const zeilen = [
				(typ === 'zugang' ? '**Zugangsanfrage aus dem Kurs**' : '**Angebotsanfrage aus dem Kurs (eigener Server)**'),
				'',
				'- **Kurs:** ' + (r.kurs || '–'),
				'- **Name:** ' + (r.name || '–'),
				'- **E-Mail:** ' + email,
				r.firma ? '- **Firma:** ' + r.firma : '',
				r.telefon ? '- **Telefon:** ' + r.telefon : '',
				r.mitarbeitende ? '- **Mitarbeitende:** ' + r.mitarbeitende : '',
				r.server ? '- **Server:** ' + r.server : '',
				r.zeitrahmen ? '- **Zeitrahmen:** ' + r.zeitrahmen : '',
				r.nachricht ? '\n**Nachricht:**\n' + r.nachricht : '',
				'',
				(typ === 'zugang' ? '**So geht es weiter:** In der Kurs-Instanz einladen (Settings → Users → Invite) und danach hier **Freigeben (Erledigt)**.' : '**So geht es weiter:** Kontakt aufnehmen. Wenn erledigt, hier **Freigeben (Erledigt)**.'),
				'',
				'Die Person hat der Kontaktaufnahme auf der Kursseite zugestimmt. Angelegt automatisch vom Workflow „KURS: Anfragen von der Kursseite“.'
			].filter(z => z !== '');
			r.aufgabe = { aufgabe_id: aid, titel: (typ === 'zugang' ? 'Kurs-Zugang freischalten: ' : 'Kurs-Angebotsanfrage: ') + email, beschreibung: zeilen.join('\n'), status: 'Offen', prio: 1, label: 'Kurs', projekt: 'Kurs Modul 1', verantwortlich: 'm_timo', erstellt_von: 'agent-claude', deadline: '', agent_geeignet: false, erstellt: r.eingegangen, geaendert: r.eingegangen };
			r.verlauf = { aufgabe_id: aid, autor: 'agent-claude', art: 'kommentar', text: '@Timo ' + (typ === 'zugang' ? 'neue Zugangsanfrage' : 'neue Angebotsanfrage') + ' aus dem Kurs von ' + email + '.' };
			out.push(r);
		}
		return out;
	}
}

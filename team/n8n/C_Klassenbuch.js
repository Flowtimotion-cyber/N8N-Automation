// Klassenbuch (Namespace-Klasse): Logik für das Klassenbuch des TEMP-Kurses im Team-Portal (Kurstage, Anwesenheit laut Zoom, Themen,
// Teilnehmer). Läuft in den Code-Knoten des n8n-Workflows „TEAM: Klassenbuch (Notion → Portal)“ (gebaut von team/n8n/bauen-klassenbuch.mjs).
// Bis 08.12.2026 gab es den Workflow nur in n8n (live seit 31.10.2026, gesichert als team/n8n/klassenbuch.supabase.vorlage.json);
// der Code von „Eingang“, „Zugang prüfen“ und „Antwort bauen“ ist hier unverändert übernommen, dazu „Mitglied prüfen“ über C_DataBase.
// Die Daten selbst stehen in zwei Notion-Datenbanken (KLASSENBUCH, TEILNEHMER) und hängen nicht an der Datenbank des Portals.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/klassenbuch.test.mjs
//
// Ablauf im Workflow:
//   1. eingang(body)                         → { token, aktion, daten } (Token nur als Hex-Zeichenkette, sonst 'ungueltig')
//   2. mitgliedLesen(dataBase, token)        → Leseauftrag „Mitglied prüfen“
//   3. zugang(ich, eingang, testModus)       → { weiter: 1 } oder { weiter: 0, code: 401 | 403, antwort }
//   4. Notion „Klassenbuch lesen“ und „Teilnehmer lesen“ (alle Seiten)
//   5. antwort(kurstage, teilnehmer, stand)  → { code: 200, antwort: { ok, tage, teilnehmer, stand } } (ohne E-Mail-Adressen)
export class C_Klassenbuch {
	/** Rollen, die das Klassenbuch sehen dürfen (Kursleitung und Dozenten; im Portal istDozent()). */
	static ROLLEN = ['admin', 'dozent'];
	/** Notion-Datenquellen (dataSourceId) */
	static KLASSENBUCH = '9615841b-ea00-4f88-a18e-fa965650bfe6';
	static TEILNEHMER = '50f98396-4a28-43cf-b84d-a1579637102d';
	/** Eine Zeile der automatischen Anwesenheit: „Name (Soll): von–bis · N Min · P% · Status“ */
	static ZEILE = /^(.+?) \(([^)]*)\): (\S+)–(\S+) · (\d+) Min · (\d+)% · (.+)$/;

	/** Anfrage des Portals lesen: { token, aktion, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht. */
	static eingang(b) {
		b = b || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const t = String(b.token || '');
		return { token: /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig', aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {} };
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'name', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/**
	 * Zugang prüfen: nicht gesperrt (sonst 401) und Rolle aus ROLLEN (sonst 403).
	 * ich = Zeile aus team_mitglieder (oder null), e = Ergebnis von eingang().
	 * testModus (Lauf aus dem n8n-Editor) mit daten._test === true lässt ohne Mitglied als admin durch (wie live).
	 */
	static zugang(ich, e, testModus) {
		if (!ich && testModus && e.daten && e.daten._test === true) ich = { mitglied_id: 'test', rolle: 'admin', status: 'aktiv' };
		const raus = (code, fehler) => ({ weiter: 0, code, antwort: { ok: false, fehler } });
		if (!ich || ich.status === 'gesperrt' || (e.token === 'ungueltig' && ich.mitglied_id !== 'test')) return raus(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		if (!C_Klassenbuch.ROLLEN.includes(ich.rolle)) return raus(403, 'Das Klassenbuch sehen nur die Kursleitung und die Dozenten.');
		return { weiter: 1 };
	}

	/** Wert einer Notion-Eigenschaft (vereinfachte Ausgabe des Notion-Knotens: property_<name>), fehlend → '' */
	static wert(o, k) { const x = o['property_' + k]; return x == null ? '' : x; }

	/** Kommagetrennte Namensliste; leer oder „—“ → [] */
	static namen(x) { return x && x !== '—' ? String(x).split(',').map(s => s.trim()).filter(Boolean) : []; }

	/** Ein Kurstag aus einer Notion-Seite des Klassenbuchs */
	static kurstag(o) {
		const K = C_Klassenbuch, v = K.wert;
		const d = v(o, 'datum'); const datum = String((d && d.start) || d || '').slice(0, 10);
		const text = String(v(o, 'anwesenheit_auto') || '');
		const personen = text.split('\n').map(z => K.ZEILE.exec(z.trim())).filter(Boolean).map(m => ({ name: m[1], soll: m[2], von: m[3], bis: m[4], minuten: Number(m[5]), abdeckung: Number(m[6]), status: m[7].includes('erfüllt') ? 'erfüllt' : 'rücksprache' }));
		const ende = /Meeting-Ende: (\S+)/.exec(text);
		const unbekannt = /Unbekannt: (.+)/.exec(text);
		return { id: o.id, datum, kurstag: v(o, 'kurstag') || o.name || datum, kw: Number(v(o, 'kw')) || null, status: v(o, 'status') || '', anwesend: Number(v(o, 'anwesend')) || 0, tn_gesamt: Number(v(o, 'tn_gesamt')) || 0,
			abwesend: K.namen(v(o, 'abwesend')), ruecksprache: K.namen(v(o, 'rücksprache')),
			thema: String(v(o, 'thema') || ''), zusammenfassung: String(v(o, 'zusammenfassung') || '').slice(0, 4000), meeting_ende: ende ? ende[1] : '', unbekannt: unbekannt ? unbekannt[1] : '', personen };
	}

	/** Eine Person aus einer Notion-Seite der Teilnehmerliste (ohne E-Mail-Adresse) */
	static person(o) {
		const v = C_Klassenbuch.wert;
		const aktiv = v(o, 'aktiv'); const ab = v(o, 'dabei_ab');
		return { name: String(v(o, 'name') || o.name || '').trim(), rolle: String(v(o, 'rolle') || ''), aktiv: aktiv === true || aktiv === 'true' || aktiv === '__YES__', soll: String(v(o, 'soll_zeit') || ''), ab: String((ab && ab.start) || ab || '').slice(0, 10) };
	}

	/**
	 * Antwort bauen: Kurstage (mit Datum, neueste zuerst) und Teilnehmer (nur Rolle „Teilnehmer“, nach Namen).
	 * Seiten ohne id (z. B. das leere Item, wenn Notion nichts liefert) zählen nicht. stand = Zeitpunkt des Abrufs (ISO).
	 */
	static antwort(kurstage, teilnehmer, stand) {
		const K = C_Klassenbuch;
		const tage = (kurstage || []).filter(o => o && o.id).map(K.kurstag).filter(t => t.datum).sort((a, b) => b.datum.localeCompare(a.datum));
		const tn = (teilnehmer || []).filter(o => o && o.id).map(K.person).filter(t => t.name && t.rolle === 'Teilnehmer').sort((a, b) => a.name.localeCompare(b.name));
		return { code: 200, antwort: { ok: true, tage, teilnehmer: tn, stand } };
	}
}

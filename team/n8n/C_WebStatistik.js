// Webseiten-Statistik (Namespace-Klasse): Logik für das Register „Webseite“ im Team-Portal (Besucher laut Lovable Analytics und
// Google-Suche laut Search Console, je Seite Momentum und Hermetik).
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Webseiten-Statistik (Portal)“ (gebaut von team/n8n/bauen-web-statistik.mjs).
// Bis 08.12.2026 gab es den Workflow nur in n8n (live seit 31.10.2026, gesichert als team/n8n/web-statistik.supabase.vorlage.json);
// der Code von „Eingang“, „Zugang prüfen“ und „Antwort bauen“ ist hier unverändert übernommen, dazu „Mitglied prüfen“ über C_DataBase.
// Die Zahlen selbst liegen in der n8n-Data-Table Web_Statistik (DATENTABELLE), gefüllt vom Workflow „WEB: Statistik speichern (intern)“;
// sie hängen nicht an der Datenbank des Portals.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/web-statistik.test.mjs
//
// Ablauf im Workflow:
//   1. eingang(body)                       → { token, daten } (Token nur als Hex-Zeichenkette, sonst 'ungueltig')
//   2. mitgliedLesen(dataBase, token)      → Leseauftrag „Mitglied prüfen“
//   3. zugang(ich, eingang, testModus)     → { weiter: 1 } oder { weiter: 0, code: 401, antwort }
//   4. Data Table „Statistik lesen“ (alle Zeilen)
//   5. antwort(zeilen)                     → { code: 200, antwort: { ok, seiten, stand } }
export class C_WebStatistik {
	/** ID der n8n-Data-Table Web_Statistik */
	static DATENTABELLE = 'EPUmvbzlPVFrBgOZ';

	/** Anfrage des Portals lesen: { token, daten }. Der Token wird nur als Hex-Zeichenkette weitergereicht. */
	static eingang(b) {
		b = b || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const t = String(b.token || '');
		return { token: /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig', daten: (b.daten && typeof b.daten === 'object') ? b.daten : {} };
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'rolle', 'status'], wo: [['token', '=', token]] });
	}

	/**
	 * Zugang prüfen: jedes Mitglied, das nicht gesperrt ist, darf lesen (wie live, ohne Rollenprüfung).
	 * ich = Zeile aus team_mitglieder (oder null), e = Ergebnis von eingang().
	 * testModus (Lauf aus dem n8n-Editor) mit daten._test === true lässt ohne Mitglied durch (wie live).
	 */
	static zugang(ich, e, testModus) {
		if (!ich && testModus && e.daten && e.daten._test === true) ich = { mitglied_id: 'test', rolle: 'admin', status: 'aktiv' };
		if (!ich || ich.status === 'gesperrt' || (e.token === 'ungueltig' && ich.mitglied_id !== 'test')) return { weiter: 0, code: 401, antwort: { ok: false, fehler: 'Dein Zugang ist ungültig. Bitte lade das Portal neu.' } };
		return { weiter: 1 };
	}

	/**
	 * Antwort aus den Zeilen der Data Table bauen, je Seite: Tage (Lovable), Google-Tage, Listen (Lovable) und Google-Listen.
	 * Zeilen ohne schluessel (z. B. das leere Item, wenn die Tabelle leer ist) zählen nicht. stand = jüngster Stand aller Zeilen.
	 */
	static antwort(zeilen) {
		const R = (zeilen || []).filter(r => r && r.schluessel);
		const S = {};
		const seite = k => S[k] = S[k] || { tage: [], gsc_tage: [], listen: null, gsc: null };
		let stand = '';
		for (const r of R) {
			const s = seite(r.seite); if (r.stand > stand) stand = r.stand;
			let d = null; if (r.daten) { try { d = JSON.parse(r.daten); } catch (e) { d = null; } }
			if (r.art === 'tag') s.tage.push({ datum: r.datum, besucher: r.besucher || 0, aufrufe: r.aufrufe || 0 });
			else if (r.art === 'gsc_tag') s.gsc_tage.push({ datum: r.datum, klicks: r.klicks || 0, impressionen: r.impressionen || 0, position: r.position });
			else if (r.art === 'listen') s.listen = d;
			else if (r.art === 'gsc_listen') s.gsc = d;
		}
		for (const k in S) { S[k].tage.sort((a, b) => a.datum.localeCompare(b.datum)); S[k].gsc_tage.sort((a, b) => a.datum.localeCompare(b.datum)); }
		return { code: 200, antwort: { ok: true, seiten: S, stand } };
	}
}

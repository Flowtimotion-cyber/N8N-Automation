// Klassenbuch-Wochenlauf, Teil Team-Portal (Namespace-Klasse): liefert die Leseaufträge für die Spalte „Dozent“ im Notion-Klassenbuch.
// Der n8n-Workflow „Klassenbuch – Wochenlauf (Produktiv)“ (9YrBs3HL74iKWUpB) liest Zoom-Anwesenheit und Notion; nur für die Spalte Dozent
// las er bis 08.12.2026 zwei Tabellen per Supabase-REST („Team-Zeiten lesen“, „Team-Mitglieder lesen“). Die PostgreSQL-Fassung ersetzt
// genau diese zwei Knoten (team/n8n/bauen-klassenbuch-wochenlauf.mjs); der Rest des Workflows bleibt wörtlich wie live.
// Der Live-Workflow kommt nicht ins Repo (Zoom-Konto, Namen); er liegt nur lokal in team/n8n/out/klassenbuch-wochenlauf.live.json.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/klassenbuch-wochenlauf.test.mjs
//
// Ausgeführt liefern die Aufträge – wie vorher Supabase – eine Zeile je Item und bei einem Fehler ein Item { error } (onError: weiter);
// „Kursgruppen & Dozent“ wertet beides unverändert aus (Fehler oder keine Mitglieder → Dozent bleibt leer).
export class C_KlassenbuchTeam {
	/**
	 * Leseaufträge wie die Supabase-Abfragen vorher:
	 *   zeiten:      team_zeiten?select=mitglied_id,datum,taetigkeit&datum=gte.<von>&datum=lte.<bis>
	 *   mitglieder:  team_mitglieder?select=mitglied_id,name,rolle
	 * von, bis: 'JJJJ-MM-TT' aus dem Knoten „Konfiguration“.
	 */
	static auftraege(dataBase, von, bis) {
		return {
			zeiten: dataBase.lesen('team_zeiten', { spalten: ['mitglied_id', 'datum', 'taetigkeit'], wo: [['datum', '>=', String(von)], ['datum', '<=', String(bis)]] }),
			mitglieder: dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'name', 'rolle'] })
		};
	}
}

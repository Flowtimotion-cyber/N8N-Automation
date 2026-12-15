// Arbeitszeit-Freigabe (Namespace-Klasse): baut jeden Freitag die Übersicht aller noch nicht freigegebenen Arbeitszeiten für Timo.
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Arbeitszeiten – Freitag Bitte um Freigabe“ (gebaut von
// team/n8n/bauen-zeiten-freigabe.mjs). Bis 08.12.2026 gab es den Workflow nur in n8n (QwVgLNfbjDtUOPqD, gesichert als
// team/n8n/zeiten-freigabe.supabase.vorlage.json); der Code von „Übersicht bauen“ ist hier unverändert übernommen (uebersicht),
// die Portaldaten kommen jetzt über C_DataBase.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/zeiten-freigabe.test.mjs
//
// Ablauf im Workflow:
//   1. datenAuftrag(dataBase)   → Auftrag: team_laden() (alle Portaldaten samt Mitgliedern und Arbeitszeiten)
//   2. uebersicht(D, jetzt)     → null (nichts offen) oder { text, kurz, kw, an } für Telegram bzw. WhatsApp an Timo
export class C_ZeitenFreigabe {
	/** Link zum Team-Portal in der Nachricht */
	static PORTAL = 'https://flowtimotion-cyber.github.io/N8N-Automation/team/';

	/** Auftrag: alle Portaldaten lesen (team_laden). */
	static datenAuftrag(dataBase) {
		return dataBase.funktion('team_laden', {});
	}

	/** ISO-Kalenderwoche eines Datums 'JJJJ-MM-TT' als 'JJJJ-Www' */
	static isoWoche(ds) {
		const t = new Date(ds + 'T12:00:00Z'); const wd = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - wd + 3);
		const j = t.getUTCFullYear(); const e = new Date(Date.UTC(j, 0, 4));
		const w = 1 + Math.round(((t - e) / 864e5 - 3 + ((e.getUTCDay() + 6) % 7)) / 7);
		return j + '-W' + String(w).padStart(2, '0');
	}

	/**
	 * Übersicht der nicht freigegebenen Arbeitszeiten bis zur laufenden Woche, je Person und KW (Code von „Übersicht bauen“, live seit
	 * 31.10.2026). D: Ergebnis von team_laden; jetzt: Zeit in ms. Ergebnis: null oder { text, kurz, kw, an }.
	 */
	static uebersicht(D, jetzt = Date.now()) {
		D = D || {};
		const alle = (D.mitglieder || []).filter(m => m && m.mitglied_id);
		const zeiten = (D.zeiten || []).filter(z => z && z.zeit_id && z.status !== 'freigegeben');
		if (!zeiten.length) return null;
		const heuteBerlin = new Date(jetzt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
		const dieseWoche = C_ZeitenFreigabe.isoWoche(heuteBerlin);
		const name = id => (alle.find(m => m.mitglied_id === id) || {}).name || id;
		const std = min => (Math.round(min / 6) / 10).toLocaleString('de-DE') + ' Std';
		const gruppen = {};
		for (const z of zeiten) {
			if (z.kw > dieseWoche) continue;
			const k = z.mitglied_id + '|' + z.kw;
			const g = gruppen[k] = gruppen[k] || { name: name(z.mitglied_id), kw: z.kw, min: 0, eingereicht: 0, offen: 0, zurueck: 0 };
			g.min += Number(z.minuten) || 0;
			if (z.status === 'eingereicht') g.eingereicht++; else if (z.status === 'abgelehnt') g.zurueck++; else g.offen++;
		}
		const liste = Object.values(gruppen).sort((a, b) => a.kw.localeCompare(b.kw) || a.name.localeCompare(b.name));
		if (!liste.length) return null;
		const zeile = g => g.name + ' (KW ' + g.kw.slice(-2) + '): ' + std(g.min) + (g.offen || g.zurueck ? ' – noch nicht eingereicht' : ' – eingereicht');
		const text = 'Arbeitszeiten zur Freigabe (KW ' + dieseWoche.slice(-2) + ')\n\n' + liste.map(g => '• ' + zeile(g)).join('\n') +
			'\n\nBitte im Team-Portal unter „Arbeitszeit“ prüfen und freigeben:\n' + C_ZeitenFreigabe.PORTAL;
		const timo = alle.find(m => m.rolle === 'admin' && m.telefon) || {};
		return { text, kurz: liste.map(zeile).join('; ').slice(0, 900), kw: dieseWoche.slice(-2), an: String(timo.telefon || '').replace('+', '') };
	}
}

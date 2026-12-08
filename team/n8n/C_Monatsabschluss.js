// Monatsabschluss Arbeitszeit (Namespace-Klasse): schließt an den ersten 10 Tagen eines Monats den Vormonat je Person mit Vertrag ab
// (Überstundenkonto in team_abrechnung), sobald alle Stunden freigegeben sind; sonst Hinweis an Timo.
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Monatsabschluss Arbeitszeit“ (gebaut von team/n8n/bauen-monatsabschluss.mjs).
// Bis 08.12.2026 gab es den Workflow nur in n8n (gV6jrDNtJhgKbqpp, gesichert als team/n8n/monatsabschluss.supabase.vorlage.json);
// der Code von „Monat prüfen“ ist hier unverändert übernommen (pruefen, zeitkontoRechnen), Lesen und Schreiben gehen jetzt über C_DataBase.
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/monatsabschluss.test.mjs
//
// Ablauf im Workflow:
//   1. datenAuftrag(dataBase)   → Auftrag: team_laden() (Mitglieder mit Vertrag, Arbeitszeiten, bisherige Abrechnungen)
//   2. pruefen(D, jetzt)        → null (nichts zu tun) oder { text, abschluesse, anzahl, fehlt, monat, an, kurz }
//   3. auftrag(dataBase, a)     → Schreibauftrag je Abschluss (team_abrechnung)
export class C_Monatsabschluss {
	/** Link zum Monatsnachweis im Team-Portal (ohne Monat) */
	static PORTAL = 'https://flowtimotion-cyber.github.io/N8N-Automation/team/#/monat/';
	static MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

	/** Auftrag: alle Portaldaten lesen (team_laden). */
	static datenAuftrag(dataBase) {
		return dataBase.funktion('team_laden', {});
	}

	/** Schreibauftrag für einen Abschluss aus pruefen() */
	static auftrag(dataBase, abschluss) {
		return dataBase.neu('team_abrechnung', abschluss);
	}

	/** Zeitkonto einer Person Monat für Monat bis bisYm (wie im Team-Portal). m: Mitglied, Z: Arbeitszeiten, R: Abrechnungen. */
	static zeitkontoRechnen(m, Z, R, bisYm) {
		const ymNext = ym => { let [y, mm] = ym.split('-').map(Number); mm++; if (mm > 12) { mm = 1; y++; } return y + '-' + String(mm).padStart(2, '0'); };
		const sum = arr => arr.reduce((s, z) => s + (Number(z.minuten) || 0), 0);
		const soll = Math.round((Number(m.vertrag_std) || 0) * 60);
		const ab = /^\d{4}-\d{2}-\d{2}$/.test(String(m.abrechnung_ab || '')) ? m.abrechnung_ab : '2026-10-05';
		const meine = (Z || []).filter(z => z.mitglied_id === m.mitglied_id && /^\d{4}-\d{2}-\d{2}$/.test(String(z.datum || '')));
		const vorher = sum(meine.filter(z => z.datum < ab));
		const start = (Number(m.startguthaben_min) || 0) + vorher;
		let konto = start;
		const monate = [];
		for (let ym = ab.slice(0, 7); ym <= bisYm; ym = ymNext(ym)) {
			const E = meine.filter(z => z.datum >= ab && z.datum.slice(0, 7) === ym);
			const W = sum(E);
			const r = (R || []).find(x => x.mitglied_id === m.mitglied_id && x.monat === ym);
			const vor = konto;
			let aus, nach;
			if (r) { aus = Number(r.ausgezahlt_min) || 0; nach = Number(r.konto_nachher_min) || 0; }
			else { aus = soll ? Math.min(soll, W + vor) : W; nach = vor + W - aus; }
			monate.push({ monat: ym, soll: r ? Number(r.soll_min) || soll : soll, gearbeitet: W, ausgezahlt: aus, konto_vorher: vor, konto_nachher: nach,
				abgeschlossen: !!r, eintraege: E.length, offen: E.filter(z => z.status !== 'freigegeben').length });
			konto = nach;
		}
		return { soll, ab, start, vorher, monate };
	}

	/**
	 * Vormonat prüfen (Code von „Monat prüfen“, live seit 31.10.2026). D: Ergebnis von team_laden; jetzt: Zeit in ms.
	 * Ergebnis: null (nach Tag 10 oder nichts zu tun) oder { text, abschluesse, anzahl, fehlt, monat, an, kurz }.
	 */
	static pruefen(D, jetzt = Date.now()) {
		const M = C_Monatsabschluss;
		D = D || {};
		const alle = (D.mitglieder || []).filter(m => m && m.mitglied_id && m.typ !== 'agent' && m.status !== 'gesperrt');
		const zeiten = (D.zeiten || []).filter(z => z && z.zeit_id);
		const R = D.abrechnung || [];
		const heute = new Date(jetzt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
		const tag = Number(heute.slice(8, 10));
		if (tag > 10) return null;
		const [jj, mm] = heute.slice(0, 7).split('-').map(Number);
		const vm = mm === 1 ? (jj - 1) + '-12' : jj + '-' + String(mm - 1).padStart(2, '0');
		const monatName = M.MONATE[Number(vm.slice(5)) - 1] + ' ' + vm.slice(0, 4);
		const std = min => (Math.round((Number(min) || 0) / 6) / 10).toLocaleString('de-DE') + ' Std';
		const pm = min => (min > 0 ? '+' : '') + std(min);
		const portal = M.PORTAL + vm;

		const abschluesse = [], fertig = [], fehlt = [];
		for (const m of alle) {
			if (!(Number(m.vertrag_std) > 0)) continue;
			if (R.some(r => r.mitglied_id === m.mitglied_id && r.monat === vm)) continue;
			const offen = zeiten.filter(z => z.mitglied_id === m.mitglied_id && String(z.datum).slice(0, 7) === vm && z.status !== 'freigegeben');
			if (offen.length) { fehlt.push(m.name + ': ' + offen.length + ' Einträge (' + std(offen.reduce((s, z) => s + (Number(z.minuten) || 0), 0)) + ') noch nicht freigegeben'); continue; }
			const mo = M.zeitkontoRechnen(m, zeiten, R, vm).monate.find(x => x.monat === vm);
			if (!mo) continue;
			abschluesse.push({ abrechnung_id: m.mitglied_id + '_' + vm, mitglied_id: m.mitglied_id, monat: vm, soll_min: mo.soll, gearbeitet_min: mo.gearbeitet, ausgezahlt_min: mo.ausgezahlt,
				konto_vorher_min: mo.konto_vorher, konto_nachher_min: mo.konto_nachher, eintraege: mo.eintraege, erstellt: new Date(jetzt).toISOString(), erstellt_von: 'automatik' });
			fertig.push(m.name + ': ' + std(mo.gearbeitet) + ' gearbeitet, ' + std(mo.ausgezahlt) + ' ausgezahlt, Überstundenkonto ' + pm(mo.konto_nachher));
		}
		if (!abschluesse.length && !fehlt.length) return null;
		let text = 'Monatsabschluss ' + monatName + '\n';
		if (fehlt.length) text += '\nBitte noch freigeben, sonst kann der Monatsnachweis nicht erstellt werden:\n' + fehlt.map(x => '• ' + x).join('\n') + '\n';
		if (fertig.length) text += '\nAbgeschlossen, Monatsnachweis als PDF bereit:\n' + fertig.map(x => '• ' + x).join('\n') + '\n';
		text += '\nIm Team-Portal öffnen:\n' + portal;
		const timo = (D.mitglieder || []).find(m => m.rolle === 'admin' && m.telefon) || {};
		return { text, abschluesse, anzahl: abschluesse.length, fehlt: fehlt.length, monat: monatName, an: String(timo.telefon || '').replace('+', ''), kurz: (fehlt.length ? fehlt.join('; ') : fertig.join('; ')).slice(0, 900) };
	}
}

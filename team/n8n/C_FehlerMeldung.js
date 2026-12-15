// Fehlermeldung per E-Mail für die Workflows der PostgreSQL-Entwicklung (portal_dev), Namespace-Klasse (nur static).
// Läuft im Code-Knoten „Melden?“ des Fehler-Workflows (gebaut von team/n8n/bauen-fehler-meldung.mjs) und in Node (Tests).
// Kein Netz, kein require. Getestet: team/test/fehler-meldung.test.mjs
//
// Spam-Bremse (Idee aus Timos „⚠️ Überwacher“, 02.12.2026): Jeder Fehler wird beim ersten Mal sofort gemeldet. Derselbe Fehler
// (gleicher Workflow, gleicher Text ohne Zahlen) ist danach gestuft still: 15 Min → 60 Min → 6 Std; unterdrückte Läufe werden gezählt
// und in der nächsten Meldung genannt. Nach 2 Std ohne diesen Fehler beginnt die Stufung von vorn.
// Höchstens 12 Meldungen pro Stunde über alle Workflows, danach eine Sammelmeldung pro Stunde.
export class C_FehlerMeldung {
	static STUFEN_MIN = [15, 60, 360];
	static MAX_PRO_STUNDE = 12;
	static N8N = 'https://n8n.hm-storage.de';

	/** Schlüssel eines Fehlers: Workflow + Fehlertext ohne Zahlen (Zeiten, IDs) */
	static schluessel(wf, text) {
		const norm = String(text || '').toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().slice(0, 120);
		return String(wf.id || wf.name || 'Workflow') + '|' + norm;
	}

	/**
	 * Entscheiden, ob gemeldet wird. s = $getWorkflowStaticData('global') (wird verändert), d = Ausgabe des Error Triggers, jetzt = ms.
	 * Ergebnis: null (still) oder { betreff, text }.
	 */
	static pruefen(s, d, jetzt) {
		const F = C_FehlerMeldung;
		const wf = (d && d.workflow) || {}, ex = (d && d.execution) || {};
		const fehler = String((ex.error && (ex.error.message || ex.error.description)) || '');
		const name = wf.name || 'Workflow';
		s.bremse = s.bremse || {};
		s.global = s.global || { fenster: 0, gesendet: 0, unterdrueckt: 0, sammelBis: 0 };
		for (const k of Object.keys(s.bremse)) if ((s.bremse[k].zuletzt || 0) < jetzt - 24 * 3600e3) delete s.bremse[k];
		const key = F.schluessel(wf, fehler);
		let e = s.bremse[key] || { bis: 0, n: 0, stufe: 0, zuletzt: 0 };
		if (e.zuletzt && e.zuletzt < jetzt - 2 * 3600e3) e = { bis: 0, n: 0, stufe: 0, zuletzt: 0 };
		e.zuletzt = jetzt;
		if (e.bis > jetzt) { e.n += 1; s.bremse[key] = e; return null; }
		const g = s.global;
		if (g.fenster < jetzt - 3600e3) { g.fenster = jetzt; g.gesendet = 0; g.unterdrueckt = 0; }
		if (g.gesendet >= F.MAX_PRO_STUNDE) {
			g.unterdrueckt += 1; e.n += 1; s.bremse[key] = e;
			if (g.sammelBis && g.sammelBis > jetzt) return null;
			g.sammelBis = jetzt + 3600e3;
			return { betreff: '⚠️ n8n (PostgreSQL-Entwicklung): zu viele Fehler',
				text: 'In der letzten Stunde ' + g.gesendet + ' Fehler gemeldet, ' + g.unterdrueckt + ' weitere unterdrückt.\nBitte in n8n nachsehen: ' + F.N8N + '/home/executions' };
		}
		const ruhe = F.STUFEN_MIN[Math.min(e.stufe, F.STUFEN_MIN.length - 1)];
		s.bremse[key] = { bis: jetzt + ruhe * 60e3, n: 0, stufe: e.stufe + 1, zuletzt: jetzt };
		g.gesendet += 1;
		const zeit = new Date(jetzt).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });
		const zeilen = [
			'Der Workflow „' + name + '“ ist gescheitert.',
			'',
			'Baustein: ' + (ex.lastNodeExecuted || '—'),
			'Fehler:   ' + (fehler ? fehler.slice(0, 1500) : '—'),
			'Zeit:     ' + zeit,
			'Lauf:     ' + (ex.url || (wf.id && ex.id ? F.N8N + '/workflow/' + wf.id + '/executions/' + ex.id : '—'))
		];
		if (e.n > 0) zeilen.push('', 'Seit der letzten Meldung ' + e.n + ' weitere Läufe mit demselben Fehler (nicht einzeln gemeldet).');
		zeilen.push('', 'Derselbe Fehler wird jetzt ' + (ruhe >= 60 ? ruhe / 60 + ' Std' : ruhe + ' Min') + ' lang nicht erneut gemeldet.');
		return { betreff: '⚠️ n8n-Fehler: ' + name, text: zeilen.join('\n') };
	}
}

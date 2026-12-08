// Kurs-Community (Namespace-Klasse): Logik für die öffentliche Community der Kursseiten (Fragen an alle, Antworten, private Nachricht an
// den Dozenten, „Verbesserung vorschlagen“). Läuft in den Code-Knoten des n8n-Workflows „KURS: Community (Fragen, Antworten, Nachricht an
// Dozent)“ (gebaut von team/n8n/bauen-kurs-community.mjs). Bis 08.12.2026 gab es den Workflow nur in n8n (Ada8rALcoZZDCEKp, live seit
// 31.10.2026, gesichert als team/n8n/kurs-community.supabase.vorlage.json); der Code von „Anfrage prüfen“ ist hier unverändert übernommen
// (pruefen), Lesen und Schreiben gehen jetzt über C_DataBase.
// Aufrufer: docs/community/, docs/index.html (Zähler), docs/modul-1-1/, -1-2/, -1-3/ und docs/unternehmer/ („Verbesserung vorschlagen“).
// Keine Abhängigkeiten, kein Netz. Getestet: team/test/kurs-community.test.mjs
//
// Ablauf im Workflow:
//   1. laden(dataBase)                   → Leseauftrag „Community laden“ (alle Einträge, älteste zuerst, höchstens 2000)
//   2. pruefen(body, zeilen, jetzt, zufall)
//        → { weiter: 0, code, antwort }                    Fehler (400, 403, 404, 429)
//        → { weiter: 1, antwort: { ok, fragen, nachrichten, module } }   Liste
//        → { weiter: 2, tabelle, row, melden, antwort }    Beitrag speichern (kurs_community oder team_vorschlaege), dann Telegram
//   3. speichern(dataBase, p)            → Schreibauftrag „Beitrag speichern“
export class C_KursCommunity {
	/** Kurscode der Schulungsklassen (für alle gleich) */
	static KURSCODE = 'MOMENTUM26';
	static MODULE = ['Allgemein', 'Modul 1.1', 'Modul 1.2', 'Modul 1.3'];
	static PORTAL = 'https://flowtimotion-cyber.github.io/N8N-Automation/team/#/tab/kurs';
	static VORSCHLAEGE = 'https://flowtimotion-cyber.github.io/N8N-Automation/team/#/tab/vorschlaege';
	/** Höchstens so viele Einträge werden gelesen (wie live) */
	static LIMIT = 2000;

	/** Leseauftrag „Community laden“: alle Einträge, älteste zuerst (live: select=*&order=erstellt.asc&limit=2000) */
	static laden(dataBase) {
		return dataBase.lesen('kurs_community', { sortierung: ['erstellt'], limit: C_KursCommunity.LIMIT });
	}

	/** Schreibauftrag „Beitrag speichern“ für ein Ergebnis von pruefen() mit weiter = 2 */
	static speichern(dataBase, p) {
		return dataBase.neu(p.tabelle || 'kurs_community', p.row);
	}

	/**
	 * Anfrage der Kursseite prüfen und Antwort bzw. Speichern vorbereiten (Code von „Anfrage prüfen“, live seit 31.10.2026).
	 * body = Rumpf der Anfrage (Objekt oder JSON-Text), zeilen = alle Einträge aus kurs_community,
	 * jetzt = Zeit in ms (Standard: jetzt), zufall = Zufallsquelle wie Math.random (für die IDs).
	 */
	static pruefen(body, zeilen, jetzt = Date.now(), zufall = Math.random) {
		const K = C_KursCommunity;
		let b = body || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const rows = (zeilen || []).filter(r => r && r.eintrag_id);
		const raus = (code, fehler) => ({ weiter: 0, code, antwort: { ok: false, fehler } });
		const txt = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim().slice(0, n);
		const tid = String(b.teilnehmer_id || '');
		if (!/^t_[0-9a-f]{24}$/.test(tid)) return raus(400, 'Bitte öffne die Community aus dem Kurs heraus (du musst im Kurs angemeldet sein).');
		const aktion = String(b.aktion || 'liste');
		if (txt(b.kurscode, 40).toUpperCase().replace(/\s+/g, '') !== K.KURSCODE) return raus(403, 'Die Community ist nur für Teilnehmende mit dem richtigen Kurscode. Bitte trag ihn im Kurs auf der Startseite ein.');
		const vorname = s => txt(s, 60).split(/\s+/)[0] || 'Teilnehmer';
		const MODULE = K.MODULE.slice();
		const kurz = r => ({ id: r.eintrag_id, art: r.art, frage_id: r.frage_id || '', modul: r.modul || 'Allgemein', name: r.autor_typ === 'dozent' ? (r.name || 'Dozent') : vorname(r.name),
			dozent: r.autor_typ === 'dozent', text: r.text, erstellt: r.erstellt, erledigt: r.erledigt === true, meins: r.teilnehmer_id === tid });

		if (aktion === 'liste') {
			const sichtbar = rows.filter(r => r.status === 'sichtbar');
			const fragen = sichtbar.filter(r => r.art === 'frage').map(f => ({ ...kurz(f), antworten: sichtbar.filter(a => a.art === 'antwort' && a.frage_id === f.eintrag_id).map(kurz) }))
				.sort((x, y) => String(y.erstellt).localeCompare(String(x.erstellt)));
			const meineN = rows.filter(r => r.art === 'nachricht' && r.teilnehmer_id === tid).map(n => ({ ...kurz(n),
				antworten: rows.filter(a => a.art === 'antwort' && a.frage_id === n.eintrag_id && a.status !== 'versteckt').map(kurz) }))
				.sort((x, y) => String(y.erstellt).localeCompare(String(x.erstellt)));
			return { weiter: 1, antwort: { ok: true, fragen, nachrichten: meineN, module: MODULE } };
		}

		const kurscode = K.KURSCODE;
		const name = txt(b.name, 60);
		if (name.length < 2) return raus(400, 'Bitte trag im Kurs zuerst deinen Namen ein.');
		const text = txt(b.text, 4000);
		if (text.length < 5) return raus(400, 'Bitte schreib etwas mehr (mindestens ein paar Worte).');
		const heute = rows.filter(r => r.teilnehmer_id === tid && jetzt - new Date(r.erstellt).getTime() < 864e5).length;
		if (heute >= 15) return raus(429, 'Du hast heute schon viele Beiträge geschrieben. Bitte morgen weiter oder schreib dem Dozenten direkt.');
		const rnd = n => { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(zufall() * 16).toString(16); return s; };
		const modul = MODULE.includes(b.modul) ? b.modul : 'Allgemein';
		const row = { eintrag_id: 'c_' + jetzt.toString(36) + rnd(6), teilnehmer_id: tid, kurscode, name: vorname(name), autor_typ: 'teilnehmer', text, modul };
		const PORTAL = K.PORTAL;
		let melden = '';
		if (aktion === 'frage') {
			Object.assign(row, { art: 'frage', status: 'sichtbar' });
			melden = '💬 Neue Frage in der Kurs-Community (' + modul + ') von ' + row.name + ':\n\n' + text.slice(0, 900) + '\n\nBeantworten im Team-Portal: ' + PORTAL;
		} else if (aktion === 'antwort') {
			const f = rows.find(r => r.eintrag_id === b.frage_id && r.art === 'frage' && r.status === 'sichtbar');
			if (!f) return raus(404, 'Diese Frage gibt es nicht mehr.');
			Object.assign(row, { art: 'antwort', status: 'sichtbar', frage_id: f.eintrag_id, modul: f.modul });
			melden = '↪️ Neue Antwort in der Kurs-Community von ' + row.name + ' auf „' + String(f.text).slice(0, 80) + '“:\n\n' + text.slice(0, 600);
		} else if (aktion === 'nachricht') {
			Object.assign(row, { art: 'nachricht', status: 'privat' });
			melden = '✉️ Private Nachricht an den Dozenten (' + modul + ') von ' + row.name + ':\n\n' + text.slice(0, 900) + '\n\nAntworten im Team-Portal: ' + PORTAL;
		} else if (aktion === 'verbesserung') {
			// Fehler oder Idee zum Kurs: landet im Team-Portal unter „Vorschläge“ (Bereich Kurs & Teilnehmer)
			const fehler = b.art === 'fehler';
			const stelle = modul + ' · ' + (txt(b.schritt, 80) || '–');
			const iso = new Date(jetzt).toISOString();
			const v = { vorschlag_id: 'v_' + jetzt.toString(36) + rnd(6),
				titel: (fehler ? '🐞 Fehler im Kurs: ' : '💡 Kurs-Idee: ') + text.replace(/\s+/g, ' ').slice(0, 110),
				text: text + '\n\n**Von:** ' + row.name + ' (Teilnehmer)\n**Stelle:** ' + stelle + (txt(b.seite, 120) ? '\n**Seite:** ' + txt(b.seite, 120) : '') + '\n\n_Automatisch aus dem Kurs über „Verbesserung vorschlagen“._',
				bereich: 'Kurs & Teilnehmer', status: 'neu', autor: 'kurs:' + row.name, stimmen: [], erstellt: iso, geaendert: iso };
			melden = (fehler ? '🐞 Fehler im Kurs gemeldet' : '💡 Verbesserungsidee zum Kurs') + ' von ' + row.name + ' (' + stelle + '):\n\n' + text.slice(0, 900) + '\n\nIm Team-Portal unter Vorschläge: ' + K.VORSCHLAEGE;
			return { weiter: 2, tabelle: 'team_vorschlaege', row: v, melden, antwort: { ok: true, id: v.vorschlag_id } };
		} else return raus(400, 'Unbekannte Aktion.');
		return { weiter: 2, tabelle: 'kurs_community', row, melden, antwort: { ok: true, id: row.eintrag_id } };
	}
}

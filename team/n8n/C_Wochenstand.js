// Wochenstand (Namespace-Klasse): schreibt jeden Montag den „Wochenstand“ der Vorwoche als Notiz ins Projekt „Firmenwissen“ – Wissen für den
// Portal-Assistenten (team/n8n/C_PortalAssistent.js liest die letzten vier Wochenstände). Legt beim ersten Lauf auch das Projekt „Firmenwissen“
// und die Startnotizen „Aktuelles“ und „Über Momentum“ an, falls sie fehlen. Keine Arbeitszeiten, keine Kontaktdaten, keine Zugangsdaten.
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Wochenstand für den Portal-Assistenten“ (gebaut von team/n8n/bauen-wochenstand.mjs).
// Bis 07.12.2026 stand die Logik nur im Live-Workflow (f0AG5NxtwzSyDr2c, Stand 31.10.2026); hier unverändert übernommen, nur die Zeit kommt
// von außen (jetzt in ms) und die Schreibaufträge laufen über C_DataBase. Texte der Startnotizen wörtlich.
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/wochenstand.test.mjs
//
// Ablauf:
//   1. datenAuftrag(dataBase)        → Auftrag: team_laden() (alle Portaldaten)
//   2. Ausführungsknoten „Team-Daten laden“
//   3. bauen(D, jetzt)               → { ops: [{ tab, row, upsert }], kursTelegram }  (Montags: Vorwoche; sonst Zwischenstand der laufenden Woche)
//   4. auftrag(dataBase, op)         → je op ein Schreibauftrag (neu bzw. ersetzen über notiz_id); Ausführungsknoten je Item
//   5. telegram(kursTelegram, jetzt) → { text } nur montags und nur mit Hinweisen aus dem Kurs, sonst null
export class C_Wochenstand {
	static AKTUELLES = `Neuigkeiten bei Momentum – neueste oben, immer mit Datum. Der Portal-Assistent liest diese Notiz bei jeder Frage komplett. Keine Passwörter hier eintragen.

## 16.10.2026
- Team-Portal erweitert: Arbeitszeit mit Vertragsstunden, Überstundenkonto und Monatsnachweis als PDF fürs Lohnbüro; Team-Ansicht der Stunden für Timo und Murat.
- Neuer Reiter „Vorschläge“: Ideen und Änderungswünsche zum Portal eintragen und mit „Finde ich gut“ unterstützen.
- Neuer Assistent unten rechts („Fragen?“) für Fragen zu Momentum und zum Portal.
- WhatsApp-Benachrichtigungen werden gerade über Meta eingerichtet. Bis dahin bekommt Timo die Hinweise per Telegram.
- Die GmbH „Momentum KI Akademie“ ist in Gründung.`;

	static UEBER_MOMENTUM = `Grundlagen zur Momentum KI Akademie. Bitte aktuell halten – der Portal-Assistent nutzt diese Notiz als Wissensbasis.

## Wer wir sind
- Momentum KI Akademie: Weiterbildung zu KI und Automation. Webseite momentum-ki-akademie.de, Instagram @momentumkiakademie.
- Die GmbH „Momentum KI Akademie“ wird gerade gegründet. Die Kurse sollen über sie nach AZAV zertifiziert werden (geförderte Weiterbildung).
- Leitung: Timo Merz. Projektumsetzungen bei Kunden (Automationen, KI-Systeme) laufen über Hermetik Marketing.

## Was wir anbieten
- Schulungen für Mitarbeitende von Unternehmen (Einsteiger ohne Technikhintergrund) und für Unternehmer.
- Direkter Verkauf von Systemen: Beratungsgespräch und Einrichtung eines Automations-Agenten – eigener Server oder gehostet, wir finden den passenden Weg.

## Kurse
- Modul 1 „Automationen mit n8n und Claude Code“: Teil 1 Grundlagen und Prozess-Steckbrief, Teil 2 Praxis (Claude Code, per MCP mit der Kurs-n8n verbinden, Workflows bauen lassen), Teil 3 eigener Server (Hetzner) – erklärt, Umsetzung auf Wunsch per persönlichem Angebot.
- Kurs-Instanz der Teilnehmenden: momentumki.app.n8n.cloud. Unsere eigenen Automationen laufen auf n8n.hm-storage.de.
- In Vorbereitung: Modul zu Hermes (eigener KI-Agent) und zum Firmen-Gedächtnis.

## Werkzeuge
- n8n, Supabase, Claude Code, Codex, Hermes, Lovable (Webseite), HeyGen und Higgsfield (Videos), GitHub (Team-Portal und Kursseiten).`;

	/** Auftrag: alle Portaldaten lesen (team_laden). */
	static datenAuftrag(dataBase) {
		return dataBase.funktion('team_laden', {});
	}

	/**
	 * Wochenstand und fehlende Startdaten. D: Ergebnis von team_laden; jetzt: Zeit in ms.
	 * Ergebnis: { ops: [{ tab, row, upsert }], kursTelegram } – upsert: Notiz anlegen oder ersetzen (Schlüssel notiz_id).
	 */
	static bauen(D, jetzt) {
		D = D || {};
		const alle = (D.mitglieder || []).filter(m => m && m.mitglied_id);
		const name = id => (alle.find(m => m.mitglied_id === id) || {}).name || id || '–';
		const tz = d => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
		const heute = tz(jetzt);
		const tagDate = s => new Date(s + 'T12:00:00Z');
		const plus = (s, n) => { const d = tagDate(s); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
		const wd = (tagDate(heute).getUTCDay() + 6) % 7; // 0 = Montag
		const montagDiese = plus(heute, -wd);
		// Montags: komplette Vorwoche. An anderen Tagen (z. B. manueller Lauf): Zwischenstand der laufenden Woche – wird am Montag überschrieben.
		const zwischen = wd !== 0;
		const von = zwischen ? montagDiese : plus(montagDiese, -7), bis = zwischen ? heute : plus(montagDiese, -1);
		const isoWoche = ds => { const t = tagDate(ds); const w0 = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - w0 + 3); const j = t.getUTCFullYear(); const e = new Date(Date.UTC(j, 0, 4)); const w = 1 + Math.round(((t - e) / 864e5 - 3 + ((e.getUTCDay() + 6) % 7)) / 7); return { j, w }; };
		const kw = isoWoche(von);
		const inWoche = ts => { if (!ts) return false; const d = tz(ts); return d >= von && d <= bis; };
		const fmt = s => s ? s.slice(8, 10) + '.' + s.slice(5, 7) + '.' : '';
		const GEHEIM = /(passw|kennw|password|pwd|\bpw\b|token|api[\s_-]?key|secret|zugangsdaten)/i;
		const sauber = t => String(t || '').split('\n').filter(z => !GEHEIM.test(z)).join(' ').replace(/\s+/g, ' ').trim();

		const A = (D.aufgaben || []).filter(a => a && a.aufgabe_id);
		const erledigt = A.filter(a => a.status === 'Erledigt' && inWoche(a.erledigt_am));
		const neu = A.filter(a => inWoche(a.erstellt));
		const offen = A.filter(a => a.status !== 'Erledigt');
		const naechste = offen.filter(a => a.deadline && a.deadline >= heute && a.deadline <= plus(heute, 6)).sort((a, b) => a.deadline.localeCompare(b.deadline));
		const ueberfaellig = offen.filter(a => a.deadline && a.deadline < heute);
		const titelVon = id => (A.find(a => a.aufgabe_id === id) || {}).titel || 'Aufgabe';
		const berichte = (D.verlauf || []).filter(v => v && v.art === 'bericht' && inWoche(v.erstellt));
		const V = (D.vorschlaege || []);
		const vNeu = V.filter(v => inWoche(v.erstellt));
		const vUm = V.filter(v => v.status === 'umgesetzt' && inWoche(v.geaendert));
		// Verbesserungsvorschläge aus dem Kurs (Knopf „Verbesserung vorschlagen“ und Kurs-Chat)
		const ausKurs = v => /^kurs:/.test(String(v.autor || ''));
		const kName = v => String(v.autor || '').slice(5) || 'Teilnehmer';
		const kStelle = v => { const m = String(v.text || '').match(/\*\*Stelle:\*\*\s*([^\n]+)/); return m ? m[1].trim() : ''; };
		const kText = v => sauber(String(v.text || '').split(/\n\n\*\*Von:\*\*/)[0]).slice(0, 400);
		const kNeu = V.filter(v => ausKurs(v) && inWoche(v.erstellt)).sort((a, b) => String(a.erstellt).localeCompare(String(b.erstellt)));
		const kOffenAlt = V.filter(v => ausKurs(v) && !inWoche(v.erstellt) && ['neu', 'geplant', 'in Arbeit'].includes(v.status));
		const kZeile = v => (/^🐞/.test(v.titel) ? '🐞 Fehler' : '💡 Idee') + ' von ' + kName(v) + (kStelle(v) ? ' (' + kStelle(v) + ')' : '') + ' [' + v.status + ']: ' + kText(v);
		const S = (D.social || []);
		const sVer = S.filter(p => p.status === 'Veröffentlicht' && p.datum >= von && p.datum <= bis);
		const sPlan = S.filter(p => p.status !== 'Veröffentlicht' && p.datum >= heute && p.datum <= plus(heute, 6));
		const sysNeu = (D.systeme || []).filter(s => inWoche(s.geaendert));

		const liste = (arr, f, leer) => arr.length ? arr.map(x => '- ' + f(x)).join('\n') : '- ' + leer;
		const text = [
			(zwischen ? 'Zwischenstand der laufenden Woche, wird am Montag durch den vollständigen Wochenstand ersetzt. ' : '') + 'Automatisch erstellt am ' + fmt(heute) + heute.slice(0, 4) + ' aus dem Team-Portal. Zeitraum: ' + fmt(von) + ' bis ' + fmt(bis) + bis.slice(0, 4) + '.',
			'', '## Erledigt (' + erledigt.length + ')',
			liste(erledigt, a => a.titel + ' – ' + name(a.verantwortlich) + (a.projekt ? ' (' + a.projekt + ')' : ''), 'nichts als erledigt markiert'),
			'', '## Neu angelegt (' + neu.length + ')',
			liste(neu.slice(0, 40), a => a.titel + ' – zuständig ' + name(a.verantwortlich) + ', Prio ' + a.prio + (a.deadline ? ', bis ' + fmt(a.deadline) : ''), 'keine neuen Aufgaben'),
			'', '## Berichte der KI-Agenten',
			liste(berichte.slice(0, 15), v => name(v.autor) + ' zu „' + titelVon(v.aufgabe_id) + '“: ' + sauber(v.text).slice(0, 300), 'keine Berichte'),
			'', '## Systeme geändert',
			liste(sysNeu, s => s.name + ' – ' + s.status, 'keine Änderungen'),
			'', '## Verbesserungsvorschläge aus dem Kurs (' + kNeu.length + ' neu' + (kOffenAlt.length ? ', ' + kOffenAlt.length + ' ältere noch offen' : '') + ')',
			liste(kNeu, kZeile, 'keine neuen Hinweise aus dem Kurs'),
			...(kOffenAlt.length ? ['Noch offen aus früheren Wochen:', liste(kOffenAlt.slice(0, 15), kZeile, '')] : []),
			'', '## Vorschläge zum Portal',
			liste(vNeu.filter(v => !ausKurs(v)).map(v => 'neu: ' + v.titel + ' (von ' + name(v.autor) + ')').concat(vUm.map(v => 'umgesetzt: ' + v.titel)), x => x, 'keine Änderungen'),
			'', '## Social Media',
			liste(sVer.map(p => 'veröffentlicht ' + fmt(p.datum) + ' ' + p.kanal + ': ' + p.thema).concat(sPlan.map(p => 'geplant ' + fmt(p.datum) + ' ' + p.kanal + ': ' + p.thema + ' (' + p.status + ')')), x => x, 'nichts veröffentlicht oder geplant'),
			'', '## Fällig in den nächsten 7 Tagen (' + naechste.length + ')',
			liste(naechste, a => fmt(a.deadline) + ' ' + a.titel + ' – ' + name(a.verantwortlich), 'keine Deadlines'),
			'', '## Überfällig (' + ueberfaellig.length + ')',
			liste(ueberfaellig.slice(0, 20), a => a.titel + ' – ' + name(a.verantwortlich) + ', war fällig ' + fmt(a.deadline), 'nichts überfällig'),
			'', 'Stand der offenen Aufgaben insgesamt: ' + offen.length + '.'
		].join('\n');

		const zeit = new Date(jetzt).toISOString();
		const ops = [];
		const proj = (D.projekte || []).find(p => p.name === 'Firmenwissen');
		if (!proj) ops.push({ tab: 'team_projekte', row: { projekt_id: 'j_firmenwissen', name: 'Firmenwissen', beschreibung: 'Wissen für das Team und den Portal-Assistenten. Notizen in diesem Projekt liest der Assistent komplett und vorrangig. Neueste Infos in „Aktuelles“ eintragen, immer mit Datum.', status: 'aktiv', farbe: '#1FA9B0', verantwortlich: 'm_timo', reihenfolge: 90, geaendert: zeit } });
		const hatNotiz = t => (D.notizen || []).some(n => n && String(n.titel).toLowerCase() === t.toLowerCase());
		if (!hatNotiz('Aktuelles')) ops.push({ tab: 'team_notizen', row: { notiz_id: 'n_aktuelles', titel: 'Aktuelles', projekt: 'Firmenwissen', autor: 'agent-claude', geaendert_von: 'agent-claude', erstellt: zeit, geaendert: zeit, inhalt: C_Wochenstand.AKTUELLES } });
		if (!hatNotiz('Über Momentum')) ops.push({ tab: 'team_notizen', row: { notiz_id: 'n_ueber_momentum', titel: 'Über Momentum', projekt: 'Firmenwissen', autor: 'agent-claude', geaendert_von: 'agent-claude', erstellt: zeit, geaendert: zeit, inhalt: C_Wochenstand.UEBER_MOMENTUM } });
		// Montags-Nachricht an Timo: Verbesserungsvorschläge aus dem Kurs der letzten Woche (nur wenn es welche gibt)
		const kursTelegram = (kNeu.length || kOffenAlt.length) ? '📋 Kurs-Verbesserungen ' + fmt(von) + ' bis ' + fmt(bis) + '\n\n' +
			(kNeu.length ? kNeu.map(v => '• ' + kZeile(v).slice(0, 350)).join('\n') : 'Keine neuen Hinweise diese Woche.') +
			(kOffenAlt.length ? '\n\nNoch offen aus früheren Wochen: ' + kOffenAlt.length : '') +
			'\n\nIm Team-Portal unter Vorschläge: https://flowtimotion-cyber.github.io/N8N-Automation/team/#/tab/vorschlaege' : '';
		const id = 'n_wochenstand_' + kw.j + 'w' + String(kw.w).padStart(2, '0');
		ops.push({ tab: 'team_notizen', upsert: true, row: { notiz_id: id, titel: 'Wochenstand KW ' + String(kw.w).padStart(2, '0') + '/' + kw.j, projekt: 'Firmenwissen', inhalt: text, autor: 'agent-claude', geaendert_von: 'agent-claude', erstellt: zeit, geaendert: zeit } });
		return { ops, kursTelegram };
	}

	/** Schreibauftrag für eine op aus bauen(): Wochenstand anlegen oder ersetzen, sonst neu anlegen. */
	static auftrag(dataBase, op) {
		return op.upsert ? dataBase.ersetzen(op.tab, op.row, 'notiz_id') : dataBase.neu(op.tab, op.row);
	}

	/** Nur am Montag (regulärer Lauf) und nur wenn es Verbesserungsvorschläge aus dem Kurs gibt: Nachricht an Timo. */
	static telegram(kursTelegram, jetzt) {
		const t = String(kursTelegram || '');
		const montag = new Date(jetzt).toLocaleDateString('en-US', { timeZone: 'Europe/Berlin', weekday: 'short' }) === 'Mon';
		if (!t || !montag) return null;
		return { text: t.length > 4000 ? t.slice(0, 3990) + ' …' : t };
	}
}

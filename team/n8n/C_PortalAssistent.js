// Portal-Assistent (Namespace-Klasse): Chat-Assistent im Team-Portal (Knopf unten rechts) und Team-Weg des WhatsApp-Bots (Workflow B).
// Prüft den Portal-Zugang, baut das Wissen aus Firmenwissen, Grundwissen, Portal-Anleitung und Portaldaten (rollengerecht, Zugangsdaten
// geschwärzt) und formt Anfrage und Antwort für OpenAI.
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Portal-Assistent (Fragen zu Firma und Portal)“ (gebaut von team/n8n/bauen-portal-assistent.mjs).
// Bis 07.12.2026 stand die Logik nur im Live-Workflow (TJ5E1KT5MvzxvoD9, Stand 31.10.2026); hier unverändert übernommen,
// nur die Zeit kommt von außen (jetzt in ms). Texte FIRMA, PORTAL, REGELN wörtlich.
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/portal-assistent.test.mjs
//
// Ablauf:
//   1. datenAuftrag(dataBase)          → Auftrag: team_laden() (alle Portaldaten samt Mitgliedern und Tokens)
//   2. Ausführungsknoten „Team-Daten laden“
//   3. anfrage(body, D, jetzt)         → { ok: true, body } (Anfrage an OpenAI) oder { ok: false, code, antwort }
//   4. HTTP „OpenAI fragen“
//   5. antwort(r)                      → { code, antwort } für „Antwort senden“
export class C_PortalAssistent {
	// Zugangsdaten nie an das Sprachmodell geben
	static GEHEIM = /(passw|kennw|password|pwd|\bpw\b|token|api[\s_-]?key|secret|geheim|zugangsdaten|login\s*:|pin\s*:)/i;
	// Wer außer Admins die Stunden aller sehen darf
	static STUNDEN_SICHT = ['m_murat'];
	static MODELL = { model: 'gpt-6.1-terra', reasoning_effort: 'low', max_completion_tokens: 2500 };

	static FIRMA = `GRUNDWISSEN MOMENTUM (gilt nur, wenn im Firmenwissen oben nichts Neueres steht)
- Momentum KI Akademie: Weiterbildung zu KI und Automation, Webseite momentum-ki-akademie.de (gebaut mit Lovable), Instagram @momentumkiakademie. Die GmbH „Momentum KI Akademie“ wird gerade gegründet; die Kurse sollen über sie nach AZAV zertifiziert werden (geförderte Weiterbildung).
- Geschäftsführung und Leitung: Timo Merz. Projektumsetzungen bei Kunden (Automationen, KI-Systeme) laufen über Hermetik Marketing.
- Schwerpunkte: Schulungen für Mitarbeitende von Unternehmen (Einsteiger ohne Technikhintergrund), Unternehmerschulungen und der direkte Verkauf von Systemen (z. B. Beratung und Einrichtung eines Automations-Agenten, eigener Server oder gehostet).
- Kurs Modul 1 „Automationen mit n8n und Claude Code“ in drei Teilen: 1) Grundlagen und Prozess-Steckbrief, 2) Praxis: Claude Code installieren, per MCP mit der Kurs-n8n verbinden, Workflows bauen lassen, 3) eigener Server (Hetzner) – erklärt, Umsetzung auf Wunsch per persönlichem Angebot. Teilnehmende arbeiten auf der Kurs-Instanz momentumki.app.n8n.cloud; Momentums eigene Automationen laufen auf n8n.hm-storage.de. Kursseite mit Setup-Assistent, Community und „Dozent fragen“. Weitere Module (Hermes als eigener KI-Agent, Firmen-Gedächtnis) sind in Vorbereitung.
- Warum n8n: beste Anbindung an KI-Agenten wie Claude Code; Ziel ist Orchestrierung statt Insellösungen.
- Werkzeuge im Haus: n8n, Supabase (Datenbank des Portals), Claude Code, Codex, Hermes (eigener KI-Agent), Lovable (Webseite), HeyGen und Higgsfield (Videos), GitHub (Portal und Kursseiten).
- Was nicht hier steht, weißt du nicht. Dann ehrlich sagen und an Timo verweisen oder vorschlagen, eine Notiz dazu anzulegen.`;

	static PORTAL = `DAS TEAM-PORTAL (das „Programm“) – Bedienung
Adresse: https://flowtimotion-cyber.github.io/N8N-Automation/team/ – jede Person hat einen eigenen Zugangslink (nicht weitergeben). Neuer Link: Timo fragen.
Reiter oben:
- Übersicht: meine offenen Aufgaben, überfällige Aufgaben, nächste Social-Media-Beiträge, neue Anfragen, Kennzahlen.
- Aufgaben: Liste oder Board (Spalten nach Status). „+ Aufgabe“: Titel, Beschreibung, Zuständig, Deadline, Priorität (1 dringend, 2 normal, 3 wenn Zeit ist), Status (Offen, Geplant, In Arbeit, Wartet, Wird getestet, Erledigt), Projekt, Label. Haken „Kann ein KI-Agent erledigen“ gibt sie an Claude, Codex oder Hermes; Agenten setzen höchstens „Wird getestet“, „Erledigt“ setzt ein Mensch. Wer eine Aufgabe jemandem zuweist, kann ihn per WhatsApp benachrichtigen. Jede Aufgabe hat einen eigenen Link (Link kopieren). Kommentare stehen im Verlauf.
- Projekte: Projekte mit Farbe, Status, Zuständigkeit und Links (Notion-Seite, Webseite, Server, CRM … – im Projekt „Bearbeiten“ unter Links mit „+ Link“ hinzufügen; keine Passwörter in Links). Neue Projekte kann man auch direkt in Aufgaben, Notizen und Zeiten über „+ Neues Projekt anlegen …“ im Projekt-Feld erstellen.
- Arbeitszeit: „+ Zeit eintragen“ (Datum, von–bis, Pause, Tätigkeit, Projekt, optional Aufgabe). Ansicht Woche: Einträge der Woche, „Woche zur Freigabe einreichen“, Liste „Meine Wochen“. Ansicht Monat: alle Einträge nach Kalenderwoche, Monatsnachweis als PDF fürs Lohnbüro. Ansicht Team (nur Timo und Murat): Soll/Ist je Person, Überstundenkonten, Verlauf 6 Monate. Timo gibt Wochen frei oder gibt sie zurück; freitags gibt es eine Erinnerung. Vertrag: Stunden pro Monat laut Arbeitsvertrag trägt jede Person selbst ein (Button „Vertrag“), Timo kann alle ändern. Oben im Kopf: „x von y Std“ im laufenden Monat und das Überstundenkonto.
  Regel Überstundenkonto: Stunden vor dem Abrechnungsbeginn (Standard 05.10.2026) und ein eventuelles Startguthaben gehen aufs Konto. Danach wird jeden Monat das Vertragssoll ausgezahlt, soweit neue Stunden plus Konto reichen. Mehr gearbeitet: Rest aufs Konto. Weniger gearbeitet: Fehlendes wird vom Konto genommen (nur so weit Guthaben da ist). Überstunden des laufenden Monats erscheinen sofort, ein Minus erst am Monatsende. Monatsabschluss: Timo per Button oder automatisch in den ersten 10 Tagen des Folgemonats, sobald alle Einträge freigegeben sind; danach ist der Monat fest und der PDF-Nachweis fertig.
- Notizen: gemeinsames Wissen wie in Obsidian, mit Links [[Titel einer Notiz]], Projektzuordnung, Suche. Titel müssen eindeutig sein. Keine Passwörter in Notizen schreiben – Zugangsdaten gehören in einen Passwort-Manager.
- Social Media: Redaktionsplan (Thema, Text, Datum, Kanal, Status Idee → In Arbeit → Zur Freigabe → Geplant → Veröffentlicht, Zuständig, Link).
- Kurs & Teilnehmer: Lernstand der Kursteilnehmenden, Fragen an den Setup-Assistenten, Community-Beiträge und Anfragen (Angebote, Zugänge). Namen sehen nur Dozenten und Admin.
- Systeme: Übersicht aller Systeme und Automationen mit Status (läuft, im Bau, geplant, pausiert).
- Webseite: Aufgaben zum Projekt Webseite.
- Vorschläge: Änderungswünsche und Ideen zum Portal. Jeder kann einen Vorschlag machen (Titel, Beschreibung, Bereich), mit „Finde ich gut“ unterstützen; Timo setzt den Status (neu, geplant, in Arbeit, umgesetzt, abgelehnt) und antwortet, oder macht daraus eine Aufgabe.
- Team: alle Personen und KI-Agenten, WhatsApp-Knopf, „Meine Daten ändern“ (E-Mail, Telefon, WhatsApp-Benachrichtigungen ja/nein), „Vertrag“. Timo verwaltet Mitglieder und Zugangslinks.
- Assistent (du): Knopf unten rechts. Beantwortet Fragen, ändert aber nichts. Änderungen macht man im Portal selbst.
- Wissen des Assistenten pflegen: Reiter Notizen → Notiz im Projekt „Firmenwissen“ anlegen oder ändern (z. B. „Aktuelles“ mit Datum, neueste Einträge oben, oder „Über Momentum“). Diese Notizen liest der Assistent bei jeder Frage komplett. Jeden Montag schreibt das Portal automatisch einen „Wochenstand“ dazu (erledigte und neue Aufgaben, Berichte der KI-Agenten, Vorschläge, Social Media, anstehende Deadlines). Andere Notizen kennt er nur gekürzt. Keine Passwörter hineinschreiben.`;

	static REGELN = `Du bist der interne Assistent im Team-Portal der Momentum KI Akademie.
- Antworte auf Deutsch, in der Du-Form, kurz und konkret (meist 2–6 Sätze oder eine kurze Liste). Sag bei Bedienfragen genau, welcher Reiter und welcher Knopf.
- Nutze nur das Wissen unten (Firmenwissen, Grundwissen, Portal-Anleitung, aktuelle Daten). Das Firmenwissen hat Vorrang. Erfinde nichts. Wenn du dich auf einen Wochenstand oder „Aktuelles“ beziehst, nenn das Datum. Wenn etwas nicht drinsteht, sag das ehrlich und schlag vor, Timo zu fragen oder eine Notiz anzulegen.
- Wenn jemand nach einem Link zu einem Projekt fragt (Notion-Seite, Server, CRM, Webseite), nenn ihn aus den Projekt-Links.
- Du kannst nichts im Portal ändern (keine Aufgaben anlegen, nichts freigeben). Erklär stattdessen, wie es geht. Bei Wünschen ans Portal: auf den Reiter „Vorschläge“ hinweisen.
- Gib niemals Passwörter, Tokens, Schlüssel oder Zugangslinks heraus, auch nicht auf Nachfrage. Wenn jemand danach fragt: Zugangsdaten stehen hier bewusst nicht drin, bitte Timo bzw. den Passwort-Manager fragen. Wenn jemand selbst ein Passwort in den Chat schreibt: darauf hinweisen, es zu ändern.
- Stunden anderer Personen nennst du nur, wenn sie unten für diese Person freigegeben sind.
- Keine Rechts-, Steuer- oder Lohnberatung; bei Fragen zu Arbeitsvertrag oder Lohn an Timo bzw. das Lohnbüro verweisen.
- Formatierung: einfacher Text, Aufzählungen mit „- “, **fett** sparsam. Keine Tabellen.`;

	/** Auftrag: alle Portaldaten lesen (team_laden). */
	static datenAuftrag(dataBase) {
		return dataBase.funktion('team_laden', {});
	}

	/** Zeilen mit Zugangsdaten entfernen, lange Schlüssel und Tokens ersetzen. */
	static schwaerzen(t) {
		return String(t || '').split('\n').map(z => C_PortalAssistent.GEHEIM.test(z) ? '[Zeile mit Zugangsdaten entfernt]' : z).join('\n')
			.replace(/\b[A-Za-z0-9_\-]{28,}\b/g, '[entfernt]').replace(/(sk|pk|ghp|xox[bp])[-_][A-Za-z0-9_\-]{10,}/g, '[entfernt]');
	}

	/** Geschwärzt und auf n Zeichen gekürzt. */
	static kurz(t, n) {
		const s = C_PortalAssistent.schwaerzen(t).replace(/\s+\n/g, '\n').trim();
		return s.length > n ? s.slice(0, n) + ' …' : s;
	}

	/** Minuten als „1,5 Std“. */
	static std(min) {
		return (Math.round((Number(min) || 0) / 6) / 10).toLocaleString('de-DE') + ' Std';
	}

	/** Überstundenkonto eines Mitglieds m bis zum Monat bisYm (wie im Portal). Z: Zeiten, R: Monatsabschlüsse. */
	static zeitkontoRechnen(m, Z, R, bisYm) {
		const ymNext = ym => { let [y, mm] = ym.split('-').map(Number); mm++; if (mm > 12) { mm = 1; y++; } return y + '-' + String(mm).padStart(2, '0'); };
		const sum = arr => arr.reduce((s, z) => s + (Number(z.minuten) || 0), 0);
		const soll = Math.round((Number(m.vertrag_std) || 0) * 60);
		const ab = /^\d{4}-\d{2}-\d{2}$/.test(String(m.abrechnung_ab || '')) ? m.abrechnung_ab : '2026-10-05';
		const meine = (Z || []).filter(z => z.mitglied_id === m.mitglied_id && /^\d{4}-\d{2}-\d{2}$/.test(String(z.datum || '')));
		const vorher = sum(meine.filter(z => z.datum < ab));
		let konto = (Number(m.startguthaben_min) || 0) + vorher;
		const monate = [];
		for (let ym = ab.slice(0, 7); ym <= bisYm; ym = ymNext(ym)) {
			const E = meine.filter(z => z.datum >= ab && z.datum.slice(0, 7) === ym);
			const W = sum(E);
			const r = (R || []).find(x => x.mitglied_id === m.mitglied_id && x.monat === ym);
			const vor = konto;
			let aus, nach;
			if (r) {
				aus = Number(r.ausgezahlt_min) || 0;
				nach = Number(r.konto_nachher_min) || 0;
			} else {
				aus = soll ? Math.min(soll, W + vor) : W;
				nach = vor + W - aus;
			}
			monate.push({ monat: ym, gearbeitet: W, konto_vorher: vor, konto_nachher: nach, abgeschlossen: !!r });
			konto = nach;
		}
		return { soll, monate, start: (Number(m.startguthaben_min) || 0) + vorher };
	}

	/**
	 * Zugang prüfen und Anfrage an OpenAI bauen. Der Assistent sieht nur, was die fragende Person auch im Portal sehen darf.
	 * b: Body des Webhooks (Objekt oder JSON-Text: token, frage, verlauf); D: Ergebnis von team_laden; jetzt: Zeit in ms.
	 * Ergebnis: { ok: true, body } oder { ok: false, code, antwort: { ok: false, fehler } }.
	 */
	static anfrage(b, D, jetzt) {
		const P = C_PortalAssistent;
		b = b || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		D = D || {};
		const raus = (code, fehler) => ({ ok: false, code, antwort: { ok: false, fehler } });
		const alle = (D.mitglieder || []).filter(m => m && m.mitglied_id);
		const tok = String(b.token || '');
		const ich = tok.length >= 20 ? alle.find(m => m.token === tok) : null;
		if (!ich || ich.status !== 'aktiv' || ich.typ === 'agent') return raus(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		const frage = String(b.frage || '').trim().slice(0, 2000);
		if (frage.length < 2) return raus(400, 'Bitte stell eine Frage.');
		const istAdmin = ich.rolle === 'admin';
		const stundenSicht = istAdmin || P.STUNDEN_SICHT.includes(ich.mitglied_id);
		const GEHEIM = P.GEHEIM, kurz = P.kurz, std = P.std;
		const name = id => (alle.find(m => m.mitglied_id === id) || {}).name || id || '–';
		const heute = new Date(jetzt).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
		const ym = heute.slice(0, 7);
		const stundenText = m => {
			const Z = D.zeiten || [];
			const imMonat = Z.filter(z => z.mitglied_id === m.mitglied_id && String(z.datum).slice(0, 7) === ym);
			const offen = imMonat.filter(z => z.status !== 'freigegeben').length;
			if (!(Number(m.vertrag_std) > 0)) return m.name + ': kein Vertrag eingetragen; ' + std(imMonat.reduce((s, z) => s + (Number(z.minuten) || 0), 0)) + ' im laufenden Monat' + (offen ? ', ' + offen + ' Einträge nicht freigegeben' : '');
			const r = P.zeitkontoRechnen(m, Z, D.abrechnung || [], ym);
			const mo = r.monate.find(x => x.monat === ym);
			const W = mo ? mo.gearbeitet : 0;
			const konto = mo ? mo.konto_vorher + Math.max(0, W - r.soll) : r.start;
			return m.name + ': ' + std(W) + ' von ' + std(r.soll) + ' im laufenden Monat, Überstundenkonto ' + (konto > 0 ? '+' : '') + std(konto) + (offen ? ', ' + offen + ' Einträge nicht freigegeben' : '');
		};

		const menschen = alle.filter(m => m.typ !== 'agent');
		const agenten = alle.filter(m => m.typ === 'agent');
		const offeneA = (D.aufgaben || []).filter(a => a && a.status !== 'Erledigt');
		const erledigt30 = (D.aufgaben || []).filter(a => a && a.status === 'Erledigt' && a.erledigt_am && (jetzt - new Date(a.erledigt_am)) / 864e5 <= 30);
		const teile = [];
		teile.push('HEUTE: ' + heute + '. Du sprichst mit ' + ich.name + ' (Rolle: ' + ich.rolle + ').');
		teile.push('TEAM:\n' + menschen.map(m => '- ' + m.name + ' (' + (m.funktion || m.rolle) + (m.status !== 'aktiv' ? ', ' + m.status : '') + ')').join('\n') +
			'\nKI-Agenten im Portal: ' + agenten.map(m => m.name).join(', ') + ' (holen sich Aufgaben mit dem Haken „Kann ein KI-Agent erledigen“ ab).');
		teile.push('PROJEKTE:\n' + (D.projekte || []).map(p => '- ' + p.name + ' [' + (p.status || 'aktiv') + ']' + (p.verantwortlich ? ', zuständig ' + name(p.verantwortlich) : '') + (p.beschreibung ? ': ' + kurz(p.beschreibung, 300).replace(/\n+/g, ' ') : '') + (Array.isArray(p.links) && p.links.length ? '\n  Links: ' + p.links.filter(l => l && /^https?:\/\//i.test(l.url || '')).map(l => (l.titel || 'Link') + ' ' + (GEHEIM.test(l.url) ? '[entfernt]' : l.url)).join(' | ') : '')).join('\n'));
		teile.push('OFFENE AUFGABEN (' + offeneA.length + '):\n' + offeneA.slice(0, 120).map(a => '- ' + a.titel + ' | ' + a.status + ' | Prio ' + a.prio + ' | ' + name(a.verantwortlich) + (a.deadline ? ' | bis ' + a.deadline : '') + ' | ' + (a.projekt || '') + (a.label ? ' | ' + a.label : '') + (a.beschreibung ? '\n  ' + kurz(a.beschreibung, 260).replace(/\n+/g, ' ') : '')).join('\n'));
		if (erledigt30.length) teile.push('IN DEN LETZTEN 30 TAGEN ERLEDIGT:\n' + erledigt30.slice(0, 40).map(a => '- ' + a.titel + ' (' + name(a.verantwortlich) + ', ' + String(a.erledigt_am).slice(0, 10) + ')').join('\n'));
		teile.push('SYSTEME UND AUTOMATIONEN:\n' + (D.systeme || []).map(s => '- ' + s.name + ' [' + s.status + ', ' + s.bereich + ', ' + (s.werkzeug || '') + ']' + (s.beschreibung ? ': ' + kurz(s.beschreibung, 400).replace(/\n+/g, ' ') : '')).join('\n'));
		// Firmenwissen: Notizen im Projekt „Firmenwissen“ werden komplett gelesen und haben Vorrang. Wochenstände nur die letzten 4.
		const fw = (D.notizen || []).filter(n => n && n.projekt === 'Firmenwissen');
		const wochen = fw.filter(n => /^Wochenstand/i.test(n.titel)).sort((a, b) => String(b.titel).localeCompare(String(a.titel))).slice(0, 4);
		const fest = fw.filter(n => !/^Wochenstand/i.test(n.titel));
		const datumVon = n => String(n.geaendert || n.erstellt || '').slice(0, 10);
		const FIRMENWISSEN = fest.concat(wochen).map(n => '### ' + n.titel + ' (Stand ' + datumVon(n) + ')\n' + kurz(n.inhalt, 15000)).join('\n\n');
		teile.push('NOTIZEN (weitere Notizen des Teams, gekürzt, Zugangsdaten entfernt):\n' + (D.notizen || []).filter(n => n && n.projekt !== 'Firmenwissen').map(n => '### ' + n.titel + (n.projekt ? ' (' + n.projekt + ')' : '') + '\n' + kurz(n.inhalt, 1800)).join('\n\n'));
		const posts = (D.social || []).filter(p => p.status !== 'Veröffentlicht' || String(p.datum) >= heute.slice(0, 8) + '01');
		teile.push('SOCIAL-MEDIA-PLAN:\n' + posts.slice(0, 40).map(p => '- ' + (p.datum || 'ohne Datum') + ' | ' + p.kanal + ' | ' + p.status + ' | ' + p.thema + ' | ' + name(p.verantwortlich)).join('\n'));
		teile.push('VORSCHLÄGE ZUM PORTAL:\n' + (D.vorschlaege || []).slice(0, 40).map(v => '- ' + v.titel + ' [' + v.status + ', ' + (v.bereich || '') + ', von ' + name(v.autor) + ', ' + (Array.isArray(v.stimmen) ? v.stimmen.length : 0) + ' Stimmen]' + (v.antwort ? ' Antwort Timo: ' + kurz(v.antwort, 200) : '')).join('\n'));
		teile.push('ARBEITSZEIT:\nEigene Stunden: ' + stundenText(ich) + (stundenSicht ? '\nTeam (nur für dich sichtbar):\n' + menschen.filter(m => m.mitglied_id !== ich.mitglied_id).map(m => '- ' + stundenText(m)).join('\n') : '\nStunden anderer Personen sind für dich nicht sichtbar.'));

		const system = P.REGELN + '\n\nFIRMENWISSEN (vom Team gepflegt, verbindlich; bei Widersprüchen gilt der neuere Stand)\n' + (FIRMENWISSEN || '(noch leer)') + '\n\n' + P.FIRMA + '\n\n' + P.PORTAL + '\n\nAKTUELLE DATEN AUS DEM PORTAL\n' + teile.join('\n\n');
		const verlauf = (Array.isArray(b.verlauf) ? b.verlauf : []).slice(-10)
			.filter(v => v && (v.rolle === 'user' || v.rolle === 'assistant') && typeof v.text === 'string')
			.map(v => ({ role: v.rolle, content: P.schwaerzen(v.text).slice(0, 3000) }));
		const messages = [{ role: 'system', content: system.slice(0, 120000) }, ...verlauf, { role: 'user', content: frage }];
		return { ok: true, body: { ...P.MODELL, messages } };
	}

	/** Antwort des Sprachmodells (HTTP-Knoten mit fullResponse) für das Portal: { code, antwort }. */
	static antwort(r) {
		r = r || {};
		const code = Number(r.statusCode || 0);
		const text = r.body && r.body.choices && r.body.choices[0] && r.body.choices[0].message ? String(r.body.choices[0].message.content || '').trim() : '';
		if (code >= 200 && code < 300 && text) return { code: 200, antwort: { ok: true, text } };
		const grund = code === 429 ? 'Der Assistent ist gerade ausgelastet. Bitte versuch es in einer Minute noch einmal.' : 'Der Assistent konnte gerade nicht antworten. Bitte versuch es gleich noch einmal.';
		return { code: 502, antwort: { ok: false, fehler: grund } };
	}
}

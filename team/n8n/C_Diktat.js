// Diktat und Gesprächsnotiz per Spracherkennung (Namespace-Klasse, bis 03.12.2026 vertrieb/lib/diktat.js).
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Diktat“ (Webhook team-diktat bzw. team-diktat-pg, gebaut von
// team/n8n/bauen-diktat.mjs) und im lokalen Testadapter (vertrieb/dev/mock.mjs). Kein Netzwerk, kein require.
// Getestet: team/test/diktat.test.mjs
//
// Ablauf: Browser schickt Audio (Aufnahme oder Datei) + Token → Rechte prüfen → OpenAI-Transkription → KI-Bereinigung und
// Zusammenfassung → Antwort an den Browser. In Twenty landet eine Notiz erst, wenn die Person im Portal auf „Speichern“ klickt.
// Vorbild: WhisperM (Flowtimotion-cyber/WhisperM, MIT): OpenAI gpt-4o-mini-transcribe + KI-Bereinigung ins Deutsche.
//
// Datenbank (über C_DataBase, Objekt dataBase wird übergeben): Alle fertigen Aufnahmen landen in Tabelle team_diktate
// (supabase/team_diktate.sql): Liste „Letzte Diktate“, ganzer Text, Haken „KI darf lesen“ (Sicht team_diktate_ki), Löschen.
// Jede Person sieht nur ihre eigenen Aufnahmen.
//   1. C_Diktat.mitgliedLesen(dataBase, token)                     → Leseauftrag „Mitglied prüfen“
//   2. C_Diktat.anfrage(dataBase, ich, felder, datei, jetztIso)     → { aktion: 'transkribieren' | 'zusammenfassen' | 'db' | 'fehler', … }
//      aktion 'db': { art, db } mit db = Auftrag für den Datenbank-Knoten; Antwort mit C_Diktat.dbAntwort(art, ergebnis)
//   3. fertige Aufnahme: C_Diktat.speichernAuftrag(dataBase, antwort, kontext, jetztIso) → Auftrag; danach C_Diktat.gespeichertAntwort(erg, ergebnis)
export class C_Diktat {
	static ROLLEN = ['admin', 'dozent', 'vertrieb'];
	static ARTEN = ['anruf', 'notiz', 'termin', 'mail'];
	static MODI = ['diktat', 'gespraech'];                   // diktat = eigene Notiz nach dem Gespräch; gespraech = Mitschnitt (nur mit Einwilligung aller)
	static MAX_AUDIO_BYTES = 25 * 1024 * 1024;              // Grenze der OpenAI-Transkription
	static MAX_AUDIO_SEK = 30 * 60;
	// Lange Aufnahmen (Meetings, Workshops) schickt das Portal in Stücken von etwa 1 Minute (Feld teil=1): Die Transkriptionsmodelle
	// liefern höchstens rund 2.000 Token Text, sonst bricht der Text nach ca. 8–10 Minuten still ab. Danach kommt ein Aufruf
	// aktion=zusammenfassen mit dem zusammengesetzten Text (ohne Audio), der nur noch Zusammenfassung, Punkte, Schritte und Termine liefert.
	static MAX_GESAMT_SEK = 4 * 60 * 60;
	static MAX_GESAMT_ZEICHEN = 400000;
	static DB_AKTIONEN = ['liste', 'lesen', 'ki', 'zuordnen', 'loeschen'];
	static ID = /^dk_[a-f0-9]{32}$/;
	static KI_AKTIONEN = ['ki_liste', 'ki_lesen'];
	static TRANSKRIPTION_MODELL = 'gpt-4o-mini-transcribe';  // ~0,003 USD je Sprechminute (Preisliste OpenAI, Stand 10/2026, geschätzt)
	static BEREINIGUNG_MODELL = 'gpt-6.1-terra';                // wie der Kurs-Chat-Assistent; über dasselbe OpenAI-Credential in n8n
	static KOSTEN_JE_MIN_USD = 0.003;
	// Fachwörter und Namen, damit die Transkription sie richtig schreibt (wie das Wörterbuch in WhisperM)
	static WOERTERBUCH = ['Momentum KI Akademie', 'KI Flow', 'KI-Führerschein', 'Bildungsgutschein', 'QCG', 'Qualifizierungschancengesetz', 'Agentur für Arbeit', 'Erhebungsbogen', 'Twenty', 'n8n', 'Hermes', 'Claude', 'Hermetikmarketing', 'Timo Merz', 'Weiterbildung', 'Fördercheck'];
	// Spalten der Liste „Letzte Diktate“ (ohne den ganzen Text)
	static LISTE_SPALTEN = ['diktat_id', 'erstellt', 'titel', 'art', 'modus', 'pc_ton', 'dauer_sek', 'ziel', 'chance_id', 'zusammenfassung', 'vorschau', 'ki_lesen'];
	static KI_LISTE_SPALTEN = ['diktat_id', 'von', 'erstellt', 'titel', 'ziel', 'dauer_sek', 'zusammenfassung'];

	// Vorlagen für die Zusammenfassung (Portal: Fenster „Ganzes Transkript“ → „Neu zusammenfassen“). 'auto' wählt nach Art der Aufnahme.
	static VORLAGEN = {
		meeting: 'Schreibe ein Meeting-Protokoll: Worum ging es, welche Themen wurden besprochen (je Thema 1 bis 3 Sätze), was wurde entschieden, wer übernimmt welche Aufgabe bis wann, welche Fragen sind offen.',
		vertrieb: 'Werte es als Vertriebsgespräch aus: Bedarf und Ausgangslage der Interessenten, Einwände und Bedenken, Förderung (Bildungsgutschein/QCG) und Budget, Entscheidungsweg, vereinbarte nächste Schritte.',
		lernen: 'Werte es als Lerninhalt aus (Video, Workshop, Vortrag): Kernaussagen, wichtige Beispiele, genannte Werkzeuge und Methoden, und was man konkret umsetzen kann.',
		aufgaben: 'Konzentriere dich auf Aufgaben: Liste jede konkrete Aufgabe mit Zuständigkeit und Frist, so wie sie im Text vorkommt. Die Zusammenfassung bleibt kurz (2 bis 3 Sätze).'
	};

	static txt(v, n) { return String(v ?? '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim().slice(0, n); }
	static fehler(code, text) { return { aktion: 'fehler', code, antwort: { ok: false, fehler: text } }; }
	static liste(v) { return Array.isArray(v) ? v : []; }
	static chanceId(v) { return /^[A-Za-z0-9-]{1,80}$/.test(String(v || '')) ? String(v) : ''; }
	static diktatId(v) { return C_Diktat.ID.test(String(v || '')) ? String(v) : ''; }

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'name', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/** Prompt für die Spracherkennung: Deutsch, Fachwörter. Bei PC-Ton (Meeting, Workshop, Video) neutral statt „Vertriebsgespräch“. */
	static transkriptionsPrompt(kontext) { return ((kontext || {}).pc_ton ? 'Deutsche Aufnahme (Meeting, Workshop oder Video).' : 'Deutsches Vertriebsgespräch der Momentum KI Akademie.') + ' Begriffe: ' + C_Diktat.WOERTERBUCH.join(', ') + '.'; }

	/** Entfernt das Echo des Prompts: Bei Stille oder Musik gibt die Spracherkennung oft nur den Prompt zurück (Timo 24.11.2026). */
	static transkriptSaeubern(text) {
		return String(text ?? '').replace(/(Deutsche[rs]? (Vertriebsgespräch[^.]*|Aufnahme[^.]*)\.\s*)?Begriffe:\s*Momentum KI Akademie,[^.]*\.?/g, ' ').replace(/\s+/g, ' ').trim();
	}

	/**
	 * Prüft Zugang und Eingabe. ich = Zeile aus team_mitglieder (oder null), felder = Formularfelder, datei = { mimeType, fileSize } oder null.
	 * Liefert { aktion: 'transkribieren', kontext }, { aktion: 'zusammenfassen', transkript, kontext }, { aktion: 'db', art, db } oder { aktion: 'fehler', code, antwort }.
	 */
	static anfrage(dataBase, ich, felder, datei, jetztIso) {
		const raus = C_Diktat.fehler, txt = C_Diktat.txt;
		if (!ich || ich.status === 'gesperrt') return raus(401, 'Dein Zugang ist ungültig. Bitte öffne das Portal über deinen persönlichen Link.');
		if (ich.status !== 'aktiv') return raus(403, 'Bitte richte zuerst dein Profil im Team-Portal ein.');
		// KI-Agenten (KI Office, Claude Code, Hermes) dürfen nur freigegebene Aufnahmen lesen (Haken „KI darf lesen“, Sicht team_diktate_ki)
		if (ich.typ === 'agent' || ich.rolle === 'agent') return C_Diktat.KI_AKTIONEN.includes((felder || {}).aktion) ? C_Diktat.kiAnfrage(dataBase, felder) : raus(403, 'Agenten lesen hier nur freigegebene Aufnahmen: aktion=ki_liste oder aktion=ki_lesen mit diktat_id.');
		if (!C_Diktat.ROLLEN.includes(ich.rolle)) return raus(403, 'Das Diktat nutzen Timo, Kurt, Murat und das Vertriebsteam.');
		const f = felder || {};
		if (C_Diktat.DB_AKTIONEN.includes(f.aktion)) return C_Diktat.dbAnfrage(dataBase, ich, f, jetztIso || new Date().toISOString());
		const kontext = dauer => ({ mitglied_id: ich.mitglied_id, name: ich.name, chance_id: C_Diktat.chanceId(f.chance_id), chance_name: txt(f.chance_name, 120), kontakt_name: txt(f.kontakt_name, 120), art: C_Diktat.ARTEN.includes(f.art) ? f.art : 'anruf', modus: C_Diktat.MODI.includes(f.modus) ? f.modus : 'diktat', dauer_sek: dauer });
		if (f.aktion === 'zusammenfassen') {
			const transkript = String(f.transkript ?? '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim();
			if (transkript.length < 2) return raus(400, 'Es ist kein Text zum Zusammenfassen angekommen.');
			if (transkript.length > C_Diktat.MAX_GESAMT_ZEICHEN) return raus(413, 'Der Text ist zu lang zum Zusammenfassen (über 4 Stunden Gespräch).');
			return { aktion: 'zusammenfassen', transkript, kontext: Object.assign(kontext(Math.max(0, Math.min(C_Diktat.MAX_GESAMT_SEK, Number(f.dauer_sek) || 0))), {
				gesamt: true, pc_ton: String(f.pc_ton) === '1', ki_lesen: String(f.ki_lesen) === '1', diktat_id: C_Diktat.diktatId(f.diktat_id), vorlage: C_Diktat.VORLAGEN[f.vorlage] ? f.vorlage : '',
				roh: String(f.roh ?? '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim().slice(0, C_Diktat.MAX_GESAMT_ZEICHEN) }) };
		}
		if (!datei) return raus(400, 'Es ist keine Aufnahme angekommen. Bitte noch einmal aufnehmen oder eine Audiodatei wählen.');
		const groesse = Number(datei.fileSize) || 0;
		if (groesse > C_Diktat.MAX_AUDIO_BYTES) return raus(413, 'Die Aufnahme ist größer als 25 MB. Bitte kürzer aufnehmen oder die Datei verkleinern.');
		const mime = String(datei.mimeType || '').toLowerCase();
		if (mime && !/^(audio\/|video\/(webm|mp4|ogg)|application\/octet-stream)/.test(mime)) return raus(415, 'Bitte eine Audiodatei schicken (webm, mp4, m4a, mp3, wav, ogg).');
		const dauer = Math.max(0, Math.min(C_Diktat.MAX_AUDIO_SEK, Number(f.dauer_sek) || 0));
		if (Number(f.dauer_sek) > C_Diktat.MAX_AUDIO_SEK) return raus(413, 'Aufnahmen bis 30 Minuten. Bitte in Abschnitten aufnehmen.');
		return { aktion: 'transkribieren', kontext: Object.assign(kontext(dauer), { mime: mime || 'audio/webm', groesse, teil: String(f.teil) === '1', pc_ton: String(f.pc_ton) === '1', ki_lesen: String(f.ki_lesen) === '1' }) };
	}

	// Bedingung „eigene, nicht gelöschte Aufnahme(n)“
	static eigene(ich) { return [['mitglied_id', '=', String(ich.mitglied_id)], ['geloescht_am', 'leer']]; }

	/**
	 * Verwaltung der gespeicherten Aufnahmen (Liste, ganzer Text, KI-Haken, Zuordnung, Löschen). Immer nur Zeilen der anfragenden Person.
	 * Liefert { aktion: 'db', art, db: <Auftrag> } oder einen Fehler.
	 */
	static dbAnfrage(dataBase, ich, f, jetztIso) {
		const db = (art, auftrag) => ({ aktion: 'db', art, db: auftrag });
		const tab = 'team_diktate';
		if (f.aktion === 'liste') return db('liste', dataBase.lesen(tab, { spalten: C_Diktat.LISTE_SPALTEN, wo: C_Diktat.eigene(ich), sortierung: ['erstellt desc'], limit: 200 }));
		const id = C_Diktat.diktatId(f.diktat_id);
		if (!id) return C_Diktat.fehler(400, 'Unbekannte Aufnahme.');
		const wo = [['diktat_id', '=', id]].concat(C_Diktat.eigene(ich));
		const aendern = (art, row) => db(art, dataBase.aendernWo(tab, wo, row, { zurueck: true }));
		if (f.aktion === 'lesen') return db('lesen', dataBase.lesen(tab, { wo }));
		if (f.aktion === 'ki') return aendern('ki', { ki_lesen: String(f.ki_lesen) === '1', geaendert: jetztIso });
		if (f.aktion === 'zuordnen') {
			const row = { ziel: C_Diktat.txt(f.ziel, 200) || null, chance_id: C_Diktat.chanceId(f.chance_id) || null, geaendert: jetztIso };
			const t = String(f.text ?? '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim();
			if (t.length >= 2) row.text = t.slice(0, C_Diktat.MAX_GESAMT_ZEICHEN);   // vom Menschen gegengelesener Text
			return aendern('zuordnen', row);
		}
		// Löschen: Inhalt sofort leeren, Zeile als gelöscht markieren
		return aendern('loeschen', { geloescht_am: jetztIso, geaendert: jetztIso, titel: '(gelöscht)', text: '', roh: '', zusammenfassung: '', punkte: [], naechste_schritte: [], termine: [], ki_lesen: false, ziel: null });
	}

	/** Lesen für KI-Agenten: nur die Sicht team_diktate_ki (Haken „KI darf lesen“, nicht gelöscht). */
	static kiAnfrage(dataBase, f) {
		const db = (art, auftrag) => ({ aktion: 'db', art, db: auftrag });
		if (f.aktion === 'ki_liste') return db('ki_liste', dataBase.lesen('team_diktate_ki', { spalten: C_Diktat.KI_LISTE_SPALTEN, sortierung: ['erstellt desc'], limit: 50 }));
		const id = C_Diktat.diktatId(f.diktat_id);
		if (!id) return C_Diktat.fehler(400, 'Unbekannte Aufnahme (diktat_id fehlt).');
		return db('ki_lesen', dataBase.lesen('team_diktate_ki', { wo: [['diktat_id', '=', id]] }));
	}

	/** Prompt für Bereinigung und Zusammenfassung. Ausgabe als JSON mit festen Feldern. */
	static bereinigungsPrompt(kontext, transkript) {
		const k = kontext || {};
		if (k.teil) {
			// Stück einer langen Aufnahme: nur sauber aufschreiben, zusammengefasst wird am Ende über den ganzen Text
			const system = 'Du bist Assistent für Gesprächsnotizen der Momentum KI Akademie (Weiterbildung „KI-Führerschein“, Förderung über Bildungsgutschein/QCG). ' +
				'Du bekommst die rohe Transkription eines etwa einminütigen Abschnitts aus einer längeren Aufnahme (Meeting, Workshop, Video). Gib den Text in sauberem Deutsch wieder: Erkennungsfehler korrigieren, falsch erkannte Sprache ins Deutsche übersetzen, Fachbegriffe und Eigennamen beibehalten, Inhalt nicht verändern, nichts dazuerfinden, nichts kürzen, Füllwörter weglassen. Der Abschnitt kann mitten im Satz beginnen oder enden; lass das so. ' +
				'Antworte NUR mit JSON: {"text": "..."}. Keine Erklärungen, kein Markdown außerhalb des JSON.';
			return { system, user: 'Abschnitt:\n' + String(transkript || '') };
		}
		const system = 'Du bist Assistent für Gesprächsnotizen im Vertrieb der Momentum KI Akademie (Weiterbildung „KI-Führerschein“, Förderung über Bildungsgutschein/QCG). ' +
			'Du bekommst die rohe Transkription eines Diktats oder Gesprächs. Aufgaben: 1) Gib den Text in sauberem Deutsch wieder: Erkennungsfehler korrigieren, falsch erkannte Sprache ins Deutsche übersetzen, Fachbegriffe und Eigennamen beibehalten, Inhalt nicht verändern, nichts dazuerfinden, Füllwörter weglassen. ' +
			'2) Fasse in 2 bis 3 Sätzen zusammen. 3) Nenne die wichtigsten Punkte. 4) Nenne konkrete nächste Schritte mit Zuständigkeit, falls genannt. 5) Nenne Termine und Fristen, falls genannt (Datum im Format TT.MM.JJJJ, sonst wörtlich). ' +
			'Antworte NUR mit JSON: {"text": "...", "zusammenfassung": "...", "punkte": ["..."], "naechste_schritte": ["..."], "termine": ["..."]}. Keine Erklärungen, kein Markdown außerhalb des JSON. Du-Form ist nicht nötig; schreibe neutral.';
		const user = 'Kontext: ' + (k.modus === 'gespraech' ? 'Gesprächsmitschnitt' : 'Diktat nach dem Gespräch') + ' (' + (k.art || 'anruf') + ')' + (k.chance_name ? ', Verkaufschance „' + k.chance_name + '“' : '') + (k.kontakt_name ? ', Kontakt ' + k.kontakt_name : '') + '.\n\nTranskription:\n' + String(transkript || '');
		return { system, user };
	}

	static vorlageVon(k) { return C_Diktat.VORLAGEN[(k || {}).vorlage] ? k.vorlage : ((k || {}).pc_ton ? 'meeting' : 'vertrieb'); }

	/** Prompt für die Zusammenfassung einer langen Aufnahme. Der Text ist schon bereinigt und wird nicht zurückgegeben. */
	static zusammenfassungsPrompt(kontext, text) {
		const k = kontext || {};
		const laenge = String(text || '').length, lang = laenge > 12000;
		const system = 'Du bist Assistent für Gesprächsnotizen der Momentum KI Akademie (Weiterbildung „KI-Führerschein“, Förderung über Bildungsgutschein/QCG). ' +
			'Du bekommst den bereinigten Wortlaut einer Aufnahme (Meeting, Workshop, Video oder Diktat). Gib den Wortlaut NICHT zurück. Lies den ganzen Text, auch das Ende. ' + C_Diktat.VORLAGEN[C_Diktat.vorlageVon(k)] + ' ' +
			'Felder: zusammenfassung = ' + (lang ? '6 bis 12 Sätze, nach Themen gegliedert (Absätze mit \\n\\n)' : '3 bis 6 Sätze') + '; punkte = die wichtigsten Punkte (höchstens 15); entscheidungen = was beschlossen wurde; naechste_schritte = konkrete Aufgaben mit Zuständigkeit und Frist, falls genannt; offene_fragen = was ungeklärt blieb; termine = Termine und Fristen (Datum im Format TT.MM.JJJJ, sonst wörtlich). Leere Felder als []. Nichts dazuerfinden, keine Vermutungen über Personen. ' +
			'Antworte NUR mit JSON: {"zusammenfassung": "...", "punkte": ["..."], "entscheidungen": ["..."], "naechste_schritte": ["..."], "offene_fragen": ["..."], "termine": ["..."]}. Keine Erklärungen, kein Markdown außerhalb des JSON. Schreibe neutral.';
		const user = 'Kontext: ' + (k.modus === 'gespraech' ? 'Mitschnitt' : 'Diktat') + (k.pc_ton ? ' mit Computerton (Meeting, Workshop oder Video)' : '') + ' (' + (k.art || 'anruf') + ')' + (k.chance_name ? ', Verkaufschance „' + k.chance_name + '“' : '') + (k.kontakt_name ? ', Kontakt ' + k.kontakt_name : '') + (k.dauer_sek ? ', Dauer ' + Math.round(k.dauer_sek / 60) + ' Min.' : '') + '.\n\nWortlaut:\n' + String(text || '');
		return { system, user };
	}

	/** Holt das JSON-Objekt aus einer Modellantwort (Codezäune, Text davor/danach). null, wenn keins lesbar ist. */
	static jsonAusLlm(roh) {
		let s = String(roh ?? '').trim();
		if (!s) return null;
		s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
		const a = s.indexOf('{'), b = s.lastIndexOf('}');
		if (a < 0 || b <= a) return null;
		try { const j = JSON.parse(s.slice(a, b + 1)); return j && typeof j === 'object' ? j : null; } catch (e) { return null; }
	}
	static llmListe(v) { return (Array.isArray(v) ? v : (v ? [v] : [])).map(x => C_Diktat.txt(x, 400)).filter(Boolean).slice(0, 20); }

	/** Liest die JSON-Antwort des Modells robust (Codezäune, Text davor/danach). */
	static llmAntwortLesen(roh, transkript) {
		const fallback = { text: String(transkript || '').trim(), zusammenfassung: '', punkte: [], naechste_schritte: [], termine: [], bereinigt: false };
		const j = C_Diktat.jsonAusLlm(roh);
		if (!j) return fallback;
		const liste = C_Diktat.llmListe, txt = C_Diktat.txt;
		const text = txt(j.text, 20000) || fallback.text;
		return { text, zusammenfassung: txt(j.zusammenfassung, 1500), punkte: liste(j.punkte), naechste_schritte: liste(j.naechste_schritte), termine: liste(j.termine), bereinigt: !!txt(j.text, 20000) };
	}

	/** Antwort für ein Stück einer langen Aufnahme: nur der (bereinigte) Text, keine Zusammenfassung. */
	static teilAntwort(transkript, llmRoh, kontext) {
		const t = String(transkript || '').trim();
		const k = kontext || {};
		const j = C_Diktat.jsonAusLlm(llmRoh);
		const sauber = j ? C_Diktat.txt(j.text, 20000) : '';
		return { code: 200, antwort: { ok: true, teil: true, text: sauber || t, roh: t, bereinigt: !!sauber, dauer_sek: k.dauer_sek || 0, kosten: C_Diktat.kostenSchaetzung(k.dauer_sek), modelle: { transkription: C_Diktat.TRANSKRIPTION_MODELL, bereinigung: C_Diktat.BEREINIGUNG_MODELL } } };
	}

	/** Antwort auf aktion=zusammenfassen: Der Text kommt vom Portal, vom Modell nur Zusammenfassung, Punkte, Schritte, Termine. */
	static gesamtAntwort(text, llmRoh, kontext, jetztIso) {
		const k = kontext || {};
		const j = C_Diktat.jsonAusLlm(llmRoh) || {};
		const liste = C_Diktat.llmListe, txt = C_Diktat.txt;
		const erg = { text: txt(text, C_Diktat.MAX_GESAMT_ZEICHEN), zusammenfassung: txt(j.zusammenfassung, 6000), punkte: liste(j.punkte), entscheidungen: liste(j.entscheidungen), naechste_schritte: liste(j.naechste_schritte), offene_fragen: liste(j.offene_fragen), termine: liste(j.termine), bereinigt: true };
		return { code: 200, antwort: { ok: true, gesamt: true, text: erg.text, roh: '', zusammenfassung: erg.zusammenfassung, punkte: erg.punkte, entscheidungen: erg.entscheidungen, naechste_schritte: erg.naechste_schritte, offene_fragen: erg.offene_fragen, termine: erg.termine, bereinigt: true, zusammengefasst: !!erg.zusammenfassung, vorlage: C_Diktat.vorlageVon(k), diktat_id: k.diktat_id || undefined,
			aktivitaet: C_Diktat.aktivitaetBauen(erg, k, jetztIso), art: k.art || 'anruf', modus: k.modus || 'diktat', chance_id: k.chance_id || '', dauer_sek: k.dauer_sek || 0, kosten: C_Diktat.kostenSchaetzung(k.dauer_sek),
			modelle: { transkription: C_Diktat.TRANSKRIPTION_MODELL, bereinigung: C_Diktat.BEREINIGUNG_MODELL }, stand: jetztIso || new Date().toISOString() } };
	}

	/** Titel einer gespeicherten Aufnahme, z. B. „🖥️ Mitschnitt mit Computerton (62 Min.)“. */
	static titel(kontext) {
		const k = kontext || {};
		const min = Math.round((Number(k.dauer_sek) || 0) / 60);
		return (k.pc_ton ? '🖥️ Mitschnitt mit Computerton' : k.modus === 'gespraech' ? '🎙️ Gesprächsmitschnitt' : '🎙️ Diktat') + (k.chance_name ? ' · ' + k.chance_name : '') + (min ? ' (' + min + ' Min.)' : '');
	}

	// Zusammenfassung mit Entscheidungen und offenen Fragen als ein Text (Spalte zusammenfassung)
	static zusammenfassungText(a) {
		const liste = C_Diktat.liste;
		return C_Diktat.txt([a.zusammenfassung].concat(liste(a.entscheidungen).length ? ['Entscheidungen: ' + liste(a.entscheidungen).join('; ')] : [], liste(a.offene_fragen).length ? ['Offene Fragen: ' + liste(a.offene_fragen).join('; ')] : []).filter(Boolean).join('\n\n'), 6000);
	}

	/** Speicher-Auftrag für eine fertige Aufnahme (nicht für Stücke). antwort = Antwort an den Browser. Das Ergebnis enthält die gespeicherte Zeile. */
	static speichernAuftrag(dataBase, antwort, kontext, jetztIso) {
		const k = kontext || {}, a = antwort || {}, liste = C_Diktat.liste, txt = C_Diktat.txt;
		// Neu zusammengefasst: vorhandene Aufnahme ergänzen statt eine neue anzulegen (Text bleibt, nur die eigene Aufnahme)
		if (k.diktat_id) return dataBase.aendernWo('team_diktate', [['diktat_id', '=', String(k.diktat_id)]].concat(C_Diktat.eigene(k)), {
			zusammenfassung: C_Diktat.zusammenfassungText(a), punkte: liste(a.punkte), naechste_schritte: liste(a.naechste_schritte), termine: liste(a.termine), geaendert: jetztIso || new Date().toISOString() }, { zurueck: true });
		return dataBase.neu('team_diktate', {
			mitglied_id: k.mitglied_id, titel: C_Diktat.titel(k), art: C_Diktat.ARTEN.includes(k.art) ? k.art : 'anruf', modus: k.modus === 'gespraech' ? 'gespraech' : 'diktat', pc_ton: !!k.pc_ton,
			dauer_sek: Math.round(Number(a.dauer_sek || k.dauer_sek) || 0), chance_id: k.chance_id || null, ziel: k.chance_name || null,
			text: txt(a.text, C_Diktat.MAX_GESAMT_ZEICHEN), roh: txt(a.roh || k.roh || '', C_Diktat.MAX_GESAMT_ZEICHEN), zusammenfassung: C_Diktat.zusammenfassungText(a),
			punkte: liste(a.punkte), naechste_schritte: liste(a.naechste_schritte), termine: liste(a.termine), ki_lesen: !!k.ki_lesen }, { zurueck: true });
	}

	// Fehlt die Tabelle (Datei supabase/team_diktate.sql noch nicht ausgeführt)? e = dataBase.ergebnis(…)
	static tabelleFehlt(e) {
		return /team_diktate|does not exist/.test(String((e || {}).fehler || '')) || /^(42P01|PGRST20)/.test(String((e || {}).code || ''));
	}

	/** Hängt das Speicherergebnis an die Antwort (diktat_id), Fehler beim Speichern nur als Hinweis. e = dataBase.ergebnis(…) des Speicher-Auftrags. */
	static gespeichertAntwort(erg, e) {
		const r = JSON.parse(JSON.stringify(erg || {}));
		delete r.db;
		const zeile = e && e.ok ? (e.zeilen || [])[0] : null;
		if (r.antwort && zeile && zeile.diktat_id) { r.antwort.diktat_id = zeile.diktat_id; r.antwort.gespeichert = true; }
		else if (r.antwort) { r.antwort.gespeichert = false; r.antwort.hinweis = (r.antwort.hinweis ? r.antwort.hinweis + ' · ' : '') + 'Nicht unter „Letzte Diktate“ gespeichert' + (e && !e.ok && C_Diktat.tabelleFehlt(e) ? ' (Tabelle team_diktate fehlt noch)' : '') + '. Kopiere den Text, bevor du die Seite verlässt.'; }
		return r;
	}

	/** Antwort auf eine Verwaltungsaktion. art = aus dbAnfrage/kiAnfrage, e = dataBase.ergebnis(…) des Auftrags. */
	static dbAntwort(art, e) {
		if (!e || !e.ok) {
			return { code: 502, antwort: { ok: false, fehler: C_Diktat.tabelleFehlt(e) ? 'Die Ablage für Diktate ist noch nicht eingerichtet (supabase/team_diktate.sql ausführen).' : 'Die gespeicherten Diktate sind gerade nicht erreichbar (' + (e && e.status ? 'HTTP ' + e.status : String((e && e.fehler) || 'ohne Antwort').slice(0, 200)) + ').' } };
		}
		const zeilen = e.zeilen || [];
		const liste = C_Diktat.liste;
		if (art === 'ki_liste') return { code: 200, antwort: { ok: true, diktate: zeilen.map(z => ({ diktat_id: z.diktat_id, von: z.von || '', erstellt: z.erstellt, titel: z.titel || '', ziel: z.ziel || '', dauer_sek: z.dauer_sek || 0, zusammenfassung: z.zusammenfassung || '' })) } };
		if (art === 'ki_lesen') { const k = zeilen[0]; return k ? { code: 200, antwort: { ok: true, diktat: { diktat_id: k.diktat_id, von: k.von || '', erstellt: k.erstellt, titel: k.titel || '', art: k.art, modus: k.modus, pc_ton: !!k.pc_ton, dauer_sek: k.dauer_sek || 0, ziel: k.ziel || '', zusammenfassung: k.zusammenfassung || '', punkte: liste(k.punkte), naechste_schritte: liste(k.naechste_schritte), termine: liste(k.termine), text: k.text || '', roh: k.roh || '' } } } : { code: 404, antwort: { ok: false, fehler: 'Diese Aufnahme gibt es nicht oder sie ist nicht für die KI freigegeben.' } }; }
		if (art === 'liste') return { code: 200, antwort: { ok: true, diktate: zeilen.map(z => ({ diktat_id: z.diktat_id, erstellt: z.erstellt, titel: z.titel || '', art: z.art, modus: z.modus, pc_ton: !!z.pc_ton, dauer_sek: z.dauer_sek || 0, ziel: z.ziel || '', chance_id: z.chance_id || '', zusammenfassung: z.zusammenfassung || '', vorschau: z.vorschau || '', ki_lesen: !!z.ki_lesen })) } };
		const z = zeilen[0];
		if (!z) return { code: 404, antwort: { ok: false, fehler: 'Diese Aufnahme gibt es nicht (mehr).' } };
		if (art === 'lesen') return { code: 200, antwort: { ok: true, diktat: { diktat_id: z.diktat_id, erstellt: z.erstellt, titel: z.titel || '', art: z.art, modus: z.modus, pc_ton: !!z.pc_ton, dauer_sek: z.dauer_sek || 0, ziel: z.ziel || '', chance_id: z.chance_id || '', text: z.text || '', roh: z.roh || '', zusammenfassung: z.zusammenfassung || '', punkte: liste(z.punkte), naechste_schritte: liste(z.naechste_schritte), termine: liste(z.termine), ki_lesen: !!z.ki_lesen } } };
		return { code: 200, antwort: { ok: true, diktat_id: z.diktat_id, ki_lesen: !!z.ki_lesen, ziel: z.ziel || '', geloescht: !!z.geloescht_am } };
	}

	/** Kosten nur als Schätzung aus der Aufnahmedauer (vom Browser gemeldet). */
	static kostenSchaetzung(dauer_sek) {
		const min = Math.max(0, Number(dauer_sek) || 0) / 60;
		return { usd: Math.round(min * C_Diktat.KOSTEN_JE_MIN_USD * 10000) / 10000, hinweis: 'geschätzt: ' + C_Diktat.KOSTEN_JE_MIN_USD + ' USD je Sprechminute (' + C_Diktat.TRANSKRIPTION_MODELL + ', Preisliste 10/2026), Bereinigung mit ' + C_Diktat.BEREINIGUNG_MODELL + ' nicht enthalten' };
	}

	/** Text für die Aktivität in Twenty (Markdown, wie das Portal es anzeigt). */
	static aktivitaetBauen(erg, kontext, jetztIso) {
		const k = kontext || {};
		const d = new Date(jetztIso || Date.now());
		const datum = isNaN(d) ? '' : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
		const kopf = (k.pc_ton ? '🖥️ Mitschnitt mit Computerton' : k.modus === 'gespraech' ? '🎙️ Gesprächsmitschnitt' : '🎙️ Diktat') + (k.name ? ' von ' + k.name : '') + (datum ? ' am ' + datum : '') + (k.dauer_sek ? ' (' + Math.round(k.dauer_sek / 60) + ' Min.)' : '') + (erg.bereinigt ? ', KI-bereinigt' : '');
		const teile = [kopf];
		if (erg.zusammenfassung) teile.push('**Zusammenfassung:** ' + erg.zusammenfassung);
		if (erg.punkte && erg.punkte.length) teile.push('**Wichtige Punkte:**\n' + erg.punkte.map(p => '- ' + p).join('\n'));
		if (erg.entscheidungen && erg.entscheidungen.length) teile.push('**Entscheidungen:**\n' + erg.entscheidungen.map(p => '- ' + p).join('\n'));
		if (erg.naechste_schritte && erg.naechste_schritte.length) teile.push('**Nächste Schritte:**\n' + erg.naechste_schritte.map(p => '- ' + p).join('\n'));
		if (erg.offene_fragen && erg.offene_fragen.length) teile.push('**Offene Fragen:**\n' + erg.offene_fragen.map(p => '- ' + p).join('\n'));
		if (erg.termine && erg.termine.length) teile.push('**Termine:** ' + erg.termine.join('; '));
		if (erg.text) teile.push('**Wortlaut' + (erg.bereinigt ? ' (bereinigt)' : ' (Rohtranskript)') + ':**\n' + erg.text);
		return teile.join('\n\n');
	}

	/** Antwort an den Browser für eine fertige kurze Aufnahme. */
	static antwort(transkript, llmRoh, kontext, jetztIso) {
		const t = String(transkript || '').trim();
		if (!t) return { code: 422, antwort: { ok: false, fehler: 'In der Aufnahme wurde keine Sprache erkannt. Bitte näher ans Mikrofon oder lauter sprechen.' } };
		const erg = C_Diktat.llmAntwortLesen(llmRoh, t);
		const k = kontext || {};
		return { code: 200, antwort: { ok: true, text: erg.text, roh: t, zusammenfassung: erg.zusammenfassung, punkte: erg.punkte, naechste_schritte: erg.naechste_schritte, termine: erg.termine, bereinigt: erg.bereinigt,
			aktivitaet: C_Diktat.aktivitaetBauen(erg, k, jetztIso), art: k.art || 'anruf', modus: k.modus || 'diktat', chance_id: k.chance_id || '', dauer_sek: k.dauer_sek || 0, kosten: C_Diktat.kostenSchaetzung(k.dauer_sek),
			modelle: { transkription: C_Diktat.TRANSKRIPTION_MODELL, bereinigung: C_Diktat.BEREINIGUNG_MODELL }, stand: jetztIso || new Date().toISOString() } };
	}
}

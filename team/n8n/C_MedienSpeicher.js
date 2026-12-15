// Schnittstelle zwischen der Geschäftslogik und dem Ablageort für Mediendateien (Videos, Bilder).
// Die Logik nennt nur Bereich und Pfad; die abgeleitete Klasse (C_MedienSpeicher_Supabase, später C_MedienSpeicher_Rclone)
// macht daraus Aufträge für die Ausführungsknoten ihres Workflows bzw. fertige Adressen.
//
// Bereiche: { '<name>': { oeffentlich: true | false } }
//   öffentlich: jede Datei hat eine feste http-Adresse (oeffentlicheAdresse)
//   privat:     keine feste Adresse; Zugriff nur über Aufträge des Workflows (befristete Upload- bzw. Lese-Adresse)
// Der Name eines Bereichs steht auch in den Datenbank-Zeilen (Feld „bucket“) und ist in allen Varianten gleich.
//
// Ein Auftrag hat die Form { methode, pfad, body } (pfad relativ zur Basisadresse des Speichers), wie bei C_DataBase.
class C_MedienSpeicher {
	constructor(kennung, bereiche) {
		if (new.target === C_MedienSpeicher) throw new Error('C_MedienSpeicher ist nur die Schnittstelle. Bitte C_MedienSpeicher_Supabase verwenden.');
		this.kennung = kennung;
		this.bereiche = {};
		for (const [name, b] of Object.entries(bereiche || {})) {
			if (!/^[a-z0-9][a-z0-9_-]{1,62}$/.test(name)) throw new Error('C_MedienSpeicher: ungültiger Bereichsname „' + name + '“');
			this.bereiche[name] = { oeffentlich: !!(b && b.oeffentlich) };
		}
	}

	// Auftrag: befristete Adresse holen, unter der der Browser eine Datei direkt in den Bereich lädt (PUT)
	uploadAdresseHolen(bereich, pfad) { this.fehlt('uploadAdresseHolen'); }

	// Aus der Antwort auf uploadAdresseHolen die vollständige Upload-Adresse machen (oder null)
	uploadAdresse(antwort) { this.fehlt('uploadAdresse'); }

	// Kopfzeilen, die der Browser beim Hochladen (PUT an die Upload-Adresse) zusätzlich zu Content-Type schicken muss.
	// Das Portal setzt genau diese (n8n gibt sie mit der Upload-Adresse heraus); Standard: keine.
	uploadKopf() { return {}; }

	// Auftrag: befristete Adresse holen, unter der der Browser eine Datei ansehen oder herunterladen kann (auch in privaten Bereichen).
	// herunterladen: Dateiname → die Adresse lädt die Datei unter diesem Namen herunter, statt sie im Browser zu öffnen
	// (die Adresse ist dann fertig; nichts mehr anhängen, sonst passt z. B. bei S3 die Signatur nicht mehr)
	// anzeigeName: nur ohne herunterladen – Datei wird angezeigt, „Speichern“ im Viewer schlägt aber diesen Namen vor
	// (sonst nimmt der Browser den letzten Teil des Pfads, in dem z. B. Umlaute ersetzt sind); wo der Speicher das nicht kann, ohne Wirkung
	leseAdresseHolen(bereich, pfad, sekunden, herunterladen, anzeigeName) { this.fehlt('leseAdresseHolen'); }

	// Dateiname für „herunterladen“: nur unproblematische Zeichen, sonst 'datei'
	static dateiname(name) {
		const n = String(name || '').replace(/[\u0000-\u001f"\\/]/g, '').trim().slice(0, 120);
		return n || 'datei';
	}

	// Aus der Antwort auf leseAdresseHolen die vollständige Lese-Adresse machen (oder null)
	leseAdresse(antwort) { this.fehlt('leseAdresse'); }

	// Feste http-Adresse einer Datei in einem öffentlichen Bereich
	oeffentlicheAdresse(bereich, pfad) { this.fehlt('oeffentlicheAdresse'); }

	// Auftrag: Datei löschen
	loeschen(bereich, pfad) { this.fehlt('loeschen'); }

	// Antwort der Ausführungsknoten (C_DataBaseKnoten.speicher; alle Items als json) in die gemeinsame Form:
	//   { ok: true, url }            Upload- bzw. Lese-Adresse (bei loeschen: url null)
	//   { ok: false, url: null, fehler, status }
	// auftrag: der ausgeführte Auftrag (daran erkennt die Variante, was es war); feld: wo der Auftrag im Item stand
	ergebnis(items, auftrag, feld) { this.fehlt('ergebnis'); }

	// Bereich nachschlagen; unbekannt → Fehler
	bereich(name) {
		const b = Object.prototype.hasOwnProperty.call(this.bereiche, name) ? this.bereiche[name] : null;
		if (!b) throw new Error(this.constructor.name + ': unbekannter Bereich „' + name + '“');
		return b;
	}

	// Pfad prüfen: relativ, keine leeren Teile, kein „.“ oder „..“; Ergebnis als Text
	static pfad(pfad) {
		const p = String(pfad == null ? '' : pfad);
		if (!p || p.split('/').some(t => t === '' || t === '.' || t === '..')) throw new Error('C_MedienSpeicher: ungültiger Pfad „' + p + '“');
		return p;
	}

	// Pfad für eine URL: jeder Teil einzeln kodiert, die Schrägstriche bleiben
	static pfadUrl(pfad) {
		return String(pfad).split('/').map(encodeURIComponent).join('/');
	}

	// Antwort eines HTTP-Knotens mit fullResponse und Text: { status, daten } (daten als JSON, wenn möglich)
	static httpAntwort(item) {
		const r = item || {};
		let daten = null;
		if (typeof r.body === 'string' && r.body.trim()) { try { daten = JSON.parse(r.body); } catch (e) { daten = r.body; } }
		else if (r.body !== undefined && typeof r.body !== 'string') daten = r.body;
		const status = Number(r.statusCode) || 0;
		const fehler = !status || status >= 300 ? String((daten && typeof daten === 'object' ? (daten.message || daten.error || JSON.stringify(daten)) : daten) || r.error || 'keine Antwort').slice(0, 500) : null;
		return { status, daten, fehler };
	}

	fehlt(methode) {
		throw new Error(this.constructor.name + ' implementiert ' + methode + '() nicht.');
	}

	// Sperre für noch nicht getestete Funktionen einer Variante (wie C_DataBase.vorlaeufig, Liste UNGETESTET der Variante)
	vorlaeufig(methode) {
		const liste = this.constructor.UNGETESTET || {};
		if (!Object.prototype.hasOwnProperty.call(liste, methode)) return;
		throw new Error('VORLÄUFIG gesperrt: ' + this.constructor.name + '.' + methode + ' ist noch nicht getestet (' + liste[methode] + '). Nach dem Test aus ' + this.constructor.name + '.UNGETESTET entfernen.');
	}
}

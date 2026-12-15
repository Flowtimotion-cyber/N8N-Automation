// Supabase-Variante von C_MedienSpeicher: jeder Bereich ist ein Bucket gleichen Namens im Supabase-Storage.
// Aufträge gehen an <Supabase-URL>/storage/v1/<pfad> (HTTP-Knoten mit dem Credential „Supabase account“, service_role).
// Ob ein Bucket öffentlich ist, wird in Supabase selbst eingestellt; die Angabe in „bereiche“ muss dazu passen.
class C_MedienSpeicher_Supabase extends C_MedienSpeicher {
	// basis: https://<projekt>.supabase.co/storage/v1/
	constructor(basis, bereiche) {
		super('supabase', bereiche);
		this.basis = String(basis || '').replace(/\/+$/, '');
	}

	uploadAdresseHolen(bereich, pfad) {
		this.bereich(bereich);
		return { methode: 'POST', pfad: 'object/upload/sign/' + bereich + '/' + C_MedienSpeicher.pfadUrl(C_MedienSpeicher.pfad(pfad)), body: {} };
	}

	// Supabase-Storage: vorhandene Datei nicht überschreiben (so hat das Portal bisher immer hochgeladen)
	uploadKopf() { return { 'x-upsert': 'false' }; }

	// Antwort von storage/v1/object/upload/sign/… : { url: '/object/upload/sign/…?token=…' }
	uploadAdresse(antwort) {
		const b = antwort && typeof antwort === 'object' ? antwort : {};
		const u = String(b.url || '');
		if (!u) return null;
		return /^https?:\/\//.test(u) ? u : this.basis + '/' + u.replace(/^\/+/, '');
	}

	// sekunden: Gültigkeit der Adresse (1 Minute bis 24 Stunden)
	// anzeigeName: von Supabase-Storage nicht unterstützt (download= erzwingt Herunterladen) → ohne Wirkung
	leseAdresseHolen(bereich, pfad, sekunden, herunterladen, anzeigeName) {
		this.bereich(bereich);
		if (herunterladen) {
			const a = this.leseAdresseHolen(bereich, pfad, sekunden);
			return { ...a, herunterladen: C_MedienSpeicher.dateiname(herunterladen) };
		}
		const s = Math.round(Number(sekunden));
		if (!(s >= 60 && s <= 86400)) throw new Error('C_MedienSpeicher_Supabase: ungültige Gültigkeit „' + sekunden + '“ (60 bis 86400 Sekunden)');
		return { methode: 'POST', pfad: 'object/sign/' + bereich + '/' + C_MedienSpeicher.pfadUrl(C_MedienSpeicher.pfad(pfad)), body: { expiresIn: s } };
	}

	// Antwort von storage/v1/object/sign/… : { signedURL: '/object/sign/…?token=…' }
	leseAdresse(antwort) {
		const b = antwort && typeof antwort === 'object' ? antwort : {};
		const u = String(b.signedURL || b.signedUrl || '');
		if (!u) return null;
		return /^https?:\/\//.test(u) ? u : this.basis + '/' + u.replace(/^\/+/, '');
	}

	// Ohne Pfad: null (Zeilen ohne Bild). Der Pfad wird hier nicht abgelehnt, sondern nur kodiert, damit eine
	// alte, ungewöhnliche Zeile das Laden der Liste nicht verhindert.
	oeffentlicheAdresse(bereich, pfad) {
		if (!this.bereich(bereich).oeffentlich) throw new Error('C_MedienSpeicher_Supabase: Bereich „' + bereich + '“ ist privat und hat keine öffentlichen Adressen');
		return pfad ? this.basis + '/object/public/' + bereich + '/' + C_MedienSpeicher.pfadUrl(pfad) : null;
	}

	loeschen(bereich, pfad) {
		this.bereich(bereich);
		return { methode: 'DELETE', pfad: 'object/' + bereich + '/' + C_MedienSpeicher.pfadUrl(C_MedienSpeicher.pfad(pfad)), body: {} };
	}

	// Noch nicht gegen Supabase getestet (Supabase ab 01.12.2026 gesperrt); Aufrufe brechen mit „VORLÄUFIG gesperrt“ ab
	static UNGETESTET = {
		'ergebnis': 'Antwort des allgemeinen HTTP-Ausführungsknotens (fullResponse, Text) auswerten'
	};

	ergebnis(items, auftrag) {
		this.vorlaeufig('ergebnis');
		const a = C_MedienSpeicher.httpAntwort((items || [])[0]);
		if (a.fehler) return { ok: false, url: null, fehler: a.fehler, status: a.status };
		const pfad = String((auftrag && auftrag.pfad) || '');
		let url = pfad.startsWith('object/upload/sign/') ? this.uploadAdresse(a.daten) : pfad.startsWith('object/sign/') ? this.leseAdresse(a.daten) : null;
		// Herunterladen: Supabase-Storage nimmt den Dateinamen als Parameter download= (nicht Teil der Signatur)
		if (url && auftrag && auftrag.herunterladen) url += (url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(auftrag.herunterladen);
		if (url === null && /(^|\/)sign\//.test(pfad)) {
			const grund = a.daten && typeof a.daten === 'object' ? (a.daten.message || a.daten.error || '') : '';
			return { ok: false, url: null, fehler: 'Der Speicher hat keine Adresse ausgestellt' + (grund ? ': ' + grund : '.'), status: a.status };
		}
		return { ok: true, url, status: a.status };
	}
}

// S3-Variante von C_MedienSpeicher: der Speicher spricht S3 (bei uns rclone serve s3 auf dem Hetzner-Server,
// siehe team/server/; ginge genauso mit MinIO oder einem Object Storage). Wo die Dateien am Ende liegen
// (All-Inkl per FTP, privat verschlüsselt), sieht diese Klasse nicht.
//
// Adressen werden selbst signiert (AWS Signature V4, Signatur in der Adresse, „presigned URL“). Den geheimen
// Schlüssel kennt diese Klasse NICHT: Sie legt nur Signieraufträge fest. Signiert wird im eigenen n8n-Knoten
// „Medienspeicher: Adresse signieren“ (team/n8n-knoten/), der den Schlüssel aus dem n8n-Credential „S3“ liest
// und dafür C_MedienSpeicher_S3.signierteAdresse aufruft. SHA-256 und HMAC sind hier in reinem JavaScript
// enthalten, damit dieselbe Datei im Knoten, in Code-Knoten und in Tests ohne Abhängigkeiten läuft.
//
// Bereiche: { '<name>': { oeffentlich, bucket, praefix, adresse } }
//   bucket:  S3-Bucket, in dem der Bereich liegt (bei uns „oeffentlich“ oder „privat“)
//   praefix: Ordner im Bucket (Standard: Name des Bereichs; '' = kein Ordner)
//   adresse: nur öffentliche Bereiche, feste http-Adresse des Bucket-Inhalts (bei uns https://hm-storage.de/TeamPortalDB)
//
// Aufträge: { methode, pfad: null, body: {}, signieren: { methode, wo, uri, sekunden } }
//   signieren.wo: 'extern' (Adresse für den Browser) oder 'intern' (Adresse für n8n, z. B. Löschen)
//   methode:      null bei Upload- und Lese-Adresse (nach dem Signieren ist nichts mehr abzurufen; die Antwort
//                 des Knotens { url } geht an uploadAdresse bzw. leseAdresse), 'DELETE' beim Löschen (ein
//                 HTTP-Knoten schickt die Anfrage an die signierte Adresse).
class C_MedienSpeicher_S3 extends C_MedienSpeicher {
	static UPLOAD_SEK = 7200;	// Upload-Adressen gelten 2 Stunden (wie bei Supabase)
	static LOESCH_SEK = 300;	// Lösch-Adressen werden sofort benutzt
	static METHODEN   = ['GET', 'HEAD', 'PUT', 'DELETE'];
	// S3-Parameter, mit denen eine Lese-Adresse die Antwort beeinflusst (z. B. Herunterladen unter einem Dateinamen)
	static ANTWORT_PARAMETER = ['response-content-disposition', 'response-content-type'];

	constructor(bereiche) {
		super('s3', bereiche);
		this.ziele = {};
		for (const [name, b] of Object.entries(bereiche || {})) {
			const bucket = String((b && b.bucket) || '');
			if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket)) throw new Error('C_MedienSpeicher_S3: Bereich „' + name + '“ hat keinen gültigen Bucket');
			const praefix = b.praefix === undefined ? name : String(b.praefix);
			if (praefix) C_MedienSpeicher.pfad(praefix);
			const adresse = this.bereiche[name].oeffentlich ? C_MedienSpeicher_S3.basis(b.adresse, 'adresse von „' + name + '“', true) : null;
			this.ziele[name] = { bucket, praefix, adresse };
		}
	}

	uploadAdresseHolen(bereich, pfad) {
		return this.auftrag(null, 'PUT', 'extern', bereich, pfad, C_MedienSpeicher_S3.UPLOAD_SEK);
	}

	// Antwort des Knotens: { url }
	uploadAdresse(antwort) {
		return C_MedienSpeicher_S3.adresseAus(antwort);
	}

	// sekunden: Gültigkeit der Adresse (1 Minute bis 24 Stunden, wie bei Supabase)
	// herunterladen: Dateiname → S3-Parameter response-content-disposition (attachment) wird mitsigniert
	// anzeigeName (ohne herunterladen): ebenso, aber „inline“ – Anzeige im Browser, Speichern unter diesem Namen
	leseAdresseHolen(bereich, pfad, sekunden, herunterladen, anzeigeName) {
		const s = Math.round(Number(sekunden));
		if (!(s >= 60 && s <= 86400)) throw new Error('C_MedienSpeicher_S3: ungültige Gültigkeit „' + sekunden + '“ (60 bis 86400 Sekunden)');
		const a = this.auftrag(null, 'GET', 'extern', bereich, pfad, s);
		if (herunterladen || anzeigeName) {
			const name = C_MedienSpeicher.dateiname(herunterladen || anzeigeName);
			// RFC 6266: einfacher Name (ASCII) und filename* mit UTF-8
			const ascii = name.replace(/[^\x20-\x7e]/g, '_');
			a.signieren.abfrage = { 'response-content-disposition': (herunterladen ? 'attachment' : 'inline') + '; filename="' + ascii + '"; filename*=UTF-8\'\'' + C_MedienSpeicher_S3.kodieren(name) };
		}
		return a;
	}

	leseAdresse(antwort) {
		return C_MedienSpeicher_S3.adresseAus(antwort);
	}

	// Ohne Pfad: null (Zeilen ohne Bild). Wie bei Supabase wird der Pfad nur kodiert, nicht abgelehnt.
	oeffentlicheAdresse(bereich, pfad) {
		if (!this.bereich(bereich).oeffentlich) throw new Error('C_MedienSpeicher_S3: Bereich „' + bereich + '“ ist privat und hat keine öffentlichen Adressen');
		if (!pfad) return null;
		const z = this.ziele[bereich];
		return z.adresse + '/' + C_MedienSpeicher.pfadUrl((z.praefix ? z.praefix + '/' : '') + pfad);
	}

	loeschen(bereich, pfad) {
		return this.auftrag('DELETE', 'DELETE', 'intern', bereich, pfad, C_MedienSpeicher_S3.LOESCH_SEK);
	}

	static UNGETESTET = {};

	// items: Ausgabe des Signier-Knotens (Adressen) bzw. des Abruf-Knotens (Löschen, fullResponse)
	ergebnis(items, auftrag, feld = 'speicher') {
		const i = (items || [])[0] || {};
		if (auftrag && auftrag.methode) {
			const a = C_MedienSpeicher.httpAntwort(i);
			return a.fehler ? { ok: false, url: null, fehler: a.fehler, status: a.status } : { ok: true, url: null, status: a.status };
		}
		const t = i[feld] || {};
		const url = C_MedienSpeicher_S3.adresseAus(t.antwort || t);
		if (!url) return { ok: false, url: null, fehler: String(i.fehler || i.error || t.fehler || 'Der Speicher hat keine Adresse ausgestellt.').slice(0, 500), status: 0 };
		return { ok: true, url, status: 200 };
	}

	// ---- intern ----------------------------------------------------------------------------

	auftrag(abruf, methode, wo, bereich, pfad, sekunden) {
		this.bereich(bereich);
		const z = this.ziele[bereich];
		const schluessel = (z.praefix ? z.praefix + '/' : '') + C_MedienSpeicher.pfad(pfad);
		const uri = '/' + [z.bucket, ...schluessel.split('/')].map(C_MedienSpeicher_S3.kodieren).join('/');
		return { methode: abruf, pfad: null, body: {}, signieren: { methode, wo, uri, sekunden } };
	}

	static adresseAus(antwort) {
		const u = String((antwort && typeof antwort === 'object' && antwort.url) || '');
		return /^https?:\/\/[^/?#\s]+\/\S*$/.test(u) ? u : null;
	}

	// Signierauftrag prüfen und signieren (wird vom n8n-Knoten aufgerufen).
	// zugang: { intern, extern, region, zugang, geheim }; jetzt: Date
	static signierteAdresse(signieren, zugang, jetzt) {
		const S = C_MedienSpeicher_S3;
		const a = signieren && typeof signieren === 'object' ? signieren : {};
		if (!S.METHODEN.includes(a.methode)) throw new Error('C_MedienSpeicher_S3: ungültige Methode „' + a.methode + '“');
		if (a.wo !== 'intern' && a.wo !== 'extern') throw new Error('C_MedienSpeicher_S3: „wo“ muss intern oder extern sein, nicht „' + a.wo + '“');
		if (!/^\/[A-Za-z0-9%._~-]+(\/[A-Za-z0-9%._~-]+)+$/.test(String(a.uri)) || String(a.uri).split('/').some(t => t === '.' || t === '..')) throw new Error('C_MedienSpeicher_S3: ungültiger Pfad „' + a.uri + '“ (Bucket und Schlüssel, kodiert)');
		const s = Number(a.sekunden);
		if (!(Number.isInteger(s) && s >= 1 && s <= 604800)) throw new Error('C_MedienSpeicher_S3: ungültige Gültigkeit „' + a.sekunden + '“');
		const z = zugang || {};
		if (!z.zugang || !z.geheim) throw new Error('C_MedienSpeicher_S3: Zugang oder Geheimnis fehlt');
		const basis = S.basis(a.wo === 'intern' ? z.intern : z.extern, a.wo, false);
		// Zusätzliche Parameter der Antwort (nur diese, nur beim Lesen), werden mitsigniert
		const abfrage = a.abfrage && typeof a.abfrage === 'object' ? a.abfrage : {};
		for (const [k, v] of Object.entries(abfrage)) {
			if (!S.ANTWORT_PARAMETER.includes(k) || a.methode !== 'GET' || typeof v !== 'string' || v.length > 500) throw new Error('C_MedienSpeicher_S3: ungültiger Parameter „' + k + '“');
		}
		return S.adresse({ methode: a.methode, basis, uri: a.uri, sekunden: s, zugang: String(z.zugang), geheim: String(z.geheim), region: String(z.region || 'us-east-1'), jetzt, zusatz: abfrage });
	}

	// Adresse ohne Schrägstrich am Ende; mitPfad: darf einen Pfad enthalten (sonst nur Schema und Host)
	static basis(wert, name, mitPfad) {
		const b = String(wert || '').replace(/\/+$/, '');
		if (!(mitPfad ? /^https?:\/\/[^/?#\s]+(\/[^?#\s]*)?$/ : /^https?:\/\/[^/?#\s]+$/).test(b)) throw new Error('C_MedienSpeicher_S3: ungültige Adresse für ' + name + ': „' + (wert || '') + '“');
		return b;
	}

	// S3-Kodierung (RFC 3986): alles außer A-Z a-z 0-9 - _ . ~
	static kodieren(s) {
		return encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
	}

	// Signierte Adresse (AWS Signature V4, Query-Parameter, nur „host“ signiert, Inhalt nicht signiert).
	// uri: schon kodierter Pfad ab „/“; basis: nur Schema und Host (mit Port, wenn angegeben)
	// zusatz: weitere Query-Parameter (werden mitsigniert, siehe ANTWORT_PARAMETER)
	static adresse({ methode, basis, uri, sekunden, zugang, geheim, region, jetzt, zusatz = {} }) {
		const S = C_MedienSpeicher_S3;
		const host = basis.replace(/^https?:\/\//, '');
		const amzDatum = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
		const tag = amzDatum.slice(0, 8);
		const bereich = tag + '/' + region + '/s3/aws4_request';
		const parameter = {
			'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
			'X-Amz-Credential': zugang + '/' + bereich,
			'X-Amz-Date': amzDatum,
			'X-Amz-Expires': String(sekunden),
			'X-Amz-SignedHeaders': 'host',
			...zusatz
		};
		const abfrage = Object.keys(parameter).sort().map(k => S.kodieren(k) + '=' + S.kodieren(parameter[k])).join('&');
		const kanonisch = [methode, uri, abfrage, 'host:' + host, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
		const zuSignieren = ['AWS4-HMAC-SHA256', amzDatum, bereich, S.hex(S.sha256(S.utf8(kanonisch)))].join('\n');
		let k = S.hmac(S.utf8('AWS4' + geheim), S.utf8(tag));
		for (const teil of [region, 's3', 'aws4_request']) k = S.hmac(k, S.utf8(teil));
		const signatur = S.hex(S.hmac(k, S.utf8(zuSignieren)));
		return basis + uri + '?' + abfrage + '&X-Amz-Signature=' + signatur;
	}

	// ---- SHA-256 und HMAC (FIPS 180-4, RFC 2104) auf Byte-Listen ---------------------------

	static utf8(text) {
		const b = [];
		for (const zeichen of String(text)) {
			const c = zeichen.codePointAt(0);
			if (c < 0x80) b.push(c);
			else if (c < 0x800) b.push(0xc0 | c >> 6, 0x80 | c & 63);
			else if (c < 0x10000) b.push(0xe0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
			else b.push(0xf0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
		}
		return b;
	}

	static hex(bytes) {
		return bytes.map(x => (x < 16 ? '0' : '') + x.toString(16)).join('');
	}

	static K = [
		0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
		0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
		0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
		0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
		0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
		0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
		0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
		0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
	];

	static sha256(bytes) {
		const K = C_MedienSpeicher_S3.K;
		const n = bytes.length;
		const daten = bytes.slice();
		daten.push(0x80);
		while (daten.length % 64 !== 56) daten.push(0);
		const bits = n * 8;
		for (let i = 7; i >= 0; i--) daten.push(i >= 4 ? Math.floor(bits / 2 ** (8 * i)) & 0xff : bits >>> (8 * i) & 0xff);
		const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
		const w = new Array(64);
		const ror = (x, r) => x >>> r | x << (32 - r);
		for (let o = 0; o < daten.length; o += 64) {
			for (let i = 0; i < 16; i++) w[i] = daten[o + 4 * i] << 24 | daten[o + 4 * i + 1] << 16 | daten[o + 4 * i + 2] << 8 | daten[o + 4 * i + 3];
			for (let i = 16; i < 64; i++) {
				const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ w[i - 15] >>> 3;
				const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ w[i - 2] >>> 10;
				w[i] = w[i - 16] + s0 + w[i - 7] + s1 | 0;
			}
			let [a, b, c, d, e, f, g, hh] = h;
			for (let i = 0; i < 64; i++) {
				const t1 = hh + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
				const t2 = (ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
				hh = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0;
			}
			h[0] = h[0] + a | 0; h[1] = h[1] + b | 0; h[2] = h[2] + c | 0; h[3] = h[3] + d | 0;
			h[4] = h[4] + e | 0; h[5] = h[5] + f | 0; h[6] = h[6] + g | 0; h[7] = h[7] + hh | 0;
		}
		const aus = [];
		for (const x of h) aus.push(x >>> 24 & 0xff, x >>> 16 & 0xff, x >>> 8 & 0xff, x & 0xff);
		return aus;
	}

	static hmac(schluessel, nachricht) {
		const S = C_MedienSpeicher_S3;
		let k = schluessel.length > 64 ? S.sha256(schluessel) : schluessel.slice();
		while (k.length < 64) k.push(0);
		const innen = S.sha256(k.map(x => x ^ 0x36).concat(nachricht));
		return S.sha256(k.map(x => x ^ 0x5c).concat(innen));
	}
}

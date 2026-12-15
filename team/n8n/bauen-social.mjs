// Baut die n8n-SDK-Dateien für „TEAM: Social-Upload“, eine je Variante (Datenbank + Medienspeicher):
//   supabase:  Supabase-Datenbank + Supabase-Storage    Webhook team-social      → team/n8n/social.workflow.gen.js
//   postgre:   eigenes PostgreSQL + S3 (rclone, Hetzner) Webhook team-social-pg   → team/n8n/social.postgre.workflow.gen.js
// Start: node team/n8n/bauen-social.mjs   (schreibt zusätzlich team/n8n/out/social.<variante>.workflow.json zum Import)
//
// Aktionen: laden, idee_speichern, idee_loeschen, idee_bild_url (signierte Upload-URL für ein Bild im öffentlichen Bereich social-ideen),
// medien_url (Eintrag in team_social_medien + signierte Upload-URL im öffentlichen Bereich social-medien, Antwort mit öffentlicher URL),
// medien_fertig (Upload fertig → „hochgeladen“), medien_loeschen (wer hochgeladen hat oder Admin: Datei + Status geloescht),
// upload_url (signierte Upload-URL für den privaten Bereich medien-roh), upload_status (hochgeladen | beauftragt | geschnitten | fehler),
// upload_loeschen (wer hochgeladen hat oder Admin: Datei + Status geloescht), upload_ansehen (befristete Lese-Adresse: wer hochgeladen hat,
// Admin, alle bei Freigabe im Team), upload_teilen (nur wer hochgeladen hat: Freigabe im Team setzen oder zurücknehmen).
// laden liefert zusätzlich den Posting-Kalender (Kennzahlen, Kontoverlauf, Wochenauswertung; supabase/team_social_kennzahlen.sql,
// Logik team/n8n/social-kalender.js, Beschreibung team/SOCIAL-POSTING-KALENDER.md).
//
// Aufbau (02.12.2026: alles über C_DataBase / C_MedienSpeicher, siehe team/n8n/C_DataBaseKnoten.mjs):
//   - Die Code-Knoten bekommen vorangestellt (n8n-Code-Knoten können keine Dateien nachladen)
//       C_DataBase + <Datenbank-Klasse> + C_MedienSpeicher + <Speicher-Klasse> + C_Social + Hilfen
//   - Was gelesen, geschrieben, hochgeladen oder gelöscht wird, legt C_Social fest (Aufträge in $json.db und $json.speicher).
//   - Ausführungsknoten aus C_DataBaseKnoten (je Variante HTTP-, Postgres- bzw. S3-Knoten) führen die Aufträge nur aus.
//   - Die Code-Knoten danach lesen die Antworten nur mit dataBase.ergebnis / medienSpeicher.ergebnis; bei einem Fehler der
//     Datenbank antwortet der Workflow mit fehlerAntwortVon (z. B. 503 „Datenbank gesperrt“) statt abzubrechen.
// Die Supabase-Variante nutzt dabei Funktionen, die noch nicht gegen Supabase getestet sind (C_DataBase_Supabase.UNGETESTET):
// Sie antwortet bis dahin mit „VORLÄUFIG gesperrt: …“. Live läuft bis zur Freigabe die vorige Fassung (Stand 30.11.2026).
// Getestet: team/test/social.test.mjs, team/test/social.workflow.test.mjs (Simulator; PostgreSQL gegen PGlite).
// Datenbank-Weiche hinter dem Webhook „Social-API“ (C_DataBaseKnoten.webhookWeiche): Aufruf der nicht gewählten Variante → HTTP 409,
// Wahl fehlt oder ungültig → HTTP 503 und Abbruch (Fehler-Workflow); nur die gewählte Variante arbeitet.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';

const hier = dirname(fileURLToPath(import.meta.url));
const lies = datei => readFileSync(join(hier, datei), 'utf8').replace(/\r\n/g, '\n');

const SUPA = C_DataBaseKnoten.DATENBANKEN.supabase.rest;
const FEHLER_WORKFLOW = 'pka7MaqDJwuhjHpY';

// Bereiche im S3-Speicher (rclone serve s3, team/server/): privat verschlüsselt, öffentlich im Webspace von hm-storage.de
export const S3_BEREICHE = {
	'medien-roh':   { oeffentlich: false, bucket: 'privat' },
	'social-ideen': { oeffentlich: true,  bucket: 'oeffentlich', adresse: 'https://hm-storage.de/TeamPortalDB' },
	'social-medien': { oeffentlich: true, bucket: 'oeffentlich', adresse: 'https://hm-storage.de/TeamPortalDB' }
};

export const VARIANTEN = {
	supabase: {
		db: 'supabase', speicher: 'supabase', name: 'TEAM: Social-Upload', webhook: 'team-social',
		webhookId: '2f6798f7-c86c-4a08-93c3-2182857e3b7b',	// webhookId des Knotens „Social-API“ im Live-Workflow ZfStqgtH3IZugnv5
		gen: 'social.workflow.gen.js', json: 'social.supabase.workflow.json'
	},
	postgre: {
		db: 'postgre', speicher: 's3', name: 'TEAM: Social-Upload (PostgreSQL, S3)', webhook: 'team-social-pg',
		webhookId: '6f3c1a52-9d0e-4b7a-8c21-5e4d3b2a1f90',
		gen: 'social.postgre.workflow.gen.js', json: 'social.postgre.workflow.json'
	}
};

const variante = kennung => {
	const v = VARIANTEN[kennung];
	if (!v) throw new Error('bauen-social: unbekannte Variante „' + kennung + '“ (bekannt: ' + Object.keys(VARIANTEN).join(', ') + ')');
	return v;
};

// Posting-Kalender (Timo, 30.11.2026): eigene kleine Bibliothek, nur im Knoten „Kalender anhängen“ (hält die übrigen Knoten klein)
export const KLIB = lies('social-kalender.js').replace(/^export /gm, '');

// Hilfen für die Code-Knoten (nach den Klassen eingefügt)
const HILFEN = `// ===== Hilfen (team/n8n/bauen-social.mjs) =====
// Ergebnis eines Datenbank- bzw. Speicher-Ausführungsknotens lesen
const E = (knoten, auftrag) => dataBase.ergebnis($(knoten).all().map(i => i.json), auftrag);
const SE = (knoten, auftrag) => medienSpeicher.ergebnis($(knoten).all().map(i => i.json), auftrag, 'speicher');
// Antwort ans Portal, wenn die Datenbank nicht wollte (z. B. 503 „Datenbank gesperrt“)
const dbFehler = e => { const f = dataBase.fehlerAntwortVon(e); return [{ json: { aktion: 'fehler', code: f.code, antwort: f.antwort } }]; };
const speicherFehler = e => [{ json: { aktion: 'fehler', code: 502, antwort: { ok: false, fehler: 'Speicher: ' + e.fehler } } }];`;

// Klassen + Objekte + Hilfen für eine Variante. ungetestetErlauben: nur für Tests (Sperre „VORLÄUFIG“ aufheben), nie in Dateien.
export function libFuer(kennung, { ungetestetErlauben = false } = {}) {
	const v = variante(kennung);
	const db = C_DataBaseKnoten.datenbank(v.db), sp = C_DataBaseKnoten.speicherVariante(v.speicher);
	const klassen = ['C_DataBase', db.klasse, 'C_MedienSpeicher', sp.klasse, 'C_Social'];
	const speicherNeu = v.speicher === 's3'
		? 'new C_MedienSpeicher_S3(' + JSON.stringify(S3_BEREICHE) + ')'
		: 'new ' + sp.klasse + '(' + JSON.stringify(sp.basis) + ', C_Social.BEREICHE)';
	return klassen.map(k => '// ===== ' + k + '.js =====\n' + lies(k + '.js').replace(/^export /gm, '').trim()).join('\n\n') +
		(ungetestetErlauben ? '\n\n// NUR TEST: Sperre „VORLÄUFIG“ aufgehoben\n' + db.klasse + '.UNGETESTET = {}; ' + sp.klasse + '.UNGETESTET = {};' : '') +
		'\n\nconst dataBase = new ' + db.klasse + '();\nconst medienSpeicher = ' + speicherNeu + ';\n\n' + HILFEN + '\n';
}

// Knoten, deren Ausgabe ein Speicher-Ergebnis ist (S3 mit Abruf: der zweite Knoten)
const speicherAusgabe = (v, name, abruf) => v.speicher === 's3' && abruf ? name + ': abrufen' : name;

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const weiche = C_DataBaseKnoten.webhookWeiche(v.db, ["Social-API"]);
	const LIB = libFuer(kennung, optionen);
	const K = C_DataBaseKnoten;
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : js.startsWith(KLIB) ? 'KLIB + ' + JSON.stringify(js.slice(KLIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(js)} } } })`;
	const fall = (key, werte = [key]) => `{ outputKey: '${key}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [${werte.map(w => `{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${w}' }`).join(', ')}], combinator: '${werte.length > 1 ? 'or' : 'and'}' } }`;
	const A = "$('Anfrage prüfen').first().json";
	const L = "$('Upload prüfen').first().json";
	const UPLOAD_AKTIONEN = ['upload_loeschen', 'upload_ansehen', 'upload_teilen', 'medien_loeschen'];
	const AKTIONEN = ['laden', 'idee_speichern', 'idee_loeschen', 'upload_url', 'upload_status', 'upload', 'fehler', 'idee_bild_url'];
	// Öffentliche Medien laufen über dieselben Zweige: medien_url wie upload_url (Eintrag + Adresse), medien_fertig wie upload_status,
	// medien_loeschen wie upload_loeschen (Zeile lesen, Rechte prüfen, Datei löschen, Eintrag „geloescht“)
	const MIT = { upload: UPLOAD_AKTIONEN, upload_url: ['upload_url', 'medien_url'], upload_status: ['upload_status', 'medien_fertig'] };
	const fallAktion = key => MIT[key] ? fall(key, MIT[key]) : fall(key);
	const db = (name, auftrag) => K.db(v.db, name, auftrag);
	// Speicher: S3 braucht zum Löschen zwei Knoten (signieren, abrufen)
	const sp = (name, id, abruf) => K.speicher(v.speicher, name, id, { abruf });
	const upSign = sp('Upload-Adresse signieren', 'urlHolen', false);
	const bildSign = sp('Bild-Adresse signieren', 'bildUrlHolen', false);
	const dateiWeg = sp('Datei löschen', 'dateiWeg', true);
	const leseSign = sp('Lese-Adresse signieren', 'leseHolen', false);
	const KALENDER = [['kennzahlen', 'Kennzahlen laden'], ['posts', 'Beiträge mit Link laden'], ['konto', 'Konto laden'], ['auswertung', 'Auswertung laden']];

	const JS_EINGANG = `${LIB}
let b = $('Social-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
if (!b || typeof b !== 'object' || Array.isArray(b)) b = {};
const t = String(b.token || '');
const token = /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig';
return [{ json: { token, aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {}, db: C_Social.mitgliedLesen(dataBase, token) } }];`;
	// Fehler beim Festlegen (z. B. „VORLÄUFIG gesperrt“) gehen als Antwort ans Portal, statt den Workflow abzubrechen
	const JS_ANFRAGE = `${LIB}
const E0 = $('Eingang').first().json;
try {
	const m = E('Mitglied prüfen', E0.db);
	if (!m.ok) return dbFehler(m);
	const ich = E0.token === 'ungueltig' ? null : (m.zeilen.find(z => z && z.mitglied_id) || null);
	const r = C_Social.auftraege(C_Social.anfrage(ich, E0.aktion, E0.daten, Date.now()), dataBase, medienSpeicher);
	if (r.aktion !== 'fehler') r.ich = { mitglied_id: ich.mitglied_id, rolle: ich.rolle, typ: ich.typ };
	return [{ json: r }];
} catch (e) {
	return [{ json: { aktion: 'fehler', code: 500, antwort: { ok: false, fehler: String(e.message || e) } } }];
}`;
	const JS_LADEN = `${LIB}
const a = ${A};
const ideen = E('Ideen laden', a.db.ideen);
if (!ideen.ok) return dbFehler(ideen);
const uploads = E('Uploads laden', a.db.uploads);
if (!uploads.ok) return dbFehler(uploads);
// öffentliche Medien: fehlt die Tabelle (SQL noch nicht eingespielt), bleibt die Liste leer
const medien = E('Medien laden', a.db.medien);
// Kalender: fehlt eine Tabelle, bleibt die Liste leer (das Portal zeigt dann einen Hinweis statt Zahlen)
const kalender = {};
for (const [feld, knoten] of ${JSON.stringify(KALENDER)}) { const e = E(knoten, a.db[feld]); kalender[feld] = e.ok ? e.zeilen : []; }
return [{ json: { code: 200, antwort: C_Social.ladenAntwort(ideen.zeilen, uploads.zeilen, a.ich, medienSpeicher, medien.ok ? medien.zeilen : []), kalender } }];`;
	const JS_KALENDER = `${KLIB}
const a = $input.first().json || {};
if (!a.antwort || a.antwort.ok === false || !a.kalender) return [{ json: { code: a.code, antwort: a.antwort } }];
const k = a.kalender, mit = (L, feld) => (L || []).filter(x => x && x[feld]);
const kal = kalenderDaten(mit(k.kennzahlen, 'media_id'), mit(k.posts, 'post_id'), mit(k.konto, 'datum'), mit(k.auswertung, 'woche'));
return [{ json: { code: a.code, antwort: { ...a.antwort, ...kal } } }];`;
	const gemeldet = (knoten, auftrag, antwort) => `${LIB}
const a = ${A};
const e = E(${JSON.stringify(knoten)}, ${auftrag});
if (!e.ok) return dbFehler(e);
return [{ json: { code: 200, antwort: ${antwort} } }];`;
	const JS_IDEE = gemeldet('Idee speichern', 'a.db', '{ ok: true, id: a.idee.idee_id, idee: a.idee }');
	const JS_IDEE_WEG = gemeldet('Idee in Papierkorb', 'a.db', "{ ok: true, id: a.idee_id, hinweis: 'In den Papierkorb verschoben, 30 Tage wiederherstellbar.' }");
	const JS_STATUS = gemeldet('Upload-Status setzen', 'a.db', '{ ok: true, id: a.upload_id, status: a.status, run_id: a.run_id || null }');
	// Der S3-Knoten liest den Auftrag aus $json.speicher; nach „Upload anlegen“ steht er dort nicht mehr
	const JS_URL_VORBEREITEN = `return [{ json: { speicher: ${A}.speicher } }];`;
	const JS_URL = `${LIB}
const a = ${A};
const d = E('Upload anlegen', a.db);
if (!d.ok) return dbFehler(d);
const s = SE(${JSON.stringify(speicherAusgabe(v, 'Upload-Adresse signieren', false))}, a.speicher);
if (!s.ok) return speicherFehler(s);
const medium = a.aktion === 'medien_url';
return [{ json: { code: 200, antwort: { ok: true, upload_id: a.upload.upload_id, medien_id: medium ? a.upload.upload_id : undefined, bucket: a.upload.bucket, pfad: a.upload.pfad, mime: a.upload.mime, url: s.url,
	bild_url: medium ? a.bild_url : undefined, kopf: medienSpeicher.uploadKopf(), gueltig_sek: 7200 } } }];`;
	const JS_BILD_URL = `${LIB}
const a = ${A};
const s = SE(${JSON.stringify(speicherAusgabe(v, 'Bild-Adresse signieren', false))}, a.speicher);
if (!s.ok) return speicherFehler(s);
return [{ json: { code: 200, antwort: { ok: true, bucket: a.bild.bucket, pfad: a.bild.pfad, mime: a.bild.mime, url: s.url, kopf: medienSpeicher.uploadKopf(), bild_url: medienSpeicher.oeffentlicheAdresse(a.bild.bucket, a.bild.pfad), gueltig_sek: 7200 } } }];`;
	const JS_UPLOAD_PRUEFEN = `${LIB}
const a = ${A};
const e = E('Upload suchen', a.db);
if (!e.ok) return dbFehler(e);
const z = e.zeilen.find(x => x && (x.upload_id || x.medien_id));
return [{ json: C_Social.uploadAuftraege(a, z, dataBase, medienSpeicher) }];`;
	// Löschen: Ist die Datei schon weg oder antwortet der Speicher nicht, wird der Eintrag trotzdem als gelöscht markiert (wie bisher)
	const JS_GELOESCHT = `${LIB}
const l = ${L};
const e = E('Als gelöscht markieren', l.db);
if (!e.ok) return dbFehler(e);
return [{ json: { code: 200, antwort: { ok: true, id: l.upload_id, hinweis: l.hinweis || 'Rohvideo gelöscht. Der Eintrag bleibt als „gelöscht“ sichtbar.' } } }];`;
	const JS_ANSEHEN = `${LIB}
const l = ${L};
const s = SE(${JSON.stringify(speicherAusgabe(v, 'Lese-Adresse signieren', false))}, l.speicher);
if (!s.ok) return speicherFehler(s);
return [{ json: { code: 200, antwort: { ok: true, id: l.upload_id, url: s.url, gueltig_sek: l.gueltig_sek, herunterladen: l.herunterladen === true } } }];`;
	const JS_GETEILT = `${LIB}
const l = ${L};
const e = E('Freigabe setzen', l.db);
if (!e.ok) return dbFehler(e);
return [{ json: { code: 200, antwort: { ok: true, id: l.upload_id, im_team: l.im_team, hinweis: l.im_team ? 'Das Video ist jetzt für alle im Team sichtbar.' : 'Das Video ist nicht mehr im Team freigegeben.' } } }];`;

	const dbBeschreibung = v.db === 'supabase' ? 'Supabase (PostgREST)' : 'eigenes PostgreSQL (Credential „Postgres account“)';
	const spBeschreibung = v.speicher === 'supabase'
		? 'Supabase-Storage: Rohvideos im privaten Bucket „medien-roh“, Bilder zu Ideen im öffentlichen Bucket „social-ideen“'
		: 'S3 (rclone auf dem Hetzner-Server): Rohvideos im privaten Bereich (verschlüsselt), Bilder zu Ideen öffentlich unter https://hm-storage.de/TeamPortalDB';
	return `// GENERIERT von team/n8n/bauen-social.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Webhook ${v.webhook}, aufgerufen vom Team-Portal (docs/team/index.html, Register „Social Media“).
// Aktionen: laden, idee_speichern, idee_loeschen, idee_bild_url, medien_url, medien_fertig, medien_loeschen, upload_url, upload_status, upload_loeschen, upload_ansehen, upload_teilen.
// Zugriff: aktive Teammitglieder mit Portal-Token; Agenten nur laden und upload_status. Ein Video ansehen: wer es hochgeladen hat, Admins,
// und alle, wenn es im Team freigegeben ist; freigeben nur, wer es hochgeladen hat; löschen, wer es hochgeladen hat, und Admins.
// Datenbank: ${dbBeschreibung}. Speicher: ${spBeschreibung}.
// Der Browser bekommt signierte Adressen (Upload 2 h, Ansehen 1 h), nie einen Schlüssel.
import { workflow, node, trigger, switchCase, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};
// Posting-Kalender (team/n8n/social-kalender.js), nur im Knoten „Kalender anhängen“
const KLIB = ${JSON.stringify(KLIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Social-API', parameters: { httpMethod: 'POST', path: '${v.webhook}', responseMode: 'responseNode', options: { allowedOrigins: 'https://flowtimotion-cyber.github.io' } } } });
${weiche.kopf}
const eingang = ${code('Eingang', JS_EINGANG)};
const mitglied = ${db('Mitglied prüfen', "$('Eingang').first().json.db")};
const anfrage = ${code('Anfrage prüfen', JS_ANFRAGE)};
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${AKTIONEN.map(fallAktion).join(', ')}] } } } });
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } } } });

// laden (mit Posting-Kalender)
const ideenLaden = ${db('Ideen laden', A + '.db.ideen')};
const uploadsLaden = ${db('Uploads laden', A + '.db.uploads')};
const medienLaden = ${db('Medien laden', A + '.db.medien')};
${KALENDER.map(([feld, name], i) => `const kalenderLesen${i} = ${db(name, A + '.db.' + feld)};`).join('\n')}
const ladenBauen = ${code('Laden bauen', JS_LADEN)};
const kalenderAnhaengen = ${code('Kalender anhängen', JS_KALENDER)};
// idee_speichern
const ideeSpeichern = ${db('Idee speichern', A + '.db')};
const ideeMelden = ${code('Idee melden', JS_IDEE)};
// idee_loeschen → Papierkorb (team_loeschen, Art „idee“)
const ideeWeg = ${db('Idee in Papierkorb', A + '.db')};
const ideeWegMelden = ${code('Papierkorb melden', JS_IDEE_WEG)};
// upload_url, medien_url: Eintrag anlegen (team_social_uploads bzw. team_social_medien), dann befristete Upload-Adresse holen
// (der Browser lädt damit direkt in den Speicher); medien_url liefert zusätzlich die öffentliche URL (bild_url)
const uploadAnlegen = ${db('Upload anlegen', A + '.db')};
const urlVorbereiten = ${code('Upload-Adresse vorbereiten', JS_URL_VORBEREITEN)};
${upSign.kopf}
const urlMelden = ${code('Upload-Adresse melden', JS_URL)};
// idee_bild_url: befristete Upload-Adresse für ein Bild im öffentlichen Bereich social-ideen (kein Tabelleneintrag; der Pfad kommt mit idee_speichern)
${bildSign.kopf}
const bildUrlMelden = ${code('Bild-Adresse melden', JS_BILD_URL)};
// upload_status
const statusSetzen = ${db('Upload-Status setzen', A + '.db')};
const statusMelden = ${code('Status melden', JS_STATUS)};
// upload_loeschen, upload_ansehen, upload_teilen: Zeile lesen, Rechte prüfen (C_Social.uploadAuftraege), dann
//   loeschen: Datei aus dem Speicher, Eintrag auf „geloescht“;  ansehen: befristete Lese-Adresse;  teilen: Freigabe im Team setzen
const uploadSuchen = ${db('Upload suchen', A + '.db')};
const uploadPruefen = ${code('Upload prüfen', JS_UPLOAD_PRUEFEN)};
const mitUpload = switchCase({ version: 3.2, config: { name: 'Was mit dem Upload?', parameters: { rules: { values: [${fall('loeschen')}, ${fall('ansehen')}, ${fall('teilen')}, ${fall('fehler')}] } } } });
${dateiWeg.kopf}
const geloeschtSetzen = ${db('Als gelöscht markieren', L + '.db')};
const geloeschtMelden = ${code('Gelöscht melden', JS_GELOESCHT)};
${leseSign.kopf}
const leseMelden = ${code('Lese-Adresse melden', JS_ANSEHEN)};
const freigabeSetzen = ${db('Freigabe setzen', L + '.db')};
const freigabeMelden = ${code('Freigabe melden', JS_GETEILT)};

export default workflow('${v.webhook}', '${v.name}')
	.add(api).to(${weiche.kette('eingang')})
	.add(eingang).to(mitglied).to(anfrage)
	.to(wasTun
		.onCase(0, ideenLaden.to(uploadsLaden).to(medienLaden)${KALENDER.map((x, i) => `.to(kalenderLesen${i})`).join('')}.to(ladenBauen).to(kalenderAnhaengen).to(antwort))
		.onCase(1, ideeSpeichern.to(ideeMelden).to(antwort))
		.onCase(2, ideeWeg.to(ideeWegMelden).to(antwort))
		.onCase(3, uploadAnlegen.to(urlVorbereiten).to(${upSign.kette}).to(urlMelden).to(antwort))
		.onCase(4, statusSetzen.to(statusMelden).to(antwort))
		.onCase(5, uploadSuchen.to(uploadPruefen).to(mitUpload
			.onCase(0, ${dateiWeg.kette}.to(geloeschtSetzen).to(geloeschtMelden).to(antwort))
			.onCase(1, ${leseSign.kette}.to(leseMelden).to(antwort))
			.onCase(2, freigabeSetzen.to(freigabeMelden).to(antwort))
			.onCase(3, antwort)))
		.onCase(6, antwort)
		.onCase(7, ${bildSign.kette}.to(bildUrlMelden).to(antwort)));
`;
}

// Für Tests: Klassen der Supabase-Variante (wie bisher exportiert)
export const LIB = libFuer('supabase');
export const SDK = sdkBauen('supabase');

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		console.log('geschrieben: team/n8n/' + v.gen);
		// Zum Einspielen über die n8n-Oberfläche („Import from File…“): Webhook-Pfad und webhookId fest, Fehler-Workflow wie bei allen TEAM-Workflows
		const wf = sdkNachJson(join(hier, v.gen), { executionOrder: 'v1', availableInMCP: true, errorWorkflow: FEHLER_WORKFLOW });
		wf.nodes.find(n => n.type === 'n8n-nodes-base.webhook').webhookId = v.webhookId;
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const db = C_DataBaseKnoten.datenbank(v.db), sp = C_DataBaseKnoten.speicherVariante(v.speicher);
		const offen = [db.klasse, sp.klasse].filter(k => /UNGETESTET = \{\s*'/.test(lies(k + '.js')));
		console.log('geschrieben: team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen.length ? '  ⚠ VORLÄUFIG gesperrt bis zum Test: ' + offen.join(', ') : ''));
	}

	// ---------- Ergänzung für „SOCIAL: Instagram Momentaufnahme täglich (Momentum)“ (n8n AocTzMhjKY7hClg3), von Timo 30.11.2026 ----------
	// Schreibt nach den beiden n8n-Tabellen zusätzlich die Portal-Tabellen team_social_kennzahlen und team_social_konto_tag.
	// Einspielen: Operationen per n8n-MCP update_workflow (workflowId AocTzMhjKY7hClg3), danach publish_workflow.
	// Fehler beim Schreiben brechen die Momentaufnahme nicht ab. Schlanke Fassung: nur num, kennzahlZeile, kontoZeile aus social-kalender.js.
	// (Wird beim Umbau der Momentaufnahme auf C_DataBase durch einen eigenen Generator ersetzt.)
	const nurFunktionen = (...namen) => namen.map(n => { const m = new RegExp('^(?:const ' + n + ' = .*|function ' + n + '\\([\\s\\S]*?\\n\\})$', 'm').exec(KLIB); if (!m) throw new Error('fehlt in social-kalender.js: ' + n); return m[0]; }).join('\n');
	const JS_PORTAL = `// Posting-Kalender: Zeilen der Momentaufnahme für die Portal-Tabellen (Logik: team/n8n/social-kalender.js, kennzahlZeile/kontoZeile).
${nurFunktionen('num', 'kennzahlZeile', 'kontoZeile')}
// Zeilen mit Insights-Fehler auslassen, sonst würden gute Werte vom Vortag mit leeren überschrieben.
const kennzahlen = $('Beitrag-Zeilen bauen').all().map(i => i.json).filter(z => z && z.media_id && !z.fehler).map(kennzahlZeile);
const konto = kontoZeile($('Konto-Zeile bauen').first().json);
return [{ json: { kennzahlen, konto } }];`;
	const supaPost = (name, tabelle, konflikt, body, x) => ({ type: 'addNode', node: { name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.5, position: [x, 96], onError: 'continueRegularOutput',
		parameters: { method: 'POST', url: `${SUPA}${tabelle}?on_conflict=${konflikt}`, authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi',
			sendHeaders: true, headerParameters: { parameters: [{ name: 'Prefer', value: 'resolution=merge-duplicates,return=minimal' }] },
			sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: body, options: { timeout: 20000 } },
		credentials: { supabaseApi: { id: 'NpKrSLYxAsarf8ar', name: 'Supabase account' } } } });
	const patch = {
		workflowId: 'AocTzMhjKY7hClg3',
		hinweis: 'Eingespielt am 30.11.2026 (Version „Claude: Kennzahlen zusätzlich ins Team-Portal“, Testlauf 175472: beide Schreib-Knoten 201). Ändert nichts an den bestehenden Knoten. Credential der beiden HTTP-Knoten danach per setNodeCredential setzen.',
		operations: [
			{ type: 'addNode', node: { name: 'Portal: Zeilen bauen', type: 'n8n-nodes-base.code', typeVersion: 2, position: [2688, 96], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: JS_PORTAL } } },
			supaPost('Portal: Kennzahlen speichern', 'team_social_kennzahlen', 'media_id', '={{ JSON.stringify($json.kennzahlen) }}', 2912),
			supaPost('Portal: Konto speichern', 'team_social_konto_tag', 'datum', "={{ JSON.stringify([$('Portal: Zeilen bauen').first().json.konto]) }}", 3136),
			{ type: 'addConnection', source: 'Konto-Tag speichern', target: 'Portal: Zeilen bauen' },
			{ type: 'addConnection', source: 'Portal: Zeilen bauen', target: 'Portal: Kennzahlen speichern' },
			{ type: 'addConnection', source: 'Portal: Kennzahlen speichern', target: 'Portal: Konto speichern' }
		]
	};
	writeFileSync(join(hier, 'social-momentaufnahme-portal.patch.json'), JSON.stringify(patch, null, 2) + '\n');
	console.log('geschrieben: team/n8n/social-momentaufnahme-portal.patch.json');
}

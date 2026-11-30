// Social: Logik für „Eigenes Video hochladen“ und „Ideen & starke Mitbewerber-Posts“ im Team-Portal
// (n8n-Workflow „TEAM: Social-Upload“, Webhook team-social). Läuft im n8n-Code-Knoten (eingebettet von
// social/n8n/bauen-social.mjs) und in Node (Tests). Kein Netzwerk, kein require.

const SOCIAL_AKTIONEN = ['laden', 'idee_speichern', 'idee_loeschen', 'idee_bild_url', 'upload_url', 'upload_status', 'upload_loeschen'];
const AGENT_AKTIONEN = ['laden', 'upload_status'];           // Agenten (Medien-Cutter) lesen und melden den Stand
const KANAELE = ['LinkedIn', 'Instagram', 'YouTube', 'TikTok', 'Facebook', 'Sonstiges'];
const IDEE_STATUS = ['neu', 'geprüft', 'umgesetzt', 'verworfen'];
const UPLOAD_STATUS = ['hochgeladen', 'beauftragt', 'geschnitten', 'fehler'];
const VIDEO_ENDUNGEN = ['mp4', 'mov', 'webm', 'mkv', 'm4v'];
const BILD_ENDUNGEN = ['jpg', 'jpeg', 'png', 'webp', 'gif'];
const MAX_BYTES = 2 * 1024 * 1024 * 1024;                     // 2 GB, wie der Bucket „medien-roh“
const MAX_BILD_BYTES = 20 * 1024 * 1024;                      // 20 MB je Bild im Bucket „social-ideen“
const BUCKET = 'medien-roh';                                   // privat: Rohvideos
const BILD_BUCKET = 'social-ideen';                            // öffentlich: Bilder zu Ideen (Screenshots fremder Beiträge, eigene Motive)
const BILD_PFAD_RE = /^ideen\/\d{4}\/\d{2}\/bild_[a-z0-9]{6,30}_[A-Za-z0-9._-]{1,80}$/;

const txt = (v, n) => String(v == null ? '' : v).replace(/\r\n/g, '\n').trim().slice(0, n);
const rnd = n => { let s = ''; while (s.length < n) s += Math.random().toString(36).slice(2); return s.slice(0, n); };
const fehler = (code, text) => ({ aktion: 'fehler', code, antwort: { ok: false, fehler: text } });

/** Neue ID im Portal-Format: Präfix_Zeit36Zufall6 (wie neueId in der Portal-API). */
export function neueId(praefix) { return praefix + '_' + Date.now().toString(36) + rnd(6); }

/** Link in Host und Pfad zerlegen, ohne den Baustein URL: Den gibt es in n8n-Code-Knoten nicht
 *  (dort scheiterte jede Prüfung mit „Link muss vollständig sein“, auch bei korrekten Links). Nur https. */
export function linkTeile(u) {
  const m = /^https:\/\/(?:[^\s/?#@]*@)?([^\s/?#:@]+)(?::\d{1,5})?([/?#][^\s]*)?$/i.exec(String(u || '').trim());
  if (!m) return null;
  const host = m[1].toLowerCase().replace(/\.$/, '');
  if (!/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)+$/u.test(host)) return null;
  const pfad = (m[2] || '/').split(/[?#]/)[0] || '/';
  return { host, pfad: pfad.startsWith('/') ? pfad : '/' + pfad };
}

/** Nur https-Links zu Beiträgen, Profilen, Artikeln. Kein javascript:, keine Mailadressen. */
export function linkGueltig(u) {
  const s = String(u || '').trim();
  if (s.length < 12 || s.length > 1000) return false;
  return !!linkTeile(s);
}

/** Dateiname für den Bucket: nur Buchstaben, Ziffern, Punkt, Minus, Unterstrich. Umlaute werden ersetzt. */
export function sicherDateiname(name) {
  const s = String(name || '').trim().replace(/[äÄ]/g, 'ae').replace(/[öÖ]/g, 'oe').replace(/[üÜ]/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80);
  return s || 'video';
}

/** Endung einer Datei (klein, ohne Punkt). */
export function endung(name) { const m = /\.([A-Za-z0-9]{2,5})$/.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; }

/** Pfad im Bucket: JJJJ/MM/<upload_id>_<dateiname>. */
export function uploadPfad(uploadId, dateiname, jetzt) {
  const d = new Date(Number(jetzt) || Date.now());
  return d.getUTCFullYear() + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + uploadId + '_' + sicherDateiname(dateiname);
}

/** Anfrage aus dem Portal prüfen. ich = Zeile aus team_mitglieder (oder null). Liefert die Daten für die Knoten. */
export function socialAnfrage(ich, aktion, daten, jetzt) {
  const d = daten && typeof daten === 'object' ? daten : {};
  if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return fehler(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
  if (!SOCIAL_AKTIONEN.includes(aktion)) return fehler(400, 'Unbekannte Aktion.');
  const agent = ich.typ === 'agent' || ich.rolle === 'agent';
  if (agent && !AGENT_AKTIONEN.includes(aktion)) return fehler(403, 'Agenten lesen hier nur und melden den Stand ihrer Aufträge.');
  const wer = ich.mitglied_id;
  const r = { aktion, wer, mitglied_id: wer, admin: ich.rolle === 'admin' };

  if (aktion === 'laden') return r;

  if (aktion === 'idee_speichern') {
    // Drei Arten: Link zu einem starken Beitrag, Freitext-Idee ohne Link, Bild (Screenshot oder eigenes Motiv). Mindestens eins davon.
    const link = txt(d.link, 1000);
    if (link && !linkGueltig(link)) return fehler(400, 'Der Link muss vollständig sein und mit https beginnen (Beitrag, Reel, Artikel oder Profil).');
    const bild_pfad = BILD_PFAD_RE.test(String(d.bild_pfad || '')) ? String(d.bild_pfad) : '';
    const titel = txt(d.titel, 200), warum_stark = txt(d.warum_stark, 2000), thema_fuer_uns = txt(d.thema_fuer_uns, 500);
    if (!link && !bild_pfad && !titel && !warum_stark) return fehler(400, 'Bitte einen Link einfügen, ein Bild hochladen oder die Idee kurz beschreiben.');
    const art = bild_pfad ? 'bild' : (link ? 'link' : 'idee');
    const status = IDEE_STATUS.includes(d.status) ? d.status : 'neu';
    const kanal = KANAELE.includes(d.kanal) ? d.kanal : (link ? kanalAusLink(link) : 'Sonstiges');
    const id = /^idee_[a-z0-9]{6,30}$/.test(String(d.idee_id || '')) ? String(d.idee_id) : neueId('idee');
    r.idee = { idee_id: id, art, link, bild_pfad, titel, quelle: txt(d.quelle, 200), kanal, warum_stark, thema_fuer_uns, status,
      post_id: /^p_[a-z0-9]{6,30}$/.test(String(d.post_id || '')) ? String(d.post_id) : '' };
    if (!r.idee.titel) r.idee.titel = link ? titelAusLink(link) : (warum_stark.slice(0, 80) || (bild_pfad ? 'Bild' : 'Idee'));
    return r;
  }
  if (aktion === 'idee_loeschen') {
    if (!/^idee_[a-z0-9]{6,30}$/.test(String(d.idee_id || ''))) return fehler(400, 'Idee nicht gefunden.');
    r.idee_id = String(d.idee_id);
    return r;
  }
  if (aktion === 'idee_bild_url') {
    const dateiname = txt(d.dateiname, 200);
    const groesse = Number(d.groesse) || 0;
    const e = endung(dateiname);
    if (!BILD_ENDUNGEN.includes(e)) return fehler(400, 'Bitte eine Bilddatei wählen (' + BILD_ENDUNGEN.map(x => '.' + x).join(', ') + ').');
    if (groesse <= 0) return fehler(400, 'Die Datei ist leer.');
    if (groesse > MAX_BILD_BYTES) return fehler(400, 'Das Bild ist größer als 20 MB.');
    const id = neueId('bild');
    r.bild = { bucket: BILD_BUCKET, pfad: 'ideen/' + uploadPfad(id, dateiname, jetzt), dateiname, groesse, mime: bildMime(e, d.mime) };
    return r;
  }
  if (aktion === 'upload_url') {
    const dateiname = txt(d.dateiname, 200);
    const groesse = Number(d.groesse) || 0;
    const e = endung(dateiname);
    if (!VIDEO_ENDUNGEN.includes(e)) return fehler(400, 'Bitte eine Videodatei wählen (' + VIDEO_ENDUNGEN.map(x => '.' + x).join(', ') + ').');
    if (groesse <= 0) return fehler(400, 'Die Datei ist leer.');
    if (groesse > MAX_BYTES) return fehler(400, 'Die Datei ist größer als 2 GB. Bitte vorher kürzen oder komprimieren.');
    if (d.einwilligung !== true) return fehler(400, 'Ohne das Häkchen „Die gezeigten Personen sind einverstanden“ wird nichts hochgeladen.');
    const thema = txt(d.thema, 160);
    if (thema.length < 3) return fehler(400, 'Bitte ein Thema angeben (mindestens 3 Zeichen).');
    const id = neueId('up');
    r.upload = { upload_id: id, bucket: BUCKET, pfad: uploadPfad(id, dateiname, jetzt), dateiname, groesse, mime: mimeFuer(e, d.mime),
      thema, kanal: KANAELE.includes(d.kanal) ? d.kanal : 'LinkedIn', kontext: txt(d.kontext, 2000), stil: 'momentum', einwilligung: true };
    return r;
  }
  if (aktion === 'upload_status') {
    if (!/^up_[a-z0-9]{6,30}$/.test(String(d.upload_id || ''))) return fehler(400, 'Upload nicht gefunden.');
    if (!UPLOAD_STATUS.includes(d.status)) return fehler(400, 'Unbekannter Status.');
    r.upload_id = String(d.upload_id); r.status = d.status;
    r.run_id = /^run_[A-Za-z0-9_-]{4,60}$/.test(String(d.run_id || '')) ? String(d.run_id) : null;
    r.fehler = d.status === 'fehler' ? txt(d.fehler, 500) || 'Unbekannter Fehler' : null;
    return r;
  }
  if (aktion === 'upload_loeschen') {
    if (!r.admin) return fehler(403, 'Rohvideos löscht nur Timo (Admin).');
    if (!/^up_[a-z0-9]{6,30}$/.test(String(d.upload_id || ''))) return fehler(400, 'Upload nicht gefunden.');
    r.upload_id = String(d.upload_id);
    return r;
  }
  return fehler(400, 'Unbekannte Aktion.');
}

/** Kanal am Link erkennen, sonst „Sonstiges“. */
export function kanalAusLink(link) {
  const t = linkTeile(link); if (!t) return 'Sonstiges';
  const h = t.host;
  if (/(^|\.)linkedin\.com$/.test(h)) return 'LinkedIn';
  if (/(^|\.)instagram\.com$/.test(h)) return 'Instagram';
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(h)) return 'YouTube';
  if (/(^|\.)tiktok\.com$/.test(h)) return 'TikTok';
  if (/(^|\.)(facebook\.com|fb\.com)$/.test(h)) return 'Facebook';
  return 'Sonstiges';
}

/** Lesbarer Ersatztitel aus dem Link (Host + Anfang des Pfads). */
export function titelAusLink(link) {
  const t = linkTeile(link); if (!t) return 'Link';
  return (t.host.replace(/^www\./, '') + t.pfad.replace(/\/+$/, '')).slice(0, 80);
}

/** MIME-Typ aus der Endung; was der Browser meldet, zählt nur, wenn es ein Video-Typ ist. */
export function mimeFuer(e, gemeldet) {
  const g = String(gemeldet || '');
  if (/^video\/[a-z0-9.+-]+$/i.test(g)) return g.toLowerCase();
  return { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska' }[e] || 'application/octet-stream';
}

/** MIME-Typ eines Bildes aus der Endung; was der Browser meldet, zählt nur, wenn es ein Bild-Typ ist. */
export function bildMime(e, gemeldet) {
  const g = String(gemeldet || '');
  if (/^image\/[a-z0-9.+-]+$/i.test(g)) return g.toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }[e] || 'application/octet-stream';
}

/** Öffentliche Adresse eines Bildes im Bucket social-ideen. */
export function bildUrl(storageBasis, pfad) {
  return pfad ? String(storageBasis).replace(/\/+$/, '') + '/object/public/' + BILD_BUCKET + '/' + String(pfad).split('/').map(encodeURIComponent).join('/') : null;
}

/** Antwort von storage/v1/object/upload/sign/... in eine vollständige PUT-Adresse verwandeln. */
export function signierteUrl(storageBasis, antwort) {
  const b = antwort && typeof antwort === 'object' ? antwort : {};
  const u = String(b.url || '');
  if (!u) return null;
  return /^https?:\/\//.test(u) ? u : String(storageBasis).replace(/\/+$/, '') + '/' + u.replace(/^\/+/, '');
}

/** Auftragstext für den Medien-Cutter aus einem Upload (kommt aus dem Portal in auftrag_starten). */
export function auftragsText(u) {
  const x = u || {};
  return ['Rohvideo im Momentum-Stil für ' + (x.kanal || 'LinkedIn') + ' schneiden: ' + (x.thema || ''),
    'Datei: ' + (x.bucket || BUCKET) + '/' + (x.pfad || ''), x.kontext ? 'Kontext: ' + x.kontext : '',
    'Erwartet: 3–5 Clip-Vorschläge mit Zeitmarken als Notiz, dann Rohschnitt mit Untertiteln, Bauchbinden und Logo nach Momentum-Marke in 9:16 und 16:9. Nichts veröffentlichen, alles zur Abnahme.']
    .filter(Boolean).join('\n').slice(0, 2000);
}

/** Antwort für „laden“: Listen aufbereiten, nichts Sensibles (Tokens gibt es hier nicht, Pfade sind intern). */
export function ladenAntwort(ideen, uploads, ich, storageBasis, kalender) {
  const admin = !!(ich && ich.rolle === 'admin');
  const I = (ideen || []).filter(x => x && x.idee_id).sort((a, b) => String(b.geaendert || '').localeCompare(String(a.geaendert || '')))
    .map(i => ({ ...i, art: i.art || (i.bild_pfad ? 'bild' : (i.link ? 'link' : 'idee')), bild_url: i.bild_pfad ? bildUrl(storageBasis || '', i.bild_pfad) : null }));
  const U = (uploads || []).filter(x => x && x.upload_id && x.status !== 'geloescht').sort((a, b) => String(b.erstellt || '').localeCompare(String(a.erstellt || '')))
    .map(u => ({ upload_id: u.upload_id, dateiname: u.dateiname, groesse: Number(u.groesse) || 0, thema: u.thema, kanal: u.kanal, kontext: u.kontext, status: u.status,
      run_id: u.run_id || null, post_id: u.post_id || null, fehler: u.fehler || null, erstellt: u.erstellt, erstellt_von: u.erstellt_von, aufbewahren_bis: u.aufbewahren_bis,
      pfad: admin || (ich && ich.typ === 'agent') ? u.pfad : undefined, bucket: u.bucket }));
  const C = kalender || {};
  return { ok: true, ideen: I, uploads: U, kanaele: KANAELE, idee_status: IDEE_STATUS, max_bytes: MAX_BYTES, max_bild_bytes: MAX_BILD_BYTES, stand: new Date().toISOString(),
    kennzahlen: C.kennzahlen || [], vergleich: C.vergleich || null, konto: C.konto || [], auswertung: C.auswertung || null };
}

// ---------- Posting-Kalender: Kennzahlen, Strategie-Merkmale, Vergleich (30.11.2026) ----------
// Die tägliche Instagram-Momentaufnahme (n8n AocTzMhjKY7hClg3) schreibt je Beitrag den neuesten Stand nach
// team_social_kennzahlen und je Tag den Kontostand nach team_social_konto_tag. Die Wochenauswertung (montags)
// legt Lernpunkte und Regeln in team_social_auswertung ab. „laden“ liefert alles fürs Register „Social Media“.

const SAEULEN = [
  ['Datenschutz', /datenschutz|dsgvo|\bavv\b|sicherheit|daten gehören|kundendaten|anbieter|gratis-ki|herr müller|bleiben im haus|freigabe|ki-fehler/i],
  ['Kosten & ROI', /kosten|\broi\b|rechenweg|rechnet sich|stunden im jahr|minuten am tag|abtippen|€/i],
  ['KI-Führerschein', /führerschein|gondel|autofahren|hak ab/i],
  ['KI im Team', /verbieten|im team|team nutzt|mitarbeitende|nur prüft keiner|redet keiner/i],
  ['Team-Portal', /team-portal|abo-tools|abos gekündigt|abo-kiste|kiste leer|kündigen/i],
  ['n8n', /\bn8n\b|workflow|automation|automatisier|chaos/i],
  ['Claude', /claude|skill|1 datei/i],
  ['KI-Agenten', /agent|hermes|götterbote|kollege|outlook|info gibt/i]
];
const PERSONEN = ['Lillien', 'Kurt', 'Karsten', 'Timo'];
const num = v => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Number(v);
const summe = (...w) => w.reduce((s, x) => s + (num(x) || 0), 0);

/** Instagram-Link vergleichbar machen: ohne Abfrage, ohne Anker, ohne Schrägstrich am Ende, /reels/ = /reel/. */
export function linkSchluessel(u) {
  const t = linkTeile(u);
  if (!t) return '';
  return t.host.replace(/^www\./, '') + t.pfad.replace(/^\/reels\//, '/reel/').replace(/\/+$/, '');
}

/** Säule, Bedenken, Gesicht und Testvariante aus Feld „quelle“, Thema und Hook ablesen.
 *  Ausdrücklich „Säule=…“ in der Quelle hat Vorrang, sonst Stichwörter (Reihenfolge in SAEULEN). */
export function merkmale(quelle, thema, hook) {
  const q = String(quelle || ''), alles = [thema, hook, q].map(x => String(x || '')).join(' \n ');
  const s = /S[äa]ule\s*=\s*([^|]+)/i.exec(q);
  const saeule = s ? s[1].trim().slice(0, 40) : ((SAEULEN.find(([, re]) => re.test(String(thema || '') + ' ' + String(hook || ''))) || SAEULEN.find(([, re]) => re.test(alles)) || ['Sonstiges'])[0]);
  const b = /Bedenken\s*=\s*([1-6](?:\s*\/\s*[1-6])*)/i.exec(q);
  const bedenken = b ? b[1].replace(/\s+/g, '') : '';
  const g = /Gesicht\s+([A-ZÄÖÜ][a-zäöüß]+)/.exec(q) || /Team-Video|Gesicht\s*Lillien/i.exec(q);
  let gesicht = g && g[1] && PERSONEN.includes(g[1]) ? g[1] : '';
  if (!gesicht && /Team-Video|Lillien/i.test(q)) gesicht = 'Lillien';
  const h = /Hook\s*=\s*([^|]+)/i.exec(q);
  const f = /Format\s*=\s*([^|]+)/i.exec(q);
  return { saeule, bedenken, gesicht, hook_muster: h ? h[1].trim().slice(0, 80) : '', test: f ? f[1].trim().slice(0, 80) : '' };
}

/** Kennzahl-Zeilen (team_social_kennzahlen) mit den Portal-Beiträgen (team_social) über den Permalink verbinden.
 *  Beiträge, die von Hand gepostet wurden (kein Portal-Eintrag), bleiben drin, mit leerem post_id. */
export function kennzahlenAufbereiten(kennzahlen, posts) {
  const P = new Map();
  (posts || []).filter(p => p && p.post_id && p.permalink).forEach(p => P.set(linkSchluessel(p.permalink), p));
  return (kennzahlen || []).filter(k => k && k.media_id).map(k => {
    const p = P.get(linkSchluessel(k.permalink)) || null;
    const m = merkmale(p ? p.quelle : '', p ? p.thema : '', k.hook || (p && p.hook));
    const reichweite = num(k.reichweite);
    const mitnehmen = summe(k.saves, k.shares, k.kommentare);
    return {
      media_id: String(k.media_id), permalink: k.permalink || '', typ: k.typ || (p && p.format) || '', veroeffentlicht: k.veroeffentlicht || null,
      hook: p && p.hook ? p.hook : String(k.hook || ''), thema: p ? p.thema : '', post_id: p ? p.post_id : null, von_hand: !p,
      reichweite, aufrufe: num(k.aufrufe), likes: num(k.likes), kommentare: num(k.kommentare), saves: num(k.saves), shares: num(k.shares),
      profilbesuche: num(k.profilbesuche), follows: num(k.follows), wiedergabe_avg_s: num(k.wiedergabe_avg_s), alter_tage: num(k.alter_tage), stand: k.stand || null,
      mitnehm_rate: reichweite ? Math.round(mitnehmen / reichweite * 1000) / 10 : 0,
      ...m,
      // Von Hand gepflegte Angaben in team_social_kennzahlen (z. B. für von Hand gepostete Team-Videos) haben Vorrang.
      saeule: k.saeule ? String(k.saeule).slice(0, 40) : m.saeule,
      gesicht: k.gesicht ? String(k.gesicht).slice(0, 40) : m.gesicht,
      bedenken: k.bedenken ? String(k.bedenken).slice(0, 20) : m.bedenken
    };
  }).sort((a, b) => String(b.veroeffentlicht || '').localeCompare(String(a.veroeffentlicht || '')));
}

/** Durchschnitte nach Merkmal: Format, Gesicht ja/nein, Säule. Nur Beiträge, die mindestens 2 Tage online sind. */
export function vergleich(rows) {
  const R = (rows || []).filter(r => r && r.reichweite !== null && (r.alter_tage === null || r.alter_tage >= 2));
  const gruppe = keyFn => {
    const g = {};
    R.forEach(r => { const k = keyFn(r); if (!k) return; (g[k] = g[k] || []).push(r); });
    return Object.entries(g).map(([name, L]) => {
      const rw = L.reduce((s, r) => s + (r.reichweite || 0), 0);
      return { name, anzahl: L.length, reichweite_avg: Math.round(rw / L.length * 10) / 10,
        mitnehm_rate: rw ? Math.round(L.reduce((s, r) => s + summe(r.saves, r.shares, r.kommentare), 0) / rw * 1000) / 10 : 0,
        bester: L.slice().sort((a, b) => (b.reichweite || 0) - (a.reichweite || 0))[0].hook.slice(0, 80) };
    }).sort((a, b) => b.reichweite_avg - a.reichweite_avg);
  };
  return {
    format: gruppe(r => r.typ),
    gesicht: gruppe(r => r.gesicht ? 'Mit Gesicht' : 'Ohne Gesicht'),
    saeule: gruppe(r => r.saeule),
    anzahl: R.length
  };
}

/** Zeile der Momentaufnahme (n8n-Tabelle Momentum_IG_Beitrag_Tag) → Zeile für team_social_kennzahlen. */
export function kennzahlZeile(z) {
  const x = z || {};
  return { media_id: String(x.media_id || ''), kanal: 'Instagram', permalink: String(x.permalink || ''), typ: String(x.typ || ''), veroeffentlicht: x.veroeffentlicht || null,
    hook: String(x.hook || '').slice(0, 300), reichweite: num(x.reichweite), aufrufe: num(x.aufrufe), likes: num(x.likes), kommentare: num(x.kommentare),
    saves: num(x.saves), shares: num(x.shares), profilbesuche: num(x.profilbesuche), follows: num(x.follows), wiedergabe_avg_s: num(x.wiedergabe_avg_s),
    alter_tage: num(x.alter_tage), stand: x.datum || null };
}

/** Konto-Zeile der Momentaufnahme (Momentum_IG_Konto_Tag) → team_social_konto_tag. */
export function kontoZeile(z) {
  const x = z || {};
  return { datum: x.datum || null, follower: num(x.follower), folgt: num(x.folgt), beitraege: num(x.beitraege), reichweite_tag: num(x.reichweite_tag),
    aufrufe_tag: num(x.aufrufe_tag), profilaufrufe: num(x.profilaufrufe), link_klicks: num(x.link_klicks) };
}

/** Kalender-Teil der „laden“-Antwort. Fehlende Tabellen (SQL noch nicht ausgeführt) liefern leere Listen. */
export function kalenderDaten(kennzahlen, posts, konto, auswertung) {
  const K = kennzahlenAufbereiten(kennzahlen, posts);
  const T = (konto || []).filter(t => t && t.datum).map(kontoZeile).sort((a, b) => String(a.datum).localeCompare(String(b.datum))).slice(-90);
  const A = (auswertung || []).filter(a => a && a.woche).sort((a, b) => String(b.woche).localeCompare(String(a.woche)))[0] || null;
  const liste = v => Array.isArray(v) ? v.map(String).slice(0, 20) : [];
  return { kennzahlen: K, vergleich: vergleich(K), konto: T,
    auswertung: A ? { woche: A.woche, zeitraum: A.zeitraum || '', zusammenfassung: A.zusammenfassung || '', lernpunkte: liste(A.lernpunkte), regeln: liste(A.regeln) } : null };
}

// Posting-Kalender im Team-Portal (Register „Social Media“): Kennzahlen, Strategie-Merkmale, Vergleich (30.11.2026).
// Läuft in Node (Tests) und eingebettet in zwei n8n-Code-Knoten (von social/n8n/bauen-social.mjs):
//   „Kalender anhängen“ in TEAM: Social-Upload (ZfStqgtH3IZugnv5) und „Portal: Zeilen bauen“ in der Momentaufnahme (AocTzMhjKY7hClg3).
// Kein Netzwerk, kein require, kein URL.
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

/** Instagram-Link vergleichbar machen: ohne Abfrage, ohne Anker, ohne Schrägstrich am Ende, /reels/ = /reel/.
 *  Ohne den Baustein URL (fehlt im n8n-Code-Knoten). Nur https. */
export function linkSchluessel(u) {
  const m = /^https:\/\/(?:www\.)?([a-z0-9.-]+\.[a-z]{2,})(\/[^\s?#]*)?/i.exec(String(u || '').trim());
  if (!m) return '';
  return m[1].toLowerCase() + (m[2] || '').replace(/^\/reels\//, '/reel/').replace(/\/+$/, '');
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

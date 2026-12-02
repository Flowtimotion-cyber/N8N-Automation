// Kommentare und Änderungswünsche zu Social-Beiträgen im Portal-Kalender (30.11.2026).
// Läuft im n8n-Code-Knoten von „TEAM: Social-Kommentare (Portal)“ (eingebettet von team/n8n/bauen-social-kommentare.mjs)
// und in Node (Tests). Kein Netzwerk, kein require, kein URL.

const KOMMENTAR_AKTIONEN = ['liste', 'speichern'];
const fehlerK = (code, text) => ({ aktion: 'fehler', code, antwort: { ok: false, fehler: text } });

/** Anfrage aus dem Portal prüfen. ich = Zeile aus team_mitglieder (oder null). */
export function kommentarAnfrage(ich, aktion, daten) {
  const d = daten && typeof daten === 'object' ? daten : {};
  if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return fehlerK(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
  if (!KOMMENTAR_AKTIONEN.includes(aktion)) return fehlerK(400, 'Unbekannte Aktion.');
  if (aktion === 'liste') return { aktion };
  if (ich.typ === 'agent' || ich.rolle === 'agent') return fehlerK(403, 'Agenten antworten über die interne Schnittstelle.');
  const post_id = String(d.post_id || '');
  if (!/^p_[A-Za-z0-9_]{3,40}$/.test(post_id)) return fehlerK(400, 'Beitrag nicht gefunden.');
  const text = String(d.text == null ? '' : d.text).replace(/\r\n/g, '\n').trim().slice(0, 2000);
  if (text.length < 2) return fehlerK(400, 'Bitte einen Kommentar schreiben.');
  return { aktion, rpc: { p_post: post_id, p_text: text, p_aenderung: d.aenderung === true, p_von: ich.mitglied_id } };
}

/** Antwort von Supabase (rpc) in eine Portal-Antwort übersetzen. */
export function kommentarAntwort(aktion, r) {
  const x = r && typeof r === 'object' ? r : {};
  if (aktion === 'liste') {
    const liste = Array.isArray(r) ? r : (Array.isArray(x.kommentare) ? x.kommentare : null);
    if (!liste) return { code: 502, antwort: { ok: false, fehler: 'Kommentare konnten nicht geladen werden' + (x.message ? ': ' + x.message : '.') } };
    return { code: 200, antwort: { ok: true, kommentare: liste.filter(k => k && k.post_id).map(k => ({ kommentar_id: k.kommentar_id, post_id: k.post_id, art: k.art, text: k.text, von: k.von, status: k.status, erstellt: k.erstellt, erledigt_am: k.erledigt_am || null })) } };
  }
  if (x.ok === true) return { code: 200, antwort: { ok: true, kommentar_id: x.kommentar_id, status: x.status } };
  const m = String(x.message || x.error || '');
  return { code: m ? 400 : 502, antwort: { ok: false, fehler: m || 'Speichern hat nicht geklappt. Bitte gleich noch einmal versuchen.' } };
}

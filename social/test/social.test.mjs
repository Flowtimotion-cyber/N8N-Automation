// Tests für social/lib/social.js. Start: node --test social/test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { socialAnfrage, neueId, linkGueltig, sicherDateiname, endung, uploadPfad, kanalAusLink, titelAusLink, mimeFuer, bildMime, bildUrl, signierteUrl, auftragsText, ladenAntwort, linkSchluessel, merkmale, kennzahlenAufbereiten, vergleich, kennzahlZeile, kontoZeile, kalenderDaten } from '../lib/social.js';

const JETZT = Date.parse('2026-10-28T12:00:00Z');
const timo = { mitglied_id: 'm_timo', name: 'Timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' };
const lilli = { mitglied_id: 'm_lillien', name: 'Lillien', rolle: 'team', status: 'aktiv', typ: 'mensch' };
const claude = { mitglied_id: 'agent-claude', name: 'Claude', rolle: 'agent', status: 'aktiv', typ: 'agent' };

test('Zugang', () => {
  assert.equal(socialAnfrage(null, 'laden').code, 401);
  assert.equal(socialAnfrage({ ...timo, status: 'gesperrt' }, 'laden').code, 401);
  assert.equal(socialAnfrage(timo, 'quatsch').code, 400);
  assert.equal(socialAnfrage(lilli, 'laden').aktion, 'laden');
  assert.equal(socialAnfrage(claude, 'laden').aktion, 'laden', 'Agent darf lesen');
  assert.equal(socialAnfrage(claude, 'idee_speichern', { link: 'https://www.linkedin.com/posts/x' }).code, 403, 'Agent legt keine Ideen an');
  assert.equal(socialAnfrage(claude, 'upload_status', { upload_id: 'up_abcdef12', status: 'geschnitten' }).status, 'geschnitten', 'Agent meldet Stand');
});

test('Ideen: Link, Kanal, Status, Titel', () => {
  assert.equal(socialAnfrage(lilli, 'idee_speichern', { link: 'http://unsicher.de/x' }).code, 400, 'nur https');
  assert.equal(socialAnfrage(lilli, 'idee_speichern', { link: 'javascript:alert(1)' }).code, 400);
  assert.equal(socialAnfrage(lilli, 'idee_speichern', {}).code, 400, 'ganz leer geht nicht');
  const r = socialAnfrage(lilli, 'idee_speichern', { link: 'https://www.linkedin.com/posts/max-mustermann_ki-activity-123', warum_stark: 'Starker Hook, Zahl in Zeile 1', status: 'unsinn' });
  assert.match(r.idee.idee_id, /^idee_[a-z0-9]{6,30}$/);
  assert.equal(r.idee.art, 'link');
  assert.equal(r.idee.kanal, 'LinkedIn', 'Kanal aus dem Link');
  assert.equal(r.idee.status, 'neu', 'unbekannter Status → neu');
  assert.equal(r.idee.titel, 'linkedin.com/posts/max-mustermann_ki-activity-123', 'Ersatztitel aus Link');
  assert.equal(r.wer, 'm_lillien');
  // Freitext-Idee ohne Link (aus PR #49 übernommen)
  const f = socialAnfrage(lilli, 'idee_speichern', { warum_stark: 'Reel: Vorher/Nachher im Büro, Schnitt auf den Beat' });
  assert.equal(f.idee.art, 'idee'); assert.equal(f.idee.link, ''); assert.equal(f.idee.kanal, 'Sonstiges'); assert.equal(f.idee.titel, 'Reel: Vorher/Nachher im Büro, Schnitt auf den Beat');
  // Bild (Screenshot) ohne Link
  const b = socialAnfrage(lilli, 'idee_speichern', { bild_pfad: 'ideen/2026/10/bild_abc123def_screenshot.png', kanal: 'Instagram' });
  assert.equal(b.idee.art, 'bild'); assert.equal(b.idee.titel, 'Bild'); assert.equal(b.idee.kanal, 'Instagram');
  assert.equal(socialAnfrage(lilli, 'idee_speichern', { bild_pfad: '../../etc/passwd' }).code, 400, 'kaputter Bildpfad zählt nicht als Inhalt');
  assert.equal(socialAnfrage(lilli, 'idee_speichern', { bild_pfad: 'ideen/2026/10/bild_x_y.png', link: 'https://www.linkedin.com/posts/a' }).idee.art, 'link', 'ungültiger Pfad fällt weg, Link bleibt');
  const r2 = socialAnfrage(timo, 'idee_speichern', { idee_id: 'idee_abc123', link: 'https://www.instagram.com/reel/abc/', kanal: 'YouTube', status: 'umgesetzt', post_id: 'p_xyz987', titel: ' Reel  ' });
  assert.equal(r2.idee.idee_id, 'idee_abc123', 'bestehende ID bleibt');
  assert.equal(r2.idee.kanal, 'YouTube', 'gewählter Kanal gewinnt');
  assert.equal(r2.idee.post_id, 'p_xyz987'); assert.equal(r2.idee.titel, 'Reel');
  assert.equal(socialAnfrage(lilli, 'idee_loeschen', { idee_id: 'x' }).code, 400);
  assert.equal(socialAnfrage(lilli, 'idee_loeschen', { idee_id: 'idee_abc123' }).idee_id, 'idee_abc123', 'jedes Teammitglied darf Ideen in den Papierkorb legen');
});

test('Upload: Datei, Größe, Einwilligung, Pfad', () => {
  const ok = { dateiname: 'Dreh Büro 24.10.mov', groesse: 123456, einwilligung: true, thema: 'Werkstatt-Dreh', kanal: 'Instagram', kontext: 'ab Minute 2 wird es gut' };
  assert.equal(socialAnfrage(lilli, 'upload_url', { ...ok, dateiname: 'skript.pdf' }).code, 400, 'nur Video');
  assert.equal(socialAnfrage(lilli, 'upload_url', { ...ok, groesse: 0 }).code, 400);
  assert.equal(socialAnfrage(lilli, 'upload_url', { ...ok, groesse: 3 * 1024 * 1024 * 1024 }).code, 400, 'über 2 GB');
  assert.match(socialAnfrage(lilli, 'upload_url', { ...ok, einwilligung: 'ja' }).antwort.fehler, /einverstanden/, 'Einwilligung muss true sein');
  assert.equal(socialAnfrage(lilli, 'upload_url', { ...ok, thema: 'ab' }).code, 400, 'Thema nötig');
  const r = socialAnfrage(lilli, 'upload_url', ok, JETZT);
  assert.match(r.upload.upload_id, /^up_[a-z0-9]{6,30}$/);
  assert.equal(r.upload.pfad, '2026/10/' + r.upload.upload_id + '_Dreh-Buero-24.10.mov');
  assert.equal(r.upload.mime, 'video/quicktime'); assert.equal(r.upload.kanal, 'Instagram'); assert.equal(r.upload.einwilligung, true); assert.equal(r.upload.stil, 'momentum');
  assert.equal(socialAnfrage(lilli, 'upload_status', { upload_id: r.upload.upload_id, status: 'beauftragt', run_id: 'run_mv123abc' }).run_id, 'run_mv123abc');
  assert.equal(socialAnfrage(lilli, 'upload_status', { upload_id: r.upload.upload_id, status: 'beauftragt', run_id: '../x' }).run_id, null, 'kaputte run_id fällt weg');
  assert.equal(socialAnfrage(lilli, 'upload_status', { upload_id: r.upload.upload_id, status: 'fehler' }).fehler, 'Unbekannter Fehler');
  assert.equal(socialAnfrage(lilli, 'upload_status', { upload_id: r.upload.upload_id, status: 'geloescht' }).code, 400, 'löschen ist kein Status aus dem Portal');
  assert.equal(socialAnfrage(lilli, 'upload_loeschen', { upload_id: r.upload.upload_id }).code, 403, 'löschen nur Admin');
  assert.equal(socialAnfrage(timo, 'upload_loeschen', { upload_id: r.upload.upload_id }).upload_id, r.upload.upload_id);
});

test('Bild zu einer Idee: Endung, Größe, Pfad, öffentliche Adresse', () => {
  assert.equal(socialAnfrage(lilli, 'idee_bild_url', { dateiname: 'clip.mp4', groesse: 100 }).code, 400, 'nur Bilder');
  assert.equal(socialAnfrage(lilli, 'idee_bild_url', { dateiname: 'shot.png', groesse: 30 * 1024 * 1024 }).code, 400, 'über 20 MB');
  assert.equal(socialAnfrage(claude, 'idee_bild_url', { dateiname: 'shot.png', groesse: 100 }).code, 403, 'Agenten laden keine Bilder hoch');
  const r = socialAnfrage(lilli, 'idee_bild_url', { dateiname: 'Screenshot 2026-10-28 (1).PNG', groesse: 123, mime: 'image/png' }, JETZT);
  assert.equal(r.bild.bucket, 'social-ideen'); assert.match(r.bild.pfad, /^ideen\/2026\/10\/bild_[a-z0-9]+_Screenshot-2026-10-28-1-\.PNG$/); assert.equal(r.bild.mime, 'image/png');
  assert.equal(bildMime('jpg', 'text/html'), 'image/jpeg'); assert.equal(bildMime('webp', 'image/webp'), 'image/webp');
  assert.equal(bildUrl('https://p.supabase.co/storage/v1/', 'ideen/2026/10/bild_a_b c.png'), 'https://p.supabase.co/storage/v1/object/public/social-ideen/ideen/2026/10/bild_a_b%20c.png');
  assert.equal(bildUrl('https://p.supabase.co/storage/v1', ''), null);
});

test('Helfer', () => {
  assert.match(neueId('idee'), /^idee_[a-z0-9]{10,20}$/);
  assert.ok(linkGueltig('https://www.linkedin.com/feed/update/urn:li:activity:1')); assert.ok(!linkGueltig('ftp://x.de/a')); assert.ok(!linkGueltig('https://localhost/a'));
  assert.equal(sicherDateiname('Mein Video (final) äöü.MP4'), 'Mein-Video-final-aeoeue.MP4'); assert.equal(sicherDateiname('???'), 'video');
  assert.equal(endung('a.b.MOV'), 'mov'); assert.equal(endung('ohne'), '');
  assert.equal(uploadPfad('up_1', 'x.mp4', Date.parse('2027-01-05T01:00:00Z')), '2027/01/up_1_x.mp4');
  assert.equal(kanalAusLink('https://youtu.be/abc'), 'YouTube'); assert.equal(kanalAusLink('https://blog.example.org/x'), 'Sonstiges'); assert.equal(kanalAusLink('https://notlinkedin.com/x'), 'Sonstiges');
  assert.equal(titelAusLink('https://www.tiktok.com/@a/video/1/'), 'tiktok.com/@a/video/1');
  assert.equal(mimeFuer('mp4', 'video/mp4'), 'video/mp4'); assert.equal(mimeFuer('mkv', ''), 'video/x-matroska'); assert.equal(mimeFuer('mov', 'text/html'), 'video/quicktime');
  assert.equal(signierteUrl('https://p.supabase.co/storage/v1/', { url: '/object/upload/sign/medien-roh/a.mp4?token=t' }), 'https://p.supabase.co/storage/v1/object/upload/sign/medien-roh/a.mp4?token=t');
  assert.equal(signierteUrl('https://p.supabase.co/storage/v1', {}), null);
  const t = auftragsText({ thema: 'Werkstatt', kanal: 'Instagram', pfad: '2026/10/up_1_x.mov', kontext: 'ab Minute 2' });
  assert.match(t, /^Rohvideo im Momentum-Stil für Instagram schneiden: Werkstatt\n/); assert.match(t, /medien-roh\/2026\/10\/up_1_x\.mov/); assert.match(t, /Kontext: ab Minute 2/); assert.match(t, /zur Abnahme/);
});

test('laden: sortiert, ohne gelöschte, Pfad nur für Admin und Agent', () => {
  const ideen = [{ idee_id: 'idee_1', geaendert: '2026-10-01', link: 'https://x.de/a' }, { idee_id: 'idee_2', geaendert: '2026-10-27', bild_pfad: 'ideen/2026/10/bild_q_r.png' }, null];
  const uploads = [{ upload_id: 'up_1', pfad: '2026/10/a', status: 'hochgeladen', erstellt: '2026-10-01', groesse: '5' }, { upload_id: 'up_2', pfad: '2026/10/b', status: 'geloescht', erstellt: '2026-10-02' }, { upload_id: 'up_3', pfad: '2026/10/c', status: 'beauftragt', run_id: 'run_1', erstellt: '2026-10-03' }];
  const a = ladenAntwort(ideen, uploads, lilli, 'https://p.supabase.co/storage/v1/');
  assert.deepEqual(a.ideen.map(i => i.idee_id), ['idee_2', 'idee_1']);
  assert.equal(a.ideen[0].art, 'bild'); assert.equal(a.ideen[0].bild_url, 'https://p.supabase.co/storage/v1/object/public/social-ideen/ideen/2026/10/bild_q_r.png');
  assert.equal(a.ideen[1].art, 'link'); assert.equal(a.ideen[1].bild_url, null); assert.equal(a.max_bild_bytes, 20971520);
  assert.deepEqual(a.uploads.map(u => u.upload_id), ['up_3', 'up_1']);
  assert.equal(a.uploads[1].pfad, undefined, 'Teammitglied sieht keinen Pfad'); assert.equal(a.uploads[1].groesse, 5);
  assert.equal(ladenAntwort([], uploads, timo).uploads[0].pfad, '2026/10/c'); assert.equal(ladenAntwort([], uploads, claude).uploads[0].pfad, '2026/10/c');
  assert.ok(a.kanaele.includes('LinkedIn')); assert.equal(a.max_bytes, 2147483648);
});

// Fehler vom 21.11.2026: In n8n-Code-Knoten gibt es den Baustein URL nicht, dadurch wurde jeder Link als ungültig abgelehnt.
// Der eingebettete Code wird hier ohne URL ausgeführt, genau wie in n8n.
test('Link-Prüfung läuft ohne URL (wie im n8n-Code-Knoten)', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const lib = readFileSync(new URL('../lib/social.js', import.meta.url), 'utf8').replace(/^export /gm, '');
  const kiste = vm.createContext({ Date, Math, JSON, String, Number, RegExp, encodeURIComponent });
  vm.runInContext(lib + '\nthis.f = { linkGueltig, kanalAusLink, titelAusLink, socialAnfrage };', kiste);
  assert.equal(vm.runInContext('typeof URL', kiste), 'undefined', 'Testkiste soll wie n8n kein URL haben');
  const { linkGueltig: lg, kanalAusLink: ka, titelAusLink: ta, socialAnfrage: sa } = kiste.f;
  const insta = 'https://www.instagram.com/p/DfRyne7A5Gc/?evlk=c2wzYXV0ZW44Nngy';
  assert.ok(lg(insta)); assert.equal(ka(insta), 'Instagram'); assert.equal(ta(insta), 'instagram.com/p/DfRyne7A5Gc');
  assert.ok(lg('https://www.linkedin.com/feed/update/urn:li:activity:1')); assert.ok(lg('https://müller-beispiel.de/seite#a'));
  assert.ok(!lg('http://unsicher.de/x')); assert.ok(!lg('https://localhost/a')); assert.ok(!lg('javascript:alert(1)')); assert.ok(!lg('https://a b.de/x'));
  const r = sa(timo, 'idee_speichern', { link: insta, titel: 'Erklärvideo', kanal: 'Instagram', warum_stark: 'Stil', status: 'neu' }, JETZT);
  assert.equal(r.aktion, 'idee_speichern'); assert.equal(r.idee.link, insta); assert.equal(r.idee.kanal, 'Instagram');
});

// ---------- Posting-Kalender (30.11.2026) ----------
const KZ = [
  { media_id: '1', permalink: 'https://www.instagram.com/reel/DgKcG9cij8d/', typ: 'Reel', veroeffentlicht: '2026-11-25T11:37:47.000Z', hook: 'Ohne Plan baut KI nur schneller Chaos.', reichweite: 34, aufrufe: 47, likes: 2, kommentare: 0, saves: 0, shares: 0, wiedergabe_avg_s: 3.7, alter_tage: 4 },
  { media_id: '2', permalink: 'https://www.instagram.com/reel/Df9it4MIEz5/', typ: 'Reel', veroeffentlicht: '2026-11-20T11:26:52.000Z', hook: 'Dieser Skill findet in einem kurzen Interview …', reichweite: 457, aufrufe: 669, likes: 7, kommentare: 0, saves: 0, shares: 5, alter_tage: 9, gesicht: 'Lillien', saeule: 'Claude', bedenken: '3' },
  { media_id: '3', permalink: 'https://www.instagram.com/p/DgAxZbFiE2q/', typ: 'Bild', veroeffentlicht: '2026-11-21T17:31:20.000Z', hook: '3 Daten gehören nie in ein Gratis-KI-Tool.', reichweite: 44, aufrufe: 68, likes: 4, kommentare: 2, saves: 0, shares: 0, alter_tage: 8 },
  { media_id: '4', permalink: 'https://www.instagram.com/p/Neu/', typ: 'Bild', veroeffentlicht: '2026-11-29T17:31:20.000Z', hook: 'Ganz frisch', reichweite: 3, alter_tage: 0 }
];
const PO = [
  { post_id: 'p_chaos', permalink: 'https://instagram.com/reels/DgKcG9cij8d?igsh=abc', thema: 'n8n mit KI-Agent bauen', hook: 'Ohne Plan baut KI nur schneller Chaos.', quelle: 'TEST Format=GC-Schema Standbild-Reel | Hook=Gegen-Meinung | Bedenken=2', format: 'Reel' },
  { post_id: 'p_daten', permalink: 'https://www.instagram.com/p/DgAxZbFiE2q/', thema: 'Sicherheit: 3 Daten', hook: '', quelle: 'Bedenken=5 | Titel=Gesicht Kurt (9a-C) | Säule=Datenschutz', format: 'Bild' }
];

test('Kalender: Permalinks vergleichen', () => {
  assert.equal(linkSchluessel('https://www.instagram.com/reel/AbC/?x=1#y'), 'instagram.com/reel/AbC');
  assert.equal(linkSchluessel('https://instagram.com/reels/AbC'), 'instagram.com/reel/AbC', '/reels/ = /reel/');
  assert.notEqual(linkSchluessel('https://www.instagram.com/reel/abc/'), linkSchluessel('https://www.instagram.com/reel/ABC/'), 'Kurzcode bleibt groß/klein');
  assert.equal(linkSchluessel('javascript:alert(1)'), '');
});

test('Kalender: Merkmale aus Quelle, Thema, Hook', () => {
  const m = merkmale('TEST Format=GC-Schema Reel 8 s | Titel=Gesicht Kurt (9a-C) | Caption=ReelKopie (9a-B) | Hook=Zahl + Gegenstand | Bedenken=5/1', 'Datenschutz (DACH-Frage)', '3 Fragen an jeden KI-Anbieter.');
  assert.deepEqual(m, { saeule: 'Datenschutz', bedenken: '5/1', gesicht: 'Kurt', hook_muster: 'Zahl + Gegenstand', test: 'GC-Schema Reel 8 s' });
  assert.equal(merkmale('Säule=Team-Portal', 'irgendwas mit n8n', '').saeule, 'Team-Portal', 'ausdrücklich hat Vorrang');
  assert.equal(merkmale('', 'Rechenweg zum Selbstausfüllen', '110 Stunden im Jahr. Nur fürs Abtippen.').saeule, 'Kosten & ROI');
  assert.equal(merkmale('', '', 'Verbieten macht KI nur unsichtbar.').saeule, 'KI im Team');
  assert.equal(merkmale('', '', 'Wetter heute').saeule, 'Sonstiges');
  assert.equal(merkmale('Bedenken=7', '', '').bedenken, '', 'nur 1–6');
  assert.equal(merkmale('Team-Video 26 s', '', '').gesicht, 'Lillien');
});

test('Kalender: Kennzahlen mit Portal-Beiträgen verbinden', () => {
  const K = kennzahlenAufbereiten(KZ, PO);
  assert.deepEqual(K.map(k => k.media_id), ['4', '1', '3', '2'], 'neueste zuerst');
  const chaos = K.find(k => k.media_id === '1');
  assert.equal(chaos.post_id, 'p_chaos', 'Link mit Abfrage und /reels/ passt');
  assert.equal(chaos.von_hand, false);
  assert.equal(chaos.bedenken, '2');
  assert.equal(chaos.saeule, 'n8n');
  const daten = K.find(k => k.media_id === '3');
  assert.equal(daten.saeule, 'Datenschutz'); assert.equal(daten.gesicht, 'Kurt'); assert.equal(daten.mitnehm_rate, 4.5);
  assert.equal(daten.hook, '3 Daten gehören nie in ein Gratis-KI-Tool.', 'leerer Portal-Hook → Instagram-Hook');
  const lilli = K.find(k => k.media_id === '2');
  assert.equal(lilli.von_hand, true); assert.equal(lilli.post_id, null);
  assert.equal(lilli.gesicht, 'Lillien', 'von Hand gepflegt'); assert.equal(lilli.saeule, 'Claude'); assert.equal(lilli.bedenken, '3');
  assert.equal(kennzahlenAufbereiten(null, null).length, 0);
});

test('Kalender: Vergleich nach Format, Gesicht, Säule', () => {
  const V = vergleich(kennzahlenAufbereiten(KZ, PO));
  assert.equal(V.anzahl, 3, 'Beitrag unter 2 Tagen zählt nicht');
  assert.deepEqual(V.format.map(x => [x.name, x.anzahl, x.reichweite_avg]), [['Reel', 2, 245.5], ['Bild', 1, 44]]);
  assert.deepEqual(V.gesicht.map(x => x.name), ['Mit Gesicht', 'Ohne Gesicht']);
  assert.equal(V.gesicht[0].reichweite_avg, 250.5, 'Lillien + Kurt');
  assert.equal(V.saeule[0].name, 'Claude');
  assert.equal(vergleich([]).anzahl, 0);
});

test('Kalender: Zeilen der Momentaufnahme und laden-Antwort', () => {
  const z = kennzahlZeile({ datum: '2026-11-29', media_id: '18141477790629655', typ: 'Reel', hook: 'x'.repeat(400), reichweite: '34', likes: null, fehler: '' });
  assert.equal(z.media_id, '18141477790629655'); assert.equal(z.reichweite, 34); assert.equal(z.likes, null); assert.equal(z.stand, '2026-11-29');
  assert.equal(z.hook.length, 300); assert.ok(!('saeule' in z) && !('gesicht' in z), 'überschreibt Handpflege nicht');
  assert.deepEqual(kontoZeile({ datum: '2026-11-29', follower: 57, bio: 'x' }), { datum: '2026-11-29', follower: 57, folgt: null, beitraege: null, reichweite_tag: null, aufrufe_tag: null, profilaufrufe: null, link_klicks: null });
  const kal = kalenderDaten(KZ, PO, [{ datum: '2026-11-29', follower: 57 }, { datum: '2026-11-22', follower: 39 }, {}], [{ woche: '2026-11-23', lernpunkte: ['alt'] }, { woche: '2026-11-30', lernpunkte: ['neu'], regeln: 'kein Array' }]);
  assert.deepEqual(kal.konto.map(t => t.datum), ['2026-11-22', '2026-11-29'], 'aufsteigend, leere raus');
  assert.deepEqual(kal.auswertung.lernpunkte, ['neu']); assert.deepEqual(kal.auswertung.regeln, []);
  const r = ladenAntwort([], [], timo, 'https://x/storage/v1/', kal);
  assert.equal(r.kennzahlen.length, 4); assert.equal(r.vergleich.anzahl, 3); assert.equal(r.auswertung.woche, '2026-11-30');
  const leer = ladenAntwort([], [], timo, 'https://x/storage/v1/');
  assert.deepEqual([leer.kennzahlen, leer.konto, leer.auswertung, leer.vergleich], [[], [], null, null], 'ohne Kalender wie bisher');
});

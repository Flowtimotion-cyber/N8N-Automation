// Tests für team/n8n/social-kalender.js (Posting-Kalender, von Timo am 30.11.2026 in social/test/social.test.mjs angelegt).
// Start: node --test team/test/social-kalender.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkSchluessel, merkmale, kennzahlenAufbereiten, vergleich, kennzahlZeile, kontoZeile, kalenderDaten } from '../n8n/social-kalender.js';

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
	assert.equal(kal.kennzahlen.length, 4); assert.equal(kal.vergleich.anzahl, 3);
	const leer = kalenderDaten([{ error: 'Tabelle fehlt' }], [], [], []);
	assert.deepEqual([leer.kennzahlen, leer.konto, leer.auswertung, leer.vergleich.anzahl], [[], [], null, 0], 'fehlende Tabellen → leer');
});

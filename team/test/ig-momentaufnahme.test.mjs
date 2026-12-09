// Tests für team/n8n/C_IgMomentaufnahme.js und den Workflow „SOCIAL: Instagram Momentaufnahme täglich (Momentum)“ in beiden Varianten
// (team/n8n/bauen-ig-momentaufnahme.mjs). Start: npm run test:team:ig-momentaufnahme
//   1. Gleichheit mit dem Live-Workflow vom 30.11.2026 (team/n8n/ig-momentaufnahme.supabase.vorlage.json): Jeder Code-Knoten läuft
//      in vm mit denselben zufälligen Instagram-Antworten und derselben Zeit wie die Funktion der Klasse.
//   2. Workflow im Simulator: PostgreSQL (PGlite: team_social_kennzahlen, team_social_konto_tag), Weiche, Datenbankfehler;
//      Supabase (Anfragen wie live, echte Datei VORLÄUFIG gesperrt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { C_IgMomentaufnahme } from '../n8n/C_IgMomentaufnahme.js';
import { kennzahlZeile, kontoZeile } from '../n8n/social-kalender.js';
import { sdkBauen, VARIANTEN, VORLAGE, WIE_LIVE } from '../n8n/bauen-ig-momentaufnahme.mjs';
import { schemaText } from '../server/pg-schema.mjs';
import { workflowLaden, ausfuehren } from './n8n-simulator.mjs';

const I = C_IgMomentaufnahme;
const pfad = rel => new URL(rel, import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const live = n => VORLAGE.nodes.find(x => x.name === n);
const kopie = x => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
const lauf = f => { try { return kopie(f()); } catch (e) { return { fehler: e.constructor.name }; } };

const zufallsquelle = saat => {
	let s = saat >>> 0;
	return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
};

// Berliner Datum unabhängig von der Klasse (wie Luxon $now.setZone('Europe/Berlin').toISODate())
const berlin = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });

// Alten Code-Knoten laufen lassen: $('Knoten') aus knoten, $input aus eingang, Zeit fest
const altLaufen = (name, { knoten = {}, eingang = [], jetzt }) => {
	const FesteZeit = class extends Date { constructor(...a) { if (a.length) super(...a); else super(jetzt); } static now() { return jetzt; } };
	const $ = n => {
		if (!(n in knoten)) throw new Error('unbekannter Knoten ' + n);
		const L = knoten[n].map(json => ({ json }));
		return { all: () => L, first: () => L[0] };
	};
	const items = lauf(() => vm.runInNewContext('(function(){\n' + live(name).parameters.jsCode + '\n})()', {
		$, $input: { first: () => ({ json: eingang[0] }), all: () => eingang.map(json => ({ json })) },
		$now: { setZone: z => { assert.equal(z, 'Europe/Berlin'); return { toISODate: () => berlin(jetzt) }; } },
		JSON, String, Number, Object, Array, Math, isNaN, Date: FesteZeit
	}));
	return items && items.fehler ? items : items.map(i => i.json);
};

// ===== Zufällige Instagram-Antworten =====
const eins = (r, l) => l[Math.floor(r() * l.length)];
const zahl = r => eins(r, [0, 1, 7, 123, 4567, 89012, null, undefined, '12', 3.5]);
const insight = (r, namen) => {
	const x = r();
	if (x < 0.1) return { error: eins(r, [{ message: 'Unsupported metric ' + 'x'.repeat(250) }, 'kaputt', { code: 100 }]) };
	if (x < 0.15) return {};
	return { data: namen.filter(() => r() < 0.85).map(name => r() < 0.5 ? { name, values: [{ value: zahl(r) }] } : (r() < 0.8 ? { name, total_value: { value: zahl(r) } } : { name, values: [] })) };
};
const beitrag = (r, i, jetzt) => {
	const p = { id: r() < 0.95 ? 'm' + i : '' };
	const feld = (k, werte, w = 0.85) => { if (r() < w) p[k] = eins(r, werte); };
	feld('caption', ['Datenschutz zuerst\nZweite Zeile', 'Kosten & ROI: so rechnet es sich', '', 'x'.repeat(300), null, '  Leer  \n\n'], 0.9);
	feld('media_type', ['VIDEO', 'IMAGE', 'CAROUSEL_ALBUM']);
	feld('media_product_type', ['REELS', 'FEED']);
	feld('timestamp', [new Date(jetzt - Math.floor(r() * 9e9)).toISOString().replace('Z', '+0000'), new Date(jetzt - 3600e3).toISOString()], 0.99);
	if (!p.timestamp && r() < 0.5) p.timestamp = 'kaputt';
	feld('permalink', ['https://www.instagram.com/reel/abc' + i + '/', '']);
	feld('like_count', [0, 5, 77, null]);
	feld('comments_count', [0, 2, null]);
	return p;
};
const BASIS = ['reach', 'views', 'saved', 'shares', 'total_interactions'];
const ZUSATZ = ['ig_reels_avg_watch_time', 'ig_reels_video_view_total_time', 'profile_visits', 'follows'];
const kontoInsight = (r, metric) => {
	if (metric !== 'follows_and_unfollows') return insight(r, [metric]);
	const x = r();
	if (x < 0.1) return { error: { message: 'Fehler' } };
	if (x < 0.3) return { data: [] };
	const results = [['FOLLOWER', 3], ['NON_FOLLOWER', 1], ['ANDERES', 9]].filter(() => r() < 0.7).map(([t, v]) => ({ dimension_values: [t], value: v }));
	return { data: [{ name: metric, total_value: { breakdowns: r() < 0.9 ? [{ results }] : [] } }] };
};

test('Gleichheit mit dem Live-Workflow vom 30.11.2026: alle Code-Knoten (2000 zufällige Läufe)', () => {
	const r = zufallsquelle(9122026);
	const arten = { fehler: 0, reel: 0, karussell: 0, bild: 0, insightFehler: 0, kontoFehler: 0 };
	for (let n = 0; n < 2000; n++) {
		const jetzt = Date.parse('2026-12-09T21:30:00Z') + Math.floor(r() * 3e8);
		// Konto-Metriken vorbereiten
		const M = altLaufen('Konto-Metriken vorbereiten', { jetzt });
		assert.deepEqual(I.metriken(jetzt), M, 'metriken ' + n);
		// Beiträge einzeln
		const antwort = r() < 0.05 ? {} : { data: Array.from({ length: Math.floor(r() * 6) }, (_, i) => beitrag(r, i, jetzt)) };
		const E = altLaufen('Beiträge einzeln', { eingang: [antwort], jetzt });
		assert.deepEqual(lauf(() => I.einzeln(antwort)), E, 'einzeln ' + n);
		// Beitrag-Zeilen bauen
		const basis = E.map(() => insight(r, BASIS));
		const zusatz = E.map(() => insight(r, ZUSATZ));
		const B = altLaufen('Beitrag-Zeilen bauen', { knoten: { 'Beiträge einzeln': E, 'Insights Basis': basis, 'Insights Zusatz': zusatz }, jetzt });
		assert.deepEqual(lauf(() => I.beitragZeilen(E, basis, zusatz, jetzt)), B, 'beitragZeilen ' + n);
		// Konto-Zeile bauen
		const konto = r() < 0.05 ? {} : { followers_count: zahl(r), follows_count: zahl(r), media_count: zahl(r), biography: eins(r, ['Bio', '', undefined]), website: eins(r, ['https://x.de', undefined]) };
		const antworten = M.map(m => kontoInsight(r, m.metric));
		const K = altLaufen('Konto-Zeile bauen', { knoten: { 'Konto lesen': [konto], 'Konto-Metriken vorbereiten': M, 'Konto-Insights': antworten }, jetzt });
		assert.deepEqual(lauf(() => [I.kontoZeile(konto, M.map(m => m.metric), antworten, jetzt)]), K, 'kontoZeile ' + n);
		// Portal: Zeilen bauen (live: ein Item { kennzahlen, konto })
		if (!B.fehler) {
			const P = altLaufen('Portal: Zeilen bauen', { knoten: { 'Beitrag-Zeilen bauen': B, 'Konto-Zeile bauen': K }, jetzt });
			assert.deepEqual([kopie(I.portal(B, K[0]))], P, 'portal ' + n);
			for (const z of B) {
				arten[z.typ === 'Reel' ? 'reel' : z.typ === 'Karussell' ? 'karussell' : 'bild']++;
				if (z.fehler) arten.insightFehler++;
			}
		} else arten.fehler++;
		if (K[0] && K[0].fehler) arten.kontoFehler++;
	}
	for (const [k, v] of Object.entries(arten)) assert.ok(v > 20, k + ': genug Fälle (' + JSON.stringify(arten) + ')');
});

test('kennzahlZeile/kontoTagZeile wie team/n8n/social-kalender.js', () => {
	const r = zufallsquelle(42);
	for (let n = 0; n < 500; n++) {
		const z = { media_id: eins(r, ['m1', '', null, 7]), permalink: eins(r, ['p', undefined]), typ: eins(r, ['Reel', null]), veroeffentlicht: eins(r, ['2026-12-01T10:00:00.000Z', '', null]),
			hook: eins(r, ['h', 'x'.repeat(400), undefined]), reichweite: zahl(r), aufrufe: zahl(r), likes: zahl(r), kommentare: zahl(r), saves: zahl(r), shares: zahl(r),
			profilbesuche: zahl(r), follows: zahl(r), wiedergabe_avg_s: zahl(r), alter_tage: zahl(r), datum: eins(r, ['2026-12-09', '', undefined]),
			follower: zahl(r), folgt: zahl(r), beitraege: zahl(r), reichweite_tag: zahl(r), aufrufe_tag: zahl(r), profilaufrufe: zahl(r), link_klicks: eins(r, ['abc', 5, null]) };
		assert.deepEqual(I.kennzahlZeile(z), kennzahlZeile(z));
		assert.deepEqual(I.kontoTagZeile(z), kontoZeile(z));
	}
	assert.deepEqual(I.kennzahlZeile(undefined), kennzahlZeile(undefined));
	assert.deepEqual(I.kontoTagZeile(null), kontoZeile(null));
});

test('auftraege: Upsert je Tabelle, ohne Kennzahlen nur das Konto', () => {
	const db = { ersetzen: (tab, rows, k) => ({ tab, rows, k }) };
	const konto = { datum: '2026-12-09', follower: 5 };
	assert.deepEqual(I.auftraege(db, { kennzahlen: [{ media_id: 'a' }], konto }), [
		{ ziel: 'team_social_kennzahlen', db: { tab: 'team_social_kennzahlen', rows: [{ media_id: 'a' }], k: 'media_id' } },
		{ ziel: 'team_social_konto_tag', db: { tab: 'team_social_konto_tag', rows: [konto], k: 'datum' } }
	]);
	assert.deepEqual(I.auftraege(db, { kennzahlen: [], konto }).map(a => a.ziel), ['team_social_konto_tag']);
	assert.deepEqual(I.auftraege(db, { kennzahlen: [], konto: { datum: null } }), []);
});

test('Eingebetteter Code ohne URL und require, n8n-Dateien aktuell, kein Schlüssel, Knoten wie live', () => {
	const lib = readFileSync(new URL('../n8n/C_IgMomentaufnahme.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '');
	const kiste = vm.createContext({ JSON, String, Number, Math, Array, Object, Date, Intl, isNaN });
	vm.runInContext(lib + '\nthis.I = C_IgMomentaufnahme;', kiste);
	assert.equal(vm.runInContext('typeof URL + typeof require', kiste), 'undefinedundefined');
	assert.equal(vm.runInContext("I.datum(Date.parse('2026-12-09T23:30:00Z'))", kiste), '2026-12-10', 'Berliner Datum nach Mitternacht');
	assert.equal(vm.runInContext("I.datum(Date.parse('2026-07-01T21:59:00Z'))", kiste), '2026-07-01', 'Sommerzeit');
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		const gen = readFileSync(new URL('../n8n/' + v.gen, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
		assert.equal(gen, sdkBauen(kennung), v.gen + ' neu bauen: npm run team:bauen-ig-momentaufnahme');
		assert.ok(gen.includes(JSON.stringify(lib.trim()).slice(1, -1)), kennung + ': C_IgMomentaufnahme eingebettet');
		assert.doesNotMatch(gen, /service_role|eyJ[\w-]{20,}|secret_[A-Za-z0-9]{20,}|EAA[A-Za-z0-9]{20,}|IGAA[A-Za-z0-9]{20,}/, 'kein Schlüssel in der Datei');
		const wf = workflowLaden(pfad('../n8n/' + v.gen));
		for (const name of WIE_LIVE) {
			const a = wf.knoten.get(name), b = live(name);
			const p = x => JSON.parse(JSON.stringify(x, (k, w) => w && typeof w === 'object' && 'ausdruck' in w ? '=' + w.ausdruck : w));
			assert.deepEqual([a.type, a.version, p(a.config.parameters), a.config.executeOnce, a.config.onError], [b.type, b.typeVersion, b.parameters, b.executeOnce, b.onError], kennung + ': ' + name + ' wie live');
		}
	}
	assert.equal(live('Beitrag-Tag speichern').parameters.dataTableId.value, I.BEITRAG_TAG);
	assert.equal(live('Konto-Tag speichern').parameters.dataTableId.value, I.KONTO_TAG);
	assert.deepEqual(I.METRIKEN.map(m => m.metric), altLaufen('Konto-Metriken vorbereiten', { jetzt: 0 }).map(m => m.metric));
});

// ===== Workflow im Simulator =====
const JETZT = Date.now();
const POSTS = [
	{ id: 'r1', caption: 'Datenschutz zuerst\nmehr', media_type: 'VIDEO', media_product_type: 'REELS', timestamp: new Date(JETZT - 3 * 86400e3).toISOString(), permalink: 'https://www.instagram.com/reel/r1/', like_count: 12, comments_count: 3 },
	{ id: 'f1', caption: 'Kosten & ROI', media_type: 'CAROUSEL_ALBUM', media_product_type: 'FEED', timestamp: new Date(JETZT - 10 * 86400e3).toISOString(), permalink: 'https://www.instagram.com/p/f1/', like_count: 5, comments_count: 0 },
	{ id: 'f2', caption: 'Ohne Insights', media_type: 'IMAGE', media_product_type: 'FEED', timestamp: new Date(JETZT - 20 * 86400e3).toISOString(), permalink: 'https://www.instagram.com/p/f2/', like_count: 1, comments_count: 0 }
];
const wahl = w => () => [{ id: 1, schluessel: 'DATENBANK', wert: w, gesetzt_am: '2026-12-09T10:00:00.000Z' }];
const IG = (reichweite = 100) => ({
	'Konto lesen': () => [{ user_id: '1', username: 'momentumkiakademie', followers_count: 321, follows_count: 10, media_count: 3, biography: 'Bio', website: 'https://momentum.de' }],
	'Konto-Insights': a => {
		const m = /metric=(\w+)/.exec(a.url)[1];
		if (m === 'follows_and_unfollows') return [{ data: [{ name: m, total_value: { breakdowns: [{ results: [{ dimension_values: ['FOLLOWER'], value: 4 }, { dimension_values: ['NON_FOLLOWER'], value: 1 }] }] } }] }];
		if (m === 'website_clicks') return [{ error: { message: 'metric not supported' } }];
		return [{ data: [{ name: m, total_value: { value: m === 'reach' ? reichweite * 10 : 7 } }] }];
	},
	'Beiträge lesen': () => [{ data: POSTS }],
	'Insights Basis': a => /\/f2\//.test(a.url) ? [{ error: { message: 'Fehler bei f2' } }] : [{ data: [{ name: 'reach', values: [{ value: reichweite }] }, { name: 'views', values: [{ value: 2 * reichweite }] }, { name: 'saved', values: [{ value: 3 }] }, { name: 'shares', values: [{ value: 1 }] }] }],
	'Insights Zusatz': a => /\/r1\//.test(a.url) ? [{ data: [{ name: 'ig_reels_avg_watch_time', values: [{ value: 4321 }] }] }] : [{ data: [{ name: 'profile_visits', values: [{ value: 6 }] }, { name: 'follows', values: [{ value: 2 }] }] }]
});
const simulieren = (wf, { start = 'Täglich 23:40', datenbank, antworten = {}, w = 'postgre' } = {}) =>
	ausfuehren(wf, { start, datenbank, antworten: { 'Datenbank-Wahl lesen': wahl(w), ...IG(), ...antworten } });

test('Workflow PostgreSQL (PGlite): n8n-Tabellen und Portal-Tabellen, Upsert, Handstart, Weiche, Fehler', async t => {
	let PGlite, pgcrypto;
	try { ({ PGlite } = await import('@electric-sql/pglite')); ({ pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto')); }
	catch (e) { return t.skip('PGlite fehlt: ' + e.message); }
	const pg = new PGlite({ extensions: { pgcrypto } });
	await pg.exec(schemaText());
	await pg.exec('delete from team_social_kennzahlen; delete from team_social_konto_tag;');
	const datenbank = async (sql, params) => (await pg.query(sql, params)).rows;
	const wf = workflowLaden(pfad('../n8n/' + VARIANTEN.postgre.gen));
	const heute = I.datum(JETZT);

	let r = await simulieren(wf, { datenbank });
	// n8n-Tabellen wie live (Upsert je Beitrag bzw. Tag)
	const bt = r.anfragen.filter(a => a.knoten === 'Beitrag-Tag speichern');
	assert.deepEqual(bt.map(a => [a.tabelle, a.wo]), POSTS.map(p => [I.BEITRAG_TAG, { datum: heute, media_id: p.id }]));
	assert.equal(bt[2].zeile.fehler, 'Fehler bei f2');
	const kt = r.anfragen.filter(a => a.knoten === 'Konto-Tag speichern');
	assert.deepEqual(kt.map(a => [a.tabelle, a.wo, a.zeile.follower, a.zeile.neue_follower, a.zeile.entfolgt, a.zeile.fehler]),
		[[I.KONTO_TAG, { datum: heute }, 321, 4, 1, 'website_clicks: metric not supported']]);
	// Portal-Tabellen
	let K = (await pg.query('select media_id, typ, reichweite, aufrufe, saves, profilbesuche, follows, wiedergabe_avg_s::float as w, stand::text from team_social_kennzahlen order by media_id')).rows;
	assert.deepEqual(K, [
		{ media_id: 'f1', typ: 'Karussell', reichweite: 100, aufrufe: 200, saves: 3, profilbesuche: 6, follows: 2, w: null, stand: heute },
		{ media_id: 'r1', typ: 'Reel', reichweite: 100, aufrufe: 200, saves: 3, profilbesuche: null, follows: null, w: 4.3, stand: heute }
	], 'f2 mit Insights-Fehler ausgelassen');
	const T = (await pg.query('select datum::text, follower, beitraege, reichweite_tag, profilaufrufe, link_klicks from team_social_konto_tag')).rows;
	assert.deepEqual(T, [{ datum: heute, follower: 321, beitraege: 3, reichweite_tag: 1000, profilaufrufe: 7, link_klicks: 7 }], 'link_klicks aus profile_links_taps');
	assert.deepEqual(r.ausgaben['Portal: Speichern prüfen'][0].json.geschrieben, ['team_social_kennzahlen', 'team_social_konto_tag']);

	// Zweiter Lauf (von Hand) mit neuen Zahlen: Upsert ändert, von Hand gepflegte Spalten bleiben
	await pg.exec("update team_social_kennzahlen set saeule = 'Datenschutz', gesicht = 'Lillien' where media_id = 'r1'");
	r = await simulieren(wf, { start: 'Manuell starten', datenbank, antworten: IG(150) });
	K = (await pg.query("select media_id, reichweite, saeule, gesicht from team_social_kennzahlen order by media_id")).rows;
	assert.deepEqual(K, [{ media_id: 'f1', reichweite: 150, saeule: '', gesicht: '' }, { media_id: 'r1', reichweite: 150, saeule: 'Datenschutz', gesicht: 'Lillien' }]);
	assert.equal((await pg.query('select count(*)::int as n from team_social_konto_tag')).rows[0].n, 1);

	// Weiche: Wahl supabase → PostgreSQL-Variante endet still nach dem Lesen der Wahl (Zeitplan und Handstart)
	for (const start of ['Täglich 23:40', 'Manuell starten']) {
		r = await simulieren(wf, { start, datenbank, w: 'supabase' });
		assert.deepEqual(r.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen'], start);
	}
	await assert.rejects(simulieren(wf, { datenbank, antworten: { 'Datenbank-Wahl lesen': () => [] } }), /Datenbank-Wahl fehlt/);

	// Keine Beiträge: wie live endet der Lauf nach „Beitrag-Zeilen bauen“ (keine Items)
	r = await simulieren(wf, { datenbank, antworten: { 'Beiträge lesen': () => [{ data: [] }] } });
	assert.equal(r.anfragen.some(a => a.knoten === 'Konto-Tag speichern'), false);

	// Datenbankfehler: Abbruch mit Meldung (die n8n-Tabellen sind schon geschrieben)
	await pg.exec('alter table team_social_konto_tag rename to team_social_konto_tag_weg');
	await assert.rejects(simulieren(wf, { datenbank }), /Portal: team_social_konto_tag speichern: /);
});

test('Workflow Supabase: Upsert wie live (on_conflict, merge-duplicates), Weiche, echte Datei gesperrt', async () => {
	const TMP = mkdtempSync(join(tmpdir(), 'ig-momentaufnahme-test-'));
	writeFileSync(join(TMP, 'sb.gen.js'), sdkBauen('supabase', { ungetestetErlauben: true }));
	const wf = workflowLaden(join(TMP, 'sb.gen.js'));
	const antworten = { 'Portal: in Datenbank speichern': () => [{ statusCode: 201, body: '' }] };
	const r = await simulieren(wf, { antworten, w: 'supabase' });
	const post = r.anfragen.filter(a => a.knoten === 'Portal: in Datenbank speichern');
	const REST = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';
	assert.deepEqual(post.map(a => [a.methode, a.url, a.prefer]), [
		['POST', REST + 'team_social_kennzahlen?on_conflict=media_id', 'resolution=merge-duplicates,return=minimal'],
		['POST', REST + 'team_social_konto_tag?on_conflict=datum', 'resolution=merge-duplicates,return=minimal']
	], 'wie live: ' + live('Portal: Kennzahlen speichern').parameters.url + ' / ' + live('Portal: Konto speichern').parameters.url);
	// Inhalt wie der live-Knoten „Portal: Zeilen bauen“
	const B = r.ausgaben['Beitrag-Zeilen bauen'].map(i => i.json), K = r.ausgaben['Konto-Zeile bauen'][0].json;
	const P = altLaufen('Portal: Zeilen bauen', { knoten: { 'Beitrag-Zeilen bauen': B, 'Konto-Zeile bauen': [K] }, jetzt: JETZT })[0];
	assert.deepEqual(JSON.parse(post[0].body), P.kennzahlen);
	assert.deepEqual(JSON.parse(post[1].body), [P.konto]);
	// Weiche: Wahl postgre → Supabase-Variante endet still
	const still = await simulieren(wf, { antworten, w: 'postgre' });
	assert.deepEqual(still.anfragen.map(a => a.knoten), ['Datenbank-Wahl lesen']);
	await assert.rejects(simulieren(workflowLaden(pfad('../n8n/' + VARIANTEN.supabase.gen)), { antworten, w: 'supabase' }), /VORLÄUFIG gesperrt/);
});

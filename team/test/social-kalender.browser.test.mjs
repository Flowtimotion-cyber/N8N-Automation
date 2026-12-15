// Browsertest: Posting-Kalender im Register „Social Media“ (30.11.2026).
// Die nächsten 3 Wochen aus team_social, darunter „Was wurde wann gepostet“ mit Zahlen, Strategie und Vergleich.
// Portal-API und Social-API werden im Browser nachgebildet; Zahlen kommen aus team/n8n/social-kalender.js (kalenderDaten).
//   NODE_PATH=<Hauptordner>/node_modules node --test team/test/social-kalender.browser.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { serverStarten } from '../../office/test/hilfe.mjs';
import { TOKENS } from '../../office/dev/testdaten.mjs';
import { C_Social } from '../n8n/C_Social.js';
import { kalenderDaten } from '../n8n/social-kalender.js';

let S, B, fehler = [];
const gespeichert = [], kommentiert = [];
const KOMMENTARE = [{ kommentar_id: 1, post_id: 'p_morgen', art: 'kommentar', text: 'Sieht gut aus', von: 'm_kurt', status: 'erledigt', erstellt: '2026-11-30T10:00:00Z' }];
function playwright() {
	const orte = [process.cwd() + '/'];
	for (const p of String(process.env.NODE_PATH || '').split(/[;:](?![\\/])/).filter(Boolean)) orte.push(p.replace(/[\\/]?$/, '/'));
	try { orte.push(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() + '/'); } catch (e) {}
	for (const name of ['playwright', 'playwright-core']) for (const o of orte) { try { return { pw: createRequire(o)(name), name }; } catch (e) {} }
	return null;
}
before(async () => {
	S = await serverStarten({ tempo: 0 });
	const p = playwright();
	if (p) { try { B = await p.pw.chromium.launch(p.name === 'playwright-core' ? { channel: 'chrome' } : {}); } catch (e) { B = null; } }
});
after(async () => {
	if (S) await S.stop();
	if (B) { const zu = await Promise.race([B.close().then(() => true), new Promise(r => setTimeout(() => r(false), 5000))]); if (!zu) setTimeout(() => process.exit(process.exitCode || 0), 2000).unref(); }
});

const tag = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const vorTagen = n => new Date(Date.now() - n * 864e5).toISOString();
const POSTS = [
	{ post_id: 'p_morgen', thema: 'Rechenweg Karsten', hook: '110 Stunden im Jahr. Nur fürs Abtippen.', datum: tag(1), uhrzeit: '18:30', kanal: 'Instagram', format: 'Bild', status: 'Geplant', freigegeben_von: 'm_timo', verantwortlich: 'm_timo', quelle: 'Bedenken=3 | Titel=Gesicht Karsten (9a-C)' },
	{ post_id: 'p_reel', thema: 'Datenschutz: 3 Fragen', hook: '3 Fragen an jeden KI-Anbieter.', datum: tag(1), uhrzeit: '12:30', kanal: 'Instagram', format: 'Reel', status: 'Zur Freigabe', verantwortlich: 'agent-claude', quelle: 'Bedenken=5/1' },
	{ post_id: 'p_idee', thema: 'Idee später', datum: tag(9), uhrzeit: '18:30', kanal: 'Instagram', format: 'Karussell', status: 'Idee', verantwortlich: 'm_timo' },
	{ post_id: 'p_alt', thema: 'Team-Portal Teil 3', hook: 'Erst die Daten raus. Dann kündigen.', datum: tag(-3), uhrzeit: '12:30', kanal: 'Instagram', format: 'Reel', status: 'Veröffentlicht', verantwortlich: 'agent-claude', permalink: 'https://www.instagram.com/reel/AAA111/', quelle: 'Bedenken=3' }
];
const KENNZAHLEN = [
	{ media_id: '1', permalink: 'https://www.instagram.com/reel/AAA111/', typ: 'Reel', veroeffentlicht: vorTagen(3), hook: 'Hermes räumt die Kiste leer', reichweite: 95, aufrufe: 129, likes: 0, kommentare: 0, saves: 0, shares: 0, alter_tage: 3, stand: tag(-1) },
	{ media_id: '2', permalink: 'https://www.instagram.com/reel/BBB222/', typ: 'Reel', veroeffentlicht: vorTagen(5), hook: 'Dieser Skill findet in einem kurzen Interview …', reichweite: 459, aufrufe: 669, likes: 7, kommentare: 0, saves: 0, shares: 5, wiedergabe_avg_s: 7.5, alter_tage: 5, stand: tag(-1), gesicht: 'Lillien', saeule: 'Claude' },
	{ media_id: '3', permalink: 'https://www.instagram.com/p/CCC333/', typ: 'Bild', veroeffentlicht: vorTagen(8), hook: '3 Daten gehören nie in ein Gratis-KI-Tool.', reichweite: 45, aufrufe: 69, likes: 4, kommentare: 2, saves: 0, shares: 0, alter_tage: 8, stand: tag(-1) }
];
const KONTO = [{ datum: tag(-8), follower: 39 }, { datum: tag(-1), follower: 59 }];
const AUSWERTUNG = [{ woche: tag(0), zeitraum: 'KW 48', zusammenfassung: '59 Follower (+20).', lernpunkte: ['Gesicht schlägt Maskottchen.'], regeln: ['Höchstens 1 Beitrag pro Tag.'] }];

async function socialSeite(mitZahlen = true) {
	const ctx = await B.newContext({ viewport: { width: 1280, height: 900 }, locale: 'de-DE' });
	const p = await ctx.newPage();
	p.on('pageerror', e => fehler.push('pageerror: ' + e.message));
	await p.route(u => !u.href.startsWith(S.base), r => r.abort());
	await p.route(/webhook\/team-api-v2/, async r => {
		const body = JSON.parse(r.request().postData() || '{}');
		const res = await fetch(S.base + '/api/team', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: r.request().postDataBuffer() });
		let text = await res.text();
		if (body.aktion === 'social_speichern') { gespeichert.push(body.daten); const x = POSTS.find(y => y.post_id === body.daten.post_id); if (x) Object.assign(x, body.daten, { freigegeben_von: 'm_timo' }); return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); }
		if (body.aktion === 'laden') { const j = JSON.parse(text); j.social = POSTS; text = JSON.stringify(j); }
		r.fulfill({ status: res.status, contentType: 'application/json', body: text });
	});
	await p.route(/webhook\/team-social/, r => {
		const kal = mitZahlen ? kalenderDaten(KENNZAHLEN, POSTS, KONTO, AUSWERTUNG) : kalenderDaten([], [], [], []);
		r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...C_Social.ladenAntwort([], [], { mitglied_id: 'm_timo', rolle: 'admin' }, null), ...kal }) });
	});
	// nach „team-social“ registriert → greift zuerst (Playwright prüft die zuletzt registrierte Route zuerst)
	await p.route(/webhook\/team-social-kommentare/, r => {
		const body = JSON.parse(r.request().postData() || '{}');
		if (body.aktion === 'speichern') { kommentiert.push(body.daten); KOMMENTARE.push({ kommentar_id: KOMMENTARE.length + 1, post_id: body.daten.post_id, art: body.daten.aenderung ? 'aenderung' : 'kommentar', text: body.daten.text, von: 'm_timo', status: body.daten.aenderung ? 'offen' : 'erledigt', erstellt: new Date().toISOString() }); if (body.daten.aenderung) { const x = POSTS.find(y => y.post_id === body.daten.post_id); x.status = 'In Arbeit'; delete x.freigegeben_von; } return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"status":"In Arbeit"}' }); }
		r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, kommentare: KOMMENTARE }) });
	});
	await p.route(/webhook\/(?!team-api-v2|team-social)/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"fehler":"Im Test nicht nachgebildet."}' }));
	await p.goto(S.base + '/team/#z=' + TOKENS.m_timo, { waitUntil: 'networkidle' });
	await p.waitForTimeout(800);
	await p.click('nav.tabs button[data-tab="social"]'); await p.waitForTimeout(800);
	return p;
}

test('Browser verfügbar', t => { if (!B) t.skip('Playwright fehlt'); });

test('Kalender: 3 Wochen, Beiträge am richtigen Tag, Warnung bei 2 Beiträgen, Zahlen und Strategie', async t => {
	if (!B) return t.skip();
	const p = await socialSeite();
	assert.equal(await p.locator('#sKal .tag').count(), 28, '28 Tage: letzte Woche + 3 Wochen');
	assert.equal(await p.locator('#sKal [data-p="p_morgen"]').count(), 1, 'geplanter Beitrag im Kalender');
	assert.equal(await p.locator('#sKal .tag.voll').count(), 1, 'morgen 2 Beiträge → rot umrandet');
	assert.match(await p.locator('#sKpi').innerText(), /59/, 'Follower');
	assert.match(await p.locator('#sKpi').innerText(), /\+20/, 'Zuwachs 7 Tage');
	assert.equal(await p.locator('#sGepostet tr[data-kz]').count(), 3, '3 gepostete Beiträge');
	assert.match(await p.locator('#sGepostet').innerText(), /459/, 'Reichweite');
	assert.match(await p.locator('#sGepostet').innerText(), /Lillien/, 'Gesicht von Hand');
	assert.match(await p.locator('#sStrat').innerText(), /Gesicht schlägt Maskottchen/);
	assert.match(await p.locator('#sVgl').innerText(), /Mit Gesicht/);
	assert.match(await p.locator('#sKal').innerText(), /ohne Portal-Eintrag/, 'von Hand gepostetes Reel (vor 5 Tagen) im Kalender');
	assert.match(await p.locator('#sKal [data-p="p_alt"]').innerText(), /95 erreicht/, 'veröffentlichter Beitrag zeigt Reichweite');
	await p.locator('#sKal [data-p="p_morgen"]').click(); await p.waitForTimeout(300);
	assert.equal(await p.locator('#pf #p_t').inputValue(), 'Rechenweg Karsten', 'Klick öffnet den Beitrag');
	await p.keyboard.press('Escape');
	await p.click('[data-sa="liste"]'); await p.waitForTimeout(300);
	assert.equal(await p.locator('#sKal').count(), 0, 'Liste ohne Kalender');
	await p.click('[data-sa="kalender"]'); await p.waitForTimeout(300);
	assert.equal(await p.locator('#sKal .tag').count(), 28);
	await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
	const breite = await p.evaluate(() => document.documentElement.scrollWidth);
	assert.ok(breite <= 400, 'Handy: kein seitliches Scrollen der Seite (' + breite + ')');
	assert.deepEqual(fehler, []);
	await p.context().close();
});

test('Freigabe im Kalender: Hinweis, Banner, freie Plätze, zweimal tippen', async t => {
	if (!B) return t.skip();
	const p = await socialSeite();
	const reel = p.locator('#sKal [data-p="p_reel"]');
	assert.match(await reel.getAttribute('class'), /dringend/, 'Termin morgen, nicht freigegeben → rot');
	assert.match(await reel.innerText(), /jetzt freigeben/);
	assert.match(await p.locator('#sKal [data-p="p_morgen"]').innerText(), /✓ freigegeben/, 'geplant + freigegeben sichtbar');
	assert.match(await p.locator('#sBanner').innerText(), /1 Beitrag ist in den nächsten 3 Tagen dran/);
	assert.ok(await p.locator('#sKal [data-lu]').count() >= 3, 'freie Plätze im Takt sichtbar');
	assert.match(await p.locator('#sKpiP').innerText(), /Plätze in 14 Tagen belegt/);
	const knopf = reel.locator('[data-ok]');
	await knopf.click(); await p.waitForTimeout(150);
	assert.equal(gespeichert.length, 0, 'erster Tipp fragt nur nach');
	assert.match(await knopf.innerText(), /Sicher/);
	assert.equal(await p.locator('#pf').count(), 0, 'kein Dialog beim Tippen auf Freigeben');
	await knopf.click(); await p.waitForTimeout(800);
	assert.equal(gespeichert.length, 1, 'zweiter Tipp speichert');
	assert.equal(gespeichert[0].status, 'Geplant'); assert.equal(gespeichert[0].datum, POSTS.find(x => x.post_id === 'p_reel').datum);
	assert.equal(gespeichert[0].text !== undefined && gespeichert[0].hook, '3 Fragen an jeden KI-Anbieter.', 'Inhalt bleibt erhalten');
	assert.match(await p.locator('#sKal [data-p="p_reel"]').innerText(), /✓ freigegeben/);
	assert.equal(await p.locator('#sBanner').innerText(), '', 'Banner weg');
	await p.locator('#sKal [data-lu]').first().click(); await p.waitForTimeout(300);
	assert.match(await p.locator('#pf #p_d').inputValue(), /^\d{4}-\d{2}-\d{2}$/, 'freier Platz öffnet neuen Beitrag mit Datum');
	assert.deepEqual(fehler, []);
	await p.context().close();
});

test('Kalender: kommentieren, Änderung wünschen, verschieben', async t => {
	if (!B) return t.skip();
	const p = await socialSeite();
	assert.match(await p.locator('#sKal [data-p="p_morgen"]').innerText(), /💬 1/, 'Kommentar-Zähler');
	// verschieben über ✎
	await p.locator('#sKal [data-p="p_morgen"] [data-ed]').click(); await p.waitForTimeout(300);
	assert.match(await p.locator('#dlgInner').innerText(), /Sieht gut aus/, 'bisherige Kommentare');
	const neu = (() => { const d = new Date(); d.setDate(d.getDate() + 6); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
	const vorher = gespeichert.length;
	await p.fill('#sv_d', neu); await p.click('#sv_ok'); await p.waitForTimeout(800);
	const v = gespeichert[gespeichert.length - 1];
	assert.equal(gespeichert.length, vorher + 1); assert.equal(v.post_id, 'p_morgen'); assert.equal(v.datum, neu); assert.equal(v.status, 'Geplant', 'Status bleibt');
	assert.equal(v.hook, '110 Stunden im Jahr. Nur fürs Abtippen.', 'Inhalt bleibt');
	// Änderung wünschen
	await p.locator('#sKal [data-p="p_morgen"] [data-ed]').click(); await p.waitForTimeout(300);
	await p.fill('#sk_t', 'Hook stärker, Karsten größer'); await p.click('#sk_a'); await p.waitForTimeout(900);
	assert.deepEqual(kommentiert[kommentiert.length - 1], { post_id: 'p_morgen', text: 'Hook stärker, Karsten größer', aenderung: true });
	assert.match(await p.locator('#sKal [data-p="p_morgen"]').innerText(), /Änderung gewünscht/);
	assert.match(await p.locator('#sKal [data-p="p_morgen"]').innerText(), /In Arbeit/);
	// Ziehen auf einen anderen Tag
	const ziel = (() => { const d = new Date(); d.setDate(d.getDate() + 8); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
	const n = gespeichert.length;
	// HTML5-Ziehen wie im Browser: dragstart am Beitrag, drop auf dem Tag (gleiche DataTransfer)
	await p.evaluate(z => { const dt = new DataTransfer(); const q = document.querySelector('#sKal [data-p="p_reel"]'); q.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true })); const t = document.querySelector('#sKal [data-tag="' + z + '"]'); t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }, ziel);
	await p.waitForTimeout(800);
	assert.equal(gespeichert.length, n + 1, 'Ziehen speichert'); assert.equal(gespeichert[n].datum, ziel);
	assert.deepEqual(fehler, []);
	await p.context().close();
});

test('Kalender ohne Zahlen-Tabellen: Hinweis statt Fehler', async t => {
	if (!B) return t.skip();
	const p = await socialSeite(false);
	assert.match(await p.locator('#sKpi').innerText(), /team_social_kennzahlen\.sql/);
	assert.match(await p.locator('#sGepostet').innerText(), /Noch keine Zahlen/);
	assert.equal(await p.locator('#sKal .tag').count(), 28);
	assert.deepEqual(fehler, []);
	await p.context().close();
});

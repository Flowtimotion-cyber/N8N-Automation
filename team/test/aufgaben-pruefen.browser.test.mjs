// Browsertest: Texte direkt in den Aufgaben prüfen, freigeben oder als gelesen abhaken (Timo 22.12.2026).
// Agenten (z. B. die SEO-Tagesroutine und der Hermetik-Wächter) legen Aufgaben an, die Timo zugewiesen sind.
// Vertrag mit den Agenten: Erledigt = Freigabe bzw. gelesen, Kommentar = Änderungswunsch. Es gibt keine eigene Freigabe-Aktion.
// Läuft gegen den Testserver (Testadapter, kein n8n, keine Produktivdaten); Schreibaufrufe werden abgefangen und geprüft.
// Braucht Playwright („playwright“ oder „playwright-core“); ohne wird übersprungen. Im Worktree: NODE_PATH auf node_modules des Hauptordners.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { serverStarten, REPO } from '../../office/test/hilfe.mjs';
import { TOKENS } from '../../office/dev/testdaten.mjs';

const SHOTS = join(REPO, 'team', 'screenshots');
const DESKTOP = { width: 1440, height: 900 }, MOBIL = { width: 390, height: 844 };
let S, B, fehler = [];

function playwright() {
	const orte = [process.cwd() + '/'];
	for (const p of String(process.env.NODE_PATH || '').split(/[;:](?![\\/])/).filter(Boolean)) orte.push(p.replace(/[\\/]?$/, '/'));
	try { orte.push(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() + '/'); } catch (e) {}
	for (const name of ['playwright', 'playwright-core']) for (const o of orte) { try { return { pw: createRequire(o)(name), name }; } catch (e) {} }
	return null;
}
before(async () => {
	mkdirSync(SHOTS, { recursive: true });
	S = await serverStarten({ tempo: 0 });
	const p = playwright();
	if (p) { try { B = await p.pw.chromium.launch(p.name === 'playwright-core' ? { channel: 'chrome' } : {}); } catch (e) { B = null; } }
});
after(async () => {
	if (S) await S.stop();
	if (B) { const zu = await Promise.race([B.close().then(() => true), new Promise(r => setTimeout(() => r(false), 5000))]); if (!zu) setTimeout(() => process.exit(process.exitCode || 0), 2000).unref(); }
});

const stunden = n => new Date(Date.now() - n * 3600e3).toISOString();
const SCHLUSS = 'Freigabe = Aufgabe auf Erledigt setzen, Änderungen = Kommentar.';
const SEO_TEXT = 'Vorschau: https://id-preview--0000aaaa-test.lovable.app/ratgeber/chatgpt-schulung-buero\n\n' +
	'Hauptsuchbegriff: chatgpt schulung (Testwert)\n\n' +
	'Inhalt: ca. 1.200 Wörter, 10 konkrete Büroaufgaben, Spielregeln, Ablauf einer Schulung, 4 FAQ. ' + 'Langer Absatz zum Lesen. '.repeat(30) + '\n\n' + SCHLUSS;
const VERLAUF_LANG = 'Entwurf im Wortlaut: Projekt-Dokument claude/ratgeber-entwuerfe/chatgpt-schulung-buero.md. ' + 'Weitere Hinweise des Agenten. '.repeat(12) + 'ENDE-DES-KOMMENTARS';

// Testdaten ergänzen: Aufgaben, die der Agent „Claude“ für Timo angelegt hat
function anpassen(d) {
	const A = (id, titel, beschreibung, alterStd) => ({ aufgabe_id: id, titel, beschreibung, status: 'Offen', prio: 2, label: '', projekt: 'Webseite', verantwortlich: 'm_timo', bearbeiter: ['m_timo'],
		erstellt_von: 'agent-claude', deadline: '', agent_geeignet: false, erstellt: stunden(alterStd), geaendert: stunden(alterStd), erledigt_am: null });
	d.aufgaben.push(
		A('t_seo', 'SEO-Beitrag prüfen: ChatGPT-Schulung fürs Büro', SEO_TEXT, 5),
		A('t_tb1', 'SEO-Beitrag prüfen: Tagesbericht 19.12.2026', 'Veröffentlicht: nichts (keine neue Freigabe).', 72),
		A('t_tb2', 'SEO-Beitrag prüfen: Tagesbericht 20.12.2026', 'Veröffentlicht: nichts.', 48),
		A('t_tb3', 'SEO-Beitrag prüfen: Tagesbericht 21.12.2026', 'Veröffentlicht: nichts.\n\nWartet auf dich: „SEO-Beitrag prüfen: ChatGPT-Schulung fürs Büro“', 24),
		A('t_wb', 'Wächter: Hermetik-Wächter 21.12.: Wochenbericht lesen', 'In einem Satz: alles ruhig.\n\nRückfragen an dich:\n1. Welche WhatsApp-Nummer?', 20)
	);
	d.verlauf.push({ aufgabe_id: 't_seo', autor: 'agent-claude', art: 'kommentar', text: VERLAUF_LANG, erstellt: stunden(4) });
	return d;
}
async function seite(vp, name, wer, hash) {
	const ctx = await B.newContext({ viewport: vp, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
	const p = await ctx.newPage();
	p.schreib = [];
	p.on('pageerror', e => fehler.push(name + ' pageerror: ' + e.message));
	p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|Blocked script execution/.test(m.text())) fehler.push(name + ' console: ' + m.text()); });
	await p.route(u => !u.href.startsWith(S.base), r => r.abort());
	await p.route(/webhook\/team-api-v2/, async r => {
		const body = r.request().postData(), j = JSON.parse(body);
		if (j.aktion !== 'laden') { p.schreib.push({ aktion: j.aktion, daten: j.daten }); return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: (j.daten && j.daten.aufgabe_id) || 'neu1' }) }); }
		const res = await fetch(S.base + '/api/team', { method: 'POST', body });
		r.fulfill({ status: res.status, contentType: 'application/json', body: JSON.stringify(anpassen(await res.json())) });
	});
	await p.route(/webhook\/(?!team-api-v2)/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"fehler":"Im Test nicht nachgebildet."}' }));
	await p.goto(S.base + '/team/?z=' + TOKENS[wer] + (hash || '#/tab/aufgaben'), { waitUntil: 'networkidle' });
	await p.waitForTimeout(400);
	return p;
}
async function zumBoard(p) {
	await p.selectOption('#fp', '');
	await p.click('[data-v="board"]');
	await p.waitForTimeout(200);
}
const shot = (p, name, vp) => p.screenshot({ path: join(SHOTS, (vp.width > 600 ? 'desktop' : 'mobil') + '-' + name + '.png') });
const offen = p => p.locator('#dlg').evaluate(d => d.open);

test('Browser verfügbar', t => { if (!B) t.skip('Playwright fehlt'); });

test('Board: Agenten-Aufgaben für Timo tragen „Prüfen“ bzw. „Lesen“, Klick öffnet die Prüfansicht mit ganzem Text', async t => {
	if (!B) return t.skip();
	const p = await seite(DESKTOP, 'board-pruefen', 'm_timo');
	await zumBoard(p);
	assert.match(await p.locator('.bcard[data-a="t_seo"] .chip.pruef').innerText(), /Prüfen/);
	assert.match(await p.locator('.bcard[data-a="t_tb3"] .chip.pruef').innerText(), /Lesen/);
	assert.match(await p.locator('.bcard[data-a="t_wb"] .chip.pruef').innerText(), /Lesen/, 'Wochenbericht ist zur Kenntnis');
	assert.equal(await p.locator('.bcard[data-a="a_w1"] .chip.pruef').count(), 0, 'normale Aufgaben ohne Prüf-Hinweis');
	assert.match(await p.locator('.bcard[data-a="a_k1"] .chip.pruef').innerText(), /Prüfen/, '„Wird getestet“ bei Agenten-Arbeit: Timo prüft');
	assert.equal(await p.locator('.bcard[data-a="t_seo"]').getAttribute('draggable'), 'true', 'Ziehen geht weiterhin');
	await shot(p, 'aufgaben-board-pruefen', DESKTOP);
	await p.click('.bcard[data-a="t_seo"]');
	await p.waitForTimeout(300);
	const dlg = p.locator('#dlgInner');
	assert.equal(await dlg.locator('h2').innerText(), 'SEO-Beitrag prüfen: ChatGPT-Schulung fürs Büro');
	const text = await dlg.locator('.fd-inhalt').innerText();
	assert.ok(text.includes(SCHLUSS), 'Beschreibung vollständig, nicht nach 140 Zeichen abgeschnitten');
	assert.ok(text.includes('ENDE-DES-KOMMENTARS'), 'Kommentar des Agenten in voller Länge');
	assert.equal(await dlg.locator('.fd-links a').first().getAttribute('href'), 'https://id-preview--0000aaaa-test.lovable.app/ratgeber/chatgpt-schulung-buero');
	assert.match(await dlg.locator('#fd_ja').innerText(), /Freigeben/);
	assert.match(await dlg.locator('#fd_nein').innerText(), /Änderungen wünschen/);
	assert.equal(new URL(p.url()).hash, '#/aufgabe/t_seo', 'Adresse zum Teilen');
	await shot(p, 'aufgabe-pruefansicht', DESKTOP);
	// Änderung wünschen ohne Kommentar: nichts senden
	await p.click('#fd_nein');
	await p.waitForTimeout(200);
	assert.deepEqual(p.schreib, []);
	assert.equal(await offen(p), true);
	await p.fill('#fd_k', 'Bitte FAQ 3 kürzen.');
	await p.click('#fd_nein');
	await p.waitForTimeout(500);
	assert.deepEqual(p.schreib, [{ aktion: 'kommentar', daten: { aufgabe_id: 't_seo', text: 'Änderungswunsch: Bitte FAQ 3 kürzen.' } }], 'Änderungswunsch als Kommentar, Status bleibt');
	assert.equal(await offen(p), false);
	// Freigeben setzt Erledigt mit Kommentar
	await p.click('.bcard[data-a="t_seo"]');
	await p.waitForTimeout(300);
	await p.fill('#fd_k', 'Passt so.');
	await p.click('#fd_ja');
	await p.waitForTimeout(500);
	const frei = p.schreib.filter(x => x.aktion === 'aufgabe_speichern');
	assert.deepEqual(frei.map(x => [x.daten.aufgabe_id, x.daten.status, x.daten.kommentar, x.daten.titel, x.daten.prio]), [['t_seo', 'Erledigt', 'Freigegeben: Passt so.', 'SEO-Beitrag prüfen: ChatGPT-Schulung fürs Büro', 2]]);
	await p.close();
	assert.deepEqual(fehler, []);
});

test('Tagesbericht: gelesen abhaken, auf Wunsch die älteren der Reihe gleich mit', async t => {
	if (!B) return t.skip();
	const p = await seite(DESKTOP, 'tagesbericht', 'm_timo');
	await zumBoard(p);
	await p.click('.bcard[data-a="t_tb3"]');
	await p.waitForTimeout(300);
	assert.match(await p.locator('#dlgInner .fd-reihe').innerText(), /Auch die 2 älteren offenen Meldungen dieser Reihe als gelesen abhaken/);
	assert.equal(await p.isChecked('#fd_alle'), false, 'nie vorausgewählt');
	assert.match(await p.locator('#fd_ja').innerText(), /Gelesen/);
	assert.match(await p.locator('#fd_nein').innerText(), /Antworten/);
	await p.check('#fd_alle');
	await shot(p, 'aufgabe-tagesbericht-lesen', DESKTOP);
	await p.click('#fd_ja');
	await p.waitForTimeout(600);
	const w = p.schreib.filter(x => x.aktion === 'aufgabe_speichern').map(x => [x.daten.aufgabe_id, x.daten.status, x.daten.kommentar]);
	const mit = 'Gelesen (zusammen mit „SEO-Beitrag prüfen: Tagesbericht 21.12.2026“ abgehakt)';
	assert.deepEqual(w, [['t_tb3', 'Erledigt', 'Gelesen'], ['t_tb1', 'Erledigt', mit], ['t_tb2', 'Erledigt', mit]], 'zuerst der geöffnete Bericht, dann die älteren');
	assert.equal(p.schreib.filter(x => x.daten && x.daten.aufgabe_id === 't_wb').length, 0, 'andere Reihe (Wochenbericht) bleibt unberührt');
	await p.close();
	assert.deepEqual(fehler, []);
});

test('Wochenbericht: Antworten schickt einen Kommentar, der Bericht bleibt offen; ältester Bericht hat keine Sammel-Option', async t => {
	if (!B) return t.skip();
	const p = await seite(DESKTOP, 'wochenbericht', 'm_timo');
	await zumBoard(p);
	await p.click('.bcard[data-a="t_tb1"]');
	await p.waitForTimeout(300);
	assert.equal(await p.locator('#fd_alle').count(), 0, 'keine älteren in der Reihe');
	await p.click('#fd_x');
	await p.click('.bcard[data-a="t_wb"]');
	await p.waitForTimeout(300);
	assert.ok((await p.locator('#dlgInner .fd-inhalt').innerText()).includes('Welche WhatsApp-Nummer?'));
	await p.click('#fd_nein');
	await p.waitForTimeout(200);
	assert.deepEqual(p.schreib, [], 'Antworten ohne Text sendet nichts');
	await p.fill('#fd_k', 'Die 0151-Nummer, unten auf der Startseite.');
	await p.click('#fd_nein');
	await p.waitForTimeout(500);
	assert.deepEqual(p.schreib, [{ aktion: 'kommentar', daten: { aufgabe_id: 't_wb', text: 'Die 0151-Nummer, unten auf der Startseite.' } }]);
	await p.close();
	assert.deepEqual(fehler, []);
});

test('Liste, Direktlink und Bearbeiten-Fenster führen zur Prüfansicht; Kurt (nicht zugewiesen) bearbeitet normal', async t => {
	if (!B) return t.skip();
	const p = await seite(DESKTOP, 'direktlink', 'm_timo', '#/aufgabe/t_seo');
	assert.equal(await offen(p), true);
	assert.ok(await p.locator('#fdf').count(), 'Direktlink öffnet die Prüfansicht');
	await p.click('#fd_auf');
	await p.waitForTimeout(300);
	assert.equal(await p.locator('#dlgInner h2').innerText(), 'Aufgabe bearbeiten');
	assert.match(await p.locator('#a_pruef').innerText(), /Prüfansicht/);
	await p.click('#a_pruef');
	await p.waitForTimeout(300);
	assert.ok(await p.locator('#fdf').count(), 'zurück in der Prüfansicht');
	await p.click('#fd_x');
	await p.selectOption('#fp', '');
	await p.click('[data-v="liste"]');
	await p.waitForTimeout(200);
	assert.match(await p.locator('#main .task[data-a="t_seo"] .chip.pruef').innerText(), /Prüfen/);
	await p.close();
	const k = await seite(DESKTOP, 'kurt', 'm_kurt');
	await zumBoard(k);
	assert.equal(await k.locator('.bcard[data-a="t_seo"] .chip.pruef').count(), 0, 'Kurt ist nicht zugewiesen');
	await k.click('.bcard[data-a="t_seo"]');
	await k.waitForTimeout(300);
	assert.equal(await k.locator('#dlgInner h2').innerText(), 'Aufgabe bearbeiten');
	assert.equal(await k.locator('#a_pruef').count(), 0);
	await k.close();
	assert.deepEqual(fehler, []);
});

test('Mobil: Prüfansicht passt in die Breite', async t => {
	if (!B) return t.skip();
	const p = await seite(MOBIL, 'mobil-pruefen', 'm_timo', '#/aufgabe/t_seo');
	assert.equal(await offen(p), true);
	const breit = await p.evaluate(() => document.querySelector('#dlg .dlg').scrollWidth <= document.querySelector('#dlg .dlg').clientWidth + 1);
	assert.ok(breit, 'kein seitliches Scrollen im Dialog');
	await shot(p, 'aufgabe-pruefansicht', MOBIL);
	await p.close();
	assert.deepEqual(fehler, []);
});

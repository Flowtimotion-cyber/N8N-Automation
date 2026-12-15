// Browsertest: Jedes Teammitglied kann seinen eigenen Zugangslink kopieren (30.11.2026, Lillien braucht ihn für die Handy-App).
// Der Link wird im Browser aus dem eigenen gespeicherten Code gebaut, ohne Server-Aufruf. Admin-Ansicht bleibt wie vorher.
// Alle Codes hier sind erfundene Testdaten aus office/dev/testdaten.mjs.
//   NODE_PATH=<Hauptordner>/node_modules node --test team/test/eigener-link.browser.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { serverStarten } from '../../office/test/hilfe.mjs';
import { TOKENS } from '../../office/dev/testdaten.mjs';

let S, B, fehler = [];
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

// Öffnet das Portal als „wer“ im Bereich Team. zwischenablage=false: Kopieren schlägt fehl, dann muss window.prompt kommen.
async function teamSeite(wer, zwischenablage = true) {
	const ctx = await B.newContext({ viewport: { width: 1280, height: 860 }, locale: 'de-DE', permissions: zwischenablage ? ['clipboard-read', 'clipboard-write'] : [] });
	const p = await ctx.newPage();
	p.on('pageerror', e => fehler.push('pageerror: ' + e.message));
	await p.route(u => !u.href.startsWith(S.base), r => r.abort());
	const aufrufe = [];
	await p.route(/webhook\/team-api-v2/, async r => {
		const body = JSON.parse(r.request().postData() || '{}');
		aufrufe.push(body.aktion);
		const res = await fetch(S.base + '/api/team', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: r.request().postDataBuffer() });
		let text = await res.text();
		// Wie die echte Portal-API: nur Admins bekommen bei „laden“ die Codes aller Mitglieder (der Testserver liefert nie welche).
		if (body.aktion === 'laden' && wer === 'm_timo') { const j = JSON.parse(text); for (const m of j.mitglieder || []) m.token = TOKENS[m.mitglied_id]; text = JSON.stringify(j); }
		r.fulfill({ status: res.status, contentType: 'application/json', body: text });
	});
	await p.route(/webhook\/(?!team-api-v2)/, r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":false,"fehler":"Im Test nicht nachgebildet."}' }));
	if (!zwischenablage) await p.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('aus')) } }); });
	await p.goto(S.base + '/team/#z=' + TOKENS[wer], { waitUntil: 'networkidle' });
	await p.waitForTimeout(800);
	await p.click('nav.tabs button[data-tab="team"]'); await p.waitForTimeout(400);
	return { p, aufrufe };
}
// Auf dem lokalen Testserver (http://127.0.0.1:…) zeigt der Link auf ihn selbst (Codes der Testdaten), sonst auf die öffentliche Adresse
const istMeinLink = (url, wer) => url === S.base + '/team/#z=' + TOKENS[wer];

test('Browser verfügbar', t => { if (!B) t.skip('Playwright fehlt'); });

test('Dozent: „Mein Link kopieren“ nur auf der eigenen Karte, kopiert den eigenen Link ohne Server-Aufruf', async t => {
	if (!B) return t.skip();
	const { p, aufrufe } = await teamSeite('m_kurt');
	assert.equal(await p.locator('#meinlink').count(), 1, 'genau ein Knopf');
	const karte = p.locator('.member', { has: p.locator('#meinlink') });
	assert.match(await karte.innerText(), /Kurt \(Test\)/, 'auf der eigenen Karte');
	assert.match(await karte.innerText(), /persönlicher Zugang, z\. B\. für die Handy-App\. Nicht weitergeben\./, 'Hinweis daneben');
	assert.equal(await p.locator('[data-link]').count(), 0, 'keine Admin-Knöpfe');
	const vorher = aufrufe.length;
	await p.click('#meinlink'); await p.waitForTimeout(300);
	const url = await p.evaluate(() => navigator.clipboard.readText());
	assert.ok(istMeinLink(url, 'm_kurt'), 'Link ist Portal-Adresse + #z= + eigener Code');
	assert.equal(aufrufe.length, vorher, 'kein Server-Aufruf beim Kopieren');
	// keine fremden Codes auf der Seite
	const html = await p.content();
	for (const [id, tok] of Object.entries(TOKENS)) if (id !== 'm_kurt') assert.ok(!html.includes(tok), 'kein fremder Code im HTML: ' + id);
	await p.close();
});

test('Rolle team (Lillien): Knopf ebenfalls da; ohne Zwischenablage kommt window.prompt mit dem Link', async t => {
	if (!B) return t.skip();
	const { p } = await teamSeite('m_lillien', false);
	assert.equal(await p.locator('#meinlink').count(), 1);
	let gezeigt = null;
	p.once('dialog', d => { gezeigt = d.defaultValue(); d.dismiss(); });
	await p.click('#meinlink'); await p.waitForTimeout(300);
	assert.ok(gezeigt && istMeinLink(gezeigt, 'm_lillien'), 'prompt zeigt den eigenen Link');
	await p.close();
});

test('Admin: Ansicht wie vorher (kein zusätzlicher Knopf, „Link kopieren“ auf den Karten)', async t => {
	if (!B) return t.skip();
	const { p } = await teamSeite('m_timo');
	assert.equal(await p.locator('#meinlink').count(), 0, 'kein neuer Knopf beim Admin');
	assert.ok(await p.locator('[data-link]').count() >= 6, 'Admin-Knöpfe „Link kopieren“ bleiben');
	assert.equal(await p.locator('[data-link="m_timo"]').count(), 1, 'eigener Link wie bisher über Admin-Knopf');
	await p.close();
	assert.deepEqual(fehler, []);
});

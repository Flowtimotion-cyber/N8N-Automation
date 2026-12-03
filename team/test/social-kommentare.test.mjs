// Tests für team/n8n/C_SocialKommentare.js (Logik ohne Datenbank). Start: node --test team/test/social-kommentare.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_SocialKommentare as K } from '../n8n/C_SocialKommentare.js';

const timo = { mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' };
const claude = { mitglied_id: 'agent-claude', rolle: 'agent', status: 'aktiv', typ: 'agent' };

test('Kommentare: Zugang und Prüfung', () => {
	assert.equal(K.anfrage(null, 'liste').code, 401);
	assert.equal(K.anfrage({ ...timo, status: 'gesperrt' }, 'liste').code, 401);
	assert.equal(K.anfrage(timo, 'loeschen').code, 400);
	assert.deepEqual(K.anfrage(claude, 'liste'), { aktion: 'rpc', was: 'liste', fn: 'social_kommentare_liste', body: {} }, 'Agent darf lesen');
	assert.equal(K.anfrage(claude, 'speichern', { post_id: 'p_abc123', text: 'hallo' }).code, 403);
	assert.equal(K.anfrage(timo, 'speichern', { post_id: "p_x'; drop", text: 'hallo' }).code, 400);
	assert.equal(K.anfrage(timo, 'speichern', { post_id: 'p_mx31u4wl2f19e8', text: ' a ' }).code, 400);
	const r = K.anfrage(timo, 'speichern', { post_id: 'p_mx31u4wl2f19e8', text: '  Bitte Karsten statt Kurt\r\n', aenderung: true });
	assert.deepEqual(r, { aktion: 'rpc', was: 'speichern', fn: 'social_kommentar_speichern', body: { p_post: 'p_mx31u4wl2f19e8', p_text: 'Bitte Karsten statt Kurt', p_aenderung: true, p_von: 'm_timo' } });
	assert.equal(K.anfrage(timo, 'speichern', { post_id: 'p_abc123', text: 'x'.repeat(3000), aenderung: 'ja' }).body.p_text.length, 2000);
	assert.equal(K.anfrage(timo, 'speichern', { post_id: 'p_abc123', text: 'nur Lob', aenderung: 'ja' }).body.p_aenderung, false, 'nur echtes true');
});

test('Kommentare: Antworten der Datenbank übersetzen', () => {
	const sp = { was: 'speichern' }, li = { was: 'liste' };
	assert.deepEqual(K.antwort(sp, { ok: true, wert: { ok: true, kommentar_id: 5, status: 'In Arbeit' } }), { code: 200, antwort: { ok: true, kommentar_id: 5, status: 'In Arbeit' } });
	assert.deepEqual(K.antwort(sp, { ok: false, fehler: 'Beitrag nicht gefunden.', code: 'P0001' }), { code: 400, antwort: { ok: false, fehler: 'Beitrag nicht gefunden.' } });
	assert.equal(K.antwort(sp, { ok: true, wert: null }).code, 502);
	const l = K.antwort(li, { ok: true, wert: [{ kommentar_id: 1, post_id: 'p_a', art: 'aenderung', text: 't', von: 'm_timo', status: 'offen', erstellt: 'x', extra: 1 }, null] });
	assert.deepEqual(l, { code: 200, antwort: { ok: true, kommentare: [{ kommentar_id: 1, post_id: 'p_a', art: 'aenderung', text: 't', von: 'm_timo', status: 'offen', erstellt: 'x', erledigt_am: null }] } });
	assert.equal(K.antwort(li, { ok: false, fehler: 'relation "team_social_kommentare" does not exist', code: '42P01' }).code, 503);
	assert.equal(K.antwort(li, { ok: true, wert: null }).code, 502);
});

// Tests für team/n8n/social-kommentare.js. Start: node --test team/test/social-kommentare.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kommentarAnfrage, kommentarAntwort } from '../n8n/social-kommentare.js';

const timo = { mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' };
const claude = { mitglied_id: 'agent-claude', rolle: 'agent', status: 'aktiv', typ: 'agent' };

test('Kommentare: Zugang und Prüfung', () => {
  assert.equal(kommentarAnfrage(null, 'liste').code, 401);
  assert.equal(kommentarAnfrage({ ...timo, status: 'gesperrt' }, 'liste').code, 401);
  assert.equal(kommentarAnfrage(timo, 'loeschen').code, 400);
  assert.deepEqual(kommentarAnfrage(claude, 'liste'), { aktion: 'liste' }, 'Agent darf lesen');
  assert.equal(kommentarAnfrage(claude, 'speichern', { post_id: 'p_abc123', text: 'hallo' }).code, 403);
  assert.equal(kommentarAnfrage(timo, 'speichern', { post_id: "p_x'; drop", text: 'hallo' }).code, 400);
  assert.equal(kommentarAnfrage(timo, 'speichern', { post_id: 'p_mx31u4wl2f19e8', text: ' a ' }).code, 400);
  const r = kommentarAnfrage(timo, 'speichern', { post_id: 'p_mx31u4wl2f19e8', text: '  Bitte Karsten statt Kurt\r\n', aenderung: true });
  assert.deepEqual(r, { aktion: 'speichern', rpc: { p_post: 'p_mx31u4wl2f19e8', p_text: 'Bitte Karsten statt Kurt', p_aenderung: true, p_von: 'm_timo' } });
  assert.equal(kommentarAnfrage(timo, 'speichern', { post_id: 'p_abc123', text: 'x'.repeat(3000), aenderung: 'ja' }).rpc.p_text.length, 2000);
  assert.equal(kommentarAnfrage(timo, 'speichern', { post_id: 'p_abc123', text: 'nur Lob', aenderung: 'ja' }).rpc.p_aenderung, false, 'nur echtes true');
});

test('Kommentare: Antworten übersetzen', () => {
  assert.deepEqual(kommentarAntwort('speichern', { ok: true, kommentar_id: 5, status: 'In Arbeit' }), { code: 200, antwort: { ok: true, kommentar_id: 5, status: 'In Arbeit' } });
  assert.deepEqual(kommentarAntwort('speichern', { code: 'P0001', message: 'Beitrag nicht gefunden.' }), { code: 400, antwort: { ok: false, fehler: 'Beitrag nicht gefunden.' } });
  assert.equal(kommentarAntwort('speichern', {}).code, 502);
  const l = kommentarAntwort('liste', [{ kommentar_id: 1, post_id: 'p_a', art: 'aenderung', text: 't', von: 'm_timo', status: 'offen', erstellt: 'x' }, null]);
  assert.equal(l.antwort.kommentare.length, 1);
  assert.equal(kommentarAntwort('liste', { message: 'relation does not exist' }).code, 502);
});

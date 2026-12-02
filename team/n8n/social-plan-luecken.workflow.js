// SOCIAL: Plan & Änderungen (intern, Claude). Inaktiv, nur über n8n-MCP (execute_workflow, executionMode manual).
// Body { "aktion": "luecken", "tage": 14, "abstand": 2 }   → freie Instagram-Plätze (social_plan_luecken)
// Body { "aktion": "aenderungen" }                         → offene Änderungswünsche aus dem Portal-Kalender (social_aenderungen_offen)
// Body { "aktion": "umsetzen", "post_id", "felder": { text, hook, hashtags, medien, thema, quelle, format, datum, uhrzeit }, "antwort" }
//                                                          → Beitrag ersetzen, wieder „Zur Freigabe“, Wünsche erledigt (social_aenderung_umsetzen)
// Ergebnis im Knoten „Antwort“. SQL: supabase/team_social_freigabe.sql und team_social_kommentare.sql. Nie „Geplant“.
import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const supabaseCred = { supabaseApi: { id: 'NpKrSLYxAsarf8ar', name: 'Supabase account' } };

export const JS_EINGANG = `let b = $input.first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
const a = String(b.aktion || 'luecken');
const zahl = (v, min, max, d) => { const n = parseInt(v, 10); return isNaN(n) ? d : Math.min(max, Math.max(min, n)); };
if (a === 'aenderungen') return [{ json: { aktion: a, fn: 'social_aenderungen_offen', rpc: {} } }];
if (a === 'umsetzen') {
  const id = String(b.post_id || '');
  if (!/^p_[A-Za-z0-9_]{3,40}$/.test(id)) throw new Error('post_id fehlt oder ist ungültig.');
  const erlaubt = ['thema', 'hook', 'text', 'hashtags', 'medien', 'quelle', 'format', 'datum', 'uhrzeit'];
  const f = {}; const q = b.felder && typeof b.felder === 'object' ? b.felder : {};
  for (const k of erlaubt) if (q[k] !== undefined && q[k] !== null) f[k] = String(q[k]);
  return [{ json: { aktion: a, fn: 'social_aenderung_umsetzen', rpc: { p_post: id, p_felder: f, p_antwort: String(b.antwort || '').slice(0, 2000), p_von: 'agent-claude' } } }];
}
return [{ json: { aktion: 'luecken', fn: 'social_plan_luecken', rpc: { p_tage: zahl(b.tage, 1, 31, 14), p_abstand: zahl(b.abstand, 1, 7, 2) } } }];`;
export const JS_ANTWORT = `const a = $('Eingang prüfen').first().json.aktion;
const alle = $input.all().map(i => i.json);
const r = alle[0] || {};
if (a === 'aenderungen') {
  const fehler = alle.length === 1 && !r.post_id && (r.message || r.error);
  const liste = fehler ? [] : alle.filter(x => x && x.post_id);
  return [{ json: { ok: !fehler, aktion: a, aenderungen: liste, fehler: fehler || null } }];
}
if (a === 'umsetzen') return [{ json: { ok: r.ok === true, aktion: a, ergebnis: r, fehler: r.message || r.error || null } }];
return [{ json: { ok: Array.isArray(r.luecken), aktion: a, heute: r.heute || null, luecken: r.luecken || [], geplant: r.geplant ?? null, zur_freigabe: r.zur_freigabe ?? null, fehler: r.message || r.error || null } }];`;

const eingang = trigger({
  type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'Plan von Claude', parameters: { httpMethod: 'POST', path: 'social-plan-luecken-intern', responseMode: 'lastNode', options: {} }, position: [0, 0] },
  output: [{ body: { aktion: 'luecken', tage: 14, abstand: 2 } }]
});
const pruefen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Eingang prüfen', parameters: { mode: 'runOnceForAllItems', jsCode: JS_EINGANG }, position: [240, 0] }, output: [{ aktion: 'luecken', fn: 'social_plan_luecken', rpc: { p_tage: 14, p_abstand: 2 } }] });
const lesen = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.5,
  config: {
    name: 'Lücken lesen',
    parameters: {
      method: 'POST', url: expr('https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/rpc/{{ $json.fn }}'),
      authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi',
      sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json.rpc) }}'),
      options: { timeout: 20000, response: { response: { neverError: true } } }
    },
    credentials: supabaseCred, alwaysOutputData: true, position: [480, 0]
  },
  output: [{ heute: '2026-11-30', luecken: [] }]
});
const antwort = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Antwort', parameters: { mode: 'runOnceForAllItems', jsCode: JS_ANTWORT }, position: [720, 0] }, output: [{ ok: true }] });

export default workflow('social-plan-luecken', 'SOCIAL: Plan & Änderungen (intern, Claude)', { executionOrder: 'v1' })
  .add(eingang).to(pruefen).to(lesen).to(antwort);

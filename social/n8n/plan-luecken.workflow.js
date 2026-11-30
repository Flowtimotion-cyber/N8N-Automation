// SOCIAL: Plan-Lücken lesen (intern, Claude). Inaktiv, nur über n8n-MCP (execute_workflow, executionMode manual).
// Liefert die freien Instagram-Plätze der nächsten Tage im Takt „jeden 2. Tag“ (supabase/team_social_freigabe.sql →
// social_plan_luecken). Die tägliche Content-Aufgabe füllt damit immer die nächsten 14 Tage.
// Body: { "tage": 14, "abstand": 2 } (beides optional). Ergebnis im Knoten „Antwort“: { luecken: [{datum, format, uhrzeit}], geplant, zur_freigabe }.
import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const supabaseCred = { supabaseApi: { id: 'NpKrSLYxAsarf8ar', name: 'Supabase account' } };

const eingang = trigger({
  type: 'n8n-nodes-base.webhook', version: 2.1,
  config: { name: 'Plan von Claude', parameters: { httpMethod: 'POST', path: 'social-plan-luecken-intern', responseMode: 'lastNode', options: {} }, position: [0, 0] },
  output: [{ body: { tage: 14, abstand: 2 } }]
});
const pruefen = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Eingang prüfen',
    parameters: { mode: 'runOnceForAllItems', jsCode: "let b = $input.first().json.body || {};\nif (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }\nconst zahl = (v, min, max, d) => { const n = parseInt(v, 10); return isNaN(n) ? d : Math.min(max, Math.max(min, n)); };\nreturn [{ json: { p_tage: zahl(b.tage, 1, 31, 14), p_abstand: zahl(b.abstand, 1, 7, 2) } }];" },
    position: [240, 0]
  },
  output: [{ p_tage: 14, p_abstand: 2 }]
});
const lesen = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.5,
  config: {
    name: 'Lücken lesen',
    parameters: {
      method: 'POST', url: 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/rpc/social_plan_luecken',
      authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi',
      sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr('{{ JSON.stringify($json) }}'),
      options: { timeout: 20000 }
    },
    credentials: supabaseCred, position: [480, 0]
  },
  output: [{ heute: '2026-11-30', luecken: [{ datum: '2026-12-07', format: 'Feed', uhrzeit: '18:30' }], geplant: 1, zur_freigabe: 2 }]
});
const antwort = node({
  type: 'n8n-nodes-base.code', version: 2,
  config: {
    name: 'Antwort',
    parameters: { mode: 'runOnceForAllItems', jsCode: "const r = $input.first().json || {};\nreturn [{ json: { ok: Array.isArray(r.luecken), heute: r.heute || null, luecken: r.luecken || [], geplant: r.geplant ?? null, zur_freigabe: r.zur_freigabe ?? null, fehler: r.message || r.error || null } }];" },
    position: [720, 0]
  },
  output: [{ ok: true, luecken: [] }]
});

export default workflow('social-plan-luecken', 'SOCIAL: Plan-Lücken lesen (intern, Claude)', { executionOrder: 'v1' })
  .add(eingang).to(pruefen).to(lesen).to(antwort);

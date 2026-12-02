// Baut die n8n-SDK-Datei für „TEAM: Social-Kommentare (Portal)“ (Webhook team-social-kommentare).
// Start: node team/n8n/bauen-social-kommentare.mjs → team/n8n/social-kommentare.workflow.gen.js
// Logik: team/n8n/social-kommentare.js (getestet), SQL: supabase/team_social_kommentare.sql.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const hier = dirname(fileURLToPath(import.meta.url));
const LIB = readFileSync(join(hier, 'social-kommentare.js'), 'utf8').replace(/^export /gm, '');
const SUPA = 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/';

const JS_EINGANG = `let b = $('Kommentar-API').first().json.body || {};
if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
const t = String(b.token || '');
return [{ json: { token: /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig', aktion: String(b.aktion || ''), daten: (b.daten && typeof b.daten === 'object') ? b.daten : {} } }];`;
const JS_ANFRAGE = `${LIB}
const E = $('Eingang').first().json;
const ich = E.token === 'ungueltig' ? null : ($('Mitglied prüfen').all().map(i => i.json).find(m => m && m.mitglied_id) || null);
return [{ json: kommentarAnfrage(ich, E.aktion, E.daten) }];`;
const JS_LISTE = `${LIB}
const alle = $input.all().map(i => i.json);
// Supabase liefert ein Array; n8n macht daraus Einträge. Leere Liste → ein leerer Eintrag. Fehler → { message }.
const r = alle.length === 1 && !alle[0].post_id ? (alle[0].message || alle[0].error ? alle[0] : []) : alle;
return [{ json: kommentarAntwort('liste', r) }];`;
const JS_GESPEICHERT = `${LIB}
return [{ json: kommentarAntwort('speichern', $input.first().json) }];`;

const sdk = `// GENERIERT von team/n8n/bauen-social-kommentare.mjs – nicht von Hand ändern.
// TEAM: Social-Kommentare (Portal). Webhook team-social-kommentare, aufgerufen vom Team-Portal (Social Media → Kalender).
// Aktionen: liste (alle), speichern (Menschen; mit aenderung=true geht der Beitrag auf „In Arbeit“).
import { workflow, node, trigger, switchCase, expr } from '@n8n/workflow-sdk';

const supabaseCred = { supabaseApi: { id: 'NpKrSLYxAsarf8ar', name: 'Supabase account' } };
const LIB = ${JSON.stringify(LIB)};

const api = trigger({ type: 'n8n-nodes-base.webhook', version: 2.1, config: { name: 'Kommentar-API', parameters: { httpMethod: 'POST', path: 'team-social-kommentare', responseMode: 'responseNode', options: { allowedOrigins: 'https://flowtimotion-cyber.github.io' } }, position: [0, 200] }, output: [{ body: { token: 'abc', aktion: 'liste', daten: {} } }] });
const eingang = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Eingang', parameters: { mode: 'runOnceForAllItems', jsCode: ${JSON.stringify(JS_EINGANG)} }, position: [220, 200] }, output: [{ token: 'abc', aktion: 'liste', daten: {} }] });
const mitglied = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Mitglied prüfen', parameters: { method: 'GET', url: expr("${SUPA}team_mitglieder?select=mitglied_id,name,rolle,status,typ&token=eq.{{ $json.token }}"), authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi', options: { timeout: 15000 } }, credentials: supabaseCred, executeOnce: true, alwaysOutputData: true, onError: 'continueRegularOutput', position: [440, 200] }, output: [{ mitglied_id: 'm_timo', rolle: 'admin', status: 'aktiv', typ: 'mensch' }] });
const anfrage = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Anfrage prüfen', parameters: { mode: 'runOnceForAllItems', jsCode: LIB + ${JSON.stringify(JS_ANFRAGE.slice(LIB.length))} }, position: [660, 200] }, output: [{ aktion: 'liste' }] });
const wasTun = switchCase({ version: 3.2, config: { name: 'Was tun?', parameters: { rules: { values: [${['liste', 'speichern', 'fehler'].map(k => `{ outputKey: '${k}', conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict' }, conditions: [{ leftValue: expr('{{ $json.aktion }}'), operator: { type: 'string', operation: 'equals' }, rightValue: '${k}' }], combinator: 'and' } }`).join(', ')}] } }, position: [880, 200] } });
const liste = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Kommentare laden', parameters: { method: 'POST', url: '${SUPA}rpc/social_kommentare_liste', authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '{}', options: { timeout: 20000, response: { response: { neverError: true } } } }, credentials: supabaseCred, executeOnce: true, alwaysOutputData: true, position: [1100, 60] }, output: [{ post_id: 'p_a', kommentar_id: 1 }] });
const listeAntwort = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Liste melden', parameters: { mode: 'runOnceForAllItems', jsCode: LIB + ${JSON.stringify(JS_LISTE.slice(LIB.length))} }, position: [1320, 60] }, output: [{ code: 200, antwort: { ok: true } }] });
const speichern = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: 'Kommentar speichern', parameters: { method: 'POST', url: '${SUPA}rpc/social_kommentar_speichern', authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi', sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: expr("{{ JSON.stringify($('Anfrage prüfen').first().json.rpc) }}"), options: { timeout: 20000, response: { response: { neverError: true } } } }, credentials: supabaseCred, executeOnce: true, alwaysOutputData: true, position: [1100, 220] }, output: [{ ok: true, kommentar_id: 1, status: 'In Arbeit' }] });
const gespeichert = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Speichern melden', parameters: { mode: 'runOnceForAllItems', jsCode: LIB + ${JSON.stringify(JS_GESPEICHERT.slice(LIB.length))} }, position: [1320, 220] }, output: [{ code: 200, antwort: { ok: true } }] });
const antwort = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: 'Antwort senden', parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: expr('{{ $json.code }}') } }, position: [1540, 200] } });

export default workflow('team-social-kommentare', 'TEAM: Social-Kommentare (Portal)', { executionOrder: 'v1' })
  .add(api).to(eingang).to(mitglied).to(anfrage)
  .to(wasTun
    .onCase(0, liste.to(listeAntwort).to(antwort))
    .onCase(1, speichern.to(gespeichert).to(antwort))
    .onCase(2, antwort));
`;
writeFileSync(join(hier, 'social-kommentare.workflow.gen.js'), sdk);
console.log('geschrieben: team/n8n/social-kommentare.workflow.gen.js', sdk.length, 'Zeichen');

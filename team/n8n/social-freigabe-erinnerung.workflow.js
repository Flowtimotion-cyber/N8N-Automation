// SOCIAL: Freigabe-Erinnerung täglich (Momentum). Täglich 08:31 (Europe/Berlin).
// Ruft supabase/team_social_freigabe.sql → social_freigabe_erinnern(3) auf: Instagram-Beiträge „Zur Freigabe“, deren Termin
// in den nächsten 3 Tagen liegt, bekommen eine Portal-Aufgabe „Social Media freigeben …“ (Prio 1) für die Admins.
// Die WhatsApp-Nachricht kommt über den bestehenden Weg (Aufgabe → kom_benachrichtigungen → Vorlage „neue_aufgabe“).
// Erledigte Erinnerungen schließt die Funktion selbst.
import { workflow, node, trigger } from '@n8n/workflow-sdk';

const supabaseCred = { supabaseApi: { id: 'NpKrSLYxAsarf8ar', name: 'Supabase account' } };

const taeglich = trigger({
  type: 'n8n-nodes-base.scheduleTrigger', version: 1.3,
  config: { name: 'Täglich 08:31', parameters: { rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 8, triggerAtMinute: 31 }] } }, position: [0, 0] },
  output: [{}]
});
const manuell = trigger({
  type: 'n8n-nodes-base.manualTrigger', version: 1,
  config: { name: 'Manuell testen', position: [0, 200] },
  output: [{}]
});
const erinnern = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.5,
  config: {
    name: 'Freigaben prüfen und erinnern',
    parameters: {
      method: 'POST', url: 'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/rpc/social_freigabe_erinnern',
      authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi',
      sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: '{ "p_tage": 3 }',
      options: { timeout: 20000 }
    },
    credentials: supabaseCred, retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, position: [260, 100]
  },
  output: [{ heute: '2026-12-01', erinnert: 1, aufgaben: ['a_sfrei_20261201083100_m_timo'], geschlossen: 0, frist: '2026-12-02' }]
});

export default workflow('social-freigabe-erinnerung', 'SOCIAL: Freigabe-Erinnerung täglich (Momentum)', { timezone: 'Europe/Berlin', executionOrder: 'v1' })
  .add(taeglich).to(erinnern)
  .add(manuell).to(erinnern);

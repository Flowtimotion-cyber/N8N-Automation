// Testaufrufe an die Karsten-Brücke der PostgreSQL-Variante (Webhook vertrieb-reaktivierung-antwort-pg), Testliste Abschnitt R.
// Spielt den GoHighLevel-Workflow „Reaktivierung: Antwort → Karsten“ nach. Das TEST-Secret liegt nur lokal in
// team/server/reakt-test.hide.json (legt npm run team:bauen-reaktivierung-antwort an; nie im Repo, nicht das echte Secret).
//
//   node team/server/reakt-test.mjs <vorname> <betrieb> <tags> <kontakt_id>        Aufruf wie GoHighLevel (Felder unter customData)
//   node team/server/reakt-test.mjs falsch                                          Aufruf mit falschem Secret (erwartet 401)
//   … --verteiler     an die feste Adresse vertrieb-reaktivierung-antwort (Verteiler, Gruppe D) statt an …-pg
// Beispiel: node team/server/reakt-test.mjs Testlead "Test GmbH" reakt_2026-12_s1 TEST_R1
import { readFileSync } from 'node:fs';
import { TEST_SECRET_DATEI, VARIANTEN } from '../n8n/bauen-reaktivierung-antwort.mjs';

const VERTEILER = process.argv.includes('--verteiler');
const ZIEL = 'https://n8n.hm-storage.de/webhook/' + (VERTEILER ? 'vertrieb-reaktivierung-antwort' : VARIANTEN.postgre.webhook);
const [art, ...rest] = process.argv.slice(2).filter(x => x !== '--verteiler');
if (VERTEILER) console.log('über den Verteiler:', ZIEL);
if (!art) {
	console.log('Aufruf: node team/server/reakt-test.mjs <vorname> <betrieb> <tags> <kontakt_id>   |   node team/server/reakt-test.mjs falsch');
	process.exit(1);
}
const secret = art === 'falsch' ? 'falsches-secret' : JSON.parse(readFileSync(TEST_SECRET_DATEI, 'utf8')).secret;
const [vorname, betrieb, tags, kontakt_id] = art === 'falsch' ? ['Test', 'Test', 'reakt_2026-12_s1', 'TEST_FALSCH'] : [art, ...rest];
const body = { customData: { vorname, betrieb, tags: tags || '', kontakt_id: kontakt_id || '' } };
const r = await fetch(ZIEL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reakt-secret': secret }, body: JSON.stringify(body) });
console.log(r.status, await r.text());

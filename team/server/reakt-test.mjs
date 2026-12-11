// Testaufrufe an die Karsten-Brücke der PostgreSQL-Variante (Webhook vertrieb-reaktivierung-antwort-pg), Testliste Abschnitt R.
// Spielt den GoHighLevel-Workflow „Reaktivierung: Antwort → Karsten“ nach. Die Secrets liegen nur lokal in
// team/server/reakt-test.hide.json (nie im Repo): „secret“ = TEST-Secret (legt npm run team:bauen-reaktivierung-antwort an),
// „secret1“ = echtes Secret. Welches n8n annimmt, steht in Portal_Einstellungen, Zeile GHL_SECRET.
//
//   node team/server/reakt-test.mjs <vorname> <betrieb> <tags> <kontakt_id>        Aufruf wie GoHighLevel (Felder unter customData)
//   node team/server/reakt-test.mjs falsch                                          Aufruf mit falschem Secret (erwartet 401)
//   … --verteiler     an die feste Adresse vertrieb-reaktivierung-antwort (Verteiler, Gruppe D) statt an …-pg
//   … --secret <name> mit diesem Secret aus reakt-test.hide.json senden (Vorgabe: secret = TEST-Secret)
// Beispiel: node team/server/reakt-test.mjs Testlead "Test GmbH" reakt_2026-12_s1 TEST_R1
import { readFileSync } from 'node:fs';
import { TEST_SECRET_DATEI, VARIANTEN } from '../n8n/bauen-reaktivierung-antwort.mjs';

const argv = process.argv.slice(2);
const VERTEILER = argv.includes('--verteiler');
const iSecret = argv.indexOf('--secret');
const SECRET_NAME = iSecret >= 0 ? argv[iSecret + 1] : 'secret';
if (iSecret >= 0) argv.splice(iSecret, 2);
const ZIEL = 'https://n8n.hm-storage.de/webhook/' + (VERTEILER ? 'vertrieb-reaktivierung-antwort' : VARIANTEN.postgre.webhook);
const [art, ...rest] = argv.filter(x => x !== '--verteiler');
if (VERTEILER) console.log('über den Verteiler:', ZIEL);
if (!art) {
	console.log('Aufruf: node team/server/reakt-test.mjs <vorname> <betrieb> <tags> <kontakt_id>   |   node team/server/reakt-test.mjs falsch');
	process.exit(1);
}
const SECRETS = JSON.parse(readFileSync(TEST_SECRET_DATEI, 'utf8'));
if (art !== 'falsch' && !SECRETS[SECRET_NAME]) {
	console.log('Kein Secret „' + SECRET_NAME + '“ in team/server/reakt-test.hide.json (vorhanden: ' + Object.keys(SECRETS).join(', ') + ')');
	process.exit(1);
}
if (iSecret >= 0) console.log('mit Secret:', SECRET_NAME);
const secret = art === 'falsch' ? 'falsches-secret' : SECRETS[SECRET_NAME];
const [vorname, betrieb, tags, kontakt_id] = art === 'falsch' ? ['Test', 'Test', 'reakt_2026-12_s1', 'TEST_FALSCH'] : [art, ...rest];
const body = { customData: { vorname, betrieb, tags: tags || '', kontakt_id: kontakt_id || '' } };
const r = await fetch(ZIEL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-reakt-secret': secret }, body: JSON.stringify(body) });
console.log(r.status, await r.text());

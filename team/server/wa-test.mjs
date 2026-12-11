// Testwerkzeug für die PostgreSQL-Variante der WhatsApp-Workflows A und B (Webhook wa-eingang-pg), Testliste Abschnitt P.
// Meta bleibt auf dem Supabase-Eingang wa-eingang; an wa-eingang-pg schickt nur dieses Skript, signiert mit einem eigenen TEST-App-Secret.
// Das Secret und das Verify-Token entstehen zufällig beim ersten Aufruf und liegen nur lokal in team/server/wa-test.hide.json
// (per .git/info/exclude ausgeschlossen); in der Datenbank stehen sie in portal_dev.kom_einstellungen, nie im Repo.
//
//   node team/server/wa-test.mjs sql                          → schreibt team/server/wa-test.hide.sql (Secret, Verify-Token, Bot-Wissen)
//        psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f team/server/wa-test.hide.sql
//   node team/server/wa-test.mjs verify                       → GET wie Meta beim Einrichten (Challenge zurück = ok)
//   node team/server/wa-test.mjs senden <nummer> <text> [name] [wamid] → Kundennachricht (Nummer nur Ziffern, z. B. 490000000001; wamid zum Doppeltschicken)
//   node team/server/wa-test.mjs status <wamid> <status>      → Statusmeldung (sent, delivered, read, failed)
//   node team/server/wa-test.mjs falsch <nummer> <text>       → Nachricht mit falscher Signatur (erwartet: 401)
//   … --verteiler                                           → statt an wa-eingang-pg an die feste Adresse wa-eingang (Verteiler, Gruppe D):
//        bei Wahl postgre landet die Nachricht in wa-eingang-pg; bei Wahl supabase geht sie an wa-eingang-sb (TEST-Signatur → 401,
//        solange Supabase gesperrt ist: Fehler 500 aus der Signaturprüfung)
// Git Bash unter Windows macht aus "/kunde" einen Pfad: dort vorher export MSYS_NO_PATHCONV=1 (PowerShell braucht das nicht).
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { PNID } from '../n8n/bauen-wa-inbox.mjs';
import { WABA } from '../n8n/bauen-wa-team.mjs';
import { C_WhatsAppWissen } from '../n8n/C_WhatsAppWissen.js';

const hier = dirname(fileURLToPath(import.meta.url));
const VERTEILER = process.argv.includes('--verteiler');
const ZIEL = 'https://n8n.hm-storage.de/webhook/' + (VERTEILER ? 'wa-eingang' : 'wa-eingang-pg');
const DATEI = join(hier, 'wa-test.hide.json');

function zugang() {
	if (!existsSync(DATEI)) {
		writeFileSync(DATEI, JSON.stringify({ secret: 'test-' + randomBytes(24).toString('hex'), verify: 'test-' + randomBytes(12).toString('hex') }, null, '\t') + '\n');
		console.log('neu angelegt: team/server/wa-test.hide.json (TEST-Secret und Verify-Token)');
	}
	return JSON.parse(readFileSync(DATEI, 'utf8'));
}

// SQL-Text sicher einbetten (Dollar-Quoting mit eigenem Begrenzer)
const sqlText = s => { let t = 'w'; while (s.includes('$' + t + '$')) t += 'w'; return '$' + t + '$' + s + '$' + t + '$'; };
const lies = p => readFileSync(join(hier, '..', '..', p), 'utf8').replace(/\r\n/g, '\n');

const webhook = value => ({ object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: '49000', phone_number_id: PNID }, ...value } }] }] });

async function post(body, signaturOk = true) {
	const roh = JSON.stringify(body);
	const sig = 'sha256=' + createHmac('sha256', signaturOk ? zugang().secret : 'falsch').update(roh).digest('hex');
	const r = await fetch(ZIEL, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body: roh });
	console.log('HTTP', r.status, (await r.text()).slice(0, 200));
}

const [befehl, ...a] = process.argv.slice(2).filter(x => x !== '--verteiler');
if (VERTEILER) console.log('über den Verteiler:', ZIEL);
if (befehl === 'sql') {
	const z = zugang();
	// Prompt und Wissen so zugeschnitten wie im Workflow „KOM: Bot-Wissen laden“ (ohne Hinweise für Menschen und ohne Quellen)
	const bot = C_WhatsAppWissen.zeilen(lies('kommunikation/agent/systemprompt.md'), lies('kommunikation/agent/wissen.md'), Date.now()).zeilen;
	const werte = [['wa_app_secret', z.secret], ['wa_verify_token', z.verify], ...bot.map(b => [b.schluessel, b.wert])];
	const sql = `-- ERZEUGT von team/server/wa-test.mjs – enthält das TEST-Secret, nicht weitergeben, nur für portal_dev.
-- psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f team/server/wa-test.hide.sql
insert into kom_einstellungen (schluessel, wert, geaendert) values
${werte.map(([k, w]) => '\t(' + sqlText(k) + ', ' + sqlText(w) + ', now())').join(',\n')}
on conflict (schluessel) do update set wert = excluded.wert, geaendert = now();
select schluessel, length(wert) as zeichen from kom_einstellungen where schluessel like 'wa\\_%' order by 1;
`;
	writeFileSync(join(hier, 'wa-test.hide.sql'), sql);
	console.log('geschrieben: team/server/wa-test.hide.sql (' + werte.map(([k, w]) => k + ' ' + w.length + ' Zeichen').join(', ') + ')');
} else if (befehl === 'verify') {
	const ok = await fetch(ZIEL + '?hub.mode=subscribe&hub.verify_token=' + encodeURIComponent(zugang().verify) + '&hub.challenge=12345');
	console.log('richtiges Token: HTTP', ok.status, await ok.text(), '(erwartet 200 12345)');
	const nein = await fetch(ZIEL + '?hub.mode=subscribe&hub.verify_token=falsch&hub.challenge=12345');
	console.log('falsches Token:  HTTP', nein.status, '(erwartet 403)');
} else if ((befehl === 'senden' || befehl === 'falsch') && a[0] && a[1]) {
	const wa = String(a[0]).replace(/\D/g, '');
	const id = a[3] || 'wamid.test.' + Date.now();
	console.log('Nachricht', id, 'von', wa);
	await post(webhook({ contacts: [{ profile: { name: a[2] || 'Test ' + wa.slice(-2) }, wa_id: wa }], messages: [{ from: wa, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: a[1] } }] }), befehl === 'senden');
} else if (befehl === 'status' && a[0] && a[1]) {
	await post(webhook({ statuses: [{ id: a[0], status: a[1], timestamp: String(Math.floor(Date.now() / 1000)), recipient_id: '490000000001' }] }));
} else {
	console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter(z => z.startsWith('//')).slice(0, 14).join('\n'));
	process.exitCode = 1;
}

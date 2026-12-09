// Überträgt die Datenbank-Wahl aus der lokalen docs/team/konfig.js (DATENBANK) nach n8n (Datentabelle Portal_Einstellungen) über den
// Workflow „PORTAL: Datenbank-Wahl setzen“ (team/n8n/bauen-datenbank-wahl.mjs). Danach läuft in n8n von jedem Workflow mit zwei
// Varianten nur noch die gewählte (Weiche C_DataBaseKnoten.weiche / C_DatenbankWahl), auch beim Handstart.
//
//	npm run team:datenbank-wahl              Wahl aus konfig.js setzen
//	npm run team:datenbank-wahl -- zeigen    nur anzeigen, was n8n gerade hat
//
// Das Geheimwort liegt nur lokal in team/server/datenbank-wahl.hide.json (entsteht beim ersten Bau des Workflows) und in n8n.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { geheimwort, WEBHOOK } from '../n8n/bauen-datenbank-wahl.mjs';

const KONFIG = runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8') + '\n;teamPortalKonfig()');
const ziel = KONFIG.n8n.webhookBasis + WEBHOOK;
const nurZeigen = process.argv[2] === 'zeigen';
const wert = KONFIG.n8n.datenbank;

const r = await fetch(ziel, {
	method: 'POST',
	headers: { 'content-type': 'application/json', 'x-wahl-geheim': geheimwort() },
	body: JSON.stringify(nurZeigen ? {} : { wert })
});
const text = await r.text();
let a = null;
try { a = JSON.parse(text); } catch { /* keine JSON-Antwort */ }
if (!r.ok || !a || !a.ok) {
	console.error('Fehler: HTTP ' + r.status + ' ' + text.slice(0, 300));
	if (r.status === 404) console.error('Ist „PORTAL: Datenbank-Wahl setzen“ in n8n importiert und veröffentlicht?');
	process.exitCode = 1;
} else if (nurZeigen) {
	console.log('n8n: ' + (a.jetzt || '(keine Wahl)') + '   konfig.js: ' + wert + (a.jetzt === wert ? '' : '   ⚠ weicht ab'));
} else {
	console.log('n8n: ' + (a.bisher || '(keine Wahl)') + ' → ' + a.jetzt + (a.bisher === a.jetzt ? ' (unverändert)' : ''));
}

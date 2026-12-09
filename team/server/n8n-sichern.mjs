// Sichert alle Workflows der n8n-Instanz über die n8n-API (lokal auf dem PC, nicht auf dem Server):
//   - vollständig (mit Testdaten, ungeschwärzt) nach D:\My\HM\n8n-Sicherung\ (außerhalb des Repos; Ort: „voll“ in der .hide-Datei)
//   - die Workflows des Team-Portals, der Kurse und von Momentum zusätzlich GESCHWÄRZT ins Repo nach n8n-sicherung/
//     (Einordnung und Schwärzen: team/server/C_N8nSicherung.js)
//
//	npm run team:n8n-sichern
//
// Zugang: team/server/n8n-api.hide.json (nur lokal, nie einchecken) { "basis": "https://n8n.hm-storage.de", "schluessel": "…",
// "voll": "D:/My/HM/n8n-Sicherung" }. Den Schlüssel erzeugt man in n8n: Settings → n8n API → [Create an API key].
// Fehlt die Datei, legt das Skript sie mit leerem Schlüssel an.
//
// Je Workflow eine Datei <id>.json; INHALT.md listet Name, ID, Status und Stand. Dateien von Workflows, die es nicht mehr gibt,
// werden entfernt. Der Bericht der Schwärzungen (ohne Werte) steht in n8n-sicherung/SCHWAERZUNGEN.md: vor dem Commit durchsehen.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { C_N8nSicherung } from './C_N8nSicherung.js';

const hier = dirname(fileURLToPath(import.meta.url));
const ZUGANG = join(hier, 'n8n-api.hide.json');
const REPO_ZIEL = join(hier, '..', '..', 'n8n-sicherung');
// E-Mail-Adressen, die schon öffentlich sind (Kursseiten, Repo) und darum in der Repo-Sicherung bleiben; alle anderen werden geschwärzt
const OEFFENTLICHE_ADRESSEN = ['hermetikm@gmail.com', 'info@momentum-ki-akademie.de'];

if (!existsSync(ZUGANG)) {
	writeFileSync(ZUGANG, JSON.stringify({ basis: 'https://n8n.hm-storage.de', schluessel: '', voll: 'D:/My/HM/n8n-Sicherung' }, null, '\t') + '\n');
	console.error('angelegt: team/server/n8n-api.hide.json – bitte den API-Schlüssel eintragen (n8n: Settings → n8n API → Create an API key)');
	process.exit(1);
}
const zugang = JSON.parse(readFileSync(ZUGANG, 'utf8'));
if (!zugang.schluessel) {
	console.error('Fehler: In team/server/n8n-api.hide.json fehlt der API-Schlüssel („schluessel“).');
	process.exit(1);
}
const VOLL_ZIEL = zugang.voll || 'D:/My/HM/n8n-Sicherung';

// alle Workflows holen (seitenweise)
async function alleWorkflows() {
	const liste = [];
	let cursor = '';
	do {
		const url = zugang.basis.replace(/\/$/, '') + '/api/v1/workflows?limit=100' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
		const r = await fetch(url, { headers: { 'X-N8N-API-KEY': zugang.schluessel, accept: 'application/json' } });
		if (!r.ok) throw new Error('n8n-API: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 300));
		const a = await r.json();
		liste.push(...a.data);
		cursor = a.nextCursor || '';
	} while (cursor);
	return liste.sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

// bekannte Geheimnisse aus allen lokalen *.hide.*-Textdateien
function bekannteGeheimnisse() {
	const texte = readdirSync(hier).filter(f => /\.hide\.(json|txt|conf|sh|sql)$/.test(f) || /\.hide$/.test(f)).map(f => readFileSync(join(hier, f), 'utf8'));
	return C_N8nSicherung.bekannteAus(texte);
}

// Ordner schreiben: <id>.json je Workflow, alte Dateien weg, INHALT.md
function schreiben(ziel, eintraege, titel) {
	mkdirSync(ziel, { recursive: true });
	const ids = new Set(eintraege.map(e => e.wf.id + '.json'));
	for (const f of readdirSync(ziel)) if (/^[A-Za-z0-9]{16}\.json$/.test(f) && !ids.has(f)) rmSync(join(ziel, f));
	for (const e of eintraege) writeFileSync(join(ziel, e.wf.id + '.json'), JSON.stringify(e.wf, null, '\t') + '\n');
	const zeilen = eintraege.map(e => '| ' + e.wf.name.replace(/\|/g, '\\|') + ' | `' + e.wf.id + '` | ' + (e.wf.isArchived ? 'archiviert' : e.wf.active ? 'aktiv' : '–') +
		' | ' + String(e.wf.updatedAt || '').slice(0, 10) + (e.funde !== undefined ? ' | ' + (e.funde.length || '') : '') + ' |');
	writeFileSync(join(ziel, 'INHALT.md'), '# ' + titel + '\n\nErzeugt von `team/server/n8n-sichern.mjs` (`npm run team:n8n-sichern`). Nicht von Hand ändern.\n\n' +
		'| Workflow | ID | Status | Stand' + (eintraege[0] && eintraege[0].funde !== undefined ? ' | geschwärzt' : '') + ' |\n|---|---|---|---' + (eintraege[0] && eintraege[0].funde !== undefined ? '|---' : '') + '|\n' +
		zeilen.join('\n') + '\n');
}

const workflows = await alleWorkflows();
const bekannte = bekannteGeheimnisse();

// vollständig (außerhalb des Repos)
schreiben(VOLL_ZIEL, workflows.map(w => ({ wf: C_N8nSicherung.form(w) })), 'n8n-Sicherung (vollständig, ungeschwärzt) – ' + new Date().toISOString().slice(0, 10));

// geschwärzt ins Repo
const repo = workflows.filter(w => C_N8nSicherung.insRepo(w.name)).map(w => {
	const { workflow, funde } = C_N8nSicherung.schwaerzen(C_N8nSicherung.form(w), bekannte, { oeffentlich: OEFFENTLICHE_ADRESSEN });
	return { wf: workflow, funde };
});
schreiben(REPO_ZIEL, repo, 'n8n-Workflows (Team-Portal, Kurse, Momentum), geschwärzt');
const bericht = repo.filter(e => e.funde.length).flatMap(e => e.funde.map(f => '| ' + e.wf.name.replace(/\|/g, '\\|') + ' | ' + String(f.knoten).replace(/\|/g, '\\|') + ' | `' + f.pfad + '` | ' + f.regel + ' |'));
writeFileSync(join(REPO_ZIEL, 'SCHWAERZUNGEN.md'), '# Geschwärzte Stellen\n\nErzeugt von `team/server/n8n-sichern.mjs`. Ersetzt durch `' + C_N8nSicherung.PLATZHALTER + '`; die Werte stehen nur in n8n ' +
	'und in der vollständigen Sicherung außerhalb des Repos. Vor dem Commit durchsehen, ob etwas fehlt.\n\n| Workflow | Knoten | Stelle | Regel |\n|---|---|---|---|\n' + [...new Set(bericht)].join('\n') + '\n');

console.log('vollständig: ' + workflows.length + ' Workflows → ' + VOLL_ZIEL);
console.log('ins Repo:    ' + repo.length + ' Workflows → n8n-sicherung/ (' + repo.filter(e => e.funde.length).length + ' mit Schwärzungen, siehe n8n-sicherung/SCHWAERZUNGEN.md)');
console.log('nicht im Repo (nur vollständige Sicherung): ' + workflows.filter(w => !C_N8nSicherung.insRepo(w.name)).map(w => w.name).join(' · '));

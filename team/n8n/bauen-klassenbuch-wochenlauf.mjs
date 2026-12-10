// Baut die PostgreSQL-Fassung von „Klassenbuch – Wochenlauf (Produktiv)“ (9YrBs3HL74iKWUpB).
// Start: npm run team:bauen-klassenbuch-wochenlauf
//
// Der Workflow liest Zoom-Anwesenheit und Notion und schreibt das Notion-Klassenbuch. An Supabase hingen nur zwei Leseknoten für die Spalte
// Dozent („Team-Zeiten lesen“, „Team-Mitglieder lesen“). Nur diese werden ersetzt:
//   Konfiguration → Team-Auftrag (C_KlassenbuchTeam über C_DataBase) → Team-Zeiten lesen / Team-Mitglieder lesen (Postgres) → Zusammenführen
// Alles andere bleibt wörtlich wie live. Weil der Live-Workflow Zoom-Konto und Namen enthält, kommt er NICHT ins (öffentliche) Repo:
//   - im Repo:  team/n8n/klassenbuch-team.postgre.workflow.gen.js – nur der Datenbankteil als eigener kleiner Workflow (getestet mit PGlite)
//   - lokal:    team/n8n/out/klassenbuch-wochenlauf.live.json (Live-Stand, git-ignoriert) → daraus, falls vorhanden:
//               team/n8n/out/klassenbuch-wochenlauf.postgre.workflow.json       (für das Umschalten; schreibt ins echte Notion!)
//               team/n8n/out/klassenbuch-wochenlauf.postgre-test.workflow.json  (zum Testen: ohne Zeitplan, Notion-Schreibknoten ausgeschaltet)
//               team/n8n/out/klassenbuch-wochenlauf.supabase.workflow.json      (Live-Fassung, nur um die Weiche ergänzt)
// Alle drei bekommen hinter den Auslösern die Datenbank-Weiche (C_DataBaseKnoten.weicheKnoten): Sie laufen nur, wenn die Datenbank-Wahl
// in n8n (npm run team:datenbank-wahl) zu ihrer Variante passt, auch beim Handstart; sonst enden sie still.
// Achtung: Die PostgreSQL-Fassung darf nicht neben der Live-Fassung vom 08.12.2026 (ohne Weiche) veröffentlicht sein – beide schrieben
// ins selbe Klassenbuch. Mit Weiche in beiden Fassungen läuft immer nur die gewählte.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const TEIL = { db: 'postgre', kennung: 'klassenbuch-team-pg', name: 'Klassenbuch – Team-Teil (PostgreSQL)', gen: 'klassenbuch-team.postgre.workflow.gen.js' };
export const LIVE = join(hier, 'out', 'klassenbuch-wochenlauf.live.json');
export const AUSGABE = { postgre: 'klassenbuch-wochenlauf.postgre.workflow.json', test: 'klassenbuch-wochenlauf.postgre-test.workflow.json', supabase: 'klassenbuch-wochenlauf.supabase.workflow.json' };
// Die ersetzten Knoten (Supabase) und die Knoten, die im Test ausgeschaltet werden (schreiben ins echte Notion)
export const ERSETZT = ['Team-Zeiten lesen', 'Team-Mitglieder lesen'];
export const NOTION_SCHREIBEN = ['Klassenbuch aktualisieren', 'Klassenbuch anlegen', 'Kursgruppen ergänzen'];

const HILFEN = `// ===== Hilfen (team/n8n/bauen-klassenbuch-wochenlauf.mjs) =====
const KB = C_KlassenbuchTeam;`;

export const libFuer = ({ ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: TEIL.db, klassen: ['C_KlassenbuchTeam'], hilfen: HILFEN, ungetestetErlauben });

// Datenbankteil als eigener kleiner Workflow (Start: „Konfiguration“ wie im Klassenbuch-Workflow, hier als Handstart mit von/bis)
export function sdkBauen() {
	const LIB = libFuer();
	const js = `// Leseaufträge für die Spalte Dozent (Team-Zeiten der Woche, Mitglieder mit Rolle)
const k = $('Konfiguration').first().json;
return [{ json: KB.auftraege(dataBase, k.von, k.bis) }];`;
	return `// GENERIERT von team/n8n/bauen-klassenbuch-wochenlauf.mjs – nicht von Hand ändern.
// ${TEIL.name}: der Teil von „Klassenbuch – Wochenlauf (Produktiv)“, der das Team-Portal liest (Spalte Dozent).
// Datenbank: eigenes PostgreSQL über C_DataBase; Logik: team/n8n/C_KlassenbuchTeam.js.
import { workflow, node, trigger } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), im Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const konfiguration = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Konfiguration' } });
const auftrag = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: 'Team-Auftrag', parameters: { mode: 'runOnceForAllItems', jsCode: LIB + ${JSON.stringify('\n' + js)} } } });
const zeiten = ${C_DataBaseKnoten.db(TEIL.db, 'Team-Zeiten lesen', "$('Team-Auftrag').first().json.zeiten")};
const mitglieder = ${C_DataBaseKnoten.db(TEIL.db, 'Team-Mitglieder lesen', "$('Team-Auftrag').first().json.mitglieder")};

export default workflow('${TEIL.kennung}', '${TEIL.name}')
	.add(konfiguration).to(auftrag).to(zeiten)
	.add(auftrag).to(mitglieder);
`;
}

const AUSLOESER = /\.(scheduleTrigger|manualTrigger)$/;
const SPALTE = 224;

/**
 * Datenbank-Weiche hinter den Auslösern einbauen (n8n-JSON, ändert wf): Auslöser → Datenbank-Wahl lesen → Gewählte Variante? → bisheriges
 * Ziel (alle Auslöser müssen dasselbe Ziel haben). Alles rechts der Auslöser rückt um zwei Spalten nach rechts. kennung: 'supabase' | 'postgre'
 */
export function weicheEinbauen(wf, kennung) {
	const ausloeser = wf.nodes.filter(x => AUSLOESER.test(x.type));
	if (!ausloeser.length) throw new Error('bauen-klassenbuch-wochenlauf: keine Auslöser');
	const ziele = new Set(ausloeser.map(t => JSON.stringify((wf.connections[t.name] || { main: [[]] }).main[0])));
	if (ziele.size !== 1) throw new Error('bauen-klassenbuch-wochenlauf: Auslöser haben verschiedene Ziele');
	const xMax = Math.max(...ausloeser.map(t => t.position[0]));
	for (const x of wf.nodes) if (x.position[0] > xMax) x.position = [x.position[0] + 2 * SPALTE, x.position[1]];
	const y = Math.round(ausloeser.reduce((s, t) => s + t.position[1], 0) / ausloeser.length);
	const [lesen, pruefen] = C_DataBaseKnoten.weicheKnoten(kennung, ausloeser.map(t => t.name));
	Object.assign(lesen, { id: randomUUID(), position: [xMax + SPALTE, y] });
	Object.assign(pruefen, { id: randomUUID(), position: [xMax + 2 * SPALTE, y] });
	wf.nodes.push(lesen, pruefen);
	wf.connections[pruefen.name] = { main: [JSON.parse([...ziele][0])] };
	wf.connections[lesen.name] = { main: [[{ node: pruefen.name, type: 'main', index: 0 }]] };
	for (const t of ausloeser) wf.connections[t.name] = { main: [[{ node: lesen.name, type: 'main', index: 0 }]] };
	return wf;
}

/** Live-Workflow (n8n-JSON) → Supabase-Fassung: unverändert bis auf die Weiche (Name, Einstellungen, Knoten wie live). */
export function mitWeiche(live) {
	const wf = JSON.parse(JSON.stringify(live));
	delete wf.id; delete wf._quelle; delete wf.description;
	return weicheEinbauen(wf, 'supabase');
}

/**
 * Live-Workflow (n8n-JSON) → PostgreSQL-Fassung. teil: n8n-JSON des Datenbankteils (aus sdkBauen); test: Testfassung (ohne Zeitplan,
 * Notion-Schreibknoten aus, Name „TEST: …“). Prüft, dass der Live-Workflow noch so aussieht wie beim Umbau angenommen.
 */
export function umbauen(live, teil, { test = false } = {}) {
	const wf = JSON.parse(JSON.stringify(live));
	const fehlt = ['Konfiguration', 'Zusammenführen', 'Kursgruppen & Dozent', ...ERSETZT, ...NOTION_SCHREIBEN].filter(n => !wf.nodes.some(x => x.name === n));
	if (fehlt.length) throw new Error('bauen-klassenbuch-wochenlauf: Knoten fehlen im Live-Workflow: ' + fehlt.join(', '));
	for (const n of ERSETZT) {
		const k = wf.nodes.find(x => x.name === n);
		if (k.type !== 'n8n-nodes-base.httpRequest' || !/supabase/.test(k.parameters.url)) throw new Error('bauen-klassenbuch-wochenlauf: „' + n + '“ ist nicht mehr der Supabase-Leseknoten');
	}
	// Eingänge von Zusammenführen merken, Supabase-Knoten durch die Knoten des Datenbankteils ersetzen
	const eingang = {};
	for (const n of ERSETZT) eingang[n] = wf.connections[n].main[0].find(c => c.node === 'Zusammenführen').index;
	const alt = Object.fromEntries(ERSETZT.map(n => [n, wf.nodes.find(x => x.name === n)]));
	wf.nodes = wf.nodes.filter(x => !ERSETZT.includes(x.name));
	const konf = wf.nodes.find(x => x.name === 'Konfiguration');
	for (const name of ['Team-Auftrag', ...ERSETZT]) {
		const k = JSON.parse(JSON.stringify(teil.nodes.find(x => x.name === name)));
		k.id = randomUUID();
		k.position = name === 'Team-Auftrag' ? [konf.position[0] + 208, alt[ERSETZT[0]].position[1] + 80] : [alt[name].position[0] + 208, alt[name].position[1]];
		wf.nodes.push(k);
	}
	const konfAus = wf.connections['Konfiguration'].main[0].filter(c => !ERSETZT.includes(c.node));
	wf.connections['Konfiguration'].main[0] = konfAus.concat([{ node: 'Team-Auftrag', type: 'main', index: 0 }]);
	wf.connections['Team-Auftrag'] = { main: [ERSETZT.map(n => ({ node: n, type: 'main', index: 0 }))] };
	for (const n of ERSETZT) wf.connections[n] = { main: [[{ node: 'Zusammenführen', type: 'main', index: eingang[n] }]] };

	wf.name = (test ? 'TEST: ' : '') + live.name.replace(/\)$/, ', PostgreSQL)');
	wf.settings = Object.assign({}, live.settings, { errorWorkflow: FEHLER_WORKFLOW_PG });
	delete wf.id; delete wf._quelle; delete wf.description;
	if (test) {
		// Kein Zeitplan, keine Schreibzugriffe aufs echte Notion
		wf.nodes = wf.nodes.filter(x => x.type !== 'n8n-nodes-base.scheduleTrigger');
		for (const k of Object.keys(wf.connections)) if (!wf.nodes.some(x => x.name === k)) delete wf.connections[k];
		for (const x of wf.nodes) if (NOTION_SCHREIBEN.includes(x.name)) x.disabled = true;
	}
	// webhookIds der Trigger neu, damit nichts mit dem Live-Workflow kollidiert
	for (const x of wf.nodes) if (x.webhookId) x.webhookId = randomUUID();
	return weicheEinbauen(wf, 'postgre');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	writeFileSync(join(hier, TEIL.gen), sdkBauen());
	console.log('geschrieben: team/n8n/' + TEIL.gen);
	if (!existsSync(LIVE)) {
		console.log('⚠ ' + LIVE + ' fehlt (Live-Workflow 9YrBs3HL74iKWUpB als JSON, nur lokal) – PostgreSQL-Fassung nicht gebaut');
	} else {
		const teil = sdkNachJson(join(hier, TEIL.gen), {});
		const live = JSON.parse(readFileSync(LIVE, 'utf8'));
		for (const [art, datei] of Object.entries(AUSGABE)) {
			const wf = art === 'supabase' ? mitWeiche(live) : umbauen(live, teil, { test: art === 'test' });
			writeFileSync(join(hier, 'out', datei), JSON.stringify(wf, null, '\t') + '\n');
			console.log('geschrieben: team/n8n/out/' + datei + ' (' + wf.nodes.length + ' Knoten, „' + wf.name + '“)');
		}
	}
}

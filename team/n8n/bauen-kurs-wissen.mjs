// Baut die Kurs-Workflows rund um die Doku-Suche des Setup-Assistenten in zwei Varianten (Supabase / PostgreSQL):
//   kurs-wissen-teil       „KURS: Doku-Wissen – einen Teil einlesen“              (Unter-Workflow: Doku laden, zerlegen, Vektoren speichern)
//   kurs-wissen-einlesen   „KURS: Doku-Wissen für den Assistenten einlesen“       (sonntags 3 Uhr: Tabelle leeren, alle Teile neu einlesen)
//   kurs-setup-assistent   „KURS: Setup-Assistent (Chat mit Screenshots)“         (Chat der Kursseiten, Werkzeug „Doku durchsuchen“)
// Start: npm run team:bauen-kurs-wissen   → team/n8n/out/<name>.<variante>.workflow.json zum Import
//
// Quelle: die Live-Fassungen aus n8n, wörtlich gesichert als team/n8n/<name>.supabase.vorlage.json (bis 09.12.2026 gab es sie nur in n8n).
// Seither geändert: kurs-setup-assistent hat den Knoten „Teilnehmer-Angaben lesen“ (15.12.2026, Angaben zum Teilnehmer auch bei Nachrichten mit Bild).
// Die Tabelle kurs_wissen ist nur ein Suchindex über öffentliche Doku (n8n, Claude Code, Codex), den der Sonntagslauf jede Woche neu
// erzeugt. Darum wird sie beim Umzug nicht kopiert, sondern in PostgreSQL neu eingelesen (Erweiterung pgvector, siehe
// team/server/PG-DATENBANK-EINRICHTEN.md).
//
// Beide Varianten bekommen direkt hinter jedem Auslöser die Datenbank-Weiche (C_DataBaseKnoten.weicheKnoten): Es läuft nur die
// Variante, die docs/team/konfig.js wählt (npm run team:datenbank-wahl), auch beim Handstart.
// Supabase-Variante: sonst unverändert (Knoten-IDs und Chat-Adresse wie live).
// PostgreSQL-Variante:
//   - Name „… (PostgreSQL)“ bzw. „…, PostgreSQL)“, Fehler-Workflow der PostgreSQL-Entwicklung, neue Knoten-IDs
//   - Vektoren in kurs_wissen über den Knoten „Postgres PGVector Store“ (Credential laut konfig.js). Die Tabelle legt der Knoten
//     beim ersten Einlesen selbst an (id uuid, text, metadata jsonb, embedding vector).
//   - Löschen der alten Einträge: ein SQL-Befehl statt der Lösch-Blöcke (die brauchte nur die Supabase-REST-Schnittstelle)
//   - Unter-Workflow: ID der PostgreSQL-Fassung (TEIL_PG_ID, nach deren Import eintragen)
//   - Chat: eigene Adresse (CHAT_WEBHOOK_PG); welche die Kursseiten ansprechen, steht in docs/team/konfig.js (kursChat)
// Getestet: team/test/kurs-wissen.test.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const TABELLE = 'kurs_wissen';
// Webhook-ID des Chats der PostgreSQL-Variante (fest, damit die Adresse in konfig.js gleich bleibt)
export const CHAT_WEBHOOK_PG = '08ab5663-4f88-41dc-856a-1a7c2337c520';
// ID von „KURS: Doku-Wissen – einen Teil einlesen (PostgreSQL)“ in n8n: nach dessen Import hier eintragen und neu bauen
export const TEIL_PG_ID = 'FXY8L7mGJF3hGAfp';

export const WORKFLOWS = {
	teil:      { datei: 'kurs-wissen-teil' },
	einlesen:  { datei: 'kurs-wissen-einlesen' },
	assistent: { datei: 'kurs-setup-assistent' }
};
export const VARIANTEN = ['supabase', 'postgre'];

const SPALTE = 224;
const TRIGGER = /\.(manualTrigger|scheduleTrigger|executeWorkflowTrigger|chatTrigger|webhook)$/;

export const vorlage = werk => JSON.parse(readFileSync(join(hier, WORKFLOWS[werk].datei + '.supabase.vorlage.json'), 'utf8'));

const pgZugang = () => {
	const zugang = C_DataBaseKnoten.POSTGRE.zugang;
	return { postgres: { id: C_DataBaseKnoten.ZUGANG_IDS[zugang] || '', name: zugang } };
};
const knoten = (wf, name) => {
	const n = wf.nodes.find(k => k.name === name);
	if (!n) throw new Error('bauen-kurs-wissen: Knoten „' + name + '“ fehlt in „' + wf.name + '“');
	return n;
};
const verschieben = (nodes, x, breite) => {
	for (const n of nodes) if (n.position && n.position[0] > x) n.position = [n.position[0] + breite, n.position[1]];
};
// Verbindungsziel umbenennen (alle Ausgänge aller Knoten)
const zielUmbenennen = (connections, alt, neu) => {
	for (const aus of Object.values(connections)) for (const art of Object.values(aus)) for (const liste of art) for (const v of liste || []) if (v.node === alt) v.node = neu;
};

// Auslöser → Datenbank-Wahl lesen → Gewählte Variante? → bisheriges Ziel der Auslöser (alle Auslöser haben dasselbe Ziel)
function weicheEinbauen(wf, kennung) {
	const vorne = wf.nodes.filter(n => TRIGGER.test(n.type));
	if (!vorne.length) throw new Error('bauen-kurs-wissen: „' + wf.name + '“ hat keinen Auslöser');
	const ziele = new Set(vorne.map(t => JSON.stringify((wf.connections[t.name] || { main: [[]] }).main[0])));
	if (ziele.size !== 1) throw new Error('bauen-kurs-wissen: Auslöser von „' + wf.name + '“ haben verschiedene Ziele');
	const ziel = JSON.parse([...ziele][0]);
	const xMax = Math.max(...vorne.map(t => t.position[0]));
	const y = knoten(wf, ziel[0].node).position[1];
	verschieben(wf.nodes, xMax, 2 * SPALTE);
	const [lesen, pruefen] = C_DataBaseKnoten.weicheKnoten(kennung, vorne.map(t => t.name));
	Object.assign(lesen, { id: randomUUID(), position: [xMax + SPALTE, y] });
	Object.assign(pruefen, { id: randomUUID(), position: [xMax + 2 * SPALTE, y] });
	wf.nodes.push(lesen, pruefen);
	wf.connections[pruefen.name] = { main: [ziel] };
	wf.connections[lesen.name] = { main: [[{ node: pruefen.name, type: 'main', index: 0 }]] };
	for (const t of vorne) wf.connections[t.name] = { main: [[{ node: lesen.name, type: 'main', index: 0 }]] };
}

// Umbau auf PostgreSQL je Workflow (vor dem Einbau der Weiche)
const PG_UMBAU = {
	teil(wf) {
		const n = knoten(wf, 'In Kurswissen speichern');
		Object.assign(n, { type: '@n8n/n8n-nodes-langchain.vectorStorePGVector', typeVersion: 1.4, credentials: pgZugang(),
			parameters: { mode: 'insert', tableName: TABELLE, embeddingBatchSize: n.parameters.embeddingBatchSize, options: {} } });
	},
	einlesen(wf) {
		// „Höchste ID finden“ → „Lösch-Blöcke bilden“ → „Alte Einträge löschen“ wird ein SQL-Befehl an der Stelle des ersten Knotens
		const erster = knoten(wf, 'Höchste ID finden'), bloecke = knoten(wf, 'Lösch-Blöcke bilden'), loeschen = knoten(wf, 'Alte Einträge löschen');
		const x = erster.position[0];
		Object.assign(loeschen, { type: 'n8n-nodes-base.postgres', typeVersion: 2.6, position: [...erster.position], executeOnce: true, alwaysOutputData: true,
			credentials: pgZugang(),
			parameters: { operation: 'executeQuery', query: 'do $$ begin if to_regclass(\'public.' + TABELLE + '\') is not null then delete from ' + TABELLE + '; end if; end $$;', options: {} } });
		wf.nodes = wf.nodes.filter(n => n !== erster && n !== bloecke);
		delete wf.connections[erster.name];
		delete wf.connections[bloecke.name];
		zielUmbenennen(wf.connections, erster.name, loeschen.name);
		// die Lücke der zwei entfallenen Knoten schließen
		for (const n of wf.nodes) if (n !== loeschen && n.position[0] > x) n.position = [n.position[0] - 2 * SPALTE, n.position[1]];
		const portion = knoten(wf, 'Portion einlesen');
		portion.parameters.workflowId = { __rl: true, mode: 'id', value: TEIL_PG_ID, cachedResultName: 'KURS: Doku-Wissen – einen Teil einlesen (PostgreSQL)' };
	},
	assistent(wf) {
		const n = knoten(wf, 'Doku durchsuchen');
		const p = n.parameters;
		Object.assign(n, { type: '@n8n/n8n-nodes-langchain.vectorStorePGVector', typeVersion: 1.4, credentials: pgZugang(),
			parameters: { mode: 'retrieve-as-tool', toolDescription: p.toolDescription, tableName: TABELLE, topK: p.topK, includeDocumentMetadata: p.includeDocumentMetadata, options: {} } });
		knoten(wf, 'Chat aus der Kursseite').webhookId = CHAT_WEBHOOK_PG;
	}
};

/** Workflow als n8n-JSON. werk: Schlüssel aus WORKFLOWS; kennung: 'supabase' | 'postgre' */
export function bauen(werk, kennung) {
	if (!WORKFLOWS[werk]) throw new Error('bauen-kurs-wissen: unbekannt „' + werk + '“');
	if (!VARIANTEN.includes(kennung)) throw new Error('bauen-kurs-wissen: unbekannte Variante „' + kennung + '“');
	const v = vorlage(werk);
	const wf = { name: v.name, nodes: JSON.parse(JSON.stringify(v.nodes)), connections: JSON.parse(JSON.stringify(v.connections)), settings: { ...v.settings, timezone: 'Europe/Berlin' } };	// Zeitplan nach deutscher Zeit (die Live-Vorlage hat keine Zeitzone → n8n-Standard New York)
	if (kennung === 'postgre') {
		wf.name = wf.name.replace(/\)$/, ', PostgreSQL)').replace(/^([^(]*[^)])$/, '$1 (PostgreSQL)');
		wf.settings.errorWorkflow = FEHLER_WORKFLOW_PG;
		for (const n of wf.nodes) n.id = randomUUID();
		PG_UMBAU[werk](wf);
		for (const n of wf.nodes) if (n.credentials && n.credentials.supabaseApi) throw new Error('bauen-kurs-wissen: Supabase-Knoten ohne Umbau: ' + n.name);
	}
	weicheEinbauen(wf, kennung);
	return wf;
}

export const dateiName = (werk, kennung) => WORKFLOWS[werk].datei + '.' + kennung + '.workflow.json';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const werk of Object.keys(WORKFLOWS)) for (const kennung of VARIANTEN) {
		const wf = bauen(werk, kennung);
		writeFileSync(join(hier, 'out', dateiName(werk, kennung)), JSON.stringify(wf, null, '\t') + '\n');
		console.log('geschrieben: team/n8n/out/' + dateiName(werk, kennung) + ' („' + wf.name + '“, ' + wf.nodes.length + ' Knoten)');
	}
	if (!TEIL_PG_ID) console.log('⚠ TEIL_PG_ID fehlt: erst „KURS: Doku-Wissen – einen Teil einlesen (PostgreSQL)“ importieren, ID in team/n8n/bauen-kurs-wissen.mjs eintragen, neu bauen.');
}

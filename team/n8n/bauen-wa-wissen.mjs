// Baut die n8n-SDK-Dateien für „KOM: Bot-Wissen laden (manuell)“, eine je Datenbank-Variante:
//   supabase:  → team/n8n/wa-wissen.workflow.gen.js
//   postgre:   → team/n8n/wa-wissen.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-wa-wissen   (schreibt zusätzlich team/n8n/out/wa-wissen.<variante>.workflow.json zum Import)
//
// Ablauf (nur von Hand): Start → Quelle → Prompt holen → Wissen holen (GitHub, Branch main) → Zeilen bauen → In Datenbank speichern → Ergebnis.
// Logik: team/n8n/C_WhatsAppWissen.js. Der Speicherknoten heißt anders als live („In Supabase speichern“), weil er je Variante wechselt.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“; live bleibt bis dahin die Fassung vom 26.11.2026
// (e40CBoDLw002S4yB, nur in n8n gebaut).
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';
import { C_WhatsAppWissen } from './C_WhatsAppWissen.js';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', name: 'KOM: Bot-Wissen laden (manuell)', kennung: 'kom-wa-wissen', gen: 'wa-wissen.workflow.gen.js', json: 'wa-wissen.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  name: 'KOM: Bot-Wissen laden (manuell, PostgreSQL)', kennung: 'kom-wa-wissen-pg', gen: 'wa-wissen.postgre.workflow.gen.js', json: 'wa-wissen.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true };

export const POSITIONEN = {
	'Start': [0, 0], 'Quelle': [224, 0], 'Prompt holen': [448, 0], 'Wissen holen': [672, 0], 'Zeilen bauen': [896, 0], 'In Datenbank speichern': [1120, 0], 'Ergebnis': [1344, 0]
};

const HILFEN = `// ===== Hilfen (team/n8n/bauen-wa-wissen.mjs) =====
const W = C_WhatsAppWissen;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-wa-wissen: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_WhatsAppWissen'], hilfen: HILFEN, ungetestetErlauben });

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const text = (name, url) => `node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: ${JSON.stringify(name)}, executeOnce: true, parameters: { method: 'GET', url: expr(${JSON.stringify(url)}), options: { response: { response: { responseFormat: 'text', outputPropertyName: 'text' } } } } } })`;

	const JS = {
		zeilen: `const z = W.zeilen($('Prompt holen').first().json.text, $('Wissen holen').first().json.text, Date.now());
return [{ json: { ...z, db: W.speichernAuftrag(dataBase, z.zeilen) } }];`,
		ergebnis: `const z = $('Zeilen bauen').first().json;
const r = dataBase.ergebnis($input.all().map(i => i.json), z.db);
if (!r.ok) throw new Error('Speichern fehlgeschlagen: ' + r.fehler);
return [{ json: { ok: true, ...z.laengen } }];`
	};

	return `// GENERIERT von team/n8n/bauen-wa-wissen.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Lädt Prompt (systemprompt.md) und Wissensbasis (wissen.md) des WhatsApp-Bots aus dem GitHub-Repo (Branch main)
// in kom_einstellungen. Nach jeder Änderung am Wissen einmal von Hand ausführen.
// Datenbank: ${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'} über C_DataBase; Logik: team/n8n/C_WhatsAppWissen.js.
import { workflow, node, trigger, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const start = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Start', parameters: {} } });
const quelle = node({ type: 'n8n-nodes-base.set', version: 3.4, config: { name: 'Quelle', parameters: { mode: 'manual', includeOtherFields: false, assignments: { assignments: [{ id: 'b', name: 'basis', value: ${JSON.stringify(C_WhatsAppWissen.QUELLE)}, type: 'string' }] } } } });
const prompt = ${text('Prompt holen', '{{ $json.basis }}systemprompt.md')};
const wissen = ${text('Wissen holen', "{{ $('Quelle').first().json.basis }}wissen.md")};
const zeilen = ${code('Zeilen bauen', JS.zeilen)};
const speichern = ${C_DataBaseKnoten.db(v.db, 'In Datenbank speichern', "$('Zeilen bauen').first().json.db")};
const ergebnis = ${code('Ergebnis', JS.ergebnis)};

export default workflow('${v.kennung}', '${v.name}')
	.add(start).to(quelle).to(prompt).to(wissen).to(zeilen).to(speichern).to(ergebnis);
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const { sdkNachJson } = await import('./bauen-testkopien.mjs');
	mkdirSync(join(hier, 'out'), { recursive: true });
	for (const [kennung, v] of Object.entries(VARIANTEN)) {
		writeFileSync(join(hier, v.gen), sdkBauen(kennung));
		const wf = sdkNachJson(join(hier, v.gen), Object.assign({}, EINSTELLUNGEN, { errorWorkflow: v.fehlerWorkflow }));
		for (const n of wf.nodes) if (POSITIONEN[n.name]) n.position = POSITIONEN[n.name];
		writeFileSync(join(hier, 'out', v.json), JSON.stringify(wf, null, '\t') + '\n');
		const offen = C_DataBaseKnoten.ungetestet(C_DataBaseKnoten.datenbank(v.db).klasse);
		console.log('geschrieben: team/n8n/' + v.gen + ' und team/n8n/out/' + v.json + ' (' + wf.nodes.length + ' Knoten)' + (offen && v.db === 'supabase' ? '  ⚠ VORLÄUFIG gesperrt bis zum Test gegen Supabase' : ''));
	}
}

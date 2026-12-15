// Baut die n8n-SDK-Dateien für „SOCIAL: Instagram Momentaufnahme täglich (Momentum)“, eine je Datenbank-Variante:
//   supabase:  team/n8n/ig-momentaufnahme.workflow.gen.js
//   postgre:   team/n8n/ig-momentaufnahme.postgre.workflow.gen.js   (Credential laut docs/team/konfig.js)
// Start: npm run team:bauen-ig-momentaufnahme   (schreibt zusätzlich team/n8n/out/ig-momentaufnahme.<variante>.workflow.json zum Import)
//
// Ablauf (täglich 23:40 oder von Hand): Datenbank-Wahl lesen → Gewählte Variante? (Weiche, C_DatenbankWahl) → Konto lesen → Konto-Metriken
//   vorbereiten → Konto-Insights → Beiträge lesen → Beiträge einzeln → Insights Basis → Insights Zusatz → Beitrag-Zeilen bauen
//   → Beitrag-Tag speichern (n8n-Tabelle) → Konto-Zeile bauen → Konto-Tag speichern (n8n-Tabelle) → Portal: Zeilen bauen
//   → Portal: in Datenbank speichern (C_DataBase, je Tabelle ein Auftrag) → Portal: Speichern prüfen.
// Logik: team/n8n/C_IgMomentaufnahme.js. Den Workflow gab es bis 09.12.2026 nur in n8n (AocTzMhjKY7hClg3); wörtlich gesichert als
// team/n8n/ig-momentaufnahme.supabase.vorlage.json. Instagram- und Tabellen-Knoten werden von dort unverändert übernommen.
// Neu gegenüber live:
//   - Weiche vorne: Es läuft nur die Variante, die docs/team/konfig.js wählt (npm run team:datenbank-wahl), auch beim Handstart.
//   - Die Portal-Tabellen schreibt ein Datenbank-Knoten (C_DataBase.ersetzen) statt zwei fester Supabase-HTTP-Knoten.
//   - „Portal: Speichern prüfen“ bricht bei einem Datenbankfehler ab (Fehler-Workflow meldet es); live wurde der Fehler verschluckt.
//     Die n8n-Tabellen sind zu dem Zeitpunkt schon geschrieben.
// Die Supabase-Variante ist bis zum Test gegen Supabase „VORLÄUFIG gesperrt“ (ersetzen); live läuft bis dahin die Fassung vom 30.11.2026.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { C_DataBaseKnoten } from './C_DataBaseKnoten.mjs';
import { FEHLER_WORKFLOW } from './bauen-rpc.mjs';
import { FEHLER_WORKFLOW_PG } from './bauen-social-hintergrund.mjs';

const hier = dirname(fileURLToPath(import.meta.url));

export const VARIANTEN = {
	supabase: { db: 'supabase', kennung: 'ig-momentaufnahme', name: 'SOCIAL: Instagram Momentaufnahme täglich (Momentum)', gen: 'ig-momentaufnahme.workflow.gen.js', json: 'ig-momentaufnahme.supabase.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW },
	postgre:  { db: 'postgre',  kennung: 'ig-momentaufnahme-pg', name: 'SOCIAL: Instagram Momentaufnahme täglich (Momentum, PostgreSQL)', gen: 'ig-momentaufnahme.postgre.workflow.gen.js', json: 'ig-momentaufnahme.postgre.workflow.json', fehlerWorkflow: FEHLER_WORKFLOW_PG }
};

export const VORLAGE = JSON.parse(readFileSync(new URL('./ig-momentaufnahme.supabase.vorlage.json', import.meta.url), 'utf8'));

// Einstellungen wie live
export const EINSTELLUNGEN = { executionOrder: 'v1', availableInMCP: true, timezone: 'Europe/Berlin' };

// Unverändert aus der Vorlage übernommene Knoten
export const WIE_LIVE = ['Konto lesen', 'Konto-Insights', 'Beiträge lesen', 'Insights Basis', 'Insights Zusatz', 'Beitrag-Tag speichern', 'Konto-Tag speichern'];

// Lage im Editor: wie live, alles hinter den Auslösern um zwei Plätze nach rechts (Platz für die Weiche)
export const POSITIONEN = Object.assign(
	Object.fromEntries(VORLAGE.nodes.map(n => [n.name, n.position[0] > 0 ? [n.position[0] + 448, n.position[1]] : n.position])),
	{ [C_DataBaseKnoten.WEICHE_LESEN]: [224, 96], [C_DataBaseKnoten.WEICHE_PRUEFEN]: [448, 96], 'Portal: in Datenbank speichern': [3360, 96], 'Portal: Speichern prüfen': [3584, 96] }
);

const HILFEN = `// ===== Hilfen (team/n8n/bauen-ig-momentaufnahme.mjs) =====
const I = C_IgMomentaufnahme;`;

const variante = kennung => {
	if (!VARIANTEN[kennung]) throw new Error('bauen-ig-momentaufnahme: unbekannte Variante „' + kennung + '“');
	return VARIANTEN[kennung];
};
export const libFuer = (kennung, { ungetestetErlauben = false } = {}) =>
	C_DataBaseKnoten.lib({ db: variante(kennung).db, klassen: ['C_IgMomentaufnahme'], hilfen: HILFEN, ungetestetErlauben });

// n8n-Parameter → SDK-Text: Ausdrücke „=…“ werden zu expr('…')
const sdkWert = v => {
	if (typeof v === 'string' && v.startsWith('=')) return 'expr(' + JSON.stringify(v.slice(1)) + ')';
	if (Array.isArray(v)) return '[' + v.map(sdkWert).join(', ') + ']';
	if (v && typeof v === 'object') return '{ ' + Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + sdkWert(x)).join(', ') + ' }';
	return JSON.stringify(v);
};

// Knoten aus der Vorlage als SDK-Text (Parameter, Ausführungs-Einstellungen und Zugang wie live)
const wieLive = name => {
	const n = VORLAGE.nodes.find(x => x.name === name);
	if (!n) throw new Error('bauen-ig-momentaufnahme: Knoten „' + name + '“ fehlt in der Vorlage');
	const flags = ['executeOnce', 'alwaysOutputData', 'onError'].filter(f => n[f] !== undefined).map(f => f + ': ' + JSON.stringify(n[f]) + ', ').join('');
	const zugang = n.credentials ? ', credentials: { ' + Object.entries(n.credentials).map(([typ, c]) => typ + ': newCredential(' + JSON.stringify(c.name) + ')').join(', ') + ' }' : '';
	return `node({ type: ${JSON.stringify(n.type)}, version: ${n.typeVersion}, config: { name: ${JSON.stringify(name)}, ${flags}parameters: ${sdkWert(n.parameters)}${zugang} } })`;
};

export function sdkBauen(kennung, optionen = {}) {
	const v = variante(kennung);
	const LIB = libFuer(kennung, optionen);
	const jsQuelle = js => js.startsWith(LIB) ? 'LIB + ' + JSON.stringify(js.slice(LIB.length)) : JSON.stringify(js);
	const code = (name, js) => `node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(name)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${jsQuelle(LIB + '\n' + js)} } } })`;
	const weiche = C_DataBaseKnoten.weiche(v.db, ['Täglich 23:40', 'Manuell starten']);

	const JS = {
		metriken: `// Je Konto-Metrik ein Item (Zeitraum: letzte 24 Stunden)
return I.metriken(Date.now()).map(json => ({ json }));`,
		einzeln: `// Je Beitrag ein Item mit den Zusatz-Metriken (Reel oder Feed)
return I.einzeln($input.first().json).map(json => ({ json }));`,
		beitraege: `// Je Beitrag eine Zeile für die n8n-Tabelle Momentum_IG_Beitrag_Tag
const posts = $('Beiträge einzeln').all().map(i => i.json);
const basis = $('Insights Basis').all().map(i => i.json || {});
const zusatz = $('Insights Zusatz').all().map(i => i.json || {});
return I.beitragZeilen(posts, basis, zusatz, Date.now()).map(json => ({ json }));`,
		konto: `// Eine Zeile für die n8n-Tabelle Momentum_IG_Konto_Tag
const metriken = $('Konto-Metriken vorbereiten').all().map(i => i.json.metric);
const antworten = $('Konto-Insights').all().map(i => i.json || {});
return [{ json: I.kontoZeile($('Konto lesen').first().json, metriken, antworten, Date.now()) }];`,
		portal: `// Portal-Tabellen team_social_kennzahlen und team_social_konto_tag: je Tabelle ein Schreibauftrag (Upsert)
const p = I.portal($('Beitrag-Zeilen bauen').all().map(i => i.json), $('Konto-Zeile bauen').first().json);
return I.auftraege(dataBase, p).map(json => ({ json }));`,
		pruefen: `// Fehler der Datenbank brechen den Lauf ab (Fehler-Workflow meldet es); die n8n-Tabellen sind schon geschrieben
const A = $('Portal: Zeilen bauen').all().map(i => i.json);
$input.all().forEach((it, i) => {
	const a = A[Math.min(i, A.length - 1)];
	const r = dataBase.ergebnis([it.json], a.db);
	if (!r.ok) throw new Error('Portal: ' + a.ziel + ' speichern: ' + r.fehler);
});
return [{ json: { geschrieben: A.map(a => a.ziel) } }];`
	};

	return `// GENERIERT von team/n8n/bauen-ig-momentaufnahme.mjs (Variante „${kennung}“) – nicht von Hand ändern.
// ${v.name}. Täglich 23:40 (oder von Hand), nur wenn die Datenbank-Wahl „${v.db}“ ist (Weiche): Instagram-Konto und -Beiträge lesen,
// in die n8n-Tabellen Momentum_IG_Beitrag_Tag / Momentum_IG_Konto_Tag schreiben und die Portal-Tabellen team_social_kennzahlen /
// team_social_konto_tag (${v.db === 'supabase' ? 'Supabase' : 'eigenes PostgreSQL'}, C_DataBase) nachführen. Logik: team/n8n/C_IgMomentaufnahme.js.
import { workflow, node, trigger, expr, newCredential } from '@n8n/workflow-sdk';

// Gemeinsame Klassen aus team/n8n (getestet), in den Code-Knoten vorangestellt
const LIB = ${JSON.stringify(LIB)};

const takt = trigger({ type: 'n8n-nodes-base.scheduleTrigger', version: 1.3, config: { name: 'Täglich 23:40', parameters: { rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 23, triggerAtMinute: 40 }] } } } });
const hand = trigger({ type: 'n8n-nodes-base.manualTrigger', version: 1, config: { name: 'Manuell starten', parameters: {} } });
${weiche.kopf}
const kontoLesen = ${wieLive('Konto lesen')};
const metriken = ${code('Konto-Metriken vorbereiten', JS.metriken)};
const kontoInsights = ${wieLive('Konto-Insights')};
const beitraegeLesen = ${wieLive('Beiträge lesen')};
const einzeln = ${code('Beiträge einzeln', JS.einzeln)};
const basis = ${wieLive('Insights Basis')};
const zusatz = ${wieLive('Insights Zusatz')};
const beitragZeilen = ${code('Beitrag-Zeilen bauen', JS.beitraege)};
const beitragTag = ${wieLive('Beitrag-Tag speichern')};
const kontoZeile = ${code('Konto-Zeile bauen', JS.konto)};
const kontoTag = ${wieLive('Konto-Tag speichern')};
const portal = ${code('Portal: Zeilen bauen', JS.portal)};
const speichern = ${C_DataBaseKnoten.db(v.db, 'Portal: in Datenbank speichern', '$json.db', { jeItem: true })};
const pruefen = ${code('Portal: Speichern prüfen', JS.pruefen)};

export default workflow('${v.kennung}', '${v.name}')
	.add(takt).to(${weiche.kette}).to(kontoLesen).to(metriken).to(kontoInsights).to(beitraegeLesen).to(einzeln).to(basis).to(zusatz)
	.to(beitragZeilen).to(beitragTag).to(kontoZeile).to(kontoTag).to(portal).to(speichern).to(pruefen)
	.add(hand).to(${weiche.lesen});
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

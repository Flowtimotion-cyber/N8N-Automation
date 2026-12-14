// Bauteile für die Workflow-Generatoren (team/n8n/bauen*.mjs, chat/n8n/…): die Ausführungsknoten für Aufträge von
// C_DataBase und C_MedienSpeicher, je Variante. Läuft nur beim Bauen (Node), nicht in n8n.
//
// Die Bereichslogik legt in einem Code-Knoten Aufträge fest (dataBase.lesen(…), medienSpeicher.loeschen(…)), ein
// Ausführungsknoten von hier führt sie aus, ein Code-Knoten liest das Ergebnis mit dataBase.ergebnis(items, auftrag)
// bzw. medienSpeicher.ergebnis(items, auftrag). Welche Datenbank und welcher Speicher dahinterstehen, steht nur hier
// und in den Klassen C_DataBase_* / C_MedienSpeicher_*.
//
// Ergebnis jeder Funktion: SDK-Code (Text) für @n8n/workflow-sdk, wie ihn die Generatoren in *.workflow.gen.js schreiben.
// Wird mehr als ein Knoten gebraucht (S3: signieren, dann ggf. abrufen), liefert die Funktion den Anfang und das Ende einer
// Kette: { kopf: 'const a = …;', kette: 'a.to(b)' } – siehe speicher().
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { C_DatenbankWahl } from './C_DatenbankWahl.js';

// Konfiguration des Team-Portals (docs/team/konfig.js, klassisches Browser-Skript): daraus kommt u. a. das Postgres-Credential
const KONFIG = runInNewContext(readFileSync(new URL('../../docs/team/konfig.js', import.meta.url), 'utf8') + '\n;teamPortalKonfig()');

export class C_DataBaseKnoten {
	// Eigene PostgreSQL-Datenbank laut konfig.js: { datenbank, zugang } (zugang = Name des n8n-Credentials)
	static POSTGRE = KONFIG.n8n.postgre;

	// Bekannte Credentials in n8n (Name → ID) für Workflow-JSON zum Import; unbekannte bekommen nur den Namen (nach dem Import prüfen)
	static ZUGANG_IDS = { 'Supabase account': 'NpKrSLYxAsarf8ar', 'Postgres account': 'QCSqlmUINIjfOuvI', 'OpenAI account': 'rkuYTCGaH7Maoaf2', 'S3 account': 'AdbMPocZge5k64kR', 'Twentyapi': 'rlJP4wWKYVbUon0O', 'Whatsapp Momentum': 'oDj3WB8KAgr3AgTy', 'Telegram Dialyse': 'hZktbgIoaHaiDLB7', 'Team-Portal KPI': 'PcPmA7UEXJL9hhaK', 'Notion account': 'DfG1Stn3CzVxMVrg', 'Instagram  Momentum': 'pzNc7jryiXm03Tj8' };

	// Datenbank-Varianten: Klasse und Zugangsdaten in n8n
	static DATENBANKEN = {
		supabase: {
			klasse:  'C_DataBase_Supabase',
			anbieter: 'Supabase',
			rest:    'https://llhwmzhvhluamxwemaqx.supabase.co/rest/v1/',
			// newCredential('Name'): Der n8n-MCP-Import hängt das bestehende Credential gleichen Namens an (Befund 28.10.2026)
			zugang:  "{ supabaseApi: newCredential('Supabase account') }"
		},
		postgre: {
			klasse:  'C_DataBase_Postgre',
			anbieter: 'PostgreSQL',
			// Postgres-Credential in n8n: Name aus docs/team/konfig.js (POSTGRE.zugang), dort wird auch die Datenbank umgeschaltet
			zugang:  "{ postgres: newCredential(" + JSON.stringify(KONFIG.n8n.postgre.zugang) + ") }"
		}
	};

	// Speicher-Varianten: Klasse, Konstruktor-Argumente (als Code) und Zugangsdaten in n8n
	static SPEICHER = {
		supabase: {
			klasse:  'C_MedienSpeicher_Supabase',
			basis:   'https://llhwmzhvhluamxwemaqx.supabase.co/storage/v1/',
			zugang:  "{ supabaseApi: newCredential('Supabase account') }"
		},
		s3: {
			klasse:  'C_MedienSpeicher_S3',
			// Adresse, unter der der Browser den Speicher erreicht (Traefik → rclone serve s3, siehe team/server/)
			extern:  'https://speicher.hm-storage.de',
			// eigener Knoten aus team/n8n-knoten/ (signiert mit dem Credential „S3“, Schlüssel bleibt im Knoten)
			knoten:  'CUSTOM.medienSpeicherS3',
			zugang:  "{ s3: newCredential('S3 account') }"
		}
	};

	// Code, der den Code-Knoten eines Workflows vorangestellt wird (n8n-Code-Knoten können keine Dateien nachladen):
	//   C_DataBase + <Datenbank-Klasse> [+ C_MedienSpeicher + <Speicher-Klasse>] + <weitere Klassen> + Objekte + Hilfen
	// db: 'supabase' | 'postgre'; speicher: { kennung, neu } (neu: Ausdruck, der das Objekt anlegt) oder null;
	// klassen: weitere Dateien aus team/n8n (ohne .js); hilfen: Code danach (z. B. Kurzformen für ergebnis).
	// ungetestetErlauben: NUR für Tests (hebt die Sperre „VORLÄUFIG“ auf), nie in Dateien für n8n.
	static lib({ db, speicher = null, klassen = [], hilfen = '', ungetestetErlauben = false }) {
		const d = C_DataBaseKnoten.datenbank(db);
		const sp = speicher ? C_DataBaseKnoten.speicherVariante(speicher.kennung) : null;
		const lies = k => readFileSync(new URL('./' + k + '.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '').trim();
		const alle = ['C_DataBase', d.klasse].concat(sp ? ['C_MedienSpeicher', sp.klasse] : [], klassen);
		return alle.map(k => '// ===== ' + k + '.js =====\n' + lies(k)).join('\n\n') +
			(ungetestetErlauben ? '\n\n// NUR TEST: Sperre „VORLÄUFIG“ aufgehoben\n' + d.klasse + '.UNGETESTET = {};' + (sp ? ' ' + sp.klasse + '.UNGETESTET = {};' : '') : '') +
			'\n\nconst dataBase = new ' + d.klasse + '();' + (sp ? '\nconst medienSpeicher = ' + speicher.neu + ';' : '') + '\n\n' + hilfen + '\n';
	}

	// Gibt es in einer Klasse noch Einträge in UNGETESTET? (für Hinweise beim Bauen)
	static ungetestet(klasse) {
		return /UNGETESTET = \{\s*'/.test(readFileSync(new URL('./' + klasse + '.js', import.meta.url), 'utf8'));
	}

	static datenbank(kennung) {
		const d = C_DataBaseKnoten.DATENBANKEN[kennung];
		if (!d) throw new Error('C_DataBaseKnoten: unbekannte Datenbank „' + kennung + '“ (bekannt: ' + Object.keys(C_DataBaseKnoten.DATENBANKEN).join(', ') + ')');
		return d;
	}

	static speicherVariante(kennung) {
		const s = C_DataBaseKnoten.SPEICHER[kennung];
		if (!s) throw new Error('C_DataBaseKnoten: unbekannter Speicher „' + kennung + '“ (bekannt: ' + Object.keys(C_DataBaseKnoten.SPEICHER).join(', ') + ')');
		return s;
	}

	static ausdruck(s) {
		return 'expr(' + JSON.stringify(s) + ')';
	}

	// Ausführungsknoten für einen Datenbank-Auftrag.
	//   kennung: 'supabase' | 'postgre'
	//   name:    Knotenname
	//   auftrag: JavaScript-Ausdruck, der in n8n den Auftrag liefert, z. B. "$('Anfrage prüfen').first().json.db"
	// Der Knoten läuft einmal (executeOnce), gibt auch ohne Zeilen ein Item weiter und bricht bei einem Fehler der Datenbank
	// nicht ab: Das wertet dataBase.ergebnis() aus (ok: false, fehler). Ergebnis lesen also immer mit dataBase.ergebnis.
	// jeItem: einmal je Eingangs-Item statt einmal (z. B. ein Funktionsaufruf je Nachricht); der Auftrag steht dann meist in $json.
	static db(kennung, name, auftrag, { jeItem = false } = {}) {
		const einmal = jeItem ? '' : 'executeOnce: true, ';
		const d = C_DataBaseKnoten.datenbank(kennung);
		const x = C_DataBaseKnoten.ausdruck;
		const A = '(' + auftrag + ')';
		if (kennung === 'supabase') {
			// PostgREST: Methode, Pfad, Body und Prefer aus dem Auftrag. Ganze Antwort als Text (fullResponse, neverError),
			// damit ergebnis() Status und Fehlermeldung sieht und auch Funktionen mit Text-Rückgabe gelesen werden.
			return `node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: ${JSON.stringify(name)}, ${einmal}alwaysOutputData: true, ` +
				`parameters: { method: ${x('{{ ' + A + '.methode }}')}, url: ${x(d.rest + '{{ ' + A + '.pfad }}')}, authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi', ` +
				`sendHeaders: true, headerParameters: { parameters: [{ name: 'Prefer', value: ${x("{{ (" + A + ".kopf && " + A + ".kopf.Prefer) || 'return=minimal' }}")} }] }, ` +
				`sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: ${x('{{ JSON.stringify(' + A + '.body === undefined ? {} : ' + A + '.body) }}')}, ` +
				`options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } } }, ` +
				`credentials: ${d.zugang}, retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 } })`;
		}
		// PostgreSQL: SQL und Parameter stehen fertig im Auftrag (C_DataBase_Postgre). Fehler gehen als { error } weiter.
		return `node({ type: 'n8n-nodes-base.postgres', version: 2.6, config: { name: ${JSON.stringify(name)}, ${einmal}alwaysOutputData: true, onError: 'continueRegularOutput', ` +
			`parameters: { operation: 'executeQuery', query: ${x('{{ ' + A + '.sql }}')}, options: { queryReplacement: ${x('{{ ' + A + '.params }}')} } }, ` +
			`credentials: ${d.zugang} } })`;
	}

	// Weiche für Workflows in zwei Varianten (C_DatenbankWahl): direkt hinter den Auslöser(n). Liest die Wahl aus der n8n-Datentabelle
	// Portal_Einstellungen und lässt den Lauf nur weiter, wenn sie zur Variante passt; sonst endet er still (ohne Items).
	// Fehlt die Wahl oder ist sie ungültig, bricht der Lauf mit Fehler ab (Fehler-Workflow meldet es). Gilt auch beim Handstart.
	//   kennung:   'supabase' | 'postgre' (Variante des Workflows)
	//   ausloeser: Namen der Auslöser-Knoten; weitergegeben werden die Items des Auslösers, der gelaufen ist
	// Ergebnis: { kopf, kette } wie speicher(): kopf = Deklarationen, kette = Ausdruck bis „Gewählte Variante?“ (mit .to(…) weiter).
	// Alle Auslöser mit .to(<id>Lesen) verbinden.
	// n8n-Projekt, in dem die Datentabelle Portal_Einstellungen liegt (für die Adresse im Modus „Liste“)
	static PROJEKT = 'uWHCDM2TtULIfCc1';
	// Auswahl der Datentabelle Portal_Einstellungen im Modus „Liste“: n8n zeigt dann den Namen statt der ID (wie beim Wählen von Hand)
	static wahlTabelle() {
		return { __rl: true, mode: 'list', value: C_DatenbankWahl.TABELLE, cachedResultName: C_DatenbankWahl.TABELLEN_NAME,
			cachedResultUrl: '/projects/' + C_DataBaseKnoten.PROJEKT + '/datatables/' + C_DatenbankWahl.TABELLE };
	}
	static WEICHE_LESEN = 'Datenbank-Wahl lesen';
	static WEICHE_PRUEFEN = 'Gewählte Variante?';

	// Dieselbe Weiche als n8n-JSON (für Generatoren, die auf Workflow-JSON arbeiten, z. B. bauen-social-hintergrund.mjs):
	// [lesen, pruefen] mit name, type, typeVersion, parameters (ohne id und position); Verbindung lesen → pruefen setzt der Aufrufer.
	static weicheKnoten(kennung, ausloeser) {
		C_DataBaseKnoten.weiche(kennung, ausloeser);	// prüft die Angaben
		return [
			{ name: C_DataBaseKnoten.WEICHE_LESEN, type: 'n8n-nodes-base.dataTable', typeVersion: 1.1, executeOnce: true, alwaysOutputData: true,
				parameters: { resource: 'row', operation: 'get', dataTableId: C_DataBaseKnoten.wahlTabelle(),
					matchType: 'allConditions', filters: { conditions: [{ keyName: 'schluessel', condition: 'eq', keyValue: C_DatenbankWahl.SCHLUESSEL }] } } },
			{ name: C_DataBaseKnoten.WEICHE_PRUEFEN, type: 'n8n-nodes-base.code', typeVersion: 2,
				parameters: { mode: 'runOnceForAllItems', jsCode: C_DataBaseKnoten.weicheJs(kennung, ausloeser) } }
		];
	}

	// Namen der Weichen-Knoten; zusatz (z. B. ' (API)') für eine zweite Weiche im selben Workflow (Knotennamen müssen eindeutig sein)
	static weicheNamen(zusatz = '') {
		const K = C_DataBaseKnoten;
		return { lesen: K.WEICHE_LESEN + zusatz, pruefen: K.WEICHE_PRUEFEN + zusatz, richtig: K.WEICHE_RICHTIG + zusatz, f409: K.WEICHE_409 + zusatz, f503: K.WEICHE_503 + zusatz, stop: K.WEICHE_STOP + zusatz };
	}

	static weicheJs(kennung, ausloeser, { webhook = false, zusatz = '' } = {}) {
		const quelle = readFileSync(new URL('./C_DatenbankWahl.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace(/^export /gm, '').trim();
		return '// ===== C_DatenbankWahl.js =====\n' + quelle + `

// ===== Weiche (team/n8n/C_DataBaseKnoten.mjs, weiche) =====
// Nur die in docs/team/konfig.js gewählte Variante läuft (npm run team:datenbank-wahl überträgt die Wahl nach n8n).
const w = C_DatenbankWahl.pruefen($(${JSON.stringify(C_DataBaseKnoten.weicheNamen(zusatz).lesen)}).all().map(i => i.json), ${JSON.stringify(kennung)});
${webhook ? C_DataBaseKnoten.weicheWebhookJs(kennung) : 'if (w.fehler) throw new Error(w.fehler);\nif (!w.weiter) return [];	// andere Variante gewählt: still beenden'}
const start = ${JSON.stringify(ausloeser)}.find(n => $(n).isExecuted);
return $(start).all();`;
	}

	static weiche(kennung, ausloeser, { id = 'weiche', zusatz = '' } = {}) {
		const N = C_DataBaseKnoten.weicheNamen(zusatz);
		if (!C_DatenbankWahl.WERTE.includes(kennung)) throw new Error('C_DataBaseKnoten.weiche: unbekannte Variante „' + kennung + '“');
		if (!ausloeser || !ausloeser.length) throw new Error('C_DataBaseKnoten.weiche: Auslöser fehlen');
		const js = C_DataBaseKnoten.weicheJs(kennung, ausloeser, { zusatz });
		const tabelle = JSON.stringify(C_DataBaseKnoten.wahlTabelle());
		const kopf = `const ${id}Lesen = node({ type: 'n8n-nodes-base.dataTable', version: 1.1, config: { name: ${JSON.stringify(N.lesen)}, executeOnce: true, alwaysOutputData: true, ` +
			`parameters: { resource: 'row', operation: 'get', dataTableId: ${tabelle}, matchType: 'allConditions', ` +
			`filters: { conditions: [{ keyName: 'schluessel', condition: 'eq', keyValue: ${JSON.stringify(C_DatenbankWahl.SCHLUESSEL)} }] } } } });\n` +
			`const ${id}Pruefen = node({ type: 'n8n-nodes-base.code', version: 2, config: { name: ${JSON.stringify(N.pruefen)}, parameters: { mode: 'runOnceForAllItems', jsCode: ${JSON.stringify(js)} } } });`;
		return { kopf, kette: id + 'Lesen.to(' + id + 'Pruefen)', lesen: id + 'Lesen' };
	}

	// ===== Weiche für Webhook-Workflows (Beschluss 10.12.2026) =====
	// Wie weiche(), aber der Aufrufer bekommt immer eine verständliche Antwort; „Richtige Variante?“ verteilt nach dem Ergebnis
	// von „Gewählte Variante?“:
	//   0  nicht gewählte Variante  → „Falsche Variante melden“: HTTP 409 { ok: false, fehler, datenbank: { gewaehlt, variante } }
	//   1  Wahl fehlt / ungültig    → „Wahl fehlt melden“: HTTP 503 { ok: false, fehler } → „Wahl fehlt: Fehler auslösen“ (Stop and Error,
	//                                 damit der Fehler-Workflow wie bisher meldet)
	//   2  gewählte Variante        → weiter mit den Items des Auslösers
	// Das Portal und die App zeigen `fehler` an (kein konflikt: true, also kein Konflikt-Dialog). Webhook mit responseMode 'responseNode'.
	//   kennung, ausloeser: wie weiche()
	// Ergebnis: { kopf, kette(weiter), lesen }: kette('<SDK-Ausdruck>') = Kette ab „Datenbank-Wahl lesen“; der richtige Aufruf läuft mit
	// den Items des Auslösers in <weiter> (z. B. 'eingang'); geht der Workflow danach weiter, mit .add(eingang).to(…) fortsetzen.
	static WEICHE_RICHTIG = 'Richtige Variante?';
	static WEICHE_409 = 'Falsche Variante melden';
	static WEICHE_503 = 'Wahl fehlt melden';
	static WEICHE_STOP = 'Wahl fehlt: Fehler auslösen';

	static weicheWebhookJs(kennung) {
		const NAME = { supabase: 'Supabase', postgre: 'PostgreSQL' };
		return `// Wahl fehlt oder ist ungültig: HTTP 503 an den Aufrufer, danach Abbruch mit Fehler (Fehler-Workflow)
if (w.fehler) return [{ json: { weiche: 503, code: 503, intern: w.fehler, antwort: { ok: false, fehler: 'Die Datenbank-Wahl fehlt oder ist ungültig. Bitte den Betreuer des Portals informieren.' } } }];
// andere Variante gewählt: HTTP 409 (Portal oder App rufen die falsche Adresse auf, z. B. veraltete konfig.js)
if (!w.weiter) {
	const NAME = ${JSON.stringify(NAME)};
	return [{ json: { weiche: 409, code: 409, antwort: { ok: false, fehler: 'Falsche Datenbank-Variante: gewählt ist ' + NAME[w.gewaehlt] + ', diese Adresse gehört zu ' + NAME[${JSON.stringify(kennung)}] + '. Bitte die Seite neu laden.', datenbank: { gewaehlt: w.gewaehlt, variante: ${JSON.stringify(kennung)} } } } }];
}`;
	}

	static webhookWeiche(kennung, ausloeser, { id = 'weiche', zusatz = '' } = {}) {
		const N = C_DataBaseKnoten.weicheNamen(zusatz);
		const w = C_DataBaseKnoten.weiche(kennung, ausloeser, { id, zusatz });
		const js = C_DataBaseKnoten.weicheJs(kennung, ausloeser, { webhook: true, zusatz });
		const kopf = w.kopf.replace(JSON.stringify(C_DataBaseKnoten.weicheJs(kennung, ausloeser, { zusatz })), JSON.stringify(js)) + '\n' +
			`const ${id}Richtig = switchCase({ version: 3.2, config: { name: ${JSON.stringify(N.richtig)}, parameters: { mode: 'expression', numberOutputs: 3, output: expr('{{ $json.weiche === 409 ? 0 : $json.weiche === 503 ? 1 : 2 }}') } } });\n` +
			`const ${id}409 = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(N.f409)}, parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: 409 } } } });\n` +
			`const ${id}503 = node({ type: 'n8n-nodes-base.respondToWebhook', version: 1.5, config: { name: ${JSON.stringify(N.f503)}, parameters: { respondWith: 'json', responseBody: expr('{{ JSON.stringify($json.antwort) }}'), options: { responseCode: 503 } } } });\n` +
			`const ${id}Stop = node({ type: 'n8n-nodes-base.stopAndError', version: 1, config: { name: ${JSON.stringify(N.stop)}, parameters: { errorMessage: expr('{{ $json.intern }}') } } });`;
		if (!kopf.includes(JSON.stringify(js))) throw new Error('C_DataBaseKnoten.webhookWeiche: Code der Weiche nicht ersetzt');
		return { kopf, kette: weiter => `${w.kette}.to(${id}Richtig.onCase(0, ${id}409).onCase(1, ${id}503.to(${id}Stop)).onCase(2, ${weiter}))`, lesen: w.lesen };
	}

	// Webhook-Weiche als n8n-JSON in einen fertigen Workflow einbauen (für Generatoren, die auf Workflow-JSON arbeiten, z. B. die
	// Portal-API v2 aus team/n8n/bauen.mjs). Der Auslöser führt danach in die Weiche, deren Ausgang 2 zu seinen bisherigen Zielen;
	// alle Knoten rechts vom Auslöser rücken 3 Spalten weiter. IDs fest aus Variante und Name (gleicher Bau → gleiche Datei).
	//   zusatz:      Namenszusatz der Weichen-Knoten, z. B. ' (GET)' für eine zweite Weiche (zweiter Auslöser im selben Workflow)
	//   verschieben: false, wenn die Spalten schon frei sind (zweite Weiche bei gleicher Lage des zweiten Auslösers)
	static webhookWeicheEinbauen(wf, kennung, ausloeser, { spalte = 224, zusatz = '', verschieben = true } = {}) {
		const N = C_DataBaseKnoten.weicheNamen(zusatz);
		const t = wf.nodes.find(n => n.name === ausloeser);
		if (!t) throw new Error('C_DataBaseKnoten.webhookWeicheEinbauen: Auslöser „' + ausloeser + '“ fehlt');
		if (t.parameters.responseMode !== 'responseNode') throw new Error('C_DataBaseKnoten.webhookWeicheEinbauen: „' + ausloeser + '“ braucht responseMode responseNode');
		for (const name of Object.values(N)) if (wf.nodes.some(n => n.name === name)) throw new Error('C_DataBaseKnoten.webhookWeicheEinbauen: „' + name + '“ gibt es schon');
		const id = name => { const h = createHash('sha256').update('weiche:' + kennung + ':' + wf.name + ':' + name).digest('hex'); return h.slice(0, 8) + '-' + h.slice(8, 12) + '-4' + h.slice(13, 16) + '-a' + h.slice(17, 20) + '-' + h.slice(20, 32); };
		const [x0, y] = t.position;
		if (verschieben) for (const n of wf.nodes) if (n.position && n.position[0] > x0) n.position = [n.position[0] + 3 * spalte, n.position[1]];
		const [lesen, pruefen] = C_DataBaseKnoten.weicheKnoten(kennung, [ausloeser]);
		lesen.name = N.lesen; pruefen.name = N.pruefen;
		pruefen.parameters.jsCode = C_DataBaseKnoten.weicheJs(kennung, [ausloeser], { webhook: true, zusatz });
		const antwort = (name, code) => ({ name, type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1.5,
			parameters: { respondWith: 'json', responseBody: '={{ JSON.stringify($json.antwort) }}', options: { responseCode: code } } });
		const neu = [
			[lesen, [x0 + spalte, y]], [pruefen, [x0 + 2 * spalte, y]],
			[{ name: N.richtig, type: 'n8n-nodes-base.switch', typeVersion: 3.2, parameters: { mode: 'expression', numberOutputs: 3, output: '={{ $json.weiche === 409 ? 0 : $json.weiche === 503 ? 1 : 2 }}' } }, [x0 + 3 * spalte, y]],
			[antwort(N.f409, 409), [x0 + 4 * spalte, y - 288]], [antwort(N.f503, 503), [x0 + 4 * spalte, y - 144]],
			[{ name: N.stop, type: 'n8n-nodes-base.stopAndError', typeVersion: 1, parameters: { errorMessage: '={{ $json.intern }}' } }, [x0 + 5 * spalte, y - 144]]
		];
		for (const [n, p] of neu) wf.nodes.push(Object.assign(n, { id: id(n.name), position: p }));
		const ziele = (wf.connections[ausloeser] || { main: [[]] }).main[0] || [];
		const v = node => [{ node, type: 'main', index: 0 }];
		wf.connections[ausloeser] = { main: [v(N.lesen)] };
		Object.assign(wf.connections, {
			[N.lesen]: { main: [v(N.pruefen)] }, [N.pruefen]: { main: [v(N.richtig)] },
			[N.richtig]: { main: [v(N.f409), v(N.f503), ziele] }, [N.f503]: { main: [v(N.stop)] }
		});
		return wf;
	}

	// Live-Workflow (n8n-JSON) → Fassung mit Webhook-Weiche unter einer neuen Adresse (Gruppe D, 11.12.2026: die feste Adresse
	// übernimmt der Verteiler, team/n8n/bauen-verteiler.mjs). Sonst bleibt alles wie live (Knoten, Zugänge, Einstellungen).
	//   live:          n8n-JSON des Live-Workflows (nodes, connections, settings, name)
	//   pfad:          neue Webhook-Adresse aller Auslöser, z. B. 'wa-eingang-sb'
	//   ausloeser:     [{ name, zusatz, webhookId }] – je Auslöser eine Weiche (zusatz bei mehreren, z. B. ' (GET)'); alle Auslöser in derselben Spalte
	//   einstellungen: ergänzt bzw. ersetzt settings (z. B. timezone)
	static liveMitWebhookWeiche(live, kennung, { pfad, ausloeser, einstellungen = {} }) {
		const wf = JSON.parse(JSON.stringify({ name: live.name, nodes: live.nodes, connections: live.connections, settings: Object.assign({}, live.settings, einstellungen) }));
		const T = ausloeser.map(a => wf.nodes.find(n => n.name === a.name));
		if (T.some(t => !t)) throw new Error('C_DataBaseKnoten.liveMitWebhookWeiche: Auslöser fehlt');
		if (new Set(T.map(t => t.position[0])).size !== 1) throw new Error('C_DataBaseKnoten.liveMitWebhookWeiche: Auslöser stehen nicht in einer Spalte');
		ausloeser.forEach((a, i) => {
			T[i].parameters.path = pfad;
			if (a.webhookId) T[i].webhookId = a.webhookId;
			C_DataBaseKnoten.webhookWeicheEinbauen(wf, kennung, a.name, { zusatz: a.zusatz || '', verschieben: i === 0 });
		});
		return wf;
	}

	// Lage im Editor mit Webhook-Weiche: alles rechts vom Auslöser rückt 3 Spalten weiter, die Weiche steht dazwischen
	// (Fehlerzweige darüber). pos: { Name: [x, y] } ohne Weiche; Ergebnis: neue Tabelle (pos bleibt unverändert).
	static webhookWeicheLage(pos, ausloeser, { spalte = 224, zusatz = '' } = {}) {
		const N = C_DataBaseKnoten.weicheNamen(zusatz);
		const vorne = ausloeser.map(n => pos[n]).filter(Boolean);
		if (!vorne.length) throw new Error('C_DataBaseKnoten.webhookWeicheLage: Lage des Auslösers fehlt');
		const x0 = Math.max(...vorne.map(p => p[0])), y = vorne[0][1];
		const neu = {};
		for (const [n, p] of Object.entries(pos)) neu[n] = p[0] > x0 ? [p[0] + 3 * spalte, p[1]] : [...p];
		Object.assign(neu, {
			[N.lesen]: [x0 + spalte, y], [N.pruefen]: [x0 + 2 * spalte, y], [N.richtig]: [x0 + 3 * spalte, y],
			[N.f409]: [x0 + 4 * spalte, y - 288], [N.f503]: [x0 + 4 * spalte, y - 144], [N.stop]: [x0 + 5 * spalte, y - 144]
		});
		return neu;
	}

	// Ist die ID der Datentabelle für die Weiche schon eingetragen? (für Hinweise beim Bauen)
	static weicheOhneTabelle() {
		return !C_DatenbankWahl.TABELLE;
	}

	// Ausführung eines Speicher-Auftrags (C_MedienSpeicher). Der Auftrag muss im Eingangs-Item unter $json.<feld> stehen
	// (so liest ihn der S3-Knoten). Ergebnis: { kopf, kette } mit
	//   kopf:  Deklarationen (const <id>… = node(…);)
	//   kette: Ausdruck für die Kette bis zum letzten Knoten, an den man mit .to(…) weiterhängt
	// id:    Grundname für die Konstanten im SDK-Code (muss im Workflow eindeutig sein)
	// jeItem: für mehrere Dateien auf einmal (ein Auftrag je Item); sonst läuft der Knoten einmal.
	// abruf: false für Aufträge, die nur eine Adresse liefern (uploadAdresseHolen, leseAdresseHolen),
	//        true für Aufträge, bei denen der Speicher selbst etwas tun muss (loeschen)
	// Ergebnis danach immer mit medienSpeicher.ergebnis(items, auftrag) lesen.
	static speicher(kennung, name, id, { feld = 'speicher', abruf = false, jeItem = false } = {}) {
		// jeItem: einmal je Eingangs-Item (mehrere Dateien), sonst einmal (executeOnce)
		const einmal = jeItem ? '' : 'executeOnce: true, ';
		const s = C_DataBaseKnoten.speicherVariante(kennung);
		const x = C_DataBaseKnoten.ausdruck;
		const A = '$json.' + feld;
		if (kennung === 'supabase') {
			const k = `const ${id} = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: ${JSON.stringify(name)}, ${einmal}alwaysOutputData: true, ` +
				`parameters: { method: ${x('{{ ' + A + '.methode }}')}, url: ${x(s.basis + '{{ ' + A + '.pfad }}')}, authentication: 'predefinedCredentialType', nodeCredentialType: 'supabaseApi', ` +
				`sendBody: true, contentType: 'json', specifyBody: 'json', jsonBody: ${x('{{ JSON.stringify(' + A + '.body || {}) }}')}, ` +
				`options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } } }, ` +
				`credentials: ${s.zugang}, retryOnFail: true, maxTries: 3, waitBetweenTries: 1000 } });`;
			return { kopf: k, kette: id };
		}
		// S3: signieren (eigener Knoten; Upload- und Lese-Adressen sind damit fertig). Bei abruf zusätzlich die signierte
		// Adresse abrufen (z. B. DELETE), ohne Zugangsdaten: Die Signatur steckt in der Adresse.
		const signieren = `const ${id}${abruf ? 'Signieren' : ''} = node({ type: '${s.knoten}', version: 1, config: { name: ${JSON.stringify(abruf ? name + ': signieren' : name)}, onError: 'continueRegularOutput', ` +
			`parameters: { feld: ${JSON.stringify(feld)}, extern: ${JSON.stringify(s.extern)} }, credentials: ${s.zugang} } });`;
		if (!abruf) return { kopf: signieren, kette: id };
		const abrufen = `const ${id}Abrufen = node({ type: 'n8n-nodes-base.httpRequest', version: 4.5, config: { name: ${JSON.stringify(name + ': abrufen')}, ${einmal}alwaysOutputData: true, ` +
			`parameters: { method: ${x('{{ ' + A + '.methode }}')}, url: ${x('{{ ' + A + '.url }}')}, ` +
			`options: { timeout: 20000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'text' } } } } } });`;
		return { kopf: signieren + '\n' + abrufen, kette: id + 'Signieren.to(' + id + 'Abrufen)' };
	}
}

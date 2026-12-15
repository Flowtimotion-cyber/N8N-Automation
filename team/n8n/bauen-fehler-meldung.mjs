// Baut den Fehler-Workflow „PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)“: Error Trigger → Melden? (C_FehlerMeldung, Spam-Bremse)
// → E-Mail (n8n-Credential „SMTP account“). Gedacht für alle Workflows der PostgreSQL-Variante, solange sie in Entwicklung sind.
//
// Start:  node team/n8n/bauen-fehler-meldung.mjs --an <Empfänger> --von "<Name> <Absender>"
//         → team/n8n/out/fehler-meldung.postgre.workflow.json (zum Import in n8n)
// Die Adressen stehen absichtlich nicht im Repo (es ist öffentlich): Sie werden beim Bauen angegeben und landen nur in team/n8n/out/
// (git-ignoriert). Mehrere Empfänger mit Komma trennen. Der Absender muss zum SMTP-Zugang passen (bei Gmail: dessen Adresse).
// Getestet: team/test/fehler-meldung.test.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

const hier = dirname(fileURLToPath(import.meta.url));
export const NAME = 'PORTAL: Fehlermeldung (PostgreSQL-Entwicklung)';
export const SMTP = { id: 'AmekA6FZj4ee7KiO', name: 'SMTP account' };
const ADRESSE = /^[^\s@<>,]+@[^\s@<>,]+\.[a-z]{2,}$/i;

export const LIB = readFileSync(join(hier, 'C_FehlerMeldung.js'), 'utf8').replace(/^export /gm, '');
export const CODE = LIB + `
// ===== Knoten „Melden?“ =====
const m = C_FehlerMeldung.pruefen($getWorkflowStaticData('global'), $input.first().json, Date.now());
return m ? [{ json: m }] : [];
`;

export function workflowBauen(an, von) {
	const liste = String(an || '').split(',').map(x => x.trim()).filter(Boolean);
	if (!liste.length || !liste.every(x => ADRESSE.test(x))) throw new Error('bauen-fehler-meldung: --an <Adresse>[,<Adresse>…] fehlt oder ist ungültig');
	const absender = /<([^>]+)>/.exec(String(von || ''));
	if (!von || !ADRESSE.test(absender ? absender[1] : String(von).trim())) throw new Error('bauen-fehler-meldung: --von "<Name> <Adresse>" fehlt oder ist ungültig');
	return {
		name: NAME,
		nodes: [
			{ id: randomUUID(), name: 'Fehler abgefangen', type: 'n8n-nodes-base.errorTrigger', typeVersion: 1, position: [0, 0], parameters: {} },
			{ id: randomUUID(), name: 'Melden?', type: 'n8n-nodes-base.code', typeVersion: 2, position: [220, 0], parameters: { mode: 'runOnceForAllItems', jsCode: CODE }, onError: 'continueRegularOutput' },
			{ id: randomUUID(), name: 'E-Mail', type: 'n8n-nodes-base.emailSend', typeVersion: 2.1, position: [440, 0], webhookId: randomUUID(),
				parameters: { fromEmail: String(von).trim(), toEmail: liste.join(', '), subject: '={{ $json.betreff }}', emailFormat: 'text', text: '={{ $json.text }}', options: { appendAttribution: false } },
				credentials: { smtp: SMTP } }
		],
		connections: {
			'Fehler abgefangen': { main: [[{ node: 'Melden?', type: 'main', index: 0 }]] },
			'Melden?': { main: [[{ node: 'E-Mail', type: 'main', index: 0 }]] }
		},
		settings: { executionOrder: 'v1', timezone: 'Europe/Berlin', availableInMCP: true },
		pinData: {}
	};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : ''; };
	const wf = workflowBauen(arg('--an'), arg('--von'));
	mkdirSync(join(hier, 'out'), { recursive: true });
	writeFileSync(join(hier, 'out', 'fehler-meldung.postgre.workflow.json'), JSON.stringify(wf, null, '\t') + '\n');
	console.log('geschrieben: team/n8n/out/fehler-meldung.postgre.workflow.json („' + NAME + '“, an ' + wf.nodes[2].parameters.toEmail + ')');
}

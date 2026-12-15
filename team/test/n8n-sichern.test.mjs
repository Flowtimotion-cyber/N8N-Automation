// Tests für team/server/C_N8nSicherung.js (Einordnung und Schwärzen der n8n-Sicherung). Start: npm run test:team:n8n-sichern
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { C_N8nSicherung } from '../server/C_N8nSicherung.js';

const S = C_N8nSicherung, P = S.PLATZHALTER;

test('Einordnung: Team, Kurse, Momentum ins Repo; Kunden und Privates nicht', () => {
	for (const n of ['KURS: Setup-Assistent (Chat mit Screenshots)', 'TEAM: Chat (Portal, PostgreSQL)', 'SOCIAL PRÜFUNG: Queue ansehen (manuell, nur lesen)',
		'KOM: WhatsApp Eingang (Workflow A)', 'PORTAL: Datenbank-Wahl setzen', 'Klassenbuch – Wochenlauf (Produktiv)', 'KLASSENBUCH: Monatserinnerung PDF (Telegram)',
		'LEADMAGNET: Unternehmer (Förder-Check, Lernstand)', 'WÄCHTER: Portal-Freigabe (intern)', 'WA PRÜFUNG: Meta-Zuordnung lesen (inaktiv, manuell)',
		'ChatGPT Ads – Tagesbericht Momentum', '⚠️ Überwacher – Fehler-Benachrichtigung', '🩺 Wächter – Wochen-Check aller Automationen',
		'TEST: Portal-API v2 (Supabase, Agenten) (Repo)', 'VERTRIEB: Reaktivierung Antwort → Portal-Aufgabe', 'WEB: Statistik speichern (intern)'])
		assert.ok(S.insRepo(n), n);
	for (const n of ['Dialyse – Eintrag per Telegram', 'WIO: Calendly -> GHL Lead', 'HF: Kunden-API', 'META-APP: Kunden-Onboarding (Start + Instagram-Callback)',
		'Hermetik | Rechtstexte-Agent (Impressum & Datenschutz)', 'Twenty - Anrufaufnahmen automatisieren', 'My workflow', 'WF_EMailTest',
		'RECHNUNG: Erinnerung wiederkehrende Rechnungen', 'Instagram Setter v3 — AI Agent + KB + Meta Reply', 'TEAMWORK: fremd', 'KURSE: fremd'])
		assert.ok(!S.insRepo(n), n);
});

test('Schwärzen: Felder, Header-Paare, Muster, bekannte Werte; Ausdrücke bleiben', () => {
	const wf = {
		id: 'abc', name: 'TEAM: Probe', pinData: { X: [{ json: { email: 'a@b.de' } }] }, staticData: { lastId: 5 },
		nodes: [
			{ name: 'HTTP', parameters: {
				url: 'https://api.telegram.org/bot1234567890:AAEhBP0av18ABCDEFGHIJKLMNOPQRSTUVWXYZ/sendMessage',
				headerParameters: { parameters: [{ name: 'Authorization', value: 'Bearer abcdefghijklmnop1234' }, { name: 'X-Wahl-Geheim', value: 'sehrgeheim123' }, { name: 'Accept', value: 'application/json' }] },
				apiKey: 'k-0123456789abcdef', token: '={{ $json.token }}', secret: '' } },
			{ name: 'Code', parameters: { jsCode: 'const k = "sk-proj-AAAAAAAAAAAAAAAAAAAA";\nconst g = "MEINBEKANNTESGEHEIMNIS42";\nreturn [];' } },
			{ name: 'Harmlos', parameters: { webhookId: '55498f00-289d-43ca-899e-f23fbf4c0d69', text: 'Hallo Welt', path: 'kurs-community' } }
		],
		connections: { HTTP: { main: [[{ node: 'Code', type: 'main', index: 0 }]] } }
	};
	const { workflow: w, funde } = S.schwaerzen(wf, ['MEINBEKANNTESGEHEIMNIS42', 'kurz']);
	assert.equal(w.pinData, undefined);
	assert.equal(w.staticData, undefined);
	const p = w.nodes[0].parameters;
	assert.equal(p.url, 'https://api.telegram.org/bot' + P + '/sendMessage');
	assert.equal(p.headerParameters.parameters[0].value, P);
	assert.equal(p.headerParameters.parameters[1].value, P);
	assert.equal(p.headerParameters.parameters[2].value, 'application/json');
	assert.equal(p.apiKey, P);
	assert.equal(p.token, '={{ $json.token }}');
	assert.equal(p.secret, '');
	assert.equal(w.nodes[1].parameters.jsCode, 'const k = "' + P + '";\nconst g = "' + P + '";\nreturn [];');
	assert.deepEqual(w.nodes[2], wf.nodes[2]);
	assert.deepEqual(w.connections, wf.connections);
	// Original unverändert, Bericht ohne Werte
	assert.equal(wf.nodes[0].parameters.apiKey, 'k-0123456789abcdef');
	assert.ok(funde.length >= 6);
	for (const f of funde) assert.ok(!JSON.stringify(f).includes('MEINBEKANNTES') && !JSON.stringify(f).includes('abcdefghijklmnop'));
	assert.ok(funde.some(f => f.knoten === 'HTTP' && f.regel === 'Telegram-Token'));
	assert.ok(funde.some(f => f.knoten === 'Code' && f.regel === 'bekannter Wert'));
	// zweimal schwärzen ändert nichts mehr
	assert.deepEqual(S.schwaerzen(w, ['MEINBEKANNTESGEHEIMNIS42']).funde, []);
});

test('Schwärzen: geheime Konstanten im Code und E-Mail-Adressen', () => {
	const code = [
		'const VERIFY_TOKEN = "MOMENTUM_VERIFY_2026_abc";',
		"const APP_SECRET = 'META0123456789abcdef';",
		'const conf = { appSecret: "s3cr3tValue99", token: $json.token, name: "Timo" };',
		'const PLATZ = "__DATENBANK_WAHL_GEHEIM__"; const GEHEIM = "__DATENBANK_WAHL_GEHEIM__";',
		'const an = "timo@hermetikmarketing.de, hermetikm@gmail.com, x@bitte-eintragen.invalid";',
		"return { token: ok ? token : 'ungueltig' };"
	];
	const wf = { id: 'x', name: 'SOCIAL: Probe', nodes: [{ name: 'Code', parameters: { jsCode: code.join('\n') } }] };
	const { workflow: w, funde } = S.schwaerzen(wf, [], { oeffentlich: ['hermetikm@gmail.com'] });
	assert.deepEqual(w.nodes[0].parameters.jsCode.split('\n'), [
		'const VERIFY_TOKEN = "' + P + '";',
		"const APP_SECRET = '" + P + "';",
		'const conf = { appSecret: "' + P + '", token: $json.token, name: "Timo" };',
		code[3],
		'const an = "' + S.EMAIL_PLATZHALTER + ', hermetikm@gmail.com, x@bitte-eintragen.invalid";',
		code[5]
	]);
	assert.ok(funde.some(f => f.regel === 'geheime Konstante im Code'));
	assert.ok(funde.some(f => f.regel === 'E-Mail-Adresse'));
	assert.deepEqual(S.schwaerzen(w, [], { oeffentlich: ['hermetikm@gmail.com'] }).funde, []);
});

test('Bekannte Werte aus .hide-Dateien', () => {
	const b = S.bekannteAus(['{ "geheim": "Abc123def456ghi", "url": "https://n8n.hm-storage.de/webhook/x", "kurz": "abc" }', 'KEY=Zz9yY8xX7wW6vV5\nname Timo C_MedienSpeicher_S3.js\n']);
	assert.ok(!b.includes('C_MedienSpeicher_S3.js'), 'Dateinamen sind keine Geheimnisse');
	assert.ok(b.includes('Abc123def456ghi'));
	assert.ok(b.includes('Zz9yY8xX7wW6vV5'));
	assert.ok(!b.some(x => x.startsWith('https://')));
	assert.ok(!b.includes('abc') && !b.includes('Timo'));
});

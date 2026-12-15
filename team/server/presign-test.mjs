// Prüft, ob der Medienspeicher (rclone serve s3) signierte Adressen (S3 presigned URLs) annimmt.
//
// Auf dem Server als root ausführen (liest den Zugang aus /etc/medienspeicher/s3.env):
//   node presign-test.mjs
// Über die öffentliche Adresse (Traefik):  node presign-test.mjs https://speicher.hm-storage.de
//   prüft dann zusätzlich CORS; gelöscht wird immer intern über 127.0.0.1:8333.
//
// Ablauf: ohne Signatur hochladen (muss scheitern), mit gefälschter Signatur (muss scheitern),
// signiert hochladen, signiert lesen, abgelaufene Adresse (muss scheitern), signiert löschen.
// Testdatei: oeffentlich/presign-test/test.txt (wird am Ende wieder gelöscht).
//
// Großer Upload (vom eigenen PC aus, damit er wie im Browser über Internet und Traefik läuft):
//   1. Server:  node presign-test.mjs gross https://speicher.hm-storage.de [stunden]
//      gibt signierte PUT- und GET-Adressen (Standard 2 Stunden gültig) und fertige
//      PowerShell-Befehle aus. Ziel: privat/presign-test/gross.bin (verschlüsselter Bereich).
//   2. PC:      die ausgegebenen Befehle ausführen (Hochladen, Zurücklesen, Prüfsummen).
//   3. Server:  node presign-test.mjs gross-pruefen    Größe im Speicher, Hinweise zu All-Inkl
//   4. Server:  node presign-test.mjs gross-loeschen   Testdatei wieder entfernen

import { createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const INTERN = 'http://127.0.0.1:8333';
const MODI = ['gross', 'gross-pruefen', 'gross-loeschen'];
const MODUS = MODI.includes(process.argv[2]) ? process.argv[2] : 'test';
const ARGUMENTE = MODUS === 'test' ? process.argv.slice(2) : process.argv.slice(3);
const ENDPUNKT = (ARGUMENTE[0] || INTERN).replace(/\/+$/, '');
const PORTAL = 'https://flowtimotion-cyber.github.io';
const REGION = 'us-east-1';

function zugangLesen() {
	const zeile = readFileSync('/etc/medienspeicher/s3.env', 'utf8')
		.split('\n')
		.find(z => z.startsWith('RCLONE_AUTH_KEY='));
	if (!zeile) throw new Error('RCLONE_AUTH_KEY fehlt in /etc/medienspeicher/s3.env');
	const wert = zeile.slice('RCLONE_AUTH_KEY='.length).trim().replace(/^['"]+|['"]+$/g, '');
	const [zugang, geheim] = wert.split(',');
	if (!zugang || !geheim) throw new Error('RCLONE_AUTH_KEY hat nicht die Form ZUGANG,GEHEIM');
	return { zugang, geheim };
}

const kodieren = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const sha256 = s => createHash('sha256').update(s).digest('hex');
const hmac = (k, s) => createHmac('sha256', k).update(s).digest();

// Signierte Adresse nach AWS Signature V4 (Signatur in der Adresse, Inhalt nicht signiert)
function signierteAdresse({ methode, bucket, pfad, gueltigSek, zugang, geheim, jetzt = new Date(), endpunkt = ENDPUNKT }) {
	const url = new URL(endpunkt);
	const amzDatum = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
	const tag = amzDatum.slice(0, 8);
	const bereich = `${tag}/${REGION}/s3/aws4_request`;
	const uri = '/' + [bucket, ...pfad.split('/')].map(kodieren).join('/');
	const parameter = {
		'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
		'X-Amz-Credential': `${zugang}/${bereich}`,
		'X-Amz-Date': amzDatum,
		'X-Amz-Expires': String(gueltigSek),
		'X-Amz-SignedHeaders': 'host',
	};
	const abfrage = Object.keys(parameter).sort()
		.map(k => kodieren(k) + '=' + kodieren(parameter[k]))
		.join('&');
	const kanonisch = [methode, uri, abfrage, `host:${url.host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
	const zuSignieren = ['AWS4-HMAC-SHA256', amzDatum, bereich, sha256(kanonisch)].join('\n');
	let schluessel = hmac('AWS4' + geheim, tag);
	for (const teil of [REGION, 's3', 'aws4_request']) schluessel = hmac(schluessel, teil);
	const signatur = createHmac('sha256', schluessel).update(zuSignieren).digest('hex');
	return `${url.origin}${uri}?${abfrage}&X-Amz-Signature=${signatur}`;
}

async function schritt(name, erwartetOk, anfrage) {
	let antwort, text = '';
	try {
		antwort = await anfrage();
		text = await antwort.text();
	} catch (e) {
		console.log(`FEHLER  ${name}: ${e.message}`);
		return { ok: false };
	}
	const passt = antwort.ok === erwartetOk;
	console.log(`${passt ? 'OK    ' : 'FALSCH'}  ${name}: HTTP ${antwort.status}${text ? ' – ' + text.replace(/\s+/g, ' ').slice(0, 160) : ''}`);
	return { ok: passt, text };
}

const { zugang, geheim } = zugangLesen();

if (MODUS !== 'test') {
	await grosserUpload();
	process.exit(process.exitCode || 0);
}

// ---- Großer Upload ------------------------------------------------------------------

async function grosserUpload() {
	const gross = { bucket: 'privat', pfad: 'presign-test/gross.bin', zugang, geheim };

	if (MODUS === 'gross') {
		if (ENDPUNKT === INTERN) {
			console.log('Bitte die öffentliche Adresse angeben, z. B.:');
			console.log('  node presign-test.mjs gross https://speicher.hm-storage.de');
			process.exitCode = 2;
			return;
		}
		const sek = Math.round((Number(ARGUMENTE[1]) || 2) * 3600);
		const hoch = signierteAdresse({ ...gross, methode: 'PUT', gueltigSek: sek });
		const lesen = signierteAdresse({ ...gross, methode: 'GET', gueltigSek: sek });
		const bis = new Date(Date.now() + sek * 1000).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });
		const zeilenende = '`n';	// Zeilenumbruch in PowerShell-Zeichenketten
		console.log(`Ziel: ${ENDPUNKT}/privat/presign-test/gross.bin, Adressen gültig bis ${bis}.`);
		console.log('Die Adressen sind Zugangsdaten auf Zeit: nicht weitergeben, nicht committen.\n');
		console.log('Auf dem PC in PowerShell, im Ordner der Testdatei:\n');
		console.log('# a) Testdatei anlegen (1,5 GB), oder statt test.bin ein echtes großes Video nehmen');
		console.log('fsutil file createnew test.bin 1610612736\n');
		console.log('# b) Hochladen (PUT); am Ende HTTP-Code, Dauer und Geschwindigkeit');
		console.log(`curl.exe -T test.bin -H "Content-Type: application/octet-stream" -w "${zeilenende}HTTP %{http_code}, %{time_total} s, %{speed_upload} Byte/s${zeilenende}" "${hoch}"\n`);
		console.log('# c) Zurücklesen (GET)');
		console.log(`curl.exe -o zurueck.bin -w "${zeilenende}HTTP %{http_code}, %{time_total} s, %{speed_download} Byte/s${zeilenende}" "${lesen}"\n`);
		console.log('# d) Prüfsummen vergleichen (müssen gleich sein)');
		console.log('Get-FileHash test.bin, zurueck.bin | Format-Table Hash, Path\n');
		console.log('Danach auf dem Server:  node presign-test.mjs gross-pruefen');
		return;
	}

	if (MODUS === 'gross-pruefen') {
		const kopf = signierteAdresse({ ...gross, methode: 'HEAD', gueltigSek: 300, endpunkt: INTERN });
		const antwort = await fetch(kopf, { method: 'HEAD' });
		if (antwort.ok) {
			const bytes = Number(antwort.headers.get('content-length'));
			console.log(`Im Medienspeicher: ${bytes} Byte (${(bytes / 1024 ** 3).toFixed(2)} GiB), geändert ${antwort.headers.get('last-modified')}`);
		} else {
			console.log(`Im Medienspeicher nicht gefunden: HTTP ${antwort.status}`);
			process.exitCode = 1;
		}
		console.log('\nBei All-Inkl angekommen? (entschlüsselte Sicht über medien-privat):');
		console.log('  sudo -u medienspeicher rclone --config /etc/medienspeicher/rclone.conf lsl medien-privat:presign-test');
		console.log('Noch im Zwischenspeicher (wartet auf Übertragung), wenn hier etwas steht:');
		console.log('  find /var/cache/medienspeicher -name gross.bin -ls');
		return;
	}

	// gross-loeschen
	const weg = signierteAdresse({ ...gross, methode: 'DELETE', gueltigSek: 300, endpunkt: INTERN });
	const antwort = await fetch(weg, { method: 'DELETE' });
	console.log(antwort.ok ? 'Testdatei privat/presign-test/gross.bin gelöscht.' : `Löschen fehlgeschlagen: HTTP ${antwort.status} ${await antwort.text()}`);
	process.exitCode = antwort.ok ? 0 : 1;
}

// ---- Normaler Test ------------------------------------------------------------------

const ziel ={ bucket: 'oeffentlich', pfad: 'presign-test/test.txt', zugang, geheim };
const inhalt = 'Presign-Test ' + new Date().toISOString();
const ergebnisse = [];

console.log(`Medienspeicher: ${ENDPUNKT}\n`);

ergebnisse.push(await schritt('Hochladen ohne Signatur wird abgelehnt', false,
	() => fetch(`${ENDPUNKT}/oeffentlich/presign-test/test.txt`, { method: 'PUT', body: inhalt })));

const gefaelscht = signierteAdresse({ ...ziel, methode: 'PUT', gueltigSek: 300, geheim: 'falsch' + geheim });
ergebnisse.push(await schritt('Hochladen mit falscher Signatur wird abgelehnt', false,
	() => fetch(gefaelscht, { method: 'PUT', body: inhalt })));

const hoch = signierteAdresse({ ...ziel, methode: 'PUT', gueltigSek: 300 });
ergebnisse.push(await schritt('Signiert hochladen', true,
	() => fetch(hoch, { method: 'PUT', body: inhalt, headers: { 'Content-Type': 'text/plain' } })));

const lesen = signierteAdresse({ ...ziel, methode: 'GET', gueltigSek: 300 });
const gelesen = await schritt('Signiert lesen', true, () => fetch(lesen));
ergebnisse.push(gelesen);
if (gelesen.ok && gelesen.text !== inhalt) {
	console.log('FALSCH  Gelesener Inhalt weicht ab');
	ergebnisse.push({ ok: false });
}

const alt = signierteAdresse({ ...ziel, methode: 'GET', gueltigSek: 60, jetzt: new Date(Date.now() - 3600e3) });
ergebnisse.push(await schritt('Abgelaufene Adresse wird abgelehnt', false, () => fetch(alt)));

if (ENDPUNKT !== INTERN) {
	const vorab = await fetch(hoch, { method: 'OPTIONS', headers: { Origin: PORTAL, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'content-type' } });
	const erlaubt = vorab.headers.get('access-control-allow-origin');
	const passt = erlaubt === PORTAL && /PUT/.test(vorab.headers.get('access-control-allow-methods') || '');
	console.log(`${passt ? 'OK    ' : 'FALSCH'}  CORS-Vorabfrage vom Portal: HTTP ${vorab.status}, Allow-Origin ${erlaubt}`);
	ergebnisse.push({ ok: passt });
	const fremd = await fetch(hoch, { method: 'OPTIONS', headers: { Origin: 'https://boese.example', 'Access-Control-Request-Method': 'PUT' } });
	const fremdOk = !fremd.headers.get('access-control-allow-origin');
	console.log(`${fremdOk ? 'OK    ' : 'FALSCH'}  CORS für fremde Seite verweigert: Allow-Origin ${fremd.headers.get('access-control-allow-origin')}`);
	ergebnisse.push({ ok: fremdOk });
}

const weg = signierteAdresse({ ...ziel, methode: 'DELETE', gueltigSek: 300, endpunkt: INTERN });
ergebnisse.push(await schritt('Signiert löschen', true, () => fetch(weg, { method: 'DELETE' })));

const fehler = ergebnisse.filter(e => !e.ok).length;
console.log(fehler ? `\n${fehler} Prüfung(en) nicht wie erwartet.` : '\nAlle Prüfungen wie erwartet: signierte Adressen funktionieren.');
process.exitCode = fehler ? 1 : 0;

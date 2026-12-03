// Tests für C_MedienSpeicher_S3 (team/n8n/C_MedienSpeicher_S3.js) und den eigenen n8n-Knoten
// „Medienspeicher: Adresse signieren“ (team/n8n-knoten/MedienSpeicherS3.node.js). Start: npm run test:team:speicher
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import vm from 'node:vm';

// Klassen wie im Workflow laden (ohne export, ohne require; im Kontext gibt es nur encodeURIComponent)
const N8N = new URL('../n8n/', import.meta.url);
const S3 = vm.runInNewContext(['C_MedienSpeicher.js', 'C_MedienSpeicher_S3.js'].map(d => readFileSync(new URL(d, N8N), 'utf8')).join('\n') + '\nC_MedienSpeicher_S3', { encodeURIComponent });
const { MedienSpeicherS3 } = createRequire(import.meta.url)('../n8n-knoten/MedienSpeicherS3.node.js');

const JETZT = new Date('2026-12-01T12:00:00Z');
const ZUGANG = { intern: 'http://127.0.0.1:8333', extern: 'https://speicher.hm-storage.de', region: 'us-east-1', zugang: 'zugang01', geheim: 'geheim0123456789' };
const BEREICHE = {
	'medien-roh': { oeffentlich: false, bucket: 'privat' },
	'social-ideen': { oeffentlich: true, bucket: 'oeffentlich', adresse: 'https://hm-storage.de/TeamPortalDB/' },
};
const speicher = (b = BEREICHE) => new S3(b);
const signiert = auftrag => S3.signierteAdresse(auftrag.signieren, ZUGANG, JETZT);
const bytes = b => Array.from(b);

// Vergleichsfassung mit Node-crypto, wie in team/server/presign-test.mjs (dort gegen den echten Server geprüft)
function referenz({ methode, basis, bucket, schluessel, sekunden, zugang, geheim, jetzt, zusatz = {} }) {
	const kod = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
	const url = new URL(basis);
	const amz = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
	const tag = amz.slice(0, 8);
	const bereich = `${tag}/us-east-1/s3/aws4_request`;
	const uri = '/' + [bucket, ...schluessel.split('/')].map(kod).join('/');
	const p = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${zugang}/${bereich}`, 'X-Amz-Date': amz, 'X-Amz-Expires': String(sekunden), 'X-Amz-SignedHeaders': 'host', ...zusatz };
	const abfrage = Object.keys(p).sort().map(k => kod(k) + '=' + kod(p[k])).join('&');
	const kanonisch = [methode, uri, abfrage, `host:${url.host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
	const zuSignieren = ['AWS4-HMAC-SHA256', amz, bereich, createHash('sha256').update(kanonisch).digest('hex')].join('\n');
	let k = createHmac('sha256', 'AWS4' + geheim).update(tag).digest();
	for (const t of ['us-east-1', 's3', 'aws4_request']) k = createHmac('sha256', k).update(t).digest();
	return `${url.origin}${uri}?${abfrage}&X-Amz-Signature=${createHmac('sha256', k).update(zuSignieren).digest('hex')}`;
}

// n8n-Umgebung für den Knoten nachbilden
function knotenAusfuehren(items, { parameter = {}, cred = {}, weiterBeiFehler = false } = {}) {
	const p = { feld: 'speicher', extern: ZUGANG.extern, ...parameter };
	const c = { endpoint: ZUGANG.intern, region: 'us-east-1', accessKeyId: ZUGANG.zugang, secretAccessKey: ZUGANG.geheim, forcePathStyle: true, ...cred };
	const kontext = {
		getInputData: () => items,
		getNodeParameter: name => p[name],
		getCredentials: async name => { assert.equal(name, 's3'); return c; },
		continueOnFail: () => weiterBeiFehler,
	};
	return new MedienSpeicherS3().execute.call(kontext);
}

test('SHA-256 gleich wie Node-crypto (alle Längen um die Blockgrenzen, zufällige Bytes)', () => {
	assert.equal(S3.hex(S3.sha256([])), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
	assert.equal(S3.hex(S3.sha256(S3.utf8('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
	for (let n = 0; n <= 200; n++) {
		const b = randomBytes(n);
		assert.equal(S3.hex(S3.sha256(bytes(b))), createHash('sha256').update(b).digest('hex'), 'Länge ' + n);
	}
	const gross = randomBytes(100000);
	assert.equal(S3.hex(S3.sha256(bytes(gross))), createHash('sha256').update(gross).digest('hex'), '100 kB');
});

test('UTF-8 gleich wie Node (Umlaute, €, Emoji)', () => {
	for (const t of ['', 'abc', 'Größe äöüß', '€ 5', 'Video 😀 ok', 'ǅࠀ￿']) {
		assert.deepEqual(Array.from(S3.utf8(t)), bytes(Buffer.from(t, 'utf8')), t);
	}
});

test('HMAC-SHA256 gleich wie Node-crypto (auch Schlüssel über 64 Byte)', () => {
	for (const n of [0, 1, 32, 63, 64, 65, 100, 200]) {
		const k = randomBytes(n), m = randomBytes(97);
		assert.equal(S3.hex(S3.hmac(bytes(k), bytes(m))), createHmac('sha256', k).update(m).digest('hex'), 'Schlüssel ' + n);
	}
});

test('Beispiel aus der AWS-Dokumentation (presigned GET, examplebucket/test.txt)', () => {
	const url = S3.adresse({
		methode: 'GET', basis: 'https://examplebucket.s3.amazonaws.com', uri: '/test.txt', sekunden: 86400,
		zugang: 'AKIAIOSFODNN7EXAMPLE', geheim: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', jetzt: new Date('2013-05-24T00:00:00Z'),
	});
	assert.match(url, /&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404$/);
});

test('Gleiche Adressen wie presign-test.mjs (Umlaute, Leerzeichen, Sonderzeichen)', () => {
	const s = speicher();
	for (const pfad of ['2026/12/up_abc_video.mp4', 'ordner mit leer/Größe (1)!.mp4', "a'b*c/d~e_f.g-h"]) {
		const erwartet = (m, basis, sek) => referenz({ methode: m, basis, bucket: 'privat', schluessel: 'medien-roh/' + pfad, sekunden: sek, ...ZUGANG, jetzt: JETZT });
		assert.equal(signiert(s.uploadAdresseHolen('medien-roh', pfad)), erwartet('PUT', ZUGANG.extern, 7200), 'PUT ' + pfad);
		assert.equal(signiert(s.leseAdresseHolen('medien-roh', pfad, 3600)), erwartet('GET', ZUGANG.extern, 3600), 'GET ' + pfad);
		assert.equal(signiert(s.loeschen('medien-roh', pfad)), erwartet('DELETE', ZUGANG.intern, 300), 'DELETE ' + pfad);
	}
});

test('Herunterladen: Dateiname als response-content-disposition mitsigniert (auch Umlaute, Anführungszeichen)', () => {
	const s = speicher();
	for (const name of ['video.mp4', 'Dreh ä "Test".mov', 'a/b\\c.mp4']) {
		const a = s.leseAdresseHolen('medien-roh', '2026/12/up_abc_x.mp4', 3600, name);
		const cd = a.signieren.abfrage['response-content-disposition'];
		assert.match(cd, /^attachment; filename="[ -~]*"; filename\*=UTF-8''/);
		assert.ok(!/[/\\]/.test(cd.split('filename*')[0].replace('attachment; filename=', '')), 'kein Pfad im Dateinamen');
		const erwartet = referenz({ methode: 'GET', basis: ZUGANG.extern, bucket: 'privat', schluessel: 'medien-roh/2026/12/up_abc_x.mp4', sekunden: 3600, ...ZUGANG, jetzt: JETZT, zusatz: { 'response-content-disposition': cd } });
		assert.equal(signiert(a), erwartet, name);
	}
	// Nur erlaubte Parameter, nur beim Lesen
	assert.throws(() => S3.signierteAdresse({ ...s.uploadAdresseHolen('medien-roh', 'a.mp4').signieren, abfrage: { 'response-content-disposition': 'attachment' } }, ZUGANG, JETZT), /ungültiger Parameter/);
	assert.throws(() => S3.signierteAdresse({ ...s.leseAdresseHolen('medien-roh', 'a.mp4', 3600).signieren, abfrage: { 'X-Amz-Expires': '999999' } }, ZUGANG, JETZT), /ungültiger Parameter/);
	// ohne Dateiname: Adresse wie bisher
	assert.equal(s.leseAdresseHolen('medien-roh', 'a.mp4', 3600).signieren.abfrage, undefined);
	// Anzeigename: inline (ansehen), Speichern im Viewer unter dem Originalnamen
	const inline = s.leseAdresseHolen('medien-roh', 'a/Plan_M_rz.pdf', 3600, undefined, 'Plan März.pdf').signieren.abfrage['response-content-disposition'];
	assert.equal(inline, 'inline; filename="Plan M_rz.pdf"; filename*=UTF-8\'\'Plan%20M%C3%A4rz.pdf');
	// herunterladen hat Vorrang
	assert.match(s.leseAdresseHolen('medien-roh', 'a.pdf', 3600, 'x.pdf', 'y.pdf').signieren.abfrage['response-content-disposition'], /^attachment; filename="x\.pdf"/);
});

test('Aufträge: kein Geheimnis nötig, Bucket und Ordner aus dem Bereich', () => {
	const s = speicher();
	const hoch = s.uploadAdresseHolen('medien-roh', '2026/12/a.mp4');
	assert.equal(hoch.methode, null, 'nach dem Signieren nichts mehr abzurufen');
	assert.deepEqual({ ...hoch.signieren }, { methode: 'PUT', wo: 'extern', uri: '/privat/medien-roh/2026/12/a.mp4', sekunden: 7200 });
	assert.deepEqual({ ...s.leseAdresseHolen('social-ideen', 'ideen/b.png', 60).signieren }, { methode: 'GET', wo: 'extern', uri: '/oeffentlich/social-ideen/ideen/b.png', sekunden: 60 });
	const weg = s.loeschen('medien-roh', '2026/12/a.mp4');
	assert.equal(weg.methode, 'DELETE', 'HTTP-Knoten schickt die Anfrage');
	assert.equal(weg.signieren.wo, 'intern');

	const url = signiert(hoch);
	assert.ok(url.startsWith('https://speicher.hm-storage.de/privat/medien-roh/2026/12/a.mp4?'));
	assert.match(url, /X-Amz-Credential=zugang01%2F20261201%2Fus-east-1%2Fs3%2Faws4_request&/);
	assert.ok(!url.includes(ZUGANG.geheim), 'Geheimnis steht nicht in der Adresse');
	assert.ok(signiert(weg).startsWith('http://127.0.0.1:8333/privat/'), 'Löschen über die interne Adresse');

	const ohne = speicher({ roh: { oeffentlich: false, bucket: 'privat', praefix: '' } });
	assert.equal(ohne.uploadAdresseHolen('roh', 'x.mp4').signieren.uri, '/privat/x.mp4', 'ohne Ordner');
});

test('Antworten des Knotens auswerten', () => {
	const s = speicher();
	assert.equal(s.uploadAdresse(null), null);
	assert.equal(s.uploadAdresse({}), null);
	assert.equal(s.uploadAdresse({ url: 'javascript:alert(1)' }), null);
	assert.equal(s.leseAdresse({ url: 'https://speicher.hm-storage.de/privat/x?a=1' }), 'https://speicher.hm-storage.de/privat/x?a=1');
});

test('Gültigkeit der Lese-Adresse: 60 bis 86400 Sekunden', () => {
	const s = speicher();
	assert.throws(() => s.leseAdresseHolen('medien-roh', 'a.mp4', 59), /ungültige Gültigkeit/);
	assert.throws(() => s.leseAdresseHolen('medien-roh', 'a.mp4', 86401), /ungültige Gültigkeit/);
	assert.throws(() => s.leseAdresseHolen('medien-roh', 'a.mp4', 'x'), /ungültige Gültigkeit/);
	assert.match(signiert(s.leseAdresseHolen('medien-roh', 'a.mp4', 86400)), /X-Amz-Expires=86400&/);
});

test('Öffentliche Adresse', () => {
	const s = speicher();
	assert.equal(s.oeffentlicheAdresse('social-ideen', 'ideen/2026/12/bild_1_Größe.png'), 'https://hm-storage.de/TeamPortalDB/social-ideen/ideen/2026/12/bild_1_Gr%C3%B6%C3%9Fe.png');
	assert.equal(s.oeffentlicheAdresse('social-ideen', ''), null, 'ohne Pfad');
	assert.throws(() => s.oeffentlicheAdresse('medien-roh', 'a.mp4'), /privat/);
});

test('Ungültige Pfade, Bereiche und Einstellungen', () => {
	const s = speicher();
	for (const p of ['', '/a.mp4', 'a//b.mp4', '../a.mp4', 'a/./b.mp4', 'a/']) {
		assert.throws(() => s.uploadAdresseHolen('medien-roh', p), /ungültiger Pfad/, JSON.stringify(p));
		assert.throws(() => s.loeschen('medien-roh', p), /ungültiger Pfad/, JSON.stringify(p));
	}
	assert.throws(() => s.uploadAdresseHolen('gibts-nicht', 'a.mp4'), /unbekannter Bereich/);
	assert.throws(() => speicher({ aa: { oeffentlich: false, bucket: 'A_B' } }), /keinen gültigen Bucket/);
	assert.throws(() => speicher({ aa: { oeffentlich: true, bucket: 'oeffentlich' } }), /ungültige Adresse für adresse von „aa“/);
	assert.throws(() => speicher({ aa: { oeffentlich: false, bucket: 'privat', praefix: '../x' } }), /ungültiger Pfad/);
});

test('Signieren prüft den Auftrag (der Knoten signiert nichts Beliebiges)', () => {
	const gut = { methode: 'PUT', wo: 'extern', uri: '/privat/a.mp4', sekunden: 60 };
	assert.ok(S3.signierteAdresse(gut, ZUGANG, JETZT));
	const falsch = [
		[{ ...gut, methode: 'POST' }, /ungültige Methode/],
		[{ ...gut, wo: 'woanders' }, /intern oder extern/],
		[{ ...gut, uri: '/privat' }, /ungültiger Pfad/],
		[{ ...gut, uri: '/privat/a b.mp4' }, /ungültiger Pfad/],
		[{ ...gut, uri: '/privat/../x' }, /ungültiger Pfad/],
		[{ ...gut, uri: '/privat/a?x=1' }, /ungültiger Pfad/],
		[{ ...gut, sekunden: 0 }, /ungültige Gültigkeit/],
		[{ ...gut, sekunden: 604801 }, /ungültige Gültigkeit/],
		[null, /ungültige Methode/],
	];
	for (const [a, fehler] of falsch) assert.throws(() => S3.signierteAdresse(a, ZUGANG, JETZT), fehler, JSON.stringify(a));
	assert.throws(() => S3.signierteAdresse(gut, { ...ZUGANG, geheim: '' }, JETZT), /Geheimnis fehlt/);
	assert.throws(() => S3.signierteAdresse(gut, { ...ZUGANG, extern: 'https://speicher.hm-storage.de/pfad' }, JETZT), /ungültige Adresse für extern/);
	assert.throws(() => S3.signierteAdresse({ ...gut, wo: 'intern' }, { ...ZUGANG, intern: '' }, JETZT), /ungültige Adresse für intern/);
});

test('Knoten: Beschreibung für n8n', () => {
	const d = new MedienSpeicherS3().description;
	assert.equal(d.name, 'medienSpeicherS3');
	assert.deepEqual(d.credentials, [{ name: 's3', required: true }]);
	assert.deepEqual(d.properties.map(p => p.name), ['feld', 'extern']);
	assert.deepEqual(d.inputs, ['main']);
	assert.deepEqual(d.outputs, ['main']);
});

test('Knoten: signiert Aufträge, lässt andere Items durch, gibt den Schlüssel nicht aus', async () => {
	const s = speicher();
	const items = [
		{ json: { aktion: 'upload_url', speicher: s.uploadAdresseHolen('medien-roh', '2026/12/a.mp4') } },
		{ json: { aktion: 'laden' } },
		{ json: { aktion: 'upload_loeschen', speicher: s.loeschen('medien-roh', '2026/12/a.mp4') } },
	];
	const [aus] = await knotenAusfuehren(items);
	assert.equal(aus.length, 3);
	assert.deepEqual(aus.map(x => x.pairedItem.item), [0, 1, 2]);
	const url = aus[0].json.speicher.url;
	assert.ok(url.startsWith('https://speicher.hm-storage.de/privat/medien-roh/2026/12/a.mp4?X-Amz-Algorithm=AWS4-HMAC-SHA256&'));
	assert.equal(aus[0].json.speicher.antwort.url, url);
	assert.equal(s.uploadAdresse(aus[0].json.speicher.antwort), url, 'passt zu uploadAdresse');
	assert.equal(aus[0].json.aktion, 'upload_url', 'übrige Felder bleiben');
	assert.deepEqual(aus[1].json, { aktion: 'laden' }, 'ohne Auftrag unverändert');
	assert.ok(aus[2].json.speicher.url.startsWith('http://127.0.0.1:8333/privat/medien-roh/'), 'Löschen intern');
	const alles = JSON.stringify(aus);
	assert.ok(!alles.includes(ZUGANG.geheim), 'Geheimnis nicht in der Ausgabe');
	assert.ok(!items[0].json.speicher.url, 'Eingabe wird nicht verändert');
});

test('Knoten: gleiche Signatur wie presign-test.mjs (Zeit bis auf die Sekunde)', async () => {
	const s = speicher();
	const [[x]] = await knotenAusfuehren([{ json: { speicher: s.leseAdresseHolen('medien-roh', 'v.mp4', 600) } }]);
	const datum = x.json.speicher.url.match(/X-Amz-Date=(\d{8}T\d{6}Z)/)[1];
	const jetzt = new Date(datum.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'));
	assert.equal(x.json.speicher.url, referenz({ methode: 'GET', basis: ZUGANG.extern, bucket: 'privat', schluessel: 'medien-roh/v.mp4', sekunden: 600, ...ZUGANG, jetzt }));
});

test('Knoten: Fehler (mit und ohne „Bei Fehler weitermachen“)', async () => {
	const kaputt = [{ json: { speicher: { signieren: { methode: 'POST', wo: 'extern', uri: '/privat/a', sekunden: 60 } } } }];
	await assert.rejects(knotenAusfuehren(kaputt), /ungültige Methode/);
	const [[x]] = await knotenAusfuehren(kaputt, { weiterBeiFehler: true });
	assert.match(x.json.fehler, /ungültige Methode/);
	await assert.rejects(knotenAusfuehren([{ json: { speicher: speicher().uploadAdresseHolen('medien-roh', 'a.mp4') } }], { cred: { secretAccessKey: '' } }), /Geheimnis fehlt/);
	const [[y]] = await knotenAusfuehren([{ json: { auftrag: speicher().uploadAdresseHolen('medien-roh', 'a.mp4') } }], { parameter: { feld: 'auftrag' } });
	assert.ok(y.json.auftrag.url, 'anderes Feld');
});

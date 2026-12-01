// Tests für C_MedienSpeicher_S3 (team/n8n/C_MedienSpeicher_S3.js). Start: npm run test:team:speicher
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import vm from 'node:vm';

// Klassen wie im Workflow laden (ohne export, ohne require; im Kontext gibt es nur encodeURIComponent)
const N8N = new URL('../n8n/', import.meta.url);
const S3 = vm.runInNewContext(['C_MedienSpeicher.js', 'C_MedienSpeicher_S3.js'].map(d => readFileSync(new URL(d, N8N), 'utf8')).join('\n') + '\nC_MedienSpeicher_S3', { encodeURIComponent });

const JETZT = new Date('2026-12-01T12:00:00Z');
const EINSTELLUNGEN = { intern: 'http://127.0.0.1:8333', extern: 'https://speicher.hm-storage.de', zugang: 'zugang01', geheim: 'geheim0123456789' };
const BEREICHE = {
	'medien-roh': { oeffentlich: false, bucket: 'privat' },
	'social-ideen': { oeffentlich: true, bucket: 'oeffentlich', adresse: 'https://hm-storage.de/medien/' },
};
const speicher = (e = {}, b = BEREICHE) => new S3({ ...EINSTELLUNGEN, ...e }, b, () => JETZT);
const bytes = b => Array.from(b);

// Vergleichsfassung mit Node-crypto, wie in team/server/presign-test.mjs (dort gegen den echten Server geprüft)
function referenz({ methode, basis, bucket, schluessel, sekunden, zugang, geheim, jetzt }) {
	const kod = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
	const url = new URL(basis);
	const amz = jetzt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
	const tag = amz.slice(0, 8);
	const bereich = `${tag}/us-east-1/s3/aws4_request`;
	const uri = '/' + [bucket, ...schluessel.split('/')].map(kod).join('/');
	const p = { 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${zugang}/${bereich}`, 'X-Amz-Date': amz, 'X-Amz-Expires': String(sekunden), 'X-Amz-SignedHeaders': 'host' };
	const abfrage = Object.keys(p).sort().map(k => kod(k) + '=' + kod(p[k])).join('&');
	const kanonisch = [methode, uri, abfrage, `host:${url.host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
	const zuSignieren = ['AWS4-HMAC-SHA256', amz, bereich, createHash('sha256').update(kanonisch).digest('hex')].join('\n');
	let k = createHmac('sha256', 'AWS4' + geheim).update(tag).digest();
	for (const t of ['us-east-1', 's3', 'aws4_request']) k = createHmac('sha256', k).update(t).digest();
	return `${url.origin}${uri}?${abfrage}&X-Amz-Signature=${createHmac('sha256', k).update(zuSignieren).digest('hex')}`;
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
		const erwartet = m => referenz({ methode: m, basis: EINSTELLUNGEN.extern, bucket: 'privat', schluessel: 'medien-roh/' + pfad, sekunden: m === 'PUT' ? 7200 : 3600, ...EINSTELLUNGEN, jetzt: JETZT });
		assert.equal(s.uploadAdresseHolen('medien-roh', pfad).antwort.url, erwartet('PUT'), 'PUT ' + pfad);
		assert.equal(s.leseAdresseHolen('medien-roh', pfad, 3600).antwort.url, erwartet('GET'), 'GET ' + pfad);
	}
});

test('Upload- und Lese-Adresse: ohne Abruf, Bucket und Ordner aus dem Bereich', () => {
	const s = speicher();
	const auftrag = s.uploadAdresseHolen('medien-roh', '2026/12/a.mp4');
	assert.equal(auftrag.methode, null, 'kein HTTP-Knoten nötig');
	const url = s.uploadAdresse(auftrag.antwort);
	assert.ok(url.startsWith('https://speicher.hm-storage.de/privat/medien-roh/2026/12/a.mp4?'));
	assert.match(url, /X-Amz-Expires=7200&/);
	assert.match(url, /X-Amz-Credential=zugang01%2F20261201%2Fus-east-1%2Fs3%2Faws4_request&/);
	assert.ok(!url.includes(EINSTELLUNGEN.geheim), 'Geheimnis steht nicht in der Adresse');

	const lesen = s.leseAdresse(s.leseAdresseHolen('social-ideen', 'ideen/b.png', 60).antwort);
	assert.ok(lesen.startsWith('https://speicher.hm-storage.de/oeffentlich/social-ideen/ideen/b.png?'));
	assert.notEqual(lesen.split('Signature=')[1], s.uploadAdresseHolen('social-ideen', 'ideen/b.png').antwort.url.split('Signature=')[1], 'PUT und GET unterschiedlich signiert');

	// Ordner abschalten
	const ohne = speicher({}, { roh: { oeffentlich: false, bucket: 'privat', praefix: '' } });
	assert.ok(ohne.uploadAdresseHolen('roh', 'x.mp4').antwort.url.startsWith('https://speicher.hm-storage.de/privat/x.mp4?'));
});

test('Antworten: nur Adressen dieses Speichers', () => {
	const s = speicher();
	assert.equal(s.uploadAdresse(null), null);
	assert.equal(s.uploadAdresse({}), null);
	assert.equal(s.uploadAdresse({ url: 'https://boese.example/privat/x' }), null);
	assert.equal(s.leseAdresse({ url: 'https://speicher.hm-storage.de.boese.example/x' }), null, 'Host-Präfix reicht nicht');
	assert.equal(s.leseAdresse({ url: 'https://speicher.hm-storage.de/privat/x?a=1' }), 'https://speicher.hm-storage.de/privat/x?a=1');
});

test('Gültigkeit der Lese-Adresse: 60 bis 86400 Sekunden', () => {
	const s = speicher();
	assert.throws(() => s.leseAdresseHolen('medien-roh', 'a.mp4', 59), /ungültige Gültigkeit/);
	assert.throws(() => s.leseAdresseHolen('medien-roh', 'a.mp4', 86401), /ungültige Gültigkeit/);
	assert.throws(() => s.leseAdresseHolen('medien-roh', 'a.mp4', 'x'), /ungültige Gültigkeit/);
	assert.match(s.leseAdresseHolen('medien-roh', 'a.mp4', 86400).antwort.url, /X-Amz-Expires=86400&/);
});

test('Öffentliche Adresse', () => {
	const s = speicher();
	assert.equal(s.oeffentlicheAdresse('social-ideen', 'ideen/2026/12/bild_1_Größe.png'), 'https://hm-storage.de/medien/social-ideen/ideen/2026/12/bild_1_Gr%C3%B6%C3%9Fe.png');
	assert.equal(s.oeffentlicheAdresse('social-ideen', ''), null, 'ohne Pfad');
	assert.throws(() => s.oeffentlicheAdresse('medien-roh', 'a.mp4'), /privat/);
});

test('Löschen: Auftrag an die interne Adresse, dort signiert', () => {
	const s = speicher();
	const a = s.loeschen('medien-roh', '2026/12/a.mp4');
	assert.equal(a.methode, 'DELETE');
	assert.ok(a.pfad.startsWith('privat/medien-roh/2026/12/a.mp4?'), 'relativ zu intern');
	const erwartet = referenz({ methode: 'DELETE', basis: EINSTELLUNGEN.intern, bucket: 'privat', schluessel: 'medien-roh/2026/12/a.mp4', sekunden: 300, ...EINSTELLUNGEN, jetzt: JETZT });
	assert.equal(EINSTELLUNGEN.intern + '/' + a.pfad, erwartet, 'Host mit Port signiert');
});

test('Ungültige Pfade und Bereiche', () => {
	const s = speicher();
	for (const p of ['', '/a.mp4', 'a//b.mp4', '../a.mp4', 'a/./b.mp4', 'a/']) {
		assert.throws(() => s.uploadAdresseHolen('medien-roh', p), /ungültiger Pfad/, JSON.stringify(p));
		assert.throws(() => s.loeschen('medien-roh', p), /ungültiger Pfad/, JSON.stringify(p));
	}
	assert.throws(() => s.uploadAdresseHolen('gibts-nicht', 'a.mp4'), /unbekannter Bereich/);
});

test('Einstellungen werden geprüft', () => {
	assert.throws(() => speicher({ geheim: '' }), /Geheimnis fehlt/);
	assert.throws(() => speicher({ extern: 'https://speicher.hm-storage.de/pfad' }), /ungültige Adresse für extern/);
	assert.throws(() => speicher({ intern: 'ftp://x' }), /ungültige Adresse für intern/);
	assert.throws(() => speicher({}, { aa: { oeffentlich: false, bucket: 'A_B' } }), /keinen gültigen Bucket/);
	assert.throws(() => speicher({}, { aa: { oeffentlich: true, bucket: 'oeffentlich' } }), /ungültige Adresse für adresse von „aa“/);
	assert.throws(() => speicher({}, { aa: { oeffentlich: false, bucket: 'privat', praefix: '../x' } }), /ungültiger Pfad/);
	assert.equal(speicher({ extern: 'https://speicher.hm-storage.de/' }).extern, 'https://speicher.hm-storage.de', 'Schrägstrich am Ende wird entfernt');
});

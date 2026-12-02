// Eigener n8n-Knoten „Medienspeicher: Adresse signieren“ (Typ im Workflow: CUSTOM.medienSpeicherS3).
//
// Signiert Aufträge von C_MedienSpeicher_S3 (team/n8n/C_MedienSpeicher_S3.js) mit dem Schlüssel aus dem
// n8n-Credential „S3“. Der Schlüssel bleibt in diesem Knoten: Er steht weder im Workflow noch in den
// Ausführungsdaten; ausgegeben wird nur die signierte Adresse.
//
// Eingabe je Item:  $json.<Feld>.signieren = { methode, wo: 'intern' | 'extern', uri, sekunden }
// Ausgabe je Item:  dasselbe Item, zusätzlich $json.<Feld>.url und $json.<Feld>.antwort = { url }
// Items ohne Signierauftrag gehen unverändert durch.
//   intern = „S3 Endpoint“ aus dem Credential (bei uns http://127.0.0.1:8333)
//   extern = Parameter „Adresse für den Browser“ (bei uns https://speicher.hm-storage.de)
//
// Installation: team/n8n-knoten/installieren.sh (kopiert diese Datei und die beiden Klassendateien nach
// ~/.n8n/custom/medienspeicher-s3/). Bewusst ohne require von n8n-Paketen und ohne Build-Schritt.
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

// C_MedienSpeicher + C_MedienSpeicher_S3 laden: installiert liegen sie neben dieser Datei, im Repo unter ../n8n/
function klasseLaden() {
	const dateien = ['C_MedienSpeicher.js', 'C_MedienSpeicher_S3.js'];
	for (const ordner of [__dirname, path.join(__dirname, '..', 'n8n')]) {
		if (dateien.every(d => fs.existsSync(path.join(ordner, d)))) {
			const code = dateien.map(d => fs.readFileSync(path.join(ordner, d), 'utf8')).join('\n') + '\nC_MedienSpeicher_S3';
			return vm.runInNewContext(code, { encodeURIComponent }, { filename: path.join(ordner, 'C_MedienSpeicher_S3.js') });
		}
	}
	throw new Error('Medienspeicher-Knoten: C_MedienSpeicher.js und C_MedienSpeicher_S3.js fehlen neben ' + __filename);
}

const S3 = klasseLaden();

class MedienSpeicherS3 {
	constructor() {
		this.description = {
			displayName: 'Medienspeicher: Adresse signieren',
			name: 'medienSpeicherS3',
			icon: 'fa:signature',
			group: ['transform'],
			version: 1,
			subtitle: '={{"Feld: " + $parameter["feld"]}}',
			description: 'Signiert Upload-, Lese- und Lösch-Adressen für den Medienspeicher (S3, presigned) mit dem Credential „S3“',
			defaults: { name: 'Adresse signieren' },
			inputs: ['main'],
			outputs: ['main'],
			credentials: [{ name: 's3', required: true }],
			properties: [
				{
					displayName: 'Feld mit dem Auftrag',
					name: 'feld',
					type: 'string',
					default: 'speicher',
					required: true,
					description: 'Name des Felds in $json, das den Auftrag von C_MedienSpeicher_S3 enthält (mit „signieren“)',
				},
				{
					displayName: 'Adresse für den Browser',
					name: 'extern',
					type: 'string',
					default: 'https://speicher.hm-storage.de',
					required: true,
					description: 'Adresse, unter der der Browser den Speicher erreicht (nur Schema und Host). Für „intern“ gilt der S3 Endpoint aus dem Credential.',
				},
			],
		};
	}

	async execute() {
		const items = this.getInputData();
		const cred = await this.getCredentials('s3');
		const ergebnis = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const feld = String(this.getNodeParameter('feld', i));
				const json = items[i].json || {};
				const auftrag = json[feld];
				if (!auftrag || typeof auftrag !== 'object' || !auftrag.signieren) {
					ergebnis.push({ ...items[i], pairedItem: { item: i } });
					continue;
				}
				const url = S3.signierteAdresse(auftrag.signieren, {
					intern: cred.endpoint,
					extern: this.getNodeParameter('extern', i),
					region: cred.region,
					zugang: cred.accessKeyId,
					geheim: cred.secretAccessKey,
				}, new Date());
				ergebnis.push({ ...items[i], json: { ...json, [feld]: { ...auftrag, url, antwort: { url } } }, pairedItem: { item: i } });
			} catch (e) {
				if (this.continueOnFail()) {
					ergebnis.push({ json: { ...(items[i].json || {}), fehler: e.message }, pairedItem: { item: i } });
					continue;
				}
				throw e;
			}
		}
		return [ergebnis];
	}
}

module.exports = { MedienSpeicherS3 };

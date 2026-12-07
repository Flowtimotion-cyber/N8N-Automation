// Bot-Wissen (Namespace-Klasse): Prompt (kommunikation/agent/systemprompt.md) und Wissensbasis (kommunikation/agent/wissen.md) des
// WhatsApp-Bots in kom_einstellungen schreiben (wa_prompt, wa_wissen). Workflow B liest beides bei jeder Kundenfrage („Bot-Wissen laden“).
// Läuft in den Code-Knoten des n8n-Workflows „KOM: Bot-Wissen laden (manuell)“ (gebaut von team/n8n/bauen-wa-wissen.mjs); nach jeder
// Änderung am Wissen einmal von Hand ausführen. Bis 07.12.2026 stand die Logik nur im Live-Workflow (e40CBoDLw002S4yB); hier unverändert übernommen.
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/wa-wissen.test.mjs
//
// Ablauf:
//   1. HTTP „Prompt holen“, „Wissen holen“ (GitHub, Text)
//   2. zeilen(prompt, wissen, jetzt)        → { zeilen, laengen }; wirft, wenn ein Text unvollständig aussieht
//   3. speichernAuftrag(dataBase, zeilen)   → beide Zeilen anlegen oder ersetzen (Schlüssel schluessel)
export class C_WhatsAppWissen {
	static QUELLE = 'https://raw.githubusercontent.com/Flowtimotion-cyber/N8N-Automation/main/kommunikation/agent/';

	/**
	 * Prompt ab der Trennlinie '---' (davor stehen nur Hinweise für Menschen), Wissen ohne Quellen und interne offene Punkte.
	 * p, w: Text der beiden Dateien; jetzt: Zeit in ms. Ergebnis: { zeilen: [wa_prompt, wa_wissen], laengen: { prompt, wissen } }.
	 */
	static zeilen(p, w, jetzt) {
		p = String(p || '');
		w = String(w || '');
		const i = p.indexOf('\n---\n');
		if (i < 0 || p.length < 2000) throw new Error('Prompt sieht unvollständig aus (' + p.length + ' Zeichen).');
		const prompt = p.slice(i + 5).trim();
		const wissen = w.split('\n## Quellen')[0].trim();
		if (wissen.length < 3000 || !/Förderung/.test(wissen)) throw new Error('Wissen sieht unvollständig aus (' + wissen.length + ' Zeichen).');
		const zeit = new Date(jetzt).toISOString();
		return { zeilen: [{ schluessel: 'wa_prompt', wert: prompt, geaendert: zeit }, { schluessel: 'wa_wissen', wert: wissen, geaendert: zeit }], laengen: { prompt: prompt.length, wissen: wissen.length } };
	}

	/** Auftrag: beide Zeilen anlegen oder ersetzen. */
	static speichernAuftrag(dataBase, zeilen) {
		return dataBase.ersetzen('kom_einstellungen', zeilen, 'schluessel');
	}
}

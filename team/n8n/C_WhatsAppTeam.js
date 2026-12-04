// WhatsApp ans Team (Namespace-Klasse): arbeitet die Warteschlange kom_benachrichtigungen ab und schickt je Eintrag eine Meta-Vorlage,
// neue_aufgabe (Aufgabe zugewiesen, Einträge vom Trigger kom_aufgabe_zugewiesen) oder chat_erwaehnung (im Team-Chat markiert).
// Läuft in den Code-Knoten des n8n-Workflows „KOM: WhatsApp an Team bei neuer Aufgabe“ (jede Minute, gebaut von team/n8n/bauen-wa-team.mjs).
// Bis 04.12.2026 stand die Logik nur im Live-Workflow (QG7TlVF1CzjlmnDf); hier unverändert übernommen.
// Wer eine Nachricht bekommt (Einwilligung, Nummer, Mensch, aktiv), entscheidet die Datenbank in kom_benachrichtigungen_holen.
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require. Getestet: team/test/wa-team.test.mjs
//
// Ablauf je Lauf:
//   1. Meta: ist die Vorlage neue_aufgabe freigegeben? (C_WhatsAppTeam.vorlageFrei) – sonst nichts tun
//   2. C_WhatsAppTeam.holenAuftrag(dataBase)          → bis zu 20 offene Einträge, in der Datenbank als „in_arbeit“ markiert
//   3. C_WhatsAppTeam.aufteilen(liste)                → ein Item je Nachricht { id, wa_body }
//   4. HTTP-Knoten „Vorlage senden“ (je Item)         → C_WhatsAppTeam.ergebnisse(quelle, antworten) → { p_id, p_ok, p_fehler } je Item
//   5. C_WhatsAppTeam.ergebnisAuftrag(dataBase, e)    → je Item kom_benachrichtigung_ergebnis (gesendet / erneut versuchen / fehler)
export class C_WhatsAppTeam {
	// Vorlage je Art. Beide: {{1}} Empfänger, {{2}} von, {{3}} Titel.
	static VORLAGE = { neue_aufgabe: 'neue_aufgabe', chat_erwaehnung: 'chat_erwaehnung' };

	/** Antwort der Graph API (Liste der Vorlagen, volle Antwort) → ist neue_aufgabe freigegeben? */
	static vorlageFrei(http) {
		return ((http && http.body || {}).data || []).some(t => t.name === 'neue_aufgabe' && t.status === 'APPROVED');
	}

	/** Auftrag: offene Einträge holen (Funktion liefert { liste: [{ id, art, aufgabe_id, titel, an_name, wa, von_name }] }). */
	static holenAuftrag(dataBase) {
		return dataBase.funktion('kom_benachrichtigungen_holen', {});
	}

	static kurz(s, n) {
		s = String(s || '').replace(/[\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim();
		return s.length > n ? s.slice(0, n - 1) + '…' : (s || '–');
	}

	/** Einträge → Nachrichten (nur mit gültiger Nummer). Ergebnis: [{ id, wa_body }]. */
	static aufteilen(liste) {
		const W = C_WhatsAppTeam;
		return (liste || []).filter(x => x && x.id && /^\d{8,15}$/.test(String(x.wa || ''))).map(x => ({ id: x.id, wa_body: { messaging_product: 'whatsapp', to: String(x.wa), type: 'template',
			template: { name: W.VORLAGE[x.art] || 'neue_aufgabe', language: { code: 'de' }, components: [{ type: 'body', parameters: [{ type: 'text', text: W.kurz(x.an_name, 40) }, { type: 'text', text: W.kurz(x.von_name, 40) }, { type: 'text', text: W.kurz(x.titel, 200) }] }] } } }));
	}

	/** Ergebnis je Nachricht: quelle = Items aus „Aufteilen“, antworten = Items aus „Vorlage senden“ (gleiche Reihenfolge). */
	static ergebnisse(quelle, antworten) {
		return (antworten || []).map((it, i) => {
			const r = (it && it.json) || {};
			const b = r.body || {};
			const ok = Number(r.statusCode) >= 200 && Number(r.statusCode) < 300 && !!(b.messages && b.messages[0]);
			const f = b.error || {};
			return { p_id: quelle[i].json.id, p_ok: ok, p_fehler: ok ? null : String((f.code || r.statusCode || '') + ' ' + (f.message || 'Versand fehlgeschlagen')).slice(0, 500) };
		});
	}

	/** Auftrag: Ergebnis einer Nachricht ablegen (gesendet; sonst erneut versuchen, nach drei Versuchen „fehler“). */
	static ergebnisAuftrag(dataBase, e) {
		return dataBase.funktion('kom_benachrichtigung_ergebnis', { p_id: Number(e.p_id), p_ok: !!e.p_ok, p_fehler: e.p_fehler });
	}
}

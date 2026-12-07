// ChatGPT-Werbung (Namespace-Klasse): Logik für das Register „ChatGPT-Werbung“ im Team-Portal (Kennzahlen der Anzeigenkampagne in ChatGPT).
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: ChatGPT-Werbung (Portal)“ (gebaut von team/n8n/bauen-werbung.mjs) und im lokalen
// Testadapter werbung/dev/mock.mjs. Bis 07.12.2026 werbung/lib/kennzahlen.js (freie Funktionen); hier unverändert übernommen,
// dazu Eingang und „Mitglied prüfen“ über C_DataBase.
// Keine Abhängigkeiten, kein Netz, kein Schlüssel: Der Abruf der Quelle passiert im HTTP-Knoten mit n8n-Zugangsdaten.
// Getestet: werbung/test/kennzahlen.test.mjs, team/test/werbung.test.mjs
//
// Ablauf im Workflow:
//   1. eingang(body)                     → { token, daten } (Token nur als Hex-Zeichenkette, sonst 'ungueltig')
//   2. mitgliedLesen(dataBase, token)    → Leseauftrag „Mitglied prüfen“
//   3. anfrage(ich, daten, cache, jetzt) → Fehler, Antwort aus dem Zwischenspeicher oder { aktion: 'abrufen', tage }
//   4. HTTP „Kennzahlen abrufen“ (Quelle QUELLE, Zugangsdaten „Team-Portal KPI“)
//   5. antwort(http, tage, cache, jetzt) → { code, antwort, cache }
export class C_Werbung {
	/** Rollen, die den Bereich sehen dürfen. Dieselbe Liste steht in docs/team/index.html (ADS_ROLLEN); ein Test hält beide gleich. */
	static ROLLEN = ['admin'];
	static TAGE_STANDARD = 7;
	static TAGE_MIN = 1;
	static TAGE_MAX = 90;
	/** So lange gilt eine Antwort der Quelle als frisch (Zwischenspeicher je Zeitraum). */
	static CACHE_MS = 5 * 60 * 1000;
	/** Ist die Quelle nicht erreichbar, darf ein alter Stand höchstens so alt sein, um noch gezeigt zu werden. */
	static VERALTET_MAX_MS = 24 * 60 * 60 * 1000;
	static CACHE_EINTRAEGE = 6;
	static QUELLE = 'https://n8n.hm-storage.de/webhook/ads-kpis';

	/** Anfrage des Portals lesen: { token, daten: { tage } }. Der Token wird nur als Hex-Zeichenkette weitergereicht. */
	static eingang(b) {
		b = b || {};
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
		const t = String(b.token || '');
		return { token: /^[a-f0-9]{20,64}$/.test(t) ? t : 'ungueltig', daten: (b.daten && typeof b.daten === 'object') ? b.daten : {} };
	}

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	/** Zeitraum in Tagen: 1 bis 90, ohne brauchbare Angabe 7 (wie die Quelle selbst). */
	static tageBegrenzen(v) {
		const W = C_Werbung;
		const n = Math.floor(Number(v));
		if (!Number.isFinite(n) || n === 0) return W.TAGE_STANDARD;
		return Math.min(W.TAGE_MAX, Math.max(W.TAGE_MIN, n));
	}

	static zahl(v) { const n = Number(v); return Number.isFinite(n) ? n : 0; }
	static zahlOderNull(v) { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }
	static text(v, max) { return String(v === null || v === undefined ? '' : v).slice(0, max); }

	/**
	 * Antwort der Quelle prüfen und auf die bekannten Felder zuschneiden.
	 * Liefert null, wenn die Antwort nicht die erwartete Form hat (kein Objekt, gesamt fehlt, situationen ist keine Liste).
	 * kosten_pro_lead und cpc bleiben null, solange es keine Leads bzw. Klicks gibt.
	 */
	static kennzahlenLesen(body) {
		const W = C_Werbung;
		let b = body;
		if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { return null; } }
		if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
		const g = b.gesamt;
		if (!g || typeof g !== 'object' || Array.isArray(g) || !Array.isArray(b.situationen)) return null;
		const situationen = b.situationen.filter(s => s && typeof s === 'object').slice(0, 500).map(s => ({
			situation: W.text(s.situation, 200),
			impressionen: W.zahl(s.impressionen), klicks: W.zahl(s.klicks), ctr: W.zahl(s.ctr), kosten: W.zahl(s.kosten),
			besuche: W.zahl(s.besuche), video_start: W.zahl(s.video_start), video_50: W.zahl(s.video_50), check_start: W.zahl(s.check_start),
			leads: W.zahl(s.leads), ergebnis_angezeigt: W.zahl(s.ergebnis_angezeigt), termin_geoeffnet: W.zahl(s.termin_geoeffnet),
			kosten_pro_lead: W.zahlOderNull(s.kosten_pro_lead)
		}));
		const waehrung = /^[A-Z]{3}$/.test(String(b.waehrung || '')) ? String(b.waehrung) : 'EUR';
		return {
			kampagne: W.text(b.kampagne, 200), zeitraum_tage: W.tageBegrenzen(b.zeitraum_tage), seit: W.text(b.seit, 40), stand: W.text(b.stand, 40), waehrung, hinweis: W.text(b.hinweis, 1000),
			gesamt: {
				impressionen: W.zahl(g.impressionen), klicks: W.zahl(g.klicks), ctr: W.zahl(g.ctr), kosten: W.zahl(g.kosten), cpc: W.zahlOderNull(g.cpc),
				besuche: W.zahl(g.besuche), video_start: W.zahl(g.video_start), check_start: W.zahl(g.check_start), leads: W.zahl(g.leads), termin_geoeffnet: W.zahl(g.termin_geoeffnet),
				kosten_pro_lead: W.zahlOderNull(g.kosten_pro_lead), situationen_mit_impressionen: W.zahl(g.situationen_mit_impressionen)
			},
			situationen
		};
	}

	/**
	 * Erster Schritt: Zugang und Zeitraum prüfen, Zwischenspeicher befragen.
	 * ich = Zeile aus team_mitglieder (oder null), daten = { tage }, cache = { [tage]: { zeit, daten } }.
	 * Ergebnis: { aktion: 'fehler' | 'antwort', code, antwort } oder { aktion: 'abrufen', tage }.
	 */
	static anfrage(ich, daten, cache, jetztMs) {
		const W = C_Werbung;
		if (!ich || !ich.mitglied_id || ich.status === 'gesperrt') return { aktion: 'fehler', code: 401, antwort: { ok: false, fehler: 'Dein Zugang ist ungültig. Bitte lade das Portal neu.' } };
		if (ich.status !== 'aktiv' || !W.ROLLEN.includes(ich.rolle)) return { aktion: 'fehler', code: 403, antwort: { ok: false, fehler: 'Die Kennzahlen der ChatGPT-Werbung sieht nur die Leitung.' } };
		const tage = W.tageBegrenzen(daten && daten.tage);
		const c = cache && cache[tage];
		if (c && c.daten && jetztMs - c.zeit >= 0 && jetztMs - c.zeit < W.CACHE_MS) return { aktion: 'antwort', code: 200, antwort: Object.assign({ ok: true }, c.daten, { aus_cache: true }) };
		return { aktion: 'abrufen', tage };
	}

	/**
	 * Zweiter Schritt: Antwort der Quelle auswerten und zwischenspeichern.
	 * http = { statusCode, body } (HTTP-Knoten mit „volle Antwort“, wirft nie). Liefert { code, antwort, cache } mit dem neuen Zwischenspeicher.
	 * Ist die Quelle nicht erreichbar, wird der letzte bekannte Stand (höchstens 24 Stunden alt) mit veraltet: true gezeigt.
	 */
	static antwort(http, tage, cache, jetztMs) {
		const W = C_Werbung;
		const alt = Object.assign({}, cache || {});
		const status = Number(http && http.statusCode) || 0;
		const daten = status >= 200 && status < 300 ? W.kennzahlenLesen(http.body) : null;
		if (daten) {
			alt[tage] = { zeit: jetztMs, daten };
			const neu = {};
			Object.keys(alt).sort((a, b) => alt[b].zeit - alt[a].zeit).slice(0, W.CACHE_EINTRAEGE).forEach(k => { neu[k] = alt[k]; });
			return { code: 200, antwort: Object.assign({ ok: true }, daten, { aus_cache: false }), cache: neu };
		}
		const c = alt[tage];
		if (c && c.daten && jetztMs - c.zeit < W.VERALTET_MAX_MS) return { code: 200, antwort: Object.assign({ ok: true }, c.daten, { aus_cache: true, veraltet: true }), cache: alt };
		const fehler = status === 401 || status === 403
			? 'Die Datenquelle der ChatGPT-Werbung hat den Zugang abgelehnt. Bitte gib Timo Bescheid.'
			: 'Die Kennzahlen der ChatGPT-Werbung sind gerade nicht erreichbar. Bitte versuch es in ein paar Minuten noch einmal.';
		return { code: 502, antwort: { ok: false, fehler }, cache: alt };
	}
}

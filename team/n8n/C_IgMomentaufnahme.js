// Tägliche Instagram-Momentaufnahme von @momentumkiakademie (n8n „SOCIAL: Instagram Momentaufnahme täglich (Momentum)“, live
// AocTzMhjKY7hClg3; Generator team/n8n/bauen-ig-momentaufnahme.mjs). Läuft in Node (Tests) und eingebettet in n8n-Code-Knoten:
// kein require, kein URL, keine Zeit von außen (jetzt in ms als Argument).
//
// Ablauf: Konto lesen → metriken() → Konto-Insights (je Metrik) → Beiträge lesen → einzeln() → Insights Basis/Zusatz (je Beitrag)
//   → beitragZeilen() → n8n-Tabelle Momentum_IG_Beitrag_Tag → kontoZeile() → n8n-Tabelle Momentum_IG_Konto_Tag
//   → portal() + auftraege() → Portal-Tabellen team_social_kennzahlen und team_social_konto_tag (C_DataBase.ersetzen).
// Die Rechnungen sind wörtlich aus den Code-Knoten des Live-Workflows übernommen (Stand 30.11.2026, Vorlage
// team/n8n/ig-momentaufnahme.supabase.vorlage.json); team/test/ig-momentaufnahme.test.mjs prüft alt/neu auf Gleichheit.

export class C_IgMomentaufnahme {
	// Konto-Kennzahlen des Tages (Graph-API /me/insights, period=day, metric_type=total_value)
	static METRIKEN = [
		{ metric: 'reach', extra: '' },
		{ metric: 'views', extra: '' },
		{ metric: 'accounts_engaged', extra: '' },
		{ metric: 'total_interactions', extra: '' },
		{ metric: 'profile_views', extra: '' },
		{ metric: 'website_clicks', extra: '' },
		{ metric: 'profile_links_taps', extra: '' },
		{ metric: 'follows_and_unfollows', extra: '&breakdown=follow_type' }
	];

	// n8n-Datentabellen der Momentaufnahme (unverändert wie live)
	static BEITRAG_TAG = 'i2jpAce8bhRvk6Am';
	static KONTO_TAG = 'ecYATMJo74xUuI2M';

	/** Datum der Momentaufnahme (Berliner Zeit, JJJJ-MM-TT); live: $now.setZone('Europe/Berlin').toISODate(). */
	static datum(jetzt) {
		return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(jetzt));
	}

	/** Knoten „Konto-Metriken vorbereiten“: je Metrik ein Item mit Zeitraum der letzten 24 Stunden (Sekunden). */
	static metriken(jetzt) {
		const until = Math.floor(jetzt / 1000);
		const since = until - 86400;
		return C_IgMomentaufnahme.METRIKEN.map(m => ({ ...m, since, until }));
	}

	/** Knoten „Beiträge einzeln“: Antwort von /me/media → je Beitrag ein Objekt mit den Zusatz-Metriken (Reel oder Feed). */
	static einzeln(antwort) {
		const liste = ((antwort || {}).data || []).filter(m => m.id);
		return liste.map(m => ({
			...m,
			zusatz: m.media_product_type === 'REELS'
				? 'ig_reels_avg_watch_time,ig_reels_video_view_total_time'
				: 'profile_visits,follows'
		}));
	}

	// Werte einer Insights-Antwort: { name: wert }
	static werte(x) {
		const m = {};
		(x.data || []).forEach(d => { m[d.name] = d.values && d.values[0] ? d.values[0].value : (d.total_value ? d.total_value.value : null); });
		return m;
	}

	static fehlerText(x) {
		return x && x.error ? String(x.error.message || x.error).slice(0, 200) : '';
	}

	/** Knoten „Beitrag-Zeilen bauen“: je Beitrag eine Zeile für Momentum_IG_Beitrag_Tag (posts, basis, zusatz: gleiche Reihenfolge). */
	static beitragZeilen(posts, basis, zusatz, jetzt) {
		const I = C_IgMomentaufnahme;
		const datum = I.datum(jetzt);
		return (posts || []).map((p, i) => {
			const b = I.werte((basis || [])[i] || {});
			const z = I.werte((zusatz || [])[i] || {});
			const alter = Math.floor((jetzt - new Date(p.timestamp).getTime()) / 86400000);
			const ms = v => v == null ? null : Math.round(v / 100) / 10;
			return {
				datum, media_id: p.id, veroeffentlicht: new Date(p.timestamp).toISOString(), alter_tage: alter,
				typ: p.media_product_type === 'REELS' ? 'Reel' : (p.media_type === 'CAROUSEL_ALBUM' ? 'Karussell' : 'Bild'),
				hook: String(p.caption || '').split('\n')[0].slice(0, 140), permalink: p.permalink,
				reichweite: b.reach ?? null, aufrufe: b.views ?? null, likes: p.like_count ?? null, kommentare: p.comments_count ?? null,
				saves: b.saved ?? null, shares: b.shares ?? null, interaktionen: b.total_interactions ?? null,
				profilbesuche: z.profile_visits ?? null, follows: z.follows ?? null,
				wiedergabe_avg_s: ms(z.ig_reels_avg_watch_time), wiedergabe_gesamt_s: ms(z.ig_reels_video_view_total_time),
				fehler: [I.fehlerText((basis || [])[i]), I.fehlerText((zusatz || [])[i])].filter(Boolean).join(' | ')
			};
		});
	}

	/**
	 * Knoten „Konto-Zeile bauen“: eine Zeile für Momentum_IG_Konto_Tag.
	 *   konto: Antwort von /me; metriken: Namen der Metriken (Reihenfolge wie die Antworten); antworten: Antworten von /me/insights
	 */
	static kontoZeile(konto, metriken, antworten, jetzt) {
		const datum = C_IgMomentaufnahme.datum(jetzt);
		const k = konto || {};
		const m = {}; const fehler = [];
		(metriken || []).forEach((name, i) => {
			const a = (antworten || [])[i] || {};
			if (a.error) { fehler.push(name + ': ' + String(a.error.message || a.error).slice(0, 120)); return; }
			const d = (a.data || [])[0];
			if (name === 'follows_and_unfollows') {
				// Leere Antwort = an dem Tag niemand gefolgt/entfolgt
				m.neue_follower = 0; m.entfolgt = 0;
				const res = d ? ((((d.total_value || {}).breakdowns || [])[0] || {}).results || []) : [];
				res.forEach(r => { const t = (r.dimension_values || [])[0]; if (t === 'FOLLOWER') m.neue_follower = r.value; if (t === 'NON_FOLLOWER') m.entfolgt = r.value; });
				return;
			}
			if (!d) { fehler.push(name + ': leer'); return; }
			m[name] = d.total_value ? d.total_value.value : (d.values && d.values[0] ? d.values[0].value : null);
		});
		return {
			datum, erfasst: new Date(jetzt).toISOString(),
			follower: k.followers_count ?? null, folgt: k.follows_count ?? null, beitraege: k.media_count ?? null,
			reichweite_tag: m.reach ?? null, aufrufe_tag: m.views ?? null, konten_interagiert: m.accounts_engaged ?? null,
			interaktionen_tag: m.total_interactions ?? null, profilaufrufe: m.profile_views ?? null,
			link_klicks: m.website_clicks ?? m.profile_links_taps ?? null,
			neue_follower: m.neue_follower ?? null, entfolgt: m.entfolgt ?? null,
			bio: k.biography || '', webseite: k.website || '', fehler: fehler.join(' | ')
		};
	}

	static num(v) {
		return (v === null || v === undefined || v === '' || isNaN(Number(v))) ? null : Number(v);
	}

	// Zeile der Momentaufnahme → team_social_kennzahlen (wie team/n8n/social-kalender.js, kennzahlZeile)
	static kennzahlZeile(z) {
		const num = C_IgMomentaufnahme.num;
		const x = z || {};
		return { media_id: String(x.media_id || ''), kanal: 'Instagram', permalink: String(x.permalink || ''), typ: String(x.typ || ''), veroeffentlicht: x.veroeffentlicht || null,
			hook: String(x.hook || '').slice(0, 300), reichweite: num(x.reichweite), aufrufe: num(x.aufrufe), likes: num(x.likes), kommentare: num(x.kommentare),
			saves: num(x.saves), shares: num(x.shares), profilbesuche: num(x.profilbesuche), follows: num(x.follows), wiedergabe_avg_s: num(x.wiedergabe_avg_s),
			alter_tage: num(x.alter_tage), stand: x.datum || null };
	}

	// Konto-Zeile der Momentaufnahme → team_social_konto_tag (wie team/n8n/social-kalender.js, kontoZeile)
	static kontoTagZeile(z) {
		const num = C_IgMomentaufnahme.num;
		const x = z || {};
		return { datum: x.datum || null, follower: num(x.follower), folgt: num(x.folgt), beitraege: num(x.beitraege), reichweite_tag: num(x.reichweite_tag),
			aufrufe_tag: num(x.aufrufe_tag), profilaufrufe: num(x.profilaufrufe), link_klicks: num(x.link_klicks) };
	}

	/**
	 * Knoten „Portal: Zeilen bauen“ (live): Zeilen für die Portal-Tabellen. Beitragszeilen mit Insights-Fehler werden ausgelassen,
	 * sonst würden gute Werte vom Vortag mit leeren überschrieben.
	 */
	static portal(beitragZeilen, kontoZeile) {
		const I = C_IgMomentaufnahme;
		const kennzahlen = (beitragZeilen || []).filter(z => z && z.media_id && !z.fehler).map(I.kennzahlZeile);
		return { kennzahlen, konto: I.kontoTagZeile(kontoZeile) };
	}

	/**
	 * Schreibaufträge an die Datenbank (C_DataBase.ersetzen = Upsert, wie live „merge-duplicates“). Ohne Kennzahlen kein Auftrag
	 * für team_social_kennzahlen (eine leere Liste kann PostgreSQL nicht einspielen). Ergebnis: [{ ziel, db }].
	 */
	static auftraege(dataBase, portal) {
		const p = portal || {};
		const A = [];
		if (p.kennzahlen && p.kennzahlen.length) A.push({ ziel: 'team_social_kennzahlen', db: dataBase.ersetzen('team_social_kennzahlen', p.kennzahlen, 'media_id') });
		if (p.konto && p.konto.datum) A.push({ ziel: 'team_social_konto_tag', db: dataBase.ersetzen('team_social_konto_tag', [p.konto], 'datum') });
		return A;
	}
}

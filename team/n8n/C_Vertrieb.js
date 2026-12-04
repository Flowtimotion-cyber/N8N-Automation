// Vertriebs-Pipeline im Team-Portal (Namespace-Klasse): Schnittstelle Portal ↔ Twenty CRM (twenty.hm-storage.de, REST).
// Die Daten liegen in Twenty; die eigene Datenbank wird nur für „Mitglied prüfen“ gebraucht (C_DataBase).
// Läuft in den Code-Knoten des n8n-Workflows „TEAM: Vertrieb-Pipeline (Twenty)“ (Webhook team-vertrieb bzw. team-vertrieb-pg,
// gebaut von team/n8n/bauen-vertrieb.mjs). Bis 04.12.2026 stand die Logik nur im Live-Workflow (Vorlage:
// team/n8n/vertrieb.supabase.vorlage.json); sie ist hier unverändert übernommen (Gleichheit geprüft in team/test/vertrieb.test.mjs).
// Keine Abhängigkeiten, kein Netz, kein Schlüssel, kein new URL(), kein require: Twenty und die Datenbank fragen die Knoten mit n8n-Zugangsdaten.
//
// Ablauf je Anfrage { token, aktion, daten }:
//   1. C_Vertrieb.mitgliedLesen(dataBase, token)      → Leseauftrag „Mitglied prüfen“
//   2. C_Vertrieb.anfrage(ich, aktion, daten)         → { weiter: 0, code, antwort } oder { weiter: 1, aktion, ops, ich, … }
//   3. C_Vertrieb.auftraege(a)                        → ein Item je Twenty-Aufruf { key, methode, pfad, body, folge }
//   4. HTTP-Knoten „Twenty“ (je Item, seitenweise)    → C_Vertrieb.folgeauftraege(ops, items) → zweite Runde „Twenty 2“
//      (Aufträge, die auf eine neu angelegte ID warten, z. B. Notiz → mit Chance verknüpfen; Platzhalter "$ID")
//   5. C_Vertrieb.antwort(a, ops1, items1, ops2, items2) → { code, antwort } fürs Portal
// Löschen gibt es bewusst nicht – verlorene Chancen kommen in die Stufe „Verloren“.
export class C_Vertrieb {
	static ROLLEN = ['admin', 'dozent', 'vertrieb'];
	// Stufen wie in der KI-Flow-Pipeline „Leads Pipeline QCG“ (Twenty-Feld stage)
	static STUFEN = ['NEW', 'ERSTKONTAKT', 'PITCH', 'TIMO_CALL', 'UNGUELTIG', 'NICHT_ERREICHBAR', 'SPAETER', 'NICHT_INTERESSIERT', 'SCREENING', 'MEETING', 'NO_SHOW', 'ENTSCHEIDUNG', 'MEETING_DONE', 'PROPOSAL', 'LOST', 'BGS_GENEHMIGT', 'CUSTOMER'];
	static ART = { notiz: 'Notiz', anruf: 'Anruf', termin: 'Termin', mail: 'E-Mail', transkript: 'Gesprächszusammenfassung' };
	// Testlauf aus dem n8n-Editor (manuelle Ausführung mit daten._test === true), nie über die echte Webhook-Adresse
	static TESTLAUF = { mitglied_id: 'test', name: 'Testlauf', rolle: 'admin', status: 'aktiv' };

	/** Leseauftrag „Mitglied prüfen“: Mitglied zum Portal-Token (Token ist schon geprüft: hex oder „ungueltig“). */
	static mitgliedLesen(dataBase, token) {
		return dataBase.lesen('team_mitglieder', { spalten: ['mitglied_id', 'name', 'rolle', 'status', 'typ'], wo: [['token', '=', token]] });
	}

	static istId(v) { return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || '')); }
	static txt(v, n) { return String(v ?? '').replace(/[\u0000-\u0008\u000B-\u001F]/g, '').trim().slice(0, n); }
	static datum(v) {
		const s = String(v || '');
		if (!s) return null;
		if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + 'T09:00:00.000Z';
		const x = new Date(s);
		return isNaN(x) ? null : x.toISOString();
	}
	static abschluss(s) { return s === 'CUSTOMER' ? 'WON' : s === 'LOST' ? 'LOST' : s === 'NICHT_INTERESSIERT' ? 'NO_NEED' : undefined; }
	static op(key, methode, pfad, body, folge) { return { key, methode, pfad, body: body || {}, folge: folge || null }; }

	/** Neue Person (Kontakt) aus den Formulardaten; null, wenn kein Name. Wirft bei ungültiger E-Mail-Adresse. */
	static personBody(k) {
		const V = C_Vertrieb;
		const vor = V.txt(k.vorname, 60), nach = V.txt(k.nachname, 80);
		if (!vor && !nach) return null;
		const b = { name: { firstName: vor, lastName: nach } };
		const mail = V.txt(k.email, 120).toLowerCase();
		if (mail) {
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail)) throw new Error('Bitte eine gültige E-Mail-Adresse für den Kontakt eingeben.');
			b.emails = { primaryEmail: mail };
		}
		let tel = V.txt(k.telefon, 30).replace(/[^\d+]/g, '');
		if (tel) {
			if (tel.startsWith('00')) tel = '+' + tel.slice(2); else if (tel.startsWith('0')) tel = '+49' + tel.slice(1);
			const m = /^\+(49|43|41)(\d{5,14})$/.exec(tel);
			b.phones = m ? { primaryPhoneNumber: m[2], primaryPhoneCallingCode: '+' + m[1], primaryPhoneCountryCode: { '49': 'DE', '43': 'AT', '41': 'CH' }[m[1]] } : { primaryPhoneNumber: tel.replace(/^\+/, '') };
		}
		return b;
	}

	/**
	 * Zugang und Rechte prüfen, Aufträge an Twenty festlegen.
	 * ich = Zeile aus team_mitglieder (oder null), token = geprüfter Token oder 'ungueltig', jetzt = Zeitpunkt (für Tests).
	 * Ergebnis: { weiter: 0, code, antwort } (sofort antworten) oder { weiter: 1, aktion, ops, ich, …extra }.
	 */
	static anfrage(ich, token, aktion, daten, jetzt = new Date()) {
		const V = C_Vertrieb;
		const raus = (code, fehler) => ({ weiter: 0, code, antwort: { ok: false, fehler } });
		if (!ich || ich.status === 'gesperrt' || (token === 'ungueltig' && ich.mitglied_id !== 'test')) return raus(401, 'Dein Zugang ist ungültig. Bitte lade das Portal neu.');
		if (!V.ROLLEN.includes(ich.rolle)) return raus(403, 'Die Vertriebs-Pipeline sehen Timo, Kurt, Murat und das Vertriebsteam.');
		const d = daten || {};
		const op = V.op, istId = V.istId, txt = V.txt;
		const weiter = (ops, extra) => ({ weiter: 1, aktion, ops, ich: { id: ich.mitglied_id, name: ich.name, rolle: ich.rolle }, ...(extra || {}) });
		try {
			switch (aktion) {
				case 'liste':
					// alle Chancen seitenweise (je 200) – wenige Abrufe, damit das Twenty-Limit (100 Abrufe/Minute) reicht
					return weiter([Object.assign(op('opp', 'GET', 'opportunities?limit=200&depth=1&order_by=updatedAt[DescNullsLast]'), { seiten: true }), op('mit', 'GET', 'workspaceMembers?limit=60')]);
				case 'details': {
					if (!istId(d.id)) return raus(400, 'Unbekannte Verkaufschance.');
					return weiter([op('opp1', 'GET', 'opportunities/' + d.id + '?depth=1'), op('notizen', 'GET', 'noteTargets?limit=60&depth=1&filter=targetOpportunityId[eq]:' + d.id)]);
				}
				case 'stufe': {
					if (!istId(d.id)) return raus(400, 'Unbekannte Verkaufschance.');
					if (!V.STUFEN.includes(d.stage)) return raus(400, 'Unbekannte Stufe.');
					const b = { stage: d.stage };
					if (V.abschluss(d.stage)) b.abschlussGrund = V.abschluss(d.stage);
					return weiter([op('upd', 'PATCH', 'opportunities/' + d.id, b)], { id: d.id });
				}
				case 'speichern': {
					const neu = !d.id;
					if (!neu && !istId(d.id)) return raus(400, 'Unbekannte Verkaufschance.');
					const k = d.kontakt || {};
					const pNeu = !istId(k.id) ? V.personBody(k) : null;
					let name = txt(d.name, 120);
					if (!name && pNeu) name = [pNeu.name.firstName, pNeu.name.lastName].filter(Boolean).join(' ');
					if (neu && name.length < 2) return raus(400, 'Bitte gib der Verkaufschance einen Namen (z. B. Firma oder Person).');
					const b = {};
					if (name) b.name = name;
					if (d.stage !== undefined) {
						if (!V.STUFEN.includes(d.stage)) return raus(400, 'Unbekannte Stufe.');
						b.stage = d.stage;
						if (V.abschluss(d.stage)) b.abschlussGrund = V.abschluss(d.stage);
					}
					if (d.betrag !== undefined) {
						const n = Number(String(d.betrag).replace(/\./g, '').replace(',', '.'));
						b.amount = (String(d.betrag).trim() === '' || !isFinite(n)) ? { amountMicros: null, currencyCode: 'EUR' } : { amountMicros: Math.round(n * 1e6), currencyCode: 'EUR' };
					}
					if (d.ownerId !== undefined) b.ownerId = istId(d.ownerId) ? d.ownerId : null;
					if (d.closeDate !== undefined) b.closeDate = V.datum(d.closeDate);
					if (d.naechsterFollowup !== undefined) b.naechsterFollowup = V.datum(d.naechsterFollowup);
					if (istId(k.id)) b.pointOfContactId = k.id;
					const pfad = neu ? 'opportunities' : 'opportunities/' + d.id;
					const meth = neu ? 'POST' : 'PATCH';
					if (pNeu) {
						// Erst Kontakt anlegen, dann die Chance mit dem neuen Kontakt speichern
						return weiter([op('person', 'POST', 'people', pNeu, [{ key: 'chance', methode: meth, pfad, body: Object.assign({}, b, { pointOfContactId: '$ID' }) }])], { id: d.id || '' });
					}
					if (!Object.keys(b).length) return raus(400, 'Nichts zu speichern.');
					return weiter([op('chance', meth, pfad, b)], { id: d.id || '' });
				}
				case 'notiz': {
					if (!istId(d.id)) return raus(400, 'Unbekannte Verkaufschance.');
					const art = V.ART[d.art] ? d.art : 'notiz';
					const text = txt(d.text, 50000);
					if (text.length < 2) return raus(400, 'Bitte schreib eine Notiz.');
					const titel = txt(d.titel, 120) || (V.ART[art] + ' vom ' + jetzt.toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin' }) + ' (' + ich.name + ')');
					const md = text + '\n\n_— ' + ich.name + ' über das Team-Portal_';
					const folge = [{ key: 'ziel', methode: 'POST', pfad: 'noteTargets', body: { noteId: '$ID', targetOpportunityId: d.id } }];
					if (istId(d.personId)) folge.push({ key: 'ziel2', methode: 'POST', pfad: 'noteTargets', body: { noteId: '$ID', targetPersonId: d.personId } });
					return weiter([op('notiz', 'POST', 'notes', { title: titel, bodyV2: { markdown: md } }, folge), op('kontakt', 'PATCH', 'opportunities/' + d.id, { letzterKontakt: jetzt.toISOString() })], { id: d.id });
				}
				case 'kontakt_suchen': {
					const q = txt(d.q, 60).replace(/["(),%\\:\[\]]/g, ' ').trim();
					if (q.length < 2) return weiter([], { leer: true });
					const f = 'or(name.firstName[ilike]:"%' + q + '%",name.lastName[ilike]:"%' + q + '%",emails.primaryEmail[ilike]:"%' + q + '%")';
					return weiter([op('suche', 'GET', 'people?limit=15&filter=' + encodeURIComponent(f))]);
				}
			}
		} catch (e) { return raus(400, e.message); }
		return raus(400, 'Unbekannte Aktion.');
	}

	/** Aufträge der ersten Runde (ein Item je Twenty-Aufruf). Ohne Aufträge ein harmloser Abruf, damit der Ablauf gleich bleibt. */
	static auftraege(a) {
		const ops = (a && a.ops) || [];
		if (!ops.length) return [{ key: 'nichts', methode: 'GET', pfad: 'workspaceMembers?limit=1', body: {} }];
		return ops;
	}

	/** Index des Auftrags zu einem Ergebnis-Item (pairedItem wie in n8n; ohne Angabe die Position). */
	static auftragVon(it, i) {
		const p = Array.isArray(it.pairedItem) ? it.pairedItem[0] : it.pairedItem;
		return p && typeof p.item === 'number' ? p.item : i;
	}

	/** Ergebnis-Items (Twenty-Knoten) je Auftrag sammeln, bei seitenweisem Abruf mehrere Seiten je Auftrag. */
	static nachAuftrag(items) {
		const by = [];
		(items || []).forEach((it, i) => { const k = C_Vertrieb.auftragVon(it, i); (by[k] = by[k] || []).push(it.json); });
		return by;
	}

	/**
	 * Zweite Runde: Aufträge, die auf eine neu angelegte ID warten (folge mit "$ID").
	 * ops = Aufträge der ersten Runde, items = Ergebnis-Items von „Twenty“ ({ json, pairedItem }).
	 * Ergebnis: Liste von Aufträgen oder [{ leer: true }].
	 */
	static folgeauftraege(ops, items) {
		const res = [];
		(items || []).forEach((it, i) => { const k = C_Vertrieb.auftragVon(it, i); if (!res[k]) res[k] = it.json; });
		const neuId = r => { const d = r && r.data; if (!d || typeof d !== 'object') return ''; const v = Object.values(d)[0]; return (v && v.id) || ''; };
		const out = [];
		ops.forEach((o, i) => {
			if (!o.folge) return;
			const id = neuId(res[i]);
			if (!id) return;
			for (const f of o.folge) out.push({ key: f.key, methode: f.methode, pfad: f.pfad, body: JSON.parse(JSON.stringify(f.body).split('"$ID"').join(JSON.stringify(id))) });
		});
		return out.length ? out : [{ leer: true }];
	}

	/** Eine Chance aus Twenty in die Form fürs Portal bringen. */
	static chance(o) {
		const euro = a => a && a.amountMicros != null ? Math.round(a.amountMicros / 1e4) / 100 : null;
		return {
			id: o.id, kiflow: !!o.kiflowId, name: o.name || '', stage: o.stage || 'NEW', betrag: euro(o.amount), waehrung: (o.amount || {}).currencyCode || 'EUR', closeDate: o.closeDate || null,
			ownerId: o.ownerId || null, naechsterFollowup: o.naechsterFollowup || null, letzterKontakt: o.letzterKontakt || null, erstellt: o.createdAt, eingang: o.eingangAm || o.createdAt, geaendert: o.updatedAt,
			ig: o.igUsername || '', igStage: o.instagramStage || '', quali: o.qualiScore ?? null, branche: o.branche || '', dringlichkeit: o.dringlichkeit || '', budget: o.budgetRange || '', grund: o.abschlussGrund || '',
			kontakt: C_Vertrieb.kontakt(o.pointOfContact), firma: o.company && o.company.id ? { id: o.company.id, name: o.company.name || '' } : null, notizen: Array.isArray(o.noteTargets) ? o.noteTargets.length : 0
		};
	}
	static pname(p) { return p && p.name ? [p.name.firstName, p.name.lastName].filter(Boolean).join(' ') : ''; }
	static kontakt(p) {
		return p && p.id ? { id: p.id, name: C_Vertrieb.pname(p), email: (p.emails || {}).primaryEmail || '', telefon: ((p.phones || {}).primaryPhoneCallingCode || '') + ((p.phones || {}).primaryPhoneNumber || ''), firmaId: p.companyId || '' } : null;
	}

	/**
	 * Antwort fürs Portal aus den Ergebnissen beider Runden.
	 * a = Ergebnis von anfrage (weiter: 1), ops1/items1 = erste Runde, ops2/items2 = zweite Runde (leer, wenn es keine gab).
	 * Ergebnis: { code, antwort }; ein Fehler von Twenty in irgendeinem Auftrag → 502.
	 */
	static antwort(a, ops1, items1, ops2 = [], items2 = [], jetzt = new Date()) {
		const V = C_Vertrieb;
		const s1 = V.nachAuftrag(items1), s2 = V.nachAuftrag(items2);
		const ops = ops1.concat(ops2), seiten = ops1.map((o, i) => s1[i] || []).concat(ops2.map((o, i) => s2[i] || []));
		const res = seiten.map(s => s[0]);
		const alleSeiten = key => { const i = ops.findIndex(o => o.key === key); return i < 0 ? [] : seiten[i]; };
		const fehlerVon = r => {
			if (!r) return 'Keine Antwort von Twenty.';
			if (r.error) return typeof r.error === 'string' ? r.error : (r.error.message || 'Fehler bei Twenty');
			if (r.statusCode >= 400 || Array.isArray(r.messages)) return (r.messages || [r.message]).join(' ');
			return '';
		};
		const R = {};
		ops.forEach((o, i) => { R[o.key] = res[i]; });
		for (let i = 0; i < ops.length; i++) {
			if (ops[i].key === 'nichts') continue;
			const f = seiten[i].map(fehlerVon).find(Boolean) || (seiten[i].length ? '' : 'Keine Antwort von Twenty.');
			if (f) return { code: 502, antwort: { ok: false, fehler: 'Twenty meldet: ' + String(f).slice(0, 300) } };
		}
		const daten = r => (r && r.data) || {};
		const rich = v => !v ? '' : typeof v === 'string' ? v : (v.markdown || '');
		let antwort = { ok: true };
		switch (a.aktion) {
			case 'liste': {
				const L = [], anzahl = {}, gesehen = new Set();
				for (const s of alleSeiten('opp')) for (const o of (daten(s).opportunities || [])) {
					if (gesehen.has(o.id)) continue;
					gesehen.add(o.id);
					const c = V.chance(o);
					L.push(c);
					anzahl[c.stage] = (anzahl[c.stage] || 0) + 1;
				}
				const M = (daten(R.mit).workspaceMembers || []).map(m => ({ id: m.id, name: V.pname(m) || m.userEmail || 'Mitglied' }));
				antwort = { ok: true, chancen: L, anzahl, mitglieder: M, gesamt: Object.values(anzahl).reduce((s, n) => s + n, 0), stand: jetzt.toISOString() };
				break;
			}
			case 'details': {
				const o = daten(R.opp1).opportunity || {};
				const N = (daten(R.notizen).noteTargets || []).map(t => t.note).filter(n => n && n.id && !n.deletedAt)
					.map(n => ({ id: n.id, titel: n.title || '', text: rich(n.bodyV2).slice(0, 20000), erstellt: n.createdAt }))
					.sort((x, y) => String(y.erstellt).localeCompare(String(x.erstellt)));
				antwort = { ok: true, chance: o.id ? V.chance(o) : null, verlauf: rich(o.konversationsverlauf).slice(0, 20000), notizen: N };
				break;
			}
			case 'kontakt_suchen':
				antwort = { ok: true, kontakte: R.suche ? (daten(R.suche).people || []).map(V.kontakt) : [] };
				break;
			case 'speichern': {
				const r = R.chance;
				const v = r && r.data ? Object.values(r.data)[0] : null;
				antwort = { ok: true, id: (v && v.id) || a.id || '', kontaktId: R.person ? (Object.values(daten(R.person))[0] || {}).id || '' : '' };
				break;
			}
			default:
				antwort = { ok: true, id: a.id || '' };
		}
		return { code: 200, antwort };
	}
}

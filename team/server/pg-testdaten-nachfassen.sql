-- Testgespräche für das WhatsApp-Nachfassen in der Entwicklungs-Datenbank (portal_dev), Testliste Abschnitt Q.
-- Die Nummern sind ungültig (nach +49 folgt eine 0): An echte Personen geht nichts (Meta nimmt die Vorlage trotzdem an).
-- Kann wiederholt werden (setzt die Testgespräche zurück). NICHT in einer echten Datenbank ausführen.
-- psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-nachfassen.sql
--
-- Fälle: Lisa Stufe 1 (15 Tage still), Max Stufe 2 (22 Tage, Stufe 1 vor 7 Tagen, Protokoll im Supabase-Format), Nina hat abgelehnt,
-- Olaf Stufe 3 (75 Tage, nur Hinweis ans Team), Sara sensibel (Bildungsgutschein), Uwe wartet auf uns. Gesendet werden nur Lisa und Max.

delete from kom_audit          where konversation_id like 'wa:49000000002%';
delete from kom_nachrichten    where konversation_id like 'wa:49000000002%';
delete from kom_konversationen where konversation_id like 'wa:49000000002%';
delete from team_msgs          where text like '%Test Olaf (Stufe 3)%';

insert into kom_konversationen (konversation_id, kanal, kontakt_extern, kontakt_name, telefon_e164, marke, status, einwilligung, letzte_kunde_am, zusammenfassung) values
	('wa:490000000021', 'whatsapp', '490000000021', 'Test Lisa (Stufe 1)',     '+490000000021', 'momentum', 'offen', 'erteilt',   now() - interval '15 days', null),
	('wa:490000000022', 'whatsapp', '490000000022', 'Test Max (Stufe 2)',      '+490000000022', 'momentum', 'offen', 'unbekannt', now() - interval '22 days', null),
	('wa:490000000023', 'whatsapp', '490000000023', 'Test Nina (Nein)',        '+490000000023', 'momentum', 'offen', 'erteilt',   now() - interval '20 days', null),
	('wa:490000000024', 'whatsapp', '490000000024', 'Test Olaf (Stufe 3)',     '+490000000024', 'momentum', 'offen', 'erteilt',   now() - interval '75 days', null),
	('wa:490000000025', 'whatsapp', '490000000025', 'Test Sara (sensibel)',    '+490000000025', 'momentum', 'offen', 'erteilt',   now() - interval '15 days', 'Fragt nach Bildungsgutschein'),
	('wa:490000000026', 'whatsapp', '490000000026', 'Test Uwe (wartet auf uns)', '+490000000026', 'momentum', 'offen', 'erteilt', now() - interval '15 days', null);

insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, typ, text, status, zeit)
	select 'test-nf-' || substr(k.konversation_id, 4) || '-' || x.n, k.konversation_id, x.richtung, x.absender, 'text', x.text, x.status, k.letzte_kunde_am + x.versatz
	from kom_konversationen k cross join (values
		(1, 'ein', 'kunde', 'Hallo, ich interessiere mich für eine Schulung für unser Team', 'empfangen',  interval '0'),
		(2, 'aus', 'ki',    'Gern! Wann passt dir ein kurzes Gespräch?',                    'zugestellt', interval '5 minutes')) as x(n, richtung, absender, text, status, versatz)
	where k.konversation_id like 'wa:49000000002%';
-- Nina lehnt zuletzt ab, Uwe schreibt zuletzt (wartet auf uns)
insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, typ, text, status, zeit) values
	('test-nf-23-3', 'wa:490000000023', 'ein', 'kunde', 'text', 'Nein danke, kein Interesse', 'empfangen', now() - interval '19 days'),
	('test-nf-26-3', 'wa:490000000026', 'ein', 'kunde', 'text', 'Hallo? Noch jemand da?',     'empfangen', now() - interval '14 days');

-- Max: Stufe 1 vor 7 Tagen (Zeitpunkt wie Supabase ihn liefert, mit Mikrosekunden); Olaf: Stufe 1 und 2 schon gesendet
insert into kom_audit (konversation_id, wer, aktion, details, erstellt)
	select konversation_id, 'system:nachfassen', 'nachfassen',
		jsonb_build_object('stufe', 1, 'letzte_kunde_am', to_char(letzte_kunde_am at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"+00:00"')), now() - interval '7 days'
	from kom_konversationen where konversation_id in ('wa:490000000022', 'wa:490000000024');
insert into kom_audit (konversation_id, wer, aktion, details, erstellt)
	select konversation_id, 'system:nachfassen', 'nachfassen', jsonb_build_object('stufe', 2, 'letzte_kunde_am', letzte_kunde_am), now() - interval '40 days'
	from kom_konversationen where konversation_id = 'wa:490000000024';

-- Kontrolle
select konversation_id, kontakt_name, einwilligung, letzte_kunde_am from kom_konversationen where konversation_id like 'wa:49000000002%' order by 1;

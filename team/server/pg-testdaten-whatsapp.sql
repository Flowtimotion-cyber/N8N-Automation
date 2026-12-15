-- Testgespräche für die WhatsApp-Inbox in der Entwicklungs-Datenbank (portal_dev), Testliste Abschnitt M.
-- Die Nummern sind ungültig (nach +49 folgt eine 0): Meta lehnt das Senden ab, an echte Personen geht nichts.
-- Kann wiederholt werden (setzt die Testgespräche zurück). NICHT in einer echten Datenbank ausführen.
-- psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-whatsapp.sql

delete from kom_audit          where konversation_id like 'wa:4900000000%';
delete from kom_nachrichten    where konversation_id like 'wa:4900000000%';
delete from kom_konversationen where konversation_id like 'wa:4900000000%';

insert into kom_konversationen (konversation_id, kanal, kontakt_extern, kontakt_name, telefon_e164, marke, modus, status, letzte_kunde_am, erstellt, geaendert) values
	('wa:490000000001', 'whatsapp', '490000000001', 'Test Anna (offenes Fenster)', '+490000000001', 'momentum', 'ki',     'offen', now() - interval '30 minutes', now() - interval '2 days', now() - interval '30 minutes'),
	('wa:490000000002', 'whatsapp', '490000000002', 'Test Bernd (Fenster zu)',     '+490000000002', 'momentum', 'mensch', 'offen', now() - interval '3 days',     now() - interval '5 days', now() - interval '3 days');

insert into kom_nachrichten (nachricht_id, konversation_id, richtung, absender, typ, text, status, zeit) values
	('test-wa-1', 'wa:490000000001', 'ein', 'kunde', 'text',  'Hallo, ich interessiere mich für den KI-Kurs.', 'empfangen', now() - interval '40 minutes'),
	('test-wa-2', 'wa:490000000001', 'aus', 'ki',    'text',  'Gern! Für welchen Bereich?',                   'zugestellt', now() - interval '39 minutes'),
	('test-wa-3', 'wa:490000000001', 'ein', 'kunde', 'audio', null,                                           'empfangen', now() - interval '30 minutes'),
	('test-wa-4', 'wa:490000000002', 'ein', 'kunde', 'text',  'Bitte rufen Sie mich zurück.',                 'empfangen', now() - interval '3 days');

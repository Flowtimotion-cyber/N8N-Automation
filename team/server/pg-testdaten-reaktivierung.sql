-- Testperson für die Karsten-Brücke in der Entwicklungs-Datenbank (portal_dev), Testliste Abschnitt R.
-- Ohne m_karsten legt die Portal-API die Aufgabe beim aufrufenden Agenten (agent-claude) an, nicht bei Karsten.
-- Karsten (Test) hat keine Handynummer und keine WhatsApp-Einwilligung: Es geht keine WhatsApp raus.
-- Kann wiederholt werden (löscht die Test-Aufgaben der Brücke). NICHT in einer echten Datenbank ausführen.
-- psql "host=127.0.0.1 dbname=portal_dev user=portal_test" -f pg-testdaten-reaktivierung.sql

insert into team_mitglieder (mitglied_id, name, funktion, rolle, typ, status, telefon, whatsapp_ok) values
	('m_karsten', 'Karsten (Test)', 'Vertrieb', 'vertrieb', 'mensch', 'aktiv', null, false)
on conflict (mitglied_id) do nothing;

-- Der Agent agent-claude braucht einen Code (wie in pg-testmitglieder.sql)
update team_mitglieder set token = encode(extensions.gen_random_bytes(24), 'hex') where mitglied_id = 'agent-claude' and token is null;

delete from team_aufgaben where titel like 'Reaktivierung: Test%';

-- Kontrolle: Karsten vorhanden, Agent hat einen Code (nur ob, nicht welcher)
select mitglied_id, name, rolle, status, telefon, whatsapp_ok, token is not null as hat_code from team_mitglieder where mitglied_id in ('m_karsten', 'agent-claude');

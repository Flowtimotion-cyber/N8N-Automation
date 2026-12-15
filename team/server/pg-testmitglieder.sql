-- Test-Mitglieder für eine Test-Datenbank mit dem Team-Schema (nach team/n8n/out/pg-schema.sql einspielen).
-- NUR für Test-Datenbanken, nie in die echte Datenbank „portal“.
-- Die Codes (Token) werden beim ersten Einspielen zufällig erzeugt; bei Wiederholung bleiben vorhandene Zeilen samt Code.
-- Die letzte Abfrage zeigt sie an. Anmelden im Portal: <Portal-Adresse>#z=<token>  (lokal: http://127.0.0.1:8788/team/#z=<token>)

insert into team_mitglieder (mitglied_id, name, email, funktion, rolle, typ, status, token, registriert) values
	('mf-anna',  'Anna Muster',  'anna.muster@musterfirma.example',  'Geschäftsführung', 'admin',    'mensch', 'aktiv',      encode(extensions.gen_random_bytes(24), 'hex'), now()),
	('mf-ben',   'Ben Beispiel', 'ben.beispiel@musterfirma.example', 'Dozent',           'dozent',   'mensch', 'aktiv',      encode(extensions.gen_random_bytes(24), 'hex'), now()),
	('mf-clara', 'Clara Probe',  'clara.probe@musterfirma.example',  'Team',             'team',     'mensch', 'aktiv',      encode(extensions.gen_random_bytes(24), 'hex'), now()),
	('mf-dan',   'Dan Test',     'dan.test@musterfirma.example',     'Vertrieb',         'vertrieb', 'mensch', 'aktiv',      encode(extensions.gen_random_bytes(24), 'hex'), now())
on conflict (mitglied_id) do nothing;

-- Den vorhandenen KI-Agenten (aus team_schema.sql) einen Code geben, falls noch keiner da ist
update team_mitglieder set token = encode(extensions.gen_random_bytes(24), 'hex') where typ = 'agent' and token is null;

select mitglied_id, name, rolle, status, token from team_mitglieder order by typ desc, name;

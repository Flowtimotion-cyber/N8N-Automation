-- Team-Portal, Register „Social Media“: Posting-Kalender mit Zahlen und Strategie (30.11.2026, KI-erstellt: Claude).
-- Einmal im Supabase-SQL-Editor ausführen. Kann gefahrlos mehrfach laufen (Startdaten werden nur eingefügt, wenn sie fehlen).
--
-- team_social_kennzahlen  je Instagram-Beitrag der neueste Stand (Reichweite, Aufrufe, Likes, Kommentare, Saves, Shares …).
--                         Schreibt künftig die tägliche Momentaufnahme (n8n AocTzMhjKY7hClg3, 23:40), siehe
--                         team/n8n/social-momentaufnahme-portal.patch.json. Spalten saeule/gesicht/bedenken pflegt man von Hand
--                         (z. B. für von Hand gepostete Team-Videos), die Momentaufnahme überschreibt sie nicht.
-- team_social_konto_tag   Follower und Tageswerte des Kontos je Tag.
-- team_social_auswertung  Wochenauswertung (Lernpunkte, Regeln) – schreibt die Montags-Auswertung.
-- Zugriff wie überall: nur der Server (n8n mit service_role). Der Browser bekommt die Daten über „TEAM: Social-Upload“ (Aktion laden).

create table if not exists team_social_kennzahlen (
  media_id         text primary key,
  kanal            text not null default 'Instagram',
  permalink        text not null default '',
  typ              text not null default '',          -- Reel, Karussell, Bild
  veroeffentlicht  timestamptz,
  hook             text not null default '',          -- erste Zeile der Caption
  reichweite       integer,
  aufrufe          integer,
  likes            integer,
  kommentare       integer,
  saves            integer,
  shares           integer,
  profilbesuche    integer,                           -- nur Feed
  follows          integer,                           -- nur Feed
  wiedergabe_avg_s numeric,                           -- nur Reels
  alter_tage       integer,
  stand            date,                              -- Datum der Momentaufnahme
  saeule           text not null default '',          -- von Hand, hat Vorrang vor der automatischen Zuordnung
  gesicht          text not null default '',          -- von Hand, z. B. 'Lillien' bei Team-Videos
  bedenken         text not null default '',          -- von Hand, z. B. '3' oder '5/1'
  aktualisiert     timestamptz not null default now()
);
alter table team_social_kennzahlen add column if not exists saeule   text not null default '';
alter table team_social_kennzahlen add column if not exists gesicht  text not null default '';
alter table team_social_kennzahlen add column if not exists bedenken text not null default '';
create index if not exists team_social_kennzahlen_veroeffentlicht on team_social_kennzahlen (veroeffentlicht desc);

create table if not exists team_social_konto_tag (
  datum          date primary key,
  follower       integer,
  folgt          integer,
  beitraege      integer,
  reichweite_tag integer,
  aufrufe_tag    integer,
  profilaufrufe  integer,
  link_klicks    integer,
  aktualisiert   timestamptz not null default now()
);

create table if not exists team_social_auswertung (
  woche           date primary key,                  -- Montag der Auswertung
  zeitraum        text not null default '',
  zusammenfassung text not null default '',
  lernpunkte      jsonb not null default '[]'::jsonb, -- Liste von Sätzen
  regeln          jsonb not null default '[]'::jsonb, -- Liste von Sätzen
  erstellt        timestamptz not null default now(),
  erstellt_von    text not null default ''
);

-- aktualisiert bei jedem Upsert neu setzen
create or replace function team_social_kennzahlen_zeit() returns trigger language plpgsql as $$
begin new.aktualisiert := now(); return new; end $$;
drop trigger if exists team_social_kennzahlen_zeit on team_social_kennzahlen;
create trigger team_social_kennzahlen_zeit before update on team_social_kennzahlen for each row execute function team_social_kennzahlen_zeit();
drop trigger if exists team_social_konto_tag_zeit on team_social_konto_tag;
create trigger team_social_konto_tag_zeit before update on team_social_konto_tag for each row execute function team_social_kennzahlen_zeit();

alter table team_social_kennzahlen enable row level security;
alter table team_social_konto_tag  enable row level security;
alter table team_social_auswertung enable row level security;
revoke all on table team_social_kennzahlen from anon, authenticated;
revoke all on table team_social_konto_tag  from anon, authenticated;
revoke all on table team_social_auswertung from anon, authenticated;
grant select, insert, update on table team_social_kennzahlen to service_role;
grant select, insert, update on table team_social_konto_tag  to service_role;
grant select, insert, update on table team_social_auswertung to service_role;
revoke all on function team_social_kennzahlen_zeit() from public, anon, authenticated;

-- Startdaten: Momentaufnahme vom 29.11.2026, 23:40 (21 Beiträge)
insert into team_social_kennzahlen (media_id, kanal, permalink, typ, veroeffentlicht, hook, reichweite, aufrufe, likes, kommentare, saves, shares, profilbesuche, follows, wiedergabe_avg_s, alter_tage, stand) values
  ('18141477790629655', 'Instagram', 'https://www.instagram.com/reel/DgKcG9cij8d/', 'Reel', '2026-11-25T11:37:47.000Z', 'Ohne Plan baut KI nur schneller Chaos.', 34, 47, 2, 0, 0, 0, null, null, 3.7, 4, '2026-11-29'),
  ('18135059972478886', 'Instagram', 'https://www.instagram.com/reel/DgFRzIACMyB/', 'Reel', '2026-11-23T11:31:29.000Z', 'Hermes räumt die Kiste leer, bevor sie zugeht. 📦', 94, 126, 0, 0, 0, 0, null, null, 3.9, 6, '2026-11-29'),
  ('18126861781823079', 'Instagram', 'https://www.instagram.com/p/DgAxZbFiE2q/', 'Bild', '2026-11-21T17:31:20.000Z', '3 Daten gehören nie in ein Gratis-KI-Tool.', 44, 68, 4, 2, 0, 0, 2, 0, null, 8, '2026-11-29'),
  ('18095270552199830', 'Instagram', 'https://www.instagram.com/reel/Df9it4MIEz5/', 'Reel', '2026-11-20T11:26:52.000Z', 'Dieser Skill findet in einem kurzen Interview, was du in deinem Betrieb automatisieren kannst. 🔎', 457, 669, 7, 0, 0, 5, null, null, 7.5, 9, '2026-11-29'),
  ('18136519378747658', 'Instagram', 'https://www.instagram.com/reel/Df6-nE2CSQW/', 'Reel', '2026-11-19T11:31:27.000Z', '1 Datei statt 100 Erklärungen.', 90, 117, 4, 0, 0, 0, null, null, 3.7, 10, '2026-11-29'),
  ('18130699720881683', 'Instagram', 'https://www.instagram.com/reel/Df11BBnDYtW/', 'Reel', '2026-11-17T11:31:25.000Z', '5 Punkte. Hak ab, was dein Team mit KI schon kann. ✅', 38, 52, 1, 0, 0, 0, null, null, 5.1, 12, '2026-11-29'),
  ('18121545863000460', 'Instagram', 'https://www.instagram.com/reel/DfwrbK8DVsr/', 'Reel', '2026-11-15T11:31:24.000Z', 'Verbieten macht KI nur unsichtbar. 👀', 139, 156, 2, 0, 0, 0, null, null, 3.4, 14, '2026-11-29'),
  ('18116672132165441', 'Instagram', 'https://www.instagram.com/p/DfrNpLZiJ0J/', 'Bild', '2026-11-13T08:34:51.000Z', '20 Minuten am Tag klingen nach nichts. Aufs Jahr gerechnet sind es rund 73 Stunden. ⏱️', 32, 46, 4, 0, 0, 0, 1, 0, null, 16, '2026-11-29'),
  ('18107090750637120', 'Instagram', 'https://www.instagram.com/p/DfcuQCViBm6/', 'Bild', '2026-11-07T17:31:10.000Z', 'KI ersetzt keine Mitarbeitenden. Sie ersetzt die Arbeit, die keiner machen will.', 30, 45, 1, 0, 0, 0, 1, 0, null, 22, '2026-11-29'),
  ('18136390927674792', 'Instagram', 'https://www.instagram.com/p/DfaQ1CuEU1E/', 'Bild', '2026-11-06T18:35:32.000Z', 'Der teuerste KI-Fehler kostet keine Lizenz – sondern ein falsches Angebot an einen Kunden. 😬', 28, 54, 1, 0, 0, 0, 0, 0, null, 23, '2026-11-29'),
  ('18117467585144198', 'Instagram', 'https://www.instagram.com/p/DfaQhcZESJx/', 'Karussell', '2026-11-06T18:32:51.000Z', 'Du willst mit KI-Agenten starten, weißt aber nicht womit? Diese 4 bringen im Mittelstand am schnellsten spürbar Zeit zurück. ⚡', 27, 50, 2, 0, 0, 0, 0, 0, null, 23, '2026-11-29'),
  ('18198940756347663', 'Instagram', 'https://www.instagram.com/reel/DfaQbUDFW3Z/', 'Reel', '2026-11-06T18:32:18.000Z', 'Kennst du das? Die Info gibt''s – irgendwo. In einer Mail. Im Drive. Im CRM. Bei einer Kollegin, die gerade im Urlaub ist. 😅', 122, 130, 0, 0, 0, 0, null, null, 3.3, 23, '2026-11-29'),
  ('18171881803467425', 'Instagram', 'https://www.instagram.com/reel/DfZBXXJgnOr/', 'Reel', '2026-11-06T07:01:34.000Z', 'Selbst ein Götterbote geht irgendwann unter. 📨⚡', 45, 53, 1, 0, 0, 0, null, null, 4, 23, '2026-11-29'),
  ('18116837084167846', 'Instagram', 'https://www.instagram.com/reel/DfUWrDmmcHQ/', 'Reel', '2026-11-04T11:31:18.000Z', 'Unser neuer Kollege fragt vor jedem Klick um Erlaubnis. 🤖', 66, 79, 2, 0, 0, 0, null, null, 3, 25, '2026-11-29'),
  ('17976301290168045', 'Instagram', 'https://www.instagram.com/p/DfNRfZJiNl6/', 'Karussell', '2026-11-01T17:31:12.000Z', 'Unser Team-Portal hat jetzt KI-Kollegen. 🤖', 13, 23, 3, 0, 0, 0, 0, 0, null, 28, '2026-11-29'),
  ('18119961503000349', 'Instagram', 'https://www.instagram.com/reel/DfKDfL-oTZp/', 'Reel', '2026-10-31T11:31:15.000Z', 'Wir haben unsere Abos gekündigt. ✂️', 49, 68, 2, 0, 0, 0, null, null, 4, 29, '2026-11-29'),
  ('18131167015863657', 'Instagram', 'https://www.instagram.com/p/DfIH4eFCJNQ/', 'Bild', '2026-10-30T17:31:05.000Z', 'Autofahren lernt niemand, indem er einfach losfährt. 🚗', 22, 31, 2, 0, 0, 0, 0, 0, null, 30, '2026-11-29'),
  ('18494953813104954', 'Instagram', 'https://www.instagram.com/reel/DfHer8tFXN4/', 'Reel', '2026-10-30T11:31:14.000Z', 'KI fahren ohne Führerschein? 🚗💨', 36, 40, 1, 0, 0, 0, null, null, 4.1, 30, '2026-11-29'),
  ('17891340903617757', 'Instagram', 'https://www.instagram.com/p/DfFjGkvCPaA/', 'Karussell', '2026-10-29T17:31:11.000Z', 'Du erklärst Claude jeden Tag dasselbe? Dann brauchst du Skills. 🧠', 17, 35, 5, 0, 0, 0, 0, 0, null, 31, '2026-11-29'),
  ('18015250823969243', 'Instagram', 'https://www.instagram.com/p/DfC-Sm-iLkj/', 'Bild', '2026-10-28T17:31:05.000Z', 'Bevor dein Team ChatGPT nutzt: 3 Regeln. 🛡️', 18, 33, 1, 0, 0, 0, 2, 0, null, 32, '2026-11-29'),
  ('18642512785050940', 'Instagram', 'https://www.instagram.com/p/DfAc7sqEaE0/', 'Karussell', '2026-10-27T18:01:02.000Z', 'Wir haben unsere Abo-Tools gekündigt. 👇', 21, 49, 3, 0, 1, 0, 1, 0, null, 33, '2026-11-29')
on conflict (media_id) do nothing;  -- späteres erneutes Ausführen überschreibt keine neueren Zahlen

-- Lilliens Reel „Prozess-Scanner“ (20.11.) wurde von Hand gepostet und hat keinen Portal-Eintrag: Merkmale von Hand.
update team_social_kennzahlen set saeule = 'Claude', gesicht = 'Lillien', bedenken = '3' where media_id = '18095270552199830' and saeule = '';

-- Startdaten: Kontoverlauf seit 06.11.2026
insert into team_social_konto_tag (datum, follower, folgt, beitraege, reichweite_tag, aufrufe_tag, profilaufrufe, link_klicks) values
  ('2026-11-06', 8, 103, 12, 71, 94, 14, 2),
  ('2026-11-07', 9, 145, 13, 16, 36, 15, 3),
  ('2026-11-11', 12, 172, 13, 0, 0, 0, 0),
  ('2026-11-12', 14, 153, 14, 4, 14, 22, 1),
  ('2026-11-13', 17, 135, 14, 6, 16, 27, 1),
  ('2026-11-14', 19, 141, 14, 3, 6, 8, 0),
  ('2026-11-15', 20, 106, 15, 106, 123, 26, 1),
  ('2026-11-16', 23, 97, 15, 6, 14, 13, 0),
  ('2026-11-17', 26, 93, 16, 9, 26, 32, 0),
  ('2026-11-18', 28, 95, 16, 2, 7, 24, 1),
  ('2026-11-19', 29, 100, 17, 48, 65, 16, 2),
  ('2026-11-20', 32, 95, 18, 336, 580, 55, 4),
  ('2026-11-21', 35, 102, 19, 56, 115, 36, 2),
  ('2026-11-22', 39, 99, 19, 12, 33, 48, 3),
  ('2026-11-23', 41, 129, 21, 68, 95, 35, 1),
  ('2026-11-24', 43, 151, 21, 16, 36, 21, 1),
  ('2026-11-25', 47, 156, 22, 23, 45, 14, 0),
  ('2026-11-26', 51, 134, 22, 5, 9, 15, 1),
  ('2026-11-27', 52, 102, 22, 2, 13, 18, 0),
  ('2026-11-28', 53, 104, 22, 3, 12, 16, 0),
  ('2026-11-29', 57, 122, 22, 10, 57, 30, 2)
on conflict (datum) do nothing;

-- Startdaten: Wochenauswertung vom 30.11.2026 (Kurzfassung aus claude/content-strategie-momentum.md)
insert into team_social_auswertung (woche, zeitraum, zusammenfassung, lernpunkte, regeln, erstellt_von) values
  ('2026-11-30', '23.11.–29.11. (KW 48)', '59 Follower (+20). Nur 2 neue Beiträge, seit 25.11. nichts veröffentlicht, 0 Beiträge auf „Geplant“. Bester Beitrag der Woche: Reel Team-Portal Teil 3 (95 Reichweite).',
   '["Ohne geplante Beiträge wächst nur der Altbestand: 2 Beiträge in 7 Tagen, 0 auf „Geplant“, trotzdem +20 Follower durch ältere Beiträge.","Das GC-Schema trägt im Feed, nicht im Reel: GC-Bild 45 Reichweite und die ersten 2 Kommentare, GC-Reels Ø 54 gegen Stil A Ø 77.","Gesicht schlägt Maskottchen: Lilliens Reel 459 gegen Hermes-Reels Ø 75. Ab dieser Woche ersetzt ein echtes Teamfoto den Roboter."]'::jsonb, '["Höchstens 1 Beitrag pro Tag, freigegebene Beiträge jeden 2. Tag. Reel 12:30, Feed 18:30.","Etwa 2 Reels auf 1 Feed-Beitrag. Reels mit echtem Gesicht haben Vorrang, Bewegung in der ersten Sekunde.","Hook höchstens 6–7 Wörter: Nutzen eines Werkzeugs, kurze Gegen-Meinung, Alltagsszene oder Reihenfolge.","Jeder Beitrag beantwortet eine DACH-Frage: DSGVO-sauber? Womit verbunden? Was kostet es? Rechnet es sich?","Mitnehm-Element Pflicht (Vorlage, Checkliste, Rechenweg), am besten als Kopier-Text in der Caption.","Genau ein Aufruf: teilen an eine bestimmte Person. Kein Profil-Verweis im Reel, keine Kommentar-Frage."]'::jsonb, 'agent-claude')
on conflict (woche) do nothing;

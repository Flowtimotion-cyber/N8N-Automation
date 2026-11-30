-- WhatsApp-Benachrichtigung bei neuer Aufgabe: KI-Agenten lösen sie nur noch bei dringenden Aufgaben aus.
-- Timos Entscheidung vom 30.11.2026: Er schaut täglich ins Portal, die WhatsApp-Nachricht
-- „Claude hat dir eine neue Aufgabe zugewiesen“ ist bei normalen Aufgaben überflüssig und kostet je Vorlage.
--
-- Regel: Für Mitglieder mit wa_nur_dringend = true kommt eine WhatsApp bei neuer Aufgabe nur noch, wenn
--   a) ein Mensch die Aufgabe angelegt hat (z. B. Kurt), oder
--   b) die Aufgabe dringend ist: Prio 1 oder 2 (Skala 1–10, 1 = am wichtigsten, siehe Portal).
-- Aufgaben von KI-Agenten (Claude, Codex, Hermes, n8n-Läufe ohne Ersteller) mit Prio 3–10 landen nur im Portal.
-- Chat-Markierungen mit WhatsApp-Haken (art = chat_erwaehnung) bleiben unverändert.
--
-- Einmal im Supabase SQL Editor ausführen (Run). Kann gefahrlos wiederholt werden.
-- Setzt supabase/team_vorschlaege_kurt_1.sql voraus (Bearbeiter-Liste, Trigger kom_aufgabe_zugewiesen).

-- 1) Schalter je Mitglied, Standard aus. Timo an.
alter table team_mitglieder add column if not exists wa_nur_dringend boolean not null default false;
comment on column team_mitglieder.wa_nur_dringend is
  'true = WhatsApp bei neuer Aufgabe nur, wenn ein Mensch sie anlegt oder Prio 1–2 (Entscheidung 30.11.2026)';

update team_mitglieder set wa_nur_dringend = true
 where typ = 'mensch' and name ilike 'Timo%';

-- 2) Trigger wie in team_vorschlaege_kurt_1.sql (je Bearbeiter ein Eintrag, nicht an den Ersteller, nicht bei Erledigt),
--    ergänzt um die Dringend-Regel.
create or replace function kom_aufgabe_zugewiesen()
returns trigger
language plpgsql security definer set search_path = public as $fn$
declare
  p   text;
  alt text[] := case when tg_op = 'UPDATE' then coalesce(old.bearbeiter, '{}') else '{}' end;
  von_mensch boolean := exists (select 1 from team_mitglieder v
                                 where v.mitglied_id = coalesce(new.erstellt_von, '') and v.typ = 'mensch');
  dringend   boolean := coalesce(new.prio, 5) <= 2;
begin
  if coalesce(new.status, '') = 'Erledigt' then return new; end if;
  foreach p in array coalesce(new.bearbeiter, '{}'::text[]) loop
    continue when p = any(alt) or p = coalesce(new.erstellt_von, '');
    continue when not von_mensch and not dringend
                  and exists (select 1 from team_mitglieder e where e.mitglied_id = p and e.wa_nur_dringend);
    insert into kom_benachrichtigungen (art, mitglied_id, aufgabe_id, titel, von)
    values ('neue_aufgabe', p, new.aufgabe_id, left(coalesce(new.titel, ''), 200), new.erstellt_von);
  end loop;
  return new;
end $fn$;

drop trigger if exists kom_aufgabe_zugewiesen on team_aufgaben;
create trigger kom_aufgabe_zugewiesen
  after insert or update of verantwortlich, bearbeiter on team_aufgaben
  for each row execute function kom_aufgabe_zugewiesen();
revoke all on function kom_aufgabe_zugewiesen() from public, anon, authenticated;

-- 3) Kontrolle: Timo sollte mit wa_nur_dringend = true erscheinen, die Agenten mit false.
select mitglied_id, name, typ, rolle, wa_nur_dringend
  from team_mitglieder
 where wa_nur_dringend or typ = 'agent'
 order by typ, name;

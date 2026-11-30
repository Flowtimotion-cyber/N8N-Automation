-- Social Media: 2 Wochen im Voraus planen, im Kalender freigeben, Erinnerung 3 Tage vorher (30.11.2026, KI-erstellt: Claude).
-- Wunsch Timo: Es sind immer die nächsten 2 Wochen geplant und eingetragen. Er gibt im Kalender frei.
-- Kommt ein Beitrag in die letzten 3 Tage vor seinem Termin und ist noch nicht freigegeben, bekommt er eine Nachricht
-- im Portal und per WhatsApp.
--
-- Einmal im Supabase-SQL-Editor ausführen. Kann gefahrlos mehrfach laufen.
-- Setzt voraus: team_social_veroeffentlichen.sql, team_vorschlaege_kurt_1.sql, team_wa_nur_dringend.sql
-- (WhatsApp kommt über den bestehenden Weg: neue Aufgabe mit Prio 1 → kom_benachrichtigungen → Vorlage „neue_aufgabe“).
--
-- social_plan_luecken(14, 2)   freie Plätze der nächsten 14 Tage im Takt „jeden 2. Tag“ (Reel 12:30, Feed 18:30),
--                              liest die tägliche Content-Aufgabe über n8n „SOCIAL: Freigabe-Plan (intern)“.
-- social_freigabe_erinnern(3)  legt bei Bedarf eine Aufgabe „Social Media freigeben …“ (Prio 1) für die Admins an.
--                              Läuft täglich 08:31 über denselben n8n-Workflow.

alter table team_social add column if not exists freigabe_erinnert timestamptz;   -- wann zuletzt an die Freigabe erinnert wurde

-- Freie Plätze: ab morgen bis heute + p_tage, Abstand mindestens p_abstand Tage zu jedem anderen Instagram-Beitrag
-- (Zur Freigabe, In Arbeit, Geplant, Veröffentlicht; „Idee“ zählt nicht). Format: etwa 2 Reels auf 1 Feed-Beitrag,
-- nach zwei Reels in Folge ein Feed-Beitrag.
create or replace function social_plan_luecken(p_tage int default 14, p_abstand int default 2) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  heute date := (now() at time zone 'Europe/Berlin')::date;
  tage  int  := least(greatest(coalesce(p_tage, 14), 1), 31);
  abst  int  := least(greatest(coalesce(p_abstand, 2), 1), 7);
  d date; f text; v1 text; v2 text;
  erg jsonb := '[]'::jsonb;
begin
  create temp table if not exists _plan (dt date, fm text) on commit drop;
  delete from _plan;
  insert into _plan
    select x.datum::date, case when x.format = 'Reel' then 'Reel' else 'Feed' end
      from team_social x
     where x.kanal = 'Instagram'
       and x.status in ('Zur Freigabe', 'In Arbeit', 'Geplant', 'Veröffentlicht')
       and coalesce(x.datum, '') ~ '^\d{4}-\d{2}-\d{2}$'
       and x.datum::date between heute - 30 and heute + tage + abst;
  for i in 1..tage loop
    d := heute + i;
    continue when exists (select 1 from _plan p where abs(p.dt - d) < abst);
    select fm into v1 from _plan where dt < d order by dt desc limit 1;
    select fm into v2 from _plan where dt < d order by dt desc offset 1 limit 1;
    f := case when v1 = 'Reel' and v2 = 'Reel' then 'Feed' else 'Reel' end;
    insert into _plan values (d, f);
    erg := erg || jsonb_build_object('datum', to_char(d, 'YYYY-MM-DD'), 'format', f,
                                     'uhrzeit', case when f = 'Reel' then '12:30' else '18:30' end);
  end loop;
  return jsonb_build_object('heute', to_char(heute, 'YYYY-MM-DD'), 'tage', tage, 'abstand', abst, 'luecken', erg,
    'geplant', (select count(*) from team_social x where x.kanal = 'Instagram' and x.status = 'Geplant'
                   and coalesce(x.datum, '') ~ '^\d{4}-\d{2}-\d{2}$' and x.datum::date between heute and heute + tage),
    'zur_freigabe', (select count(*) from team_social x where x.kanal = 'Instagram' and x.status = 'Zur Freigabe'
                   and coalesce(x.datum, '') ~ '^\d{4}-\d{2}-\d{2}$' and x.datum::date between heute and heute + tage));
end $$;

-- Erinnerung: Beiträge „Zur Freigabe“ mit Termin in den nächsten p_tage Tagen.
-- Erste Erinnerung, sobald ein Beitrag ins Fenster kommt; eine zweite am Tag vor dem Termin, wenn er dann noch offen ist.
-- Pro Lauf höchstens eine Aufgabe je Admin; ältere offene Erinnerungs-Aufgaben werden dabei geschlossen (ersetzt).
-- Erinnerungs-Aufgaben, zu denen nichts mehr offen ist, werden ebenfalls geschlossen.
create or replace function social_freigabe_erinnern(p_tage int default 3) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  heute date := (now() at time zone 'Europe/Berlin')::date;
  tage  int  := least(greatest(coalesce(p_tage, 3), 0), 14);
  n int; frist date; titel text; text_ text; a record; ids text[] := '{}'; geschlossen int := 0; neu_id text;
  wt text[] := array['So','Mo','Di','Mi','Do','Fr','Sa'];
begin
  create temp table if not exists _offen (post_id text, dt date, zeit text, fmt text, kurz text) on commit drop;
  delete from _offen;
  insert into _offen
    select x.post_id, x.datum::date, coalesce(nullif(x.uhrzeit, ''), ''), coalesce(nullif(x.format, ''), 'Beitrag'),
           left(coalesce(nullif(x.hook, ''), nullif(x.thema, ''), 'ohne Titel'), 90)
      from team_social x
     where x.kanal = 'Instagram' and x.status = 'Zur Freigabe'
       and coalesce(x.datum, '') ~ '^\d{4}-\d{2}-\d{2}$'
       and x.datum::date between heute and heute + tage
       and (x.freigabe_erinnert is null
            or (x.datum::date <= heute + 1 and (x.freigabe_erinnert at time zone 'Europe/Berlin')::date < heute));
  select count(*), min(dt) into n, frist from _offen;

  if n > 0 then
    -- ältere offene Erinnerungen ersetzen
    with zu as (
      update team_aufgaben set status = 'Erledigt', erledigt_am = now(), geaendert = now()
       where aufgabe_id like 'a_sfrei_%' and coalesce(status, '') <> 'Erledigt'
      returning aufgabe_id)
    insert into team_aufgaben_verlauf (aufgabe_id, autor, art, text)
      select aufgabe_id, null, 'status', 'Ersetzt durch eine neue Freigabe-Erinnerung.' from zu;
    get diagnostics geschlossen = row_count;

    titel := 'Social Media freigeben: ' || n || case when n = 1 then ' Beitrag' else ' Beiträge' end
             || ' bis ' || wt[extract(dow from frist)::int + 1] || ', ' || to_char(frist, 'DD.MM.');
    select string_agg('- ' || wt[extract(dow from dt)::int + 1] || ', ' || to_char(dt, 'DD.MM.')
                      || case when zeit <> '' then ' ' || zeit else '' end
                      || ' · ' || fmt || ' · ' || kurz, E'\n' order by dt, zeit)
      into text_ from _offen;
    text_ := 'Diese Instagram-Beiträge sind in den nächsten ' || tage || ' Tagen dran und noch nicht freigegeben:' || E'\n\n'
             || text_ || E'\n\n'
             || 'So geht''s: Portal → Social Media → „Kalender & Zahlen“ → Beitrag antippen → „Freigeben & planen“ '
             || '(oder im Kalender direkt auf „✓ Freigeben“). Ohne Freigabe wird nichts veröffentlicht.' || E'\n'
             || 'Diese Aufgabe schließt sich von selbst, sobald alles freigegeben ist.';
    for a in select m.mitglied_id from team_mitglieder m
              where m.rolle = 'admin' and coalesce(m.typ, 'mensch') = 'mensch' and coalesce(m.status, 'aktiv') <> 'gesperrt' loop
      neu_id := 'a_sfrei_' || to_char(now() at time zone 'Europe/Berlin', 'YYYYMMDDHH24MISS') || '_' || a.mitglied_id;
      insert into team_aufgaben (aufgabe_id, titel, beschreibung, status, prio, projekt, verantwortlich, erstellt_von, deadline, agent_geeignet)
      values (neu_id, titel, text_, 'Offen', 1, 'Social Media', a.mitglied_id, null, to_char(frist, 'YYYY-MM-DD'), false)
      on conflict (aufgabe_id) do nothing;
      ids := ids || neu_id;
    end loop;
    update team_social set freigabe_erinnert = now() where post_id in (select post_id from _offen);
  else
    -- nichts Neues: erledigte Erinnerungen schließen
    with zu as (
      update team_aufgaben set status = 'Erledigt', erledigt_am = now(), geaendert = now()
       where aufgabe_id like 'a_sfrei_%' and coalesce(status, '') <> 'Erledigt'
         and not exists (select 1 from team_social x
                          where x.kanal = 'Instagram' and x.status = 'Zur Freigabe' and x.freigabe_erinnert is not null
                            and coalesce(x.datum, '') ~ '^\d{4}-\d{2}-\d{2}$' and x.datum::date >= heute)
      returning aufgabe_id)
    insert into team_aufgaben_verlauf (aufgabe_id, autor, art, text)
      select aufgabe_id, null, 'status', 'Alles freigegeben (oder Termin vorbei), Erinnerung erledigt.' from zu;
    get diagnostics geschlossen = row_count;
  end if;

  return jsonb_build_object('heute', to_char(heute, 'YYYY-MM-DD'), 'erinnert', n, 'aufgaben', to_jsonb(ids),
                            'geschlossen', geschlossen, 'frist', to_char(frist, 'YYYY-MM-DD'));
end $$;

revoke all on function social_plan_luecken(int, int)    from public, anon, authenticated;
revoke all on function social_freigabe_erinnern(int)    from public, anon, authenticated;
grant execute on function social_plan_luecken(int, int) to service_role;
grant execute on function social_freigabe_erinnern(int) to service_role;

-- Kontrolle: freie Plätze der nächsten 14 Tage
select social_plan_luecken(14, 2);

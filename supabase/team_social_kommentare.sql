-- Social Media: Kommentare und Änderungswünsche direkt am Beitrag im Kalender (30.11.2026, KI-erstellt: Claude).
-- Wunsch Timo: „Ich sollte direkt im Kalender kommentieren können, wenn ich etwas anders haben möchte.“
--
-- Ablauf:
--  1. Im Portal (Social Media → Kalender, Beitrag öffnen oder „✎ Ändern“) schreibt ein Teammitglied einen Kommentar.
--     Mit „Änderung wünschen“ geht der Beitrag zurück auf „In Arbeit“ (eine Freigabe wird zurückgenommen, damit er nicht
--     unverändert veröffentlicht wird). Ein reiner Kommentar ändert den Status nicht.
--  2. Die tägliche Content-Aufgabe liest offene Änderungswünsche (n8n „SOCIAL: Plan & Änderungen (intern, Claude)“),
--     baut den Beitrag neu und setzt ihn mit social_aenderung_umsetzen wieder auf „Zur Freigabe“ – nie auf „Geplant“.
--
-- Einmal im Supabase-SQL-Editor ausführen. Kann gefahrlos mehrfach laufen. Setzt team_social_veroeffentlichen.sql und team_social_freigabe.sql voraus.
-- Zugriff wie überall: nur der Server (n8n mit service_role).

create table if not exists team_social_kommentare (
  kommentar_id bigint generated always as identity primary key,
  post_id      text not null references team_social (post_id) on delete cascade,
  art          text not null default 'kommentar',  -- kommentar | aenderung | antwort
  text         text not null,
  von          text not null default '',           -- mitglied_id (agent-claude bei Antworten)
  status       text not null default 'offen',      -- offen | erledigt (nur bei aenderung)
  erstellt     timestamptz not null default now(),
  erledigt_am  timestamptz
);
create index if not exists team_social_kommentare_post on team_social_kommentare (post_id, erstellt);
create index if not exists team_social_kommentare_offen on team_social_kommentare (status) where status = 'offen';
alter table team_social_kommentare enable row level security;
revoke all on table team_social_kommentare from anon, authenticated;
grant select, insert, update on table team_social_kommentare to service_role;

-- Kommentar oder Änderungswunsch speichern (aus dem Portal über n8n „TEAM: Social-Kommentare“).
create or replace function social_kommentar_speichern(p_post text, p_text text, p_aenderung boolean, p_von text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  t text := left(btrim(coalesce(p_text, '')), 2000);
  s text; neu_status text; id bigint;
begin
  if length(t) < 2 then raise exception 'Bitte einen Kommentar schreiben.'; end if;
  select status into s from team_social where post_id = p_post;
  if s is null then raise exception 'Beitrag nicht gefunden.'; end if;
  if p_aenderung and s = 'Veröffentlicht' then raise exception 'Der Beitrag ist schon veröffentlicht. Bitte als neuen Beitrag anlegen.'; end if;
  insert into team_social_kommentare (post_id, art, text, von, status)
  values (p_post, case when p_aenderung then 'aenderung' else 'kommentar' end, t, coalesce(p_von, ''),
          case when p_aenderung then 'offen' else 'erledigt' end)
  returning kommentar_id into id;
  neu_status := s;
  if p_aenderung and s in ('Zur Freigabe', 'Geplant', 'Idee') then
    update team_social set status = 'In Arbeit', freigegeben_von = null, freigegeben_am = null, geaendert = now()
     where post_id = p_post;
    neu_status := 'In Arbeit';
  end if;
  return jsonb_build_object('ok', true, 'kommentar_id', id, 'status', neu_status);
end $$;

-- Kommentare fürs Portal: alle zu Beiträgen der letzten 30 und nächsten 60 Tage (plus alle offenen Änderungswünsche).
create or replace function social_kommentare_liste() returns jsonb
language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(to_jsonb(k) order by k.erstellt), '[]'::jsonb)
    from team_social_kommentare k join team_social s using (post_id)
   where k.status = 'offen'
      or (coalesce(s.datum, '') ~ '^\d{4}-\d{2}-\d{2}$'
          and s.datum::date between (now() at time zone 'Europe/Berlin')::date - 30 and (now() at time zone 'Europe/Berlin')::date + 60)
      or k.erstellt > now() - interval '30 days';
$$;

-- Offene Änderungswünsche für die tägliche Content-Aufgabe (mit dem ganzen Beitrag).
create or replace function social_aenderungen_offen() returns jsonb
language sql security definer set search_path = public stable as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'post_id', s.post_id, 'datum', s.datum, 'uhrzeit', s.uhrzeit, 'format', s.format, 'status', s.status,
           'thema', s.thema, 'hook', s.hook, 'text', s.text, 'hashtags', s.hashtags, 'medien', s.medien, 'quelle', s.quelle,
           'wuensche', (select jsonb_agg(jsonb_build_object('kommentar_id', k.kommentar_id, 'text', k.text, 'von', k.von, 'erstellt', k.erstellt)
                                         order by k.erstellt)
                          from team_social_kommentare k where k.post_id = s.post_id and k.art = 'aenderung' and k.status = 'offen'))
           order by s.datum, s.uhrzeit), '[]'::jsonb)
    from team_social s
   where exists (select 1 from team_social_kommentare k where k.post_id = s.post_id and k.art = 'aenderung' and k.status = 'offen');
$$;

-- Änderung umgesetzt: erlaubte Felder ersetzen, Status „Zur Freigabe“, Wünsche erledigt, Antwort als Kommentar.
-- Nie „Geplant“: die Freigabe bleibt beim Menschen.
create or replace function social_aenderung_umsetzen(p_post text, p_felder jsonb, p_antwort text, p_von text default 'agent-claude') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  f jsonb := coalesce(p_felder, '{}'::jsonb);
  n int;
begin
  if not exists (select 1 from team_social_kommentare where post_id = p_post and art = 'aenderung' and status = 'offen') then
    raise exception 'Zu diesem Beitrag gibt es keinen offenen Änderungswunsch.';
  end if;
  if exists (select 1 from team_social where post_id = p_post and status = 'Veröffentlicht') then
    raise exception 'Der Beitrag ist schon veröffentlicht.';
  end if;
  update team_social set
      thema    = case when f ? 'thema'    then left(f->>'thema', 160)    else thema end,
      hook     = case when f ? 'hook'     then left(f->>'hook', 300)     else hook end,
      text     = case when f ? 'text'     then left(f->>'text', 4000)    else text end,
      hashtags = case when f ? 'hashtags' then left(f->>'hashtags', 500) else hashtags end,
      medien   = case when f ? 'medien'   then left(f->>'medien', 4000)  else medien end,
      quelle   = case when f ? 'quelle'   then left(f->>'quelle', 400)   else quelle end,
      format   = case when f->>'format' in ('Bild', 'Karussell', 'Reel') then f->>'format' else format end,
      datum    = case when coalesce(f->>'datum', '') ~ '^\d{4}-\d{2}-\d{2}$' then f->>'datum' else datum end,
      uhrzeit  = case when coalesce(f->>'uhrzeit', '') ~ '^\d{2}:\d{2}$' then f->>'uhrzeit' else uhrzeit end,
      status = 'Zur Freigabe', freigegeben_von = null, freigegeben_am = null, freigabe_erinnert = null,
      versuche = 0, fehler = null, geaendert = now()
   where post_id = p_post;
  update team_social_kommentare set status = 'erledigt', erledigt_am = now()
   where post_id = p_post and art = 'aenderung' and status = 'offen';
  get diagnostics n = row_count;
  if length(btrim(coalesce(p_antwort, ''))) > 0 then
    insert into team_social_kommentare (post_id, art, text, von, status)
    values (p_post, 'antwort', left(btrim(p_antwort), 2000), coalesce(p_von, 'agent-claude'), 'erledigt');
  end if;
  return jsonb_build_object('ok', true, 'post_id', p_post, 'erledigt', n, 'status', 'Zur Freigabe');
end $$;

revoke all on function social_kommentar_speichern(text, text, boolean, text) from public, anon, authenticated;
revoke all on function social_kommentare_liste()                           from public, anon, authenticated;
revoke all on function social_aenderungen_offen()                          from public, anon, authenticated;
revoke all on function social_aenderung_umsetzen(text, jsonb, text, text)  from public, anon, authenticated;
grant execute on function social_kommentar_speichern(text, text, boolean, text) to service_role;
grant execute on function social_kommentare_liste()                           to service_role;
grant execute on function social_aenderungen_offen()                          to service_role;
grant execute on function social_aenderung_umsetzen(text, jsonb, text, text)  to service_role;

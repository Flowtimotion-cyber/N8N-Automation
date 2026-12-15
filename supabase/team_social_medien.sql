-- Team-Portal, Register „Social Media“: öffentliche Medien für Beiträge (03.12.2026, KI-erstellt: Claude Code)
-- Einmal im SQL-Editor ausführen (Supabase) bzw. mit psql (eigenes PostgreSQL), NACH team_social_uploads_teilen.sql. Kann gefahrlos mehrfach laufen.
--
-- Fertige Bilder und Videos für Beiträge lädt das Portal direkt in den öffentlichen Bereich „social-medien“ (Instagram holt sie über
-- die öffentliche URL). Diese Tabelle führt, wer was wann hochgeladen hat und unter welcher URL es liegt.
-- Wer darf was (geprüft im n8n-Workflow „TEAM: Social-Upload“, team/n8n/C_Social.js):
--   hochladen: alle aktiven Teammitglieder (keine Agenten), mit Einwilligung der gezeigten Personen
--   löschen:   wer das Medium hochgeladen hat, und Admins (Datei im Speicher und Eintrag)

create table if not exists team_social_medien (
	medien_id     text primary key,                    -- med_<zeit><zufall>
	bucket        text not null default 'social-medien',
	pfad          text not null,                       -- JJJJ/MM/<medien_id>_<dateiname>
	url           text not null default '',            -- öffentliche Adresse
	dateiname     text not null default '',
	groesse       bigint not null default 0,
	mime          text not null default '',
	einwilligung  boolean not null default false,
	status        text not null default 'hochladen',   -- hochladen (Adresse ausgestellt), hochgeladen, geloescht
	erstellt      timestamptz not null default now(),
	erstellt_von  text not null default '',
	geaendert     timestamptz not null default now(),
	geaendert_von text not null default ''
);
create index if not exists team_social_medien_status on team_social_medien (status, erstellt desc);
alter table team_social_medien enable row level security;

-- Eintrag beim Ausstellen der Upload-Adresse. p = Felder aus C_Social (schon geprüft), p_von = mitglied_id.
create or replace function team_medium_anlegen(p jsonb, p_von text) returns text
language plpgsql security definer set search_path = public as $$
declare id text := p ->> 'upload_id';
begin
	if id is null or id = '' then raise exception 'medien_id fehlt'; end if;
	if coalesce((p ->> 'einwilligung')::boolean, false) is not true then raise exception 'Ohne Einwilligung kein Upload'; end if;
	insert into team_social_medien (medien_id, bucket, pfad, url, dateiname, groesse, mime, einwilligung, status, erstellt_von, geaendert_von)
	values (id, coalesce(p ->> 'bucket', 'social-medien'), p ->> 'pfad', coalesce(p ->> 'url', ''), coalesce(p ->> 'dateiname', ''),
		coalesce((p ->> 'groesse')::bigint, 0), coalesce(p ->> 'mime', ''), true, 'hochladen', p_von, p_von)
	on conflict (medien_id) do nothing;
	return id;
end $$;

-- Statuswechsel: hochgeladen (PUT fertig, nur wer hochgeladen hat), geloescht (wer hochgeladen hat oder ein Admin).
-- Zweite Sicherung neben n8n: die Rechte werden hier noch einmal geprüft.
create or replace function team_medium_status(p_id text, p_status text, p_von text) returns text
language plpgsql security definer set search_path = public as $$
declare admin boolean := exists (select 1 from team_mitglieder where mitglied_id = p_von and rolle = 'admin');
begin
	if p_status not in ('hochgeladen', 'geloescht') then raise exception 'Unbekannter Status: %', p_status; end if;
	update team_social_medien set status = p_status, geaendert = now(), geaendert_von = p_von
		where medien_id = p_id and status <> 'geloescht'
			and (erstellt_von = p_von or (p_status = 'geloescht' and admin));
	if not found then raise exception 'Medium nicht gefunden oder keine Berechtigung: %', p_id; end if;
	return p_id;
end $$;

revoke all on function team_medium_anlegen(jsonb, text)        from public, anon, authenticated;
revoke all on function team_medium_status(text, text, text)    from public, anon, authenticated;
grant execute on function team_medium_anlegen(jsonb, text)     to service_role;
grant execute on function team_medium_status(text, text, text) to service_role;
notify pgrst, 'reload schema';

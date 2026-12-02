-- Vorspann für ein eigenes PostgreSQL statt Supabase (Datenbank „portal“ bzw. Testdatenbank „portal_test“ auf dem Hetzner-Server).
-- Bildet nach, was die SQL-Dateien in supabase/ von Supabase voraussetzen, damit sie unverändert laufen:
--   - Rollen anon, authenticated, service_role (die SQL-Dateien vergeben Rechte an sie bzw. entziehen sie ihnen)
--   - Schema extensions mit pgcrypto (gen_random_bytes, digest …)
--   - Schema storage mit den Tabellen buckets und objects (zwei Dateien legen dort ihre Buckets an bzw. setzen Policies);
--     die Dateien selbst liegen bei uns im Medienspeicher (C_MedienSpeicher_S3), diese Tabellen sind nur Verwaltung.
-- Mehrfach ausführbar. Danach die Dateien aus supabase/ in der Reihenfolge von team/server/pg-schema.mjs einspielen
-- (node team/server/pg-schema.mjs schreibt alles zusammen in team/n8n/out/pg-schema.sql).

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $$ begin
	if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
	if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
	if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists storage;
create table if not exists storage.buckets (
	id                 text primary key,
	name               text not null,
	public             boolean default false,
	file_size_limit    bigint,
	allowed_mime_types text[],
	created_at         timestamptz default now(),
	updated_at         timestamptz default now()
);
create table if not exists storage.objects (
	id         uuid primary key default extensions.gen_random_uuid(),
	bucket_id  text references storage.buckets(id),
	name       text,
	owner      uuid,
	metadata   jsonb,
	created_at timestamptz default now(),
	updated_at timestamptz default now()
);
alter table storage.objects enable row level security;

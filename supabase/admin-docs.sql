-- Stencit Admin Center: Dokumente (Gewerbe, Finanzamt, Bank, Verträge, Belege …)
-- Einmal im Supabase-Dashboard unter „SQL Editor → New query“ einfügen und ausführen (nach admin.sql).
-- Grundsatz wie beim Protokoll: Nur der Admin-Server (geheimer Service-Role-Schlüssel) kommt an Tabelle und Dateien.
-- Die App und angemeldete Nutzer sehen nichts davon, auch nicht lesend.

-- ---------- Ablage für die Dateien: privat, nur PDF und Bilder, max. 25 MB ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admin-docs', 'admin-docs', false, 26214400, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
-- Keine Storage-Policies für diesen Bucket anlegen: ohne Policy kommt nur die Service-Role an die Dateien.

-- ---------- Verzeichnis der Dokumente ----------
create table if not exists public.admin_docs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  created_by  text not null,                        -- E-Mail des Admins
  title       text not null,
  category    text not null default 'sonstiges',
  tags        text[] not null default '{}',
  doc_date    date,                                 -- Datum auf dem Dokument (nicht Upload-Datum)
  notes       text not null default '',
  path        text not null unique,                 -- Pfad im Bucket admin-docs
  mime        text not null,
  size        integer not null,
  deleted_at  timestamptz,                          -- Papierkorb: ausgeblendet, Datei bleibt erhalten
  constraint admin_docs_cat check (category in ('gewerbe', 'finanzamt', 'bank', 'zahlungen', 'belege', 'vertraege', 'rechtliches', 'app', 'sonstiges')),
  constraint admin_docs_len check (char_length(title) <= 200 and char_length(notes) <= 2000 and cardinality(tags) <= 20)
);
create index if not exists admin_docs_list on public.admin_docs (category, doc_date desc) where deleted_at is null;
alter table public.admin_docs enable row level security;              -- keine Policies = nur Service-Role
revoke all on public.admin_docs from public, anon, authenticated;
grant select, insert, update on public.admin_docs to service_role;   -- kein endgültiges Löschen über den Server

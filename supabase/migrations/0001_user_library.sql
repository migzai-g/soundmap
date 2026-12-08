-- Soundmap: biblioteca por usuário (Supabase Auth + RLS).
-- Execute no SQL Editor do Supabase (ou com `supabase db push`).

create table if not exists public.albums (
  user_id    uuid    not null default auth.uid() references auth.users(id) on delete cascade,
  mbid       text    not null,                       -- release group do MusicBrainz
  title      text    not null,
  artist     text    not null,
  year       text,
  genres     jsonb   not null default '[]'::jsonb,
  tracks     jsonb   not null default '[]'::jsonb,
  status     text    not null check (status in ('want', 'listening', 'listened')),
  ord        integer not null default 0,             -- posição na fila "quero ouvir" ("order" é palavra reservada)
  added_at   bigint  not null,                       -- ms desde 1970, igual ao app
  listens    jsonb   not null default '[]'::jsonb,   -- [{id, date, at}]
  tags       jsonb   not null default '[]'::jsonb,
  notes      text    not null default '',
  rating     smallint check (rating between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (user_id, mbid)
);

create table if not exists public.collections (
  user_id    uuid   not null default auth.uid() references auth.users(id) on delete cascade,
  id         text   not null,
  name       text   not null,
  albums     jsonb  not null default '[]'::jsonb,    -- lista ordenada de mbids
  created_at bigint not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists albums_touch on public.albums;
create trigger albums_touch before update on public.albums
  for each row execute function public.touch_updated_at();
drop trigger if exists collections_touch on public.collections;
create trigger collections_touch before update on public.collections
  for each row execute function public.touch_updated_at();

-- Row Level Security: cada usuário só enxerga e altera as próprias linhas.
alter table public.albums      enable row level security;
alter table public.collections enable row level security;

-- Sem acesso anônimo.
revoke all on public.albums, public.collections from anon;
grant select, insert, update, delete on public.albums, public.collections to authenticated;

drop policy if exists albums_select on public.albums;
drop policy if exists albums_insert on public.albums;
drop policy if exists albums_update on public.albums;
drop policy if exists albums_delete on public.albums;
create policy albums_select on public.albums for select to authenticated using ((select auth.uid()) = user_id);
create policy albums_insert on public.albums for insert to authenticated with check ((select auth.uid()) = user_id);
create policy albums_update on public.albums for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy albums_delete on public.albums for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists collections_select on public.collections;
drop policy if exists collections_insert on public.collections;
drop policy if exists collections_update on public.collections;
drop policy if exists collections_delete on public.collections;
create policy collections_select on public.collections for select to authenticated using ((select auth.uid()) = user_id);
create policy collections_insert on public.collections for insert to authenticated with check ((select auth.uid()) = user_id);
create policy collections_update on public.collections for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy collections_delete on public.collections for delete to authenticated using ((select auth.uid()) = user_id);

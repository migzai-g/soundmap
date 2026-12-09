-- Soundmap 0004: página pública do perfil, aberta sem login (#/u/username).
-- Idempotente. Depende da 0002 (profiles) e da 0003 (profiles.look).
-- Execute no SQL Editor do Supabase (ou com `supabase db push`).
--
-- Privacidade: "perfil público" e "biblioteca para qualquer usuário logado" (0002) continuam valendo só para
-- quem tem conta. A web aberta é um segundo passo, sempre opt-in, e nenhuma tabela ganha acesso para `anon`:
-- quem não está logado só consegue ler pelas três funções abaixo, que devolvem um conjunto fixo de colunas
-- e só para o username exato pedido.

-- ======================================================================
-- 1) Opções do dono
-- ======================================================================
alter table public.profiles add column if not exists web_public  boolean not null default false; -- página aberta sem login
alter table public.profiles add column if not exists web_library boolean not null default false; -- inclui biblioteca e coleções

grant insert (web_public, web_library) on public.profiles to authenticated;
grant update (web_public, web_library) on public.profiles to authenticated;

-- ======================================================================
-- 2) Leitura sem login (funções security definer, search_path vazio)
-- ======================================================================
-- A página só abre se is_public E web_public. A biblioteca só sai se, além disso, web_library E a biblioteca
-- estiver como 'public' (qualquer usuário logado). Desligar qualquer uma dessas opções fecha a página na hora.

create or replace function public.public_profile(p_username text)
returns table (user_id uuid, username text, display_name text, bio text, avatar_path text, look jsonb, show_library boolean)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.username, p.display_name, p.bio, p.avatar_path, p.look,
         (p.web_library and p.library_visibility = 'public') as show_library
  from public.profiles p
  where p.username = lower(p_username) and p.is_public and p.web_public
  limit 1
$$;

-- Sem genres, tracks, listens, tags e notes: nada além do que o perfil de usuário logado já mostra.
create or replace function public.public_library(p_username text)
returns table (mbid text, title text, artist text, year text, status text, rating smallint, added_at bigint)
language sql stable security definer set search_path = '' as $$
  select a.mbid, a.title, a.artist, a.year, a.status, a.rating, a.added_at
  from public.albums a
  join public.profiles p on p.user_id = a.user_id
  where p.username = lower(p_username)
    and p.is_public and p.web_public and p.web_library and p.library_visibility = 'public'
  order by a.added_at desc
  limit 2000
$$;

create or replace function public.public_collections(p_username text)
returns table (id text, name text, albums jsonb, created_at bigint)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.albums, c.created_at
  from public.collections c
  join public.profiles p on p.user_id = c.user_id
  where p.username = lower(p_username)
    and p.is_public and p.web_public and p.web_library and p.library_visibility = 'public'
  order by c.created_at desc
  limit 200
$$;

revoke all on function public.public_profile(text)     from public;
revoke all on function public.public_library(text)     from public;
revoke all on function public.public_collections(text) from public;
grant execute on function public.public_profile(text)     to anon, authenticated;
grant execute on function public.public_library(text)     to anon, authenticated;
grant execute on function public.public_collections(text) to anon, authenticated;

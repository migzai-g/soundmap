-- Soundmap 0002: perfil público, amigos, avatares e compartilhamento da biblioteca.
-- Idempotente. Depende da 0001 (touch_updated_at).
-- Execute no SQL Editor do Supabase (ou com `supabase db push`).

-- ======================================================================
-- 1) Tabelas
-- ======================================================================

create table if not exists public.profiles (
  user_id            uuid    primary key references auth.users(id) on delete cascade,
  username           text    not null,
  display_name       text    not null,
  bio                text    not null default '',
  avatar_path        text,                                  -- caminho no bucket "avatars": <user_id>/<arquivo>
  is_public          boolean not null default false,        -- perfil visível para qualquer usuário logado
  library_visibility text    not null default 'private',     -- quem enxerga a biblioteca: private | friends | public
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint profiles_username_format  check (username ~ '^[a-z0-9_]{3,20}$'),
  constraint profiles_display_name_len check (char_length(display_name) between 1 and 50),
  constraint profiles_bio_len          check (char_length(bio) <= 160),
  constraint profiles_library_vis      check (library_visibility in ('private', 'friends', 'public')),
  constraint profiles_avatar_own_dir   check (avatar_path is null or starts_with(avatar_path, user_id::text || '/'))
);

create unique index if not exists profiles_username_key on public.profiles (username);

create table if not exists public.friendships (
  id           uuid not null primary key default gen_random_uuid(),
  requester_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  addressee_id uuid not null references auth.users(id) on delete cascade,
  status       text not null default 'pending',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint friendships_status      check (status in ('pending', 'accepted', 'declined')),
  constraint friendships_not_self    check (requester_id <> addressee_id)
);

-- Sem duplicata em nenhuma direção: A->B e B->A são o mesmo par.
create unique index if not exists friendships_pair_key
  on public.friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
create index if not exists friendships_addressee_idx on public.friendships (addressee_id);

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
drop trigger if exists friendships_touch on public.friendships;
create trigger friendships_touch before update on public.friendships
  for each row execute function public.touch_updated_at();

-- ======================================================================
-- 2) Funções auxiliares (security definer + search_path vazio)
-- ======================================================================

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a))
  )
$$;

-- Quem pode ler a biblioteca de `owner`: o próprio dono; qualquer usuário logado se a
-- biblioteca é 'public' (e o perfil é público); amigos aceitos se é 'friends'.
create or replace function public.can_view_library(owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select auth.uid()) = owner
    or exists (
      select 1 from public.profiles p
      where p.user_id = owner
        and ((p.library_visibility = 'public' and p.is_public)
          or (p.library_visibility = 'friends' and public.are_friends((select auth.uid()), owner)))
    ),
    false)
$$;

-- Busca por username exato para mandar pedido de amizade (funciona também com perfil privado,
-- devolvendo só o mínimo necessário).
create or replace function public.find_user_by_username(p_username text)
returns table (user_id uuid, username text, display_name text, avatar_path text)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.username, p.display_name, p.avatar_path
  from public.profiles p
  where p.username = lower(p_username)
    and p.user_id <> (select auth.uid())
  limit 1
$$;

revoke all on function public.are_friends(uuid, uuid)       from public, anon;
revoke all on function public.can_view_library(uuid)        from public, anon;
revoke all on function public.find_user_by_username(text)   from public, anon;
grant execute on function public.are_friends(uuid, uuid)     to authenticated;
grant execute on function public.can_view_library(uuid)      to authenticated;
grant execute on function public.find_user_by_username(text) to authenticated;

-- ======================================================================
-- 3) Perfil criado automaticamente no primeiro login (cadastro)
-- ======================================================================

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u text := 'user_' || substr(md5(new.id::text), 1, 10);   -- 15 caracteres, a-z0-9_
begin
  insert into public.profiles (user_id, username, display_name)
  values (new.id, u, u)
  on conflict (user_id) do nothing;
  return new;
end $$;

revoke all on function public.handle_new_user()       from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile after insert on auth.users
  for each row execute function public.handle_new_user();

-- Usuários que já existiam antes desta migration.
insert into public.profiles (user_id, username, display_name)
select u.id, 'user_' || substr(md5(u.id::text), 1, 10), 'user_' || substr(md5(u.id::text), 1, 10)
from auth.users u
where not exists (select 1 from public.profiles p where p.user_id = u.id)
on conflict do nothing;

-- ======================================================================
-- 4) RLS: profiles e friendships
-- ======================================================================

alter table public.profiles    enable row level security;
alter table public.friendships enable row level security;

-- O Supabase concede tudo por padrão: zera e concede só o necessário.
revoke all on public.profiles, public.friendships from anon, authenticated;
grant select on public.profiles to authenticated;
grant insert (user_id, username, display_name, bio, avatar_path, is_public, library_visibility)
  on public.profiles to authenticated;
grant update (username, display_name, bio, avatar_path, is_public, library_visibility)
  on public.profiles to authenticated;

grant select, delete on public.friendships to authenticated;
grant insert (requester_id, addressee_id, status) on public.friendships to authenticated;
grant update (status) on public.friendships to authenticated;        -- só o destinatário passa na policy

-- profiles: o dono; qualquer logado se is_public; amigos aceitos; e quem tem pedido pendente com a pessoa.
drop policy if exists profiles_select on public.profiles;
drop policy if exists profiles_insert on public.profiles;
drop policy if exists profiles_update on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  (select auth.uid()) = user_id
  or is_public
  or public.are_friends((select auth.uid()), user_id)
  or exists (
    select 1 from public.friendships f
    where f.status = 'pending'
      and ((f.requester_id = profiles.user_id and f.addressee_id = (select auth.uid()))
        or (f.addressee_id = profiles.user_id and f.requester_id = (select auth.uid())))
  )
);
create policy profiles_insert on public.profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy profiles_update on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- Sem policy de delete: o perfil some junto com a conta (on delete cascade).

-- friendships: só os dois envolvidos veem; só o remetente cria (sempre pending);
-- só o destinatário aceita/recusa; o remetente cancela pedido pendente ou desfaz amizade;
-- o destinatário apaga qualquer linha (inclusive recusada). O remetente não apaga uma recusa
-- (impede reenviar o pedido em loop).
drop policy if exists friendships_select on public.friendships;
drop policy if exists friendships_insert on public.friendships;
drop policy if exists friendships_update on public.friendships;
drop policy if exists friendships_delete on public.friendships;
create policy friendships_select on public.friendships for select to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));
create policy friendships_insert on public.friendships for insert to authenticated
  with check (requester_id = (select auth.uid()) and status = 'pending');
create policy friendships_update on public.friendships for update to authenticated
  using (addressee_id = (select auth.uid()))
  with check (addressee_id = (select auth.uid()) and status in ('accepted', 'declined'));
create policy friendships_delete on public.friendships for delete to authenticated using (
  addressee_id = (select auth.uid())
  or (requester_id = (select auth.uid()) and status in ('pending', 'accepted'))
);

-- ======================================================================
-- 5) Biblioteca compartilhada: views sem colunas privadas
-- ======================================================================
-- A RLS de albums/collections (0001) continua "só o dono". Quem não é o dono lê pelas views
-- abaixo, que rodam com os privilégios do dono da view e filtram por can_view_library().
-- Ficam de fora: notes (nunca compartilhadas), tags, listens e ord.

create or replace view public.shared_albums with (security_barrier = true) as
select a.user_id, a.mbid, a.title, a.artist, a.year, a.genres, a.tracks,
       a.status, a.rating, a.added_at, a.updated_at
from public.albums a
where public.can_view_library(a.user_id);

create or replace view public.shared_collections with (security_barrier = true) as
select c.user_id, c.id, c.name, c.albums, c.created_at, c.updated_at
from public.collections c
where public.can_view_library(c.user_id);

revoke all on public.shared_albums, public.shared_collections from public, anon, authenticated;
grant select on public.shared_albums, public.shared_collections to authenticated;

-- ======================================================================
-- 6) Storage: bucket "avatars"
-- ======================================================================
-- Bucket público (leitura por URL pública), só imagens raster (sem SVG, que pode carregar script), máx. 2 MB.
-- Tipo e tamanho são validados pela API do Storage no upload.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Cada usuário só escreve na própria pasta: avatars/<user_id>/...
drop policy if exists avatars_select_own on storage.objects;
drop policy if exists avatars_insert_own on storage.objects;
drop policy if exists avatars_update_own on storage.objects;
drop policy if exists avatars_delete_own on storage.objects;
create policy avatars_select_own on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

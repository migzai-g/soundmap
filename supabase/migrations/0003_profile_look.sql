-- Soundmap 0003: aparência do perfil (layout, cores, fontes, capa e destaques).
-- Idempotente. Depende da 0002 (tabela profiles e bucket avatars).
-- Execute no SQL Editor do Supabase (ou com `supabase db push`).

-- ======================================================================
-- 1) Coluna profiles.look
-- ======================================================================
-- JSON pequeno com layout, cores, fontes, caminho da capa e destaques.
-- Quem já pode ler o perfil (política profiles_select) lê a aparência junto.
alter table public.profiles add column if not exists look jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_look_size') then
    alter table public.profiles
      add constraint profiles_look_size
      check (jsonb_typeof(look) = 'object' and octet_length(look::text) <= 4096);
  end if;
end $$;

-- Só o dono altera (a política profiles_update da 0002 continua valendo); aqui só se libera a coluna.
grant insert (look) on public.profiles to authenticated;
grant update (look) on public.profiles to authenticated;

-- ======================================================================
-- 2) Storage: bucket "covers" (imagem de capa do perfil)
-- ======================================================================
-- Mesmo desenho do bucket "avatars": público para leitura por URL, só imagens raster, máx. 3 MB,
-- e cada pessoa escreve só na própria pasta covers/<user_id>/...
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 3145728, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists covers_select_own on storage.objects;
drop policy if exists covers_insert_own on storage.objects;
drop policy if exists covers_update_own on storage.objects;
drop policy if exists covers_delete_own on storage.objects;
create policy covers_select_own on storage.objects for select to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy covers_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy covers_update_own on storage.objects for update to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy covers_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'covers' and (storage.foldername(name))[1] = (select auth.uid())::text);

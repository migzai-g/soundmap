-- Soundmap 0005: todos os perfis passam a ser públicos (visíveis para qualquer usuário logado).
-- Idempotente. Depende da 0002 (tabela profiles).
-- Execute no SQL Editor do Supabase (ou com `supabase db push`).
--
-- O que muda:
--   * perfis que já existem viram públicos;
--   * perfis novos já nascem públicos (o trigger handle_new_user não define is_public, então vale o default);
--   * a lista "todo mundo" (#/users) lê direto de profiles, e a policy profiles_select da 0002 já libera is_public.
-- O que NÃO muda: library_visibility (a biblioteca continua como cada pessoa deixou), notas, tags e histórico
-- (nunca compartilhados) e web_public/web_library da 0004 (página aberta sem login continua opt-in).

alter table public.profiles alter column is_public set default true;

update public.profiles set is_public = true where not is_public;

-- A lista ordena por criação.
create index if not exists profiles_created_at_idx on public.profiles (created_at desc, user_id);

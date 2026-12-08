-- Testes de RLS da 0002 com vários usuários. Tudo roda numa transação com rollback no fim.
-- Usuários: alice (a), bob (b), carol (c), dave (d); erin (e) já existia antes da migration.
\set ON_ERROR_STOP on
begin;

create schema t;
grant usage on schema t to anon, authenticated;

create function t.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  execute 'set local role authenticated';
end $$;
create function t.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end $$;
create function t.back() returns void language plpgsql as $$
begin execute 'reset role'; end $$;

create function t.ok(cond boolean, msg text) returns void language plpgsql as $$
begin
  if not coalesce(cond, false) then raise exception 'FAIL: %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
-- A instrução precisa falhar (qualquer erro: RLS, check, permissão, trigger).
create function t.throws(stmt text, msg text) returns void language plpgsql as $$
declare failed boolean := false;
begin
  begin execute stmt; exception when others then failed := true; end;
  if not failed then raise exception 'FAIL (deveria falhar): %', msg; end if;
  raise notice 'ok - %', msg;
end $$;
create function t.count(stmt text) returns bigint language plpgsql as $$
declare n bigint;
begin execute 'select count(*) from (' || stmt || ') q' into n; return n; end $$;
-- Linhas afetadas por um update/delete (a RLS filtra em silêncio: 0 linhas).
create function t.affected(stmt text) returns bigint language plpgsql as $$
declare n bigint;
begin execute stmt; get diagnostics n = row_count; return n; end $$;
grant execute on all functions in schema t to anon, authenticated;

-- ---------- dados de base (como superusuário) ----------
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'alice@test'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bob@test'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'carol@test'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'dave@test');

insert into public.albums (user_id, mbid, title, artist, status, added_at, notes, tags, listens, rating) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'mb-1', 'Álbum 1', 'Artista', 'listened', 1, 'SEGREDO da alice', '["privada"]', '[{"id":1}]', 5),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'mb-2', 'Álbum 2', 'Artista', 'want',     2, 'outra nota',      '[]',          '[]',        null),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'mb-3', 'Álbum 3', 'Outro',   'listening',3, 'nota do bob',     '[]',          '[]',        4);
insert into public.collections (user_id, id, name, albums, created_at) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'c1', 'Favoritos', '["mb-1"]', 1);

-- ======================================================================
-- Migration: backfill, trigger de primeiro login, idempotência
-- ======================================================================
select t.ok((select count(*) from public.profiles where user_id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee') = 1,
            'usuária pré-existente ganhou perfil no backfill');
select t.ok((select count(*) from public.profiles) = 5, 'cada usuário tem exatamente um perfil (5)');
select t.ok((select count(*) from public.profiles where username ~ '^[a-z0-9_]{3,20}$') = 5, 'usernames gerados respeitam o formato');
select t.ok((select bool_and(not is_public and library_visibility = 'private') from public.profiles), 'padrão: perfil privado e biblioteca privada');
insert into auth.users (id, email) values ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'frank@test');
select t.ok((select count(*) from public.profiles where user_id = 'ffffffff-ffff-ffff-ffff-ffffffffffff') = 1, 'novo cadastro cria perfil pelo trigger');
select t.ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'friendships') = 4, 'rodar a migration 2x não duplicou policies (friendships = 4)');
select t.ok((select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles') = 3, 'policies de profiles = 3');
select t.ok((select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created_profile') = 1, 'trigger em auth.users existe uma vez só');

-- ======================================================================
-- profiles: restrições e quem edita
-- ======================================================================
select t.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.ok(t.affected($$update public.profiles set username = 'alice_01', display_name = 'Alice', bio = 'oi', is_public = false
                          where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'alice edita o próprio perfil');
select t.throws($$update public.profiles set username = 'ab' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'username com 2 caracteres é rejeitado');
select t.throws($$update public.profiles set username = 'Alice' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'username com maiúscula é rejeitado');
select t.throws($$update public.profiles set username = 'a b c' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'username com espaço é rejeitado');
select t.throws($$update public.profiles set username = 'abcdefghijklmnopqrstu' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'username com 21 caracteres é rejeitado');
select t.ok(t.affected($$update public.profiles set username = 'abc' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'username com 3 caracteres é aceito');
select t.ok(t.affected($$update public.profiles set username = 'abcdefghij0123456789' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'username com 20 caracteres é aceito');
select t.ok(t.affected($$update public.profiles set username = 'alice_01' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'username volta para alice_01');
select t.throws($$update public.profiles set bio = repeat('x', 161) where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'bio com 161 caracteres é rejeitada');
select t.ok(t.affected($$update public.profiles set bio = repeat('x', 160) where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'bio com 160 caracteres é aceita');
select t.throws($$update public.profiles set library_visibility = 'todos' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'visibilidade inválida é rejeitada');
select t.throws($$update public.profiles set avatar_path = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/x.png' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'avatar_path na pasta de outro usuário é rejeitado');
select t.ok(t.affected($$update public.profiles set avatar_path = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/me.png' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'avatar_path na própria pasta é aceito');
select t.throws($$update public.profiles set user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'não dá para trocar o user_id do próprio perfil');
select t.ok(t.affected($$update public.profiles set bio = 'invadido' where user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$) = 0, 'alice não edita o perfil do bob (0 linhas)');
select t.throws($$delete from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$, 'ninguém apaga perfil pela API');
select t.throws($$insert into public.profiles (user_id, username, display_name) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'falso_bob', 'x')$$, 'alice não cria perfil para o bob');
select t.back();
select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.throws($$update public.profiles set username = 'alice_01' where user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'username duplicado é rejeitado (unique)');
select t.back();

-- ======================================================================
-- profiles: visibilidade (carol é estranha, bob será amigo)
-- ======================================================================
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.count($$select 1 from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'carol não vê perfil privado da alice');
select t.ok(t.count($$select 1 from public.profiles$$) = 1, 'carol só enxerga o próprio perfil (nenhum outro é público)');
select t.back();
update public.profiles set is_public = true where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.count($$select 1 from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'carol vê perfil público da alice');
select t.back();
update public.profiles set is_public = false where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select t.as_anon();
select t.throws($$select 1 from public.profiles$$, 'anônimo não lê profiles');
select t.throws($$select 1 from public.friendships$$, 'anônimo não lê friendships');
select t.throws($$select 1 from public.shared_albums$$, 'anônimo não lê shared_albums');
select t.throws($$select 1 from public.shared_collections$$, 'anônimo não lê shared_collections');
select t.throws($$select * from public.find_user_by_username('alice_01')$$, 'anônimo não busca usuários');
select t.back();

-- ======================================================================
-- friendships
-- ======================================================================
select t.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.ok(t.count($$select 1 from public.find_user_by_username('BOB_ESTRANHO')$$) = 0, 'busca por username inexistente não acha nada');
select t.throws($$insert into public.friendships (addressee_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, 'auto-amizade é rejeitada');
select t.throws($$insert into public.friendships (requester_id, addressee_id) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'cccccccc-cccc-cccc-cccc-cccccccccccc')$$, 'alice não cria pedido em nome do bob');
select t.throws($$insert into public.friendships (addressee_id, status) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'accepted')$$, 'pedido não nasce já aceito');
select t.ok(t.affected($$insert into public.friendships (addressee_id) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')$$) = 1, 'alice pede amizade ao bob');
select t.throws($$insert into public.friendships (addressee_id) values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')$$, 'pedido duplicado é rejeitado');
select t.ok(t.affected($$update public.friendships set status = 'accepted' where addressee_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$) = 0, 'o remetente (alice) não consegue aceitar o próprio pedido');
select t.throws($$update public.friendships set addressee_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc' where addressee_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$, 'ninguém troca o destinatário');
-- perfil privado do bob visível para quem tem pedido pendente com ele
select t.ok(t.count($$select 1 from public.profiles where user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$) = 1, 'com pedido pendente, alice vê o perfil (privado) do bob');
select t.ok(t.count($$select 1 from public.find_user_by_username('alice_01')$$) = 0, 'a busca não devolve o próprio usuário');
select t.ok((select username from public.find_user_by_username((select username from public.profiles where user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'))) is not null, 'busca por username exato acha o bob mesmo privado');
select t.back();

select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.throws($$insert into public.friendships (addressee_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')$$, 'pedido no sentido contrário (B->A) é duplicata');
select t.ok(t.count($$select 1 from public.friendships$$) = 1, 'bob vê o pedido recebido');
select t.ok(t.count($$select 1 from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'com pedido pendente, bob vê o perfil (privado) da alice');
select t.back();

select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.count($$select 1 from public.friendships$$) = 0, 'carol (fora do pedido) não vê nada');
select t.ok(t.affected($$update public.friendships set status = 'accepted'$$) = 0, 'carol não aceita pedido alheio');
select t.ok(t.affected($$delete from public.friendships$$) = 0, 'carol não apaga pedido alheio');
select t.throws($$insert into public.friendships (requester_id, addressee_id) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb')$$, 'carol não forja pedido');
select t.back();

select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.throws($$update public.friendships set requester_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'$$, 'destinatário não altera o requester_id (sem privilégio de coluna)');
select t.throws($$update public.friendships set status = 'pending'$$, 'destinatário não volta para pending');
select t.ok(t.affected($$update public.friendships set status = 'accepted' where requester_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'bob aceita o pedido da alice');
select t.back();

-- pedido recusado: alice -> carol
select t.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.ok(t.affected($$insert into public.friendships (addressee_id) values ('cccccccc-cccc-cccc-cccc-cccccccccccc')$$) = 1, 'alice pede amizade à carol');
select t.back();
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.affected($$update public.friendships set status = 'declined' where requester_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'carol recusa');
select t.back();
select t.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.ok(t.affected($$delete from public.friendships where addressee_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'$$) = 0, 'alice não apaga a recusa para reenviar o pedido');
select t.throws($$insert into public.friendships (addressee_id) values ('cccccccc-cccc-cccc-cccc-cccccccccccc')$$, 'alice não reenvia pedido já recusado');
select t.ok(t.affected($$update public.friendships set status = 'accepted' where addressee_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'$$) = 0, 'alice não reverte a recusa');
-- cancelar pedido pendente: alice -> dave
select t.ok(t.affected($$insert into public.friendships (addressee_id) values ('dddddddd-dddd-dddd-dddd-dddddddddddd')$$) = 1, 'alice pede amizade ao dave');
select t.ok(t.affected($$delete from public.friendships where addressee_id = 'dddddddd-dddd-dddd-dddd-dddddddddddd'$$) = 1, 'alice cancela o pedido pendente ao dave');
select t.back();
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.affected($$delete from public.friendships where requester_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'carol apaga a recusa (desfaz)');
select t.back();

-- ======================================================================
-- Biblioteca compartilhada (alice é dona; bob é amigo; carol é estranha; dave é estranho)
-- ======================================================================
select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.ok(t.count($$select 1 from public.albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'tabela albums continua só do dono: bob não lê direto');
select t.ok(t.count($$select 1 from public.collections where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'tabela collections continua só do dono');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'biblioteca privada: amigo não vê nada');
select t.ok(t.count($$select 1 from public.shared_collections where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'coleções privadas: amigo não vê nada');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'$$) = 1, 'bob sempre vê a própria biblioteca pela view');
select t.back();

update public.profiles set library_visibility = 'friends' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 2, 'só amigos: bob (amigo) vê os 2 álbuns');
select t.ok(t.count($$select 1 from public.shared_collections where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'só amigos: bob vê a coleção');
select t.throws($$select notes from public.shared_albums$$, 'a view não tem a coluna notes');
select t.throws($$select tags from public.shared_albums$$, 'a view não tem a coluna tags');
select t.throws($$select listens from public.shared_albums$$, 'a view não tem a coluna listens');
select t.ok(t.count($$select 1 from public.shared_albums where rating = 5$$) = 1, 'nota/rating é compartilhada');
select t.ok(t.affected($$update public.albums set title = 'hack' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'amigo não altera álbum do dono');
select t.ok(t.affected($$delete from public.albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'amigo não apaga álbum do dono');
select t.throws($$insert into public.albums (user_id, mbid, title, artist, status, added_at) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 'x', 'x', 'want', 1)$$, 'amigo não insere álbum na biblioteca do dono');
select t.throws($$update public.shared_albums set title = 'hack'$$, 'view é somente leitura para authenticated');
select t.back();
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'só amigos: estranha (carol) não vê');
select t.back();

update public.profiles set library_visibility = 'public' where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';   -- is_public continua false
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'biblioteca "public" mas perfil privado: estranha não vê');
select t.back();
update public.profiles set is_public = true where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select t.as_user('cccccccc-cccc-cccc-cccc-cccccccccccc');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 2, 'perfil e biblioteca públicos: carol vê os 2 álbuns');
select t.throws($$select notes from public.shared_albums$$, 'carol também não alcança notes');
select t.ok(t.count($$select 1 from public.albums$$) = 0, 'carol não lê albums direto (0 linhas)');
select t.back();

-- Amizade desfeita: bob deixa de ver (biblioteca volta a "só amigos")
update public.profiles set library_visibility = 'friends', is_public = false where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.ok(t.affected($$delete from public.friendships where requester_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 1, 'bob desfaz a amizade');
select t.ok(t.count($$select 1 from public.shared_albums where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'sem amizade, bob perde acesso à biblioteca "só amigos"');
select t.ok(t.count($$select 1 from public.profiles where user_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$) = 0, 'sem amizade, bob perde acesso ao perfil privado');
select t.back();

-- ======================================================================
-- Storage: bucket avatars
-- ======================================================================
select t.ok((select public and file_size_limit = 2097152 and allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif']
             from storage.buckets where id = 'avatars'), 'bucket avatars: público, 2 MB, só imagens raster');
select t.ok((select count(*) from storage.buckets where id = 'avatars') = 1, 'bucket avatars existe uma vez só após 2 execuções');

select t.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.ok(t.affected($$insert into storage.objects (bucket_id, name) values ('avatars', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/me.png')$$) = 1, 'alice grava na própria pasta');
select t.throws($$insert into storage.objects (bucket_id, name) values ('avatars', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/me.png')$$, 'alice não grava na pasta do bob');
select t.throws($$insert into storage.objects (bucket_id, name) values ('avatars', 'solto.png')$$, 'alice não grava na raiz do bucket');
select t.throws($$insert into storage.objects (bucket_id, name) values ('outro', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/x.png')$$, 'policy não vale para outros buckets');
select t.ok(t.affected($$update storage.objects set name = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/me2.png' where bucket_id = 'avatars'$$) = 1, 'alice renomeia dentro da própria pasta');
select t.throws($$update storage.objects set name = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/roubado.png' where bucket_id = 'avatars'$$, 'alice não move arquivo para a pasta do bob');
select t.back();
select t.as_user('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
select t.ok(t.count($$select 1 from storage.objects where bucket_id = 'avatars'$$) = 0, 'bob não lista arquivos da alice pela API');
select t.ok(t.affected($$delete from storage.objects where bucket_id = 'avatars'$$) = 0, 'bob não apaga arquivo da alice');
select t.ok(t.affected($$update storage.objects set name = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/z.png' where bucket_id = 'avatars'$$) = 0, 'bob não move arquivo da alice');
select t.back();
select t.as_anon();
select t.throws($$insert into storage.objects (bucket_id, name) values ('avatars', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/anon.png')$$, 'anônimo não grava no bucket');
select t.back();
select t.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select t.ok(t.affected($$delete from storage.objects where bucket_id = 'avatars'$$) = 1, 'alice apaga o próprio arquivo');
select t.back();

rollback;

# Configuração do Supabase (contas e dados por usuário)

## 1. Criar o projeto e o esquema
1. Crie um projeto em https://supabase.com.
2. Em **SQL Editor**, execute `supabase/migrations/0001_user_library.sql` (pode ser executado mais de uma vez).
   Cria as tabelas `albums` e `collections` com Row Level Security: cada usuário só lê e altera as próprias linhas; `anon` não tem acesso.

## 2. Variáveis de ambiente
Copie `.env.example` para `.env.local` e preencha com **Project Settings > API** (use a chave `anon`/publishable, nunca a `service_role`):

```
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_ANON_KEY=...
```
As variáveis são lidas **na hora do build** (`npm run build`). Sem elas o app mostra apenas a tela "Configuração necessária".
Na hospedagem (Vercel, Netlify etc.) cadastre as mesmas duas variáveis.

## 3. Authentication > URL Configuration
- **Site URL**: o endereço onde o app roda (ex.: `https://seu-dominio.com`).
- **Redirect URLs**: inclua o mesmo endereço e, para desenvolvimento, `http://localhost:5173`.
Os links de confirmação de e-mail e de recuperação de senha voltam para essas URLs.

## 4. Authentication > Providers/Sign In
- Email habilitado. Recomendado: **Confirm email** ligado e **tamanho mínimo da senha = 8** (o app já exige 8).
- O remetente padrão de e-mails do Supabase tem limite baixo de envios por hora; para uso real configure um SMTP próprio (Authentication > SMTP Settings).
- Opcional: traduza os modelos de e-mail em Authentication > Email Templates.

## Como funciona
- Login por e-mail e senha, com sessão persistida e renovada automaticamente (PKCE).
- Links de e-mail abrem em `?code=...` (o app usa `#` para rotas, por isso não se usa o fluxo implícito). **Abra o link no mesmo navegador em que o pedido foi feito.** Se pedir a recuperação duas vezes, vale só o último e-mail.
- A biblioteca fica em memória e é gravada no Supabase em segundo plano (só as linhas alteradas). Há uma cópia local por conta para abrir rápido e funcionar sem conexão; alterações feitas offline são enviadas quando a conexão volta. Se o mesmo álbum for alterado em dois aparelhos, vale a última alteração enviada. Ao voltar para a aba (no máximo a cada 30 s e só sem alterações pendentes), o app traz o que mudou em outro aparelho.
- Backups importados são validados (status, números, textos) antes de ir para a conta; valores inválidos viram padrões seguros.
- Ao sair, a cópia local da conta é apagada (se houver alterações não enviadas, o app avisa e as mantém).

## Dados que já existiam neste navegador
Quem já usava o Soundmap tem a biblioteca no `localStorage` do navegador (chaves `soundmap:albums:v1` e `soundmap:collections:v1`). Na **primeira** entrada em uma conta, o app oferece importar esses dados (a oferta acontece uma única vez neste navegador; só vale para a conta que aceitar). Nada é apagado: os dados antigos continuam no navegador como backup.
- Se o app novo ficar em **outro domínio**, o navegador não compartilha o armazenamento: use "exportar backup" na versão antiga e "importar backup" na nova, já logado.
- Por segurança, exporte um backup antes de publicar a nova versão.

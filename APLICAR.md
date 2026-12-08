# Como aplicar sobre o Soundmap v3

Os arquivos desta pasta estão nos mesmos caminhos do projeto. Copie-os por cima da pasta `soundmap` do v3 (substituindo os que já existem) e depois:

```
npm install        # instala @supabase/supabase-js
```
Depois siga `SETUP-SUPABASE.md` (SQL, `.env.local`, URLs de redirecionamento).

**Arquivos novos:** `src/auth.tsx`, `src/supabase.ts`, `src/session.ts`, `src/vite-env.d.ts`, `supabase/migrations/0001_user_library.sql`, `.env.example`, `.gitignore`, `SETUP-SUPABASE.md`, `ANALISE-ARQUITETURA.md`.
**Alterados:** `package.json`, `package-lock.json`, `src/store.ts`, `src/App.tsx`, `src/api.ts`, `src/views.tsx` (só o texto do rodapé), `src/styles.css` (só acrescenta no fim).
Os demais arquivos (`artist.tsx`, `personal.tsx`, `ui.tsx`, `stats.ts`, `recommend.ts`, `info.ts`...) não mudaram.

`soundmap-etapas-1-2.diff` é o mesmo conteúdo em formato diff (sem o package-lock), para revisar ou aplicar com `patch -p1`.
Se você já tem alterações próprias em `store.ts`, `App.tsx` ou `api.ts`, revise pelo diff antes de substituir.

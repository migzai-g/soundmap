# soundmap

Biblioteca pessoal de discos e exploração musical no navegador, feita com **React**, **TypeScript** e **Vite**, com **Supabase** para persistência.

## Funcionalidades

- **Busca** de álbuns e artistas
- **Biblioteca** com os estados "quero ouvir", "ouvindo" e "ouvido"
- **Notas, avaliações, tags, coleções** e fila de audição
- **Histórico e estatísticas** das audições registradas manualmente
- **Recomendações** a partir da sua biblioteca
- **Páginas de artista:** biografia, foto, discografia, músicas populares e artistas semelhantes
- **Páginas de música:** álbum, duração, lançamento e links para ouvir e para a letra

## Stack

| Camada | Tecnologia |
| --- | --- |
| Interface | React + TypeScript |
| Build/dev server | Vite |
| Backend/banco | Supabase (migrations em `supabase/migrations`) |
| Dados musicais | MusicBrainz, Cover Art Archive, ListenBrainz, Wikidata/Wikipédia, Wikimedia Commons |

## Estrutura do projeto

```
soundmap/
├── src/                    # código da aplicação
├── supabase/migrations/    # migrations do banco
├── index.html
├── vite.config.ts
├── tsconfig.json
├── SETUP-SUPABASE.md       # configuração do Supabase
├── APLICAR.md              # como aplicar as mudanças das etapas
└── ANALISE-ARQUITETURA.md  # análise da arquitetura
```

## Como rodar

Requer **Node.js 18 ou 20 em diante**.

```bash
npm install
npm run dev
```

O endereço aparece no terminal (normalmente <http://localhost:5173>).

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Configuração do Supabase

1. Crie um projeto no [Supabase](https://supabase.com/).
2. Aplique as migrations da pasta `supabase/migrations`.
3. Crie um arquivo `.env.local` na raiz com as credenciais do seu projeto:

   ```env
   VITE_SUPABASE_URL=https://seu-projeto.supabase.co
   VITE_SUPABASE_ANON_KEY=sua-chave-anon
   ```

4. Reinicie o `npm run dev`.

Veja o passo a passo completo em [`SETUP-SUPABASE.md`](./SETUP-SUPABASE.md).

> Use apenas a chave **anon** (pública) no front-end. Nunca coloque a `service_role` key no código nem no repositório.

## Token do ListenBrainz (opcional)

Os dados de popularidade precisam do token da sua conta, disponível em <https://listenbrainz.org/settings/>. Cole-o no campo que aparece no app. Ele fica apenas no navegador.

**Nunca coloque o token no código nem no repositório.**

## Seus dados

Os dados da biblioteca ficam na sua conta/banco do Supabase e preferências locais, como o token do ListenBrainz, ficam no `localStorage` do navegador. Nada disso vai para o repositório. Use **"exportar backup"** na página inicial para guardar uma cópia.

## Documentação adicional

- [`SETUP-SUPABASE.md`](./SETUP-SUPABASE.md): configuração do backend
- [`APLICAR.md`](./APLICAR.md): aplicação das mudanças
- [`ANALISE-ARQUITETURA.md`](./ANALISE-ARQUITETURA.md): decisões e visão da arquitetura

## Fontes e créditos

- [MusicBrainz](https://musicbrainz.org/): artistas, álbuns e faixas
- [Cover Art Archive](https://coverartarchive.org/): capas
- [ListenBrainz](https://listenbrainz.org/): popularidade e artistas semelhantes
- [Wikidata](https://www.wikidata.org/) e [Wikipédia](https://www.wikipedia.org/): biografias (CC BY-SA)
- [Wikimedia Commons](https://commons.wikimedia.org/): fotos, com autor e licença exibidos no app

O app não reproduz letras, apenas aponta para páginas externas.

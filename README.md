# soundmap

Biblioteca pessoal de discos e exploração musical no navegador, feita com React, TypeScript e Vite.

## Funcionalidades

- Busca de álbuns e artistas, com sugestões enquanto você digita (biblioteca na hora, depois artistas e álbuns do MusicBrainz)
- Descobrir (`#/discover`): artistas para conhecer, álbuns parecidos, lançamentos recentes, populares por gênero, descobertas ao acaso e artistas fora da sua zona de conforto, a partir da biblioteca e dos gêneros escolhidos. O que já foi mostrado desce na ordem e os menos conhecidos têm preferência; cada álbum pode ser dispensado (a lista de vistos e dispensados fica só neste navegador, por conta)
- Qualquer capa pode ir para "quero ouvir" ou para uma coleção, de onde estiver (busca, descobrir, discografia)
- Biblioteca com os estados "quero ouvir", "ouvindo" e "ouvido"
- Notas, avaliações, tags, coleções e fila de audição
- Histórico e estatísticas das audições
- Recomendações a partir da sua biblioteca
- Páginas de artista (biografia, discografia, artistas semelhantes) e de música
- Perfil: username, nome, bio, foto e controle de quem vê a biblioteca (só eu, só amigos ou qualquer usuário logado)
- Amigos: busca por username, pedidos de amizade (enviar, aceitar, recusar, cancelar) e lista de amigos
- Amigos ouvindo (`#/feed`): os álbuns que os amigos adicionaram, do mais recente ao mais antigo, só com o que cada um compartilha
- Página de cada pessoa (`#/u/username`): perfil e a biblioteca e coleções que ela compartilha com você (nunca notas, tags ou histórico)
- Lista de todos os usuários (`#/users`) e perfis públicos por padrão (migration `0005_perfis_publicos.sql`)
- Página aberta sem login (`#/u/username`): opt-in à parte do perfil público (migration `0004_public_pages.sql`); mostra nome, bio, foto e aparência, e a biblioteca e coleções só se o dono permitir
- Aparência do perfil: layout (padrão, mural, lista, capa), cores, fontes, imagem de capa e destaques de álbuns, artistas, músicas e coleções. Fica salva no perfil (migration `0003_profile_look.sql`) e é vista por quem pode ver o perfil

## Como rodar

Requer Node.js 18 ou 20 em diante.

```bash
npm install
npm run dev
```

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Primeiros passos

Quem entra com a biblioteca vazia vê dez discos clássicos na página inicial para marcar como "quero ouvir" ou "já ouvi". Também dá para importar o que você já ouve em `#/import`, com um CSV do Last.fm (colunas `artist` e `album`), do Spotify (como o do Exportify: `Album Name` e `Artist Name(s)`) ou do Discogs (coleção: `Artist` e `Title`). Os álbuns são agrupados, os mais ouvidos vêm primeiro e cada um é procurado no MusicBrainz, a 1 consulta por segundo.

## Importar direto do Last.fm e do Spotify

Em `#/import`, além do CSV, dá para puxar a biblioteca direto dos serviços. Cada um precisa de uma variável no build (no Cloudflare: Settings > Variables, e rebuild; local: `.env.local`):

- **Last.fm** (`VITE_LASTFM_API_KEY`): crie uma chave em https://www.last.fm/api/account/create. Depois é só digitar o usuário (o perfil não pode estar com os dados de audição escondidos).
- **Spotify** (`VITE_SPOTIFY_CLIENT_ID`): crie um app em https://developer.spotify.com/dashboard e cadastre como redirect URI `https://soundmap.migmoig.workers.dev/spotify-callback.html` (e `http://127.0.0.1:5173/spotify-callback.html` para testar local, abrindo o app por 127.0.0.1). O login é PKCE, direto do navegador. Em modo de desenvolvimento o Spotify exige Premium no dono do app e só deixa entrar até 5 pessoas, adicionadas em User Management no painel.

## Fontes e créditos

MusicBrainz, Cover Art Archive, ListenBrainz, Wikidata, Wikipédia e Wikimedia Commons.

O app não reproduz letras, apenas aponta para páginas externas.

# soundmap

Biblioteca pessoal de discos e exploração musical no navegador, feita com React, TypeScript e Vite.

## Funcionalidades

- Busca de álbuns e artistas
- Biblioteca com os estados "quero ouvir", "ouvindo" e "ouvido"
- Notas, avaliações, tags, coleções e fila de audição
- Histórico e estatísticas das audições
- Recomendações a partir da sua biblioteca
- Páginas de artista (biografia, discografia, artistas semelhantes) e de música
- Perfil: username, nome, bio, foto e controle de quem vê a biblioteca (só eu, só amigos ou qualquer usuário logado)
- Amigos: busca por username, pedidos de amizade (enviar, aceitar, recusar, cancelar) e lista de amigos
- Página de cada pessoa (`#/u/username`): perfil e a biblioteca e coleções que ela compartilha com você (nunca notas, tags ou histórico)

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

## Fontes e créditos

MusicBrainz, Cover Art Archive, ListenBrainz, Wikidata, Wikipédia e Wikimedia Commons.

O app não reproduz letras, apenas aponta para páginas externas.

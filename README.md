# soundmap

Biblioteca pessoal de discos e exploração musical no navegador, feita com React, TypeScript e Vite.

## Funcionalidades

- Busca de álbuns e artistas
- Biblioteca com os estados "quero ouvir", "ouvindo" e "ouvido"
- Notas, avaliações, tags, coleções e fila de audição
- Histórico e estatísticas das audições registradas manualmente
- Recomendações a partir da sua biblioteca
- Páginas de artista: biografia, foto, discografia, músicas populares e artistas semelhantes
- Páginas de música: álbum, duração, lançamento e links para ouvir e para a letra

## Como rodar

Requer Node.js 18 ou 20 em diante.

```bash
npm install
npm run dev
```

O endereço aparece no terminal (normalmente http://localhost:5173).

Para gerar a versão de produção:

```bash
npm run build
npm run preview
```

## Token do ListenBrainz (opcional)

Os dados de popularidade precisam do token da sua conta, disponível em
https://listenbrainz.org/settings/. Cole-o no campo que aparece no app.
Ele fica apenas no navegador. **Nunca coloque o token no código nem no repositório.**

## Seus dados

Tudo é salvo no `localStorage` do navegador, nada vai para o repositório.
Use "exportar backup" na página inicial para guardar uma cópia.

## Fontes e créditos

- [MusicBrainz](https://musicbrainz.org/): artistas, álbuns e faixas
- [Cover Art Archive](https://coverartarchive.org/): capas
- [ListenBrainz](https://listenbrainz.org/): popularidade e artistas semelhantes
- [Wikidata](https://www.wikidata.org/) e [Wikipédia](https://www.wikipedia.org/): biografias (CC BY-SA)
- [Wikimedia Commons](https://commons.wikimedia.org/): fotos, com autor e licença exibidos no app

O app não reproduz letras, apenas aponta para páginas externas.

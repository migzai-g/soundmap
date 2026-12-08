# Análise da arquitetura (Soundmap v3, antes das contas)

**Stack:** React 18 + Vite + TypeScript, sem backend, sem roteador (hash manual), CSS único. ~1.700 linhas em 12 arquivos.
**Dados externos:** MusicBrainz (busca/metadados, 1 req/s), Cover Art Archive (capas), ListenBrainz (similaridade/popularidade, token opcional).

| Arquivo | Papel |
|---|---|
| `store.ts` | Biblioteca pessoal (álbuns, notas, avaliações, tags, audições, coleções) + backup JSON. Estado global síncrono (`useSyncExternalStore`) |
| `api.ts` | Fila de 1 req/s para o MusicBrainz, cache em localStorage, capas, ListenBrainz |
| `recommend.ts`, `stats.ts` | Recomendações e estatísticas calculadas no cliente |
| `views.tsx`, `personal.tsx`, `artist.tsx`, `ui.tsx` | Telas e componentes |

## Problemas encontrados
**Tratados nesta etapa**
1. **Dados só no navegador** (localStorage global): sem conta, sem sincronização, perdidos ao limpar o navegador, compartilhados por quem usar o mesmo navegador.
2. **`store.ts` é um singleton carregado na importação do módulo**: não suporta trocar de usuário. Passou a ser aberto/fechado por conta (`openStore`/`closeStore`).
3. **Token do ListenBrainz global**: passou a ser guardado por conta.
4. **Roteamento por `#` x Supabase**: o fluxo padrão (implícito) devolve tokens no `#` e quebraria as rotas. Usado PKCE (`?code=`).
5. **Gravação de dados pessoais disputando cota (~5 MB) com o cache de consultas**: o cache é apagado quando falta espaço; os dados passam a ter a cópia no servidor.

**Pendentes (próximas etapas)**
6. Busca só dispara no submit, sem debounce; toda consulta ao MusicBrainz entra numa fila serial de 1,1 s (etapa 3).
7. Cache de consultas em localStorage com `JSON.parse` síncrono a cada leitura e uma chave por capa (muitas chaves, custo de varredura) (etapa 3).
8. Capas: busca em cascata (release group, depois releases) pode gerar muitas requisições (etapa 3).
9. Recomendações dependem de várias chamadas sequenciais ao ListenBrainz/MusicBrainz e do token (etapa 4).
10. Bundle único, sem code splitting; com o Supabase subiu de ~65 KB para ~130 KB gzip (etapa 6).
11. `alert`/`confirm`/`prompt` nativos; sem testes automatizados no repositório.

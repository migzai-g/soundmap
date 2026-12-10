import type { Track } from './store'
import { getUid } from './session'
const MB = 'https://musicbrainz.org/ws/2'
const TTL = 7 * 864e5
let last = 0
export type Prio = 'hi' | 'mid' | 'lo'
interface Job { fn: () => Promise<unknown>; res: (v: any) => void; rej: (e: unknown) => void; signal?: AbortSignal }
const hi: Job[] = [], mid: Job[] = [], lo: Job[] = []
let pumping = false
const aborted = () => Object.assign(new Error('Busca cancelada.'), { name: 'AbortError' })
export const isAbort = (e: unknown) => (e as Error)?.name === 'AbortError'
// MusicBrainz permite 1 requisição por segundo: serializa todas as chamadas.
// Prioridades: buscas e detalhes da tela (hi) > buscas secundárias, como artistas (mid) > capas (lo). O próximo job é escolhido
// depois da espera, então uma busca feita durante ela não fica atrás de uma capa. Entre as capas, a mais recente
// (a que acabou de aparecer na tela) vai primeiro. Job cancelado (signal) sai da fila sem gastar a espera.
function throttled<T>(fn: () => Promise<T>, prio: Prio = 'hi', signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) return Promise.reject(aborted())
  return new Promise<T>((res, rej) => { (prio === 'hi' ? hi : prio === 'mid' ? mid : lo).push({ fn, res, rej, signal }); void pump() })
}
async function pump() {
  if (pumping) return
  pumping = true
  while (hi.length || mid.length || lo.length) {
    // sempre cede um instante: pedidos feitos na mesma renderização entram na fila antes de um deles ser escolhido por prioridade
    await new Promise(r => setTimeout(r, Math.max(0, last + 1100 - Date.now())))
    const j = hi.shift() || mid.shift() || lo.pop()
    if (!j) break
    if (j.signal?.aborted) { j.rej(aborted()); continue }
    last = Date.now()
    try { j.res(await j.fn()) } catch (e) { j.rej(e) }
  }
  pumping = false
}
export class MbError extends Error { constructor(msg: string, readonly status: number) { super(msg) } }
// Em 503/429 (limite de consultas) espera e tenta de novo até 3 vezes; a espera trava a fila inteira de propósito.
export interface MbOpts { prio?: Prio; signal?: AbortSignal }
export const mb = (path: string, o: boolean | MbOpts = false) => {
  const { prio = 'hi', signal } = typeof o === 'boolean' ? { prio: (o ? 'lo' : 'hi') as Prio } : o
  return throttled(async () => {
    for (let i = 0; ; i++) {
      const r = await fetch(`${MB}${path}${path.includes('?') ? '&' : '?'}fmt=json`, { signal })
      if ((r.status === 503 || r.status === 429) && i < 3) {
        await new Promise(f => setTimeout(f, Math.max((Number(r.headers.get('retry-after')) || 0) * 1000, 4000 * (i + 1))))
        last = Date.now()
        continue
      }
      if (!r.ok) throw new MbError(r.status === 503 || r.status === 429 ? 'MusicBrainz limitou as consultas. Aguarde um minuto e tente de novo.' : `MusicBrainz respondeu ${r.status}`, r.status)
      return r.json()
    }
  }, prio, signal)
}
// Texto digitado vira consulta: espaços normalizados. Se o MusicBrainz recusar a sintaxe (400, ex.: "AC/DC", "what?"),
// repete uma vez com os caracteres especiais do Lucene escapados, tratando tudo como texto comum.
export const normQuery = (q: string) => q.trim().replace(/\s+/g, ' ')
const escapeLucene = (q: string) => q.replace(/(&&|\|\||[+\-!(){}[\]^"~*?:\\/])/g, '\\$1')
export async function mbQuery(build: (q: string) => string, q: string, o: MbOpts) {
  try { return await mb(build(q), o) } catch (e) {
    if (e instanceof MbError && e.status === 400 && escapeLucene(q) !== q) return mb(build(escapeLucene(q)), o)
    throw e
  }
}
// Cache de consultas públicas (MusicBrainz etc.): memória na frente do localStorage, para não reler/reinterpretar o JSON a cada uso.
const PFX = 'soundmap:cache:'
const memo = new Map<string, { t: number; v: unknown }>()
const peek = <T>(key: string): T | undefined => {
  let c = memo.get(key)
  if (!c) {
    try { const j = JSON.parse(localStorage.getItem(PFX + key) || 'null'); if (j && typeof j.t === 'number') { c = j; memo.set(key, j) } } catch { /* ignora */ }
  }
  if (c && Date.now() - c.t < TTL) return c.v as T
  return undefined
}
const put = (key: string, v: unknown) => {
  const c = { t: Date.now(), v }
  memo.set(key, c)
  try { localStorage.setItem(PFX + key, JSON.stringify(c)) } catch { /* cache cheio: segue só com a memória */ }
}
// O cache não pode crescer sem limite: ele divide a cota do navegador (~5 MB) com a cópia local da biblioteca.
// Uma vez por abertura, descarta o vencido e, passando do orçamento, os mais antigos.
const BUDGET = 1_500_000 // caracteres
export function pruneCache(budget = BUDGET) {
  try {
    const items: { k: string; t: number; n: number }[] = []
    let total = 0
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(PFX)) continue
      const raw = localStorage.getItem(k) || ''
      let t = 0
      try { t = JSON.parse(raw).t || 0 } catch { /* entrada corrompida: t = 0, será a primeira a sair */ }
      items.push({ k, t, n: raw.length }); total += raw.length
    }
    items.sort((a, b) => a.t - b.t)
    const dead = Date.now() - 30 * 864e5
    for (const it of items) {
      if (it.t >= dead && total <= budget) break
      localStorage.removeItem(it.k); memo.delete(it.k.slice(PFX.length)); mem.delete(it.k.slice(PFX.length + 2)); total -= it.n
    }
  } catch { /* sem armazenamento */ }
}
if (typeof setTimeout !== 'undefined') setTimeout(() => pruneCache(), 4000)
const pending = new Map<string, Promise<unknown>>()
export function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const c = peek<T>(key)
  if (c !== undefined) return Promise.resolve(c)
  let p = pending.get(key) as Promise<T> | undefined
  if (!p) { p = fn().then(v => { put(key, v); return v }).finally(() => pending.delete(key)); pending.set(key, p) }
  return p
}
export interface Hit { mbid: string; title: string; artist: string; year?: string }
export interface Details extends Hit { genres: string[]; tracks: Track[] }
export const toHit = (g: any): Hit => ({
  mbid: g.id, title: g.title,
  artist: (g['artist-credit'] || []).map((c: any) => c.name + (c.joinphrase || '')).join('') || 'Artista desconhecido',
  year: (g['first-release-date'] || '').slice(0, 4) || undefined,
})

// ---------- Capas (Cover Art Archive) ----------
const CAA = 'https://coverartarchive.org'
export const coverUrl = (mbid: string, size: 250 | 500 = 500) => `${CAA}/release-group/${mbid}/front-${size}`
// Mesma imagem em outro tamanho (as grades usam 250: bem menos bytes). URLs que não seguem o padrão ficam como estão.
export const sizedCover = (url: string, size: 250 | 500) =>
  url.replace(/\/front-(?:250|500)$/, `/front-${size}`).replace(/-(?:250|500|1200)\.(jpe?g|png)$/i, `-${size}.$1`)
const SIZES = ['front-500', 'front-250', 'front'] // usado só se o JSON do Cover Art Archive não puder ser lido pelo navegador
const FOUND = 30 * 864e5, MISS = 864e5 // capa encontrada fica 30 dias; "sem capa" só 1 dia (pode ter sido falha do serviço)
const ckey = (mbid: string) => 'soundmap:cache:c:' + mbid
const mem = new Map<string, string | null>() // o mesmo resultado, em memória, para não reler o localStorage
// undefined = nunca resolvida (usa a capa padrão do release group); string = URL que funcionou; null = nenhuma capa encontrada.
export function cachedCover(mbid: string): string | null | undefined {
  if (mem.has(mbid)) return mem.get(mbid)
  try {
    const c = JSON.parse(localStorage.getItem(ckey(mbid)) || 'null')
    if (c && Date.now() - c.t < (c.v === null ? MISS : FOUND)) { mem.set(mbid, c.v); return c.v }
  } catch { /* ignora */ }
  return undefined
}
const store = (mbid: string, v: string | null) => {
  mem.set(mbid, v)
  try { localStorage.setItem(ckey(mbid), JSON.stringify({ t: Date.now(), v })) } catch { /* cache cheio: segue sem */ }
}

// No máximo 4 consultas ao Cover Art Archive ao mesmo tempo.
let active = 0
const waitq: (() => void)[] = []
async function limit<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 4) await new Promise<void>(r => waitq.push(r))
  active++
  try { return await fn() } finally { active--; waitq.shift()?.() }
}
const loads = (url: string) => new Promise<boolean>(done => {
  const img = new Image()
  const t = setTimeout(() => { img.src = ''; done(false) }, 15000)
  img.onload = () => { clearTimeout(t); done(true) }
  img.onerror = () => { clearTimeout(t); done(false) }
  img.src = url
})
let jsonOk = true // vira false se o navegador não conseguir ler o JSON do Cover Art Archive (ex.: bloqueio de CORS)
// Uma consulta JSON diz se há capa e qual a URL certa da miniatura. Só vale imagem marcada como front.
// string = URL; null = não há capa; undefined = não deu para saber.
async function look(base: string): Promise<string | null | undefined> {
  if (!jsonOk) return undefined
  return limit(async () => {
    try {
      const r = await fetch(base)
      if (r.status === 404) return null
      if (!r.ok) return undefined
      const img = ((await r.json()).images || []).find((i: any) => i.front)
      if (!img) return null
      const t = img.thumbnails || {}
      const u = t['500'] || t.large || t['250'] || t.small || img.image
      return u ? String(u).replace(/^http:/, 'https:') : null
    } catch { jsonOk = false; return undefined }
  })
}
async function find(base: string): Promise<string | null> {
  const l = await look(base)
  if (l !== undefined) return l
  for (const s of SIZES) if (await limit(() => loads(`${base}/${s}`))) return `${base}/${s}`
  return null
}

// Releases de um release group (oficiais e mais antigos primeiro, no máximo 8). Os pedidos de várias capas que chegam
// juntos viram UMA consulta de busca ao MusicBrainz; o que a busca não cobrir é consultado um a um.
const sortIds = (rels: any[]) => [...rels].sort((a, b) =>
  (a.status === 'Official' ? 0 : 1) - (b.status === 'Official' ? 0 : 1) || (a.date || '9999').localeCompare(b.date || '9999')).slice(0, 8).map(r => r.id as string)
type Ids = string[] | 'skip' | 'fail'
const waiting = new Map<string, ((v: Ids) => void)[]>()
let timer: ReturnType<typeof setTimeout> | undefined
function releaseIds(mbid: string): Promise<Ids> {
  const c = peek<string[]>('rl:' + mbid)
  if (c) return Promise.resolve(c)
  return new Promise(res => {
    const l = waiting.get(mbid)
    if (l) l.push(res); else waiting.set(mbid, [res])
    timer ??= setTimeout(flush, 250)
  })
}
function flush() {
  timer = undefined
  const live: [string, ((v: Ids) => void)[]][] = []
  for (const [m, rs] of waiting) { if (wanted(m)) live.push([m, rs]); else rs.forEach(r => r('skip')) }
  waiting.clear()
  for (let i = 0; i < live.length; i += 20) void batch(live.slice(i, i + 20))
}
async function batch(items: [string, ((v: Ids) => void)[]][]) {
  let by: Map<string, any[]> | null = null, full = false
  try {
    const j = await mb(`/release?query=${encodeURIComponent(items.map(x => 'rgid:' + x[0]).join(' OR '))}&limit=100`, true)
    const rel: any[] = j.releases || []
    if (rel.some(r => r['release-group']?.id)) {
      by = new Map(); full = rel.length < 100
      for (const r of rel) { const g = r['release-group']?.id; if (g) by.set(g, [...(by.get(g) || []), r]) }
    }
  } catch { /* cai na consulta individual */ }
  for (const [m, rs] of items) {
    let ids: string[] | undefined = by?.has(m) ? sortIds(by.get(m)!) : by && full ? [] : undefined
    if (ids?.length) put('rl:' + m, ids)
    if (!ids) {
      if (!wanted(m)) { rs.forEach(r => r('skip')); continue }
      try { ids = await cached<string[]>('rl:' + m, async () => sortIds((await mb(`/release-group/${m}?inc=releases`, true)).releases || [])) }
      catch { rs.forEach(r => r('fail')); continue }
    }
    rs.forEach(r => r(ids!))
  }
}

// Só se procura capa para quem está pedindo agora (visível na tela). Quem saiu da tela é descartado antes de gastar consultas.
const wants = new Map<string, number>()
const wanted = (m: string) => (wants.get(m) || 0) > 0
const inflight = new Map<string, Promise<string | null | undefined>>()
async function run(mbid: string): Promise<string | null | undefined> {
  const g = await find(`${CAA}/release-group/${mbid}`)
  if (g) { store(mbid, g); return g }
  if (!wanted(mbid)) return undefined
  const ids = await releaseIds(mbid)
  if (ids === 'skip') return undefined
  if (ids === 'fail') return null // MusicBrainz indisponível: não grava "sem capa"
  let url: string | null = null
  for (let i = 0; i < ids.length && !url; i += 2) {
    if (!wanted(mbid)) return undefined
    url = (await Promise.all(ids.slice(i, i + 2).map(id => find(`${CAA}/release/${id}`)))).find(Boolean) || null
  }
  store(mbid, url)
  return url
}
// Chamada depois que a capa padrão falhou. promise: URL, null (sem capa) ou undefined (abandonada porque ninguém a quer mais).
// release() avisa que a capa saiu da tela. Pedidos repetidos do mesmo álbum dividem a mesma busca.
export function findCover(mbid: string) {
  wants.set(mbid, (wants.get(mbid) || 0) + 1)
  let p = inflight.get(mbid)
  if (!p) { p = run(mbid).finally(() => inflight.delete(mbid)); inflight.set(mbid, p) }
  let freed = false
  return { promise: p, release: () => { if (!freed) { freed = true; wants.set(mbid, Math.max(0, (wants.get(mbid) || 1) - 1)) } } }
}
const skey = (q: string) => 's:' + normQuery(q).toLowerCase()
// Resultado já em cache (síncrono), para mostrar na hora sem esperar a fila.
export const searchCached = (q: string) => peek<Hit[]>(skey(q))
// Se a promessa compartilhada foi cancelada por outro consumidor (busca digitada e apagada), quem ainda a quer tenta de novo.
export async function retryAbort<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try { return await fn() } catch (e) { if (isAbort(e) && !signal?.aborted) return fn(); throw e }
}
export const search = (q: string, signal?: AbortSignal) => retryAbort(() => searchOnce(q, signal), signal)
const searchOnce = (q: string, signal?: AbortSignal) => cached<Hit[]>(skey(q), async () => {
  const j = await mbQuery(x => `/release-group?query=${encodeURIComponent(`(${x}) AND primarytype:album`)}&limit=30`, normQuery(q), { signal })
  return (j['release-groups'] || []).map(toHit)
})
export const details = (mbid: string) => cached<Details>('d2:' + mbid, async () => {
  const g = await mb(`/release-group/${mbid}?inc=artist-credits+genres+releases`)
  const rels = [...(g.releases || [])].sort((a: any, b: any) =>
    (a.status === 'Official' ? 0 : 1) - (b.status === 'Official' ? 0 : 1) || (a.date || '9999').localeCompare(b.date || '9999'))
  let tracks: Track[] = []
  if (rels[0]) {
    const r = await mb(`/release/${rels[0].id}?inc=recordings`)
    let n = 0
    tracks = (r.media || []).flatMap((m: any) => (m.tracks || []).map((t: any) => ({ n: ++n, title: t.title, ms: t.length || undefined, id: t.recording?.id })))
  }
  return {
    mbid, title: g.title,
    artist: (g['artist-credit'] || []).map((c: any) => c.name + (c.joinphrase || '')).join('') || 'Artista desconhecido',
    year: (g['first-release-date'] || '').slice(0, 4) || undefined,
    genres: [...(g.genres || [])].sort((a: any, b: any) => b.count - a.count).slice(0, 5).map((x: any) => x.name),
    tracks,
  }
})
// Pré-carrega os detalhes (gêneros e faixas) quando o mouse/foco para sobre os botões de adicionar: o clique já encontra tudo pronto.
// Usa o mesmo cache e a mesma promessa de details(), então não gera requisição extra.
export function prefetchDetails(mbid: string) {
  if (peek<Details>('d2:' + mbid)) return () => {}
  const t = setTimeout(() => { details(mbid).catch(() => { /* o clique tenta de novo */ }) }, 300)
  return () => clearTimeout(t)
}
export const fmt = (ms?: number) => { if (!ms) return ''; const s = Math.round(ms / 1e3); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` }
export const listenLinks = (title: string, artist: string, kind: 'a' | 't' = 'a') => {
  const q = encodeURIComponent(`${artist} ${title}`)
  return [
    ['Spotify', `https://open.spotify.com/search/${q}`], ['Bandcamp', `https://bandcamp.com/search?q=${q}&item_type=${kind}`],
    ['Apple Music', `https://music.apple.com/search?term=${q}`], ['YouTube Music', `https://music.youtube.com/search?q=${q}`],
  ]
}

// ---------- Recomendações ----------
// Fontes: ListenBrainz (artistas similares e popularidade, dados abertos CC0) e MusicBrainz (gêneros e metadados).
const LB = 'https://api.listenbrainz.org/1'
const LABS = 'https://labs.api.listenbrainz.org'
// Valor de "algorithm" publicado pelo ListenBrainz para artistas similares. Se o serviço trocar, atualize aqui.
const SIM_ALGO = 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30'
export interface Artist { mbid: string; name: string; score?: number }
// Os endpoints de popularidade passaram a exigir o token (gratuito) de uma conta ListenBrainz.
// O token fica só neste navegador, fora do backup, e só é enviado para api.listenbrainz.org.
// O token é guardado por conta neste navegador (contas diferentes no mesmo navegador não compartilham o token).
const tkey = () => `soundmap:lb-token:${getUid()}`
export const lbToken = () => { try { return getUid() ? localStorage.getItem(tkey()) || '' : '' } catch { return '' } }
export function setLbToken(t: string) {
  try {
    if (!getUid()) return
    if (t.trim()) localStorage.setItem(tkey(), t.trim()); else localStorage.removeItem(tkey())
    // descarta listas montadas sem popularidade
    Object.keys(localStorage).filter(k => /^soundmap:cache:(ta|tr|ga):/.test(k)).forEach(k => localStorage.removeItem(k))
  } catch { /* sem armazenamento */ }
}
export const NEEDS_TOKEN = 'O ListenBrainz exige um token para dados de popularidade.'
const auth = (url: string, init: RequestInit = {}): RequestInit => {
  const t = url.startsWith(LB + '/') ? lbToken() : ''
  return t ? { ...init, headers: { ...(init.headers as Record<string, string>), Authorization: `Token ${t}` } } : init
}
export async function lbJson(url: string, init?: RequestInit) {
  for (let i = 0; ; i++) {
    let r: Response
    try { r = await fetch(url, auth(url, init)) } catch { throw new Error('Não foi possível acessar o ListenBrainz (rede ou bloqueio do navegador).') }
    if (r.status === 429 && i < 2) { await new Promise(f => setTimeout(f, (Number(r.headers.get('x-ratelimit-reset-in')) || 5) * 1000)); continue }
    if (r.status === 401) throw new Error(lbToken() ? 'O ListenBrainz recusou o token salvo. Confira e salve de novo.' : NEEDS_TOKEN)
    if (!r.ok) throw new Error(`ListenBrainz respondeu ${r.status}`)
    return r.json()
  }
}
// Artista principal de um álbum (MBID + nome).
export const artistOf = (rg: string) => cached<Artist>('a:' + rg, async () => {
  const c = ((await mb(`/release-group/${rg}?inc=artist-credits`))['artist-credit'] || [])[0]
  if (!c?.artist?.id) throw new Error('Artista do álbum não encontrado no MusicBrainz.')
  return { mbid: c.artist.id, name: c.artist.name }
})
export const similarArtists = (mbid: string) => cached<Artist[]>('sa:' + mbid, async () => {
  const j = await lbJson(`${LABS}/similar-artists/json?artist_mbids=${mbid}&algorithm=${SIM_ALGO}`)
  if (!Array.isArray(j)) throw new Error('Resposta inesperada do ListenBrainz (artistas similares).')
  return j.filter((x: any) => x.artist_mbid && x.name && x.artist_mbid !== mbid)
    .map((x: any) => ({ mbid: x.artist_mbid, name: x.name, score: x.score || 0 })).slice(0, 60)
})
// Release groups mais ouvidos do artista (contagem de plays do ListenBrainz).
export const topAlbums = (artist: string) => cached<{ mbid: string; plays: number }[]>('ta:' + artist, async () => {
  const j = await lbJson(`${LB}/popularity/top-release-groups-for-artist/${artist}`)
  if (!Array.isArray(j)) throw new Error('Resposta inesperada do ListenBrainz (álbuns populares).')
  return j.filter((x: any) => x.release_group_mbid).map((x: any) => ({ mbid: x.release_group_mbid as string, plays: (x.total_listen_count as number) || 0 }))
    .sort((a, b) => b.plays - a.plays).slice(0, 12)
})
export const artistGenres = (mbid: string) => cached<string[]>('ag:' + mbid, async () =>
  [...((await mb(`/artist/${mbid}?inc=genres`)).genres || [])].sort((a: any, b: any) => b.count - a.count).slice(0, 5).map((x: any) => x.name as string))
// Confirma que cada MBID é um álbum de estúdio (primário "album", sem tipos secundários como live/compilation) e traz ano/artista.
// Uma única busca do MusicBrainz cobre até 25 álbuns.
export async function albumsInfo(ids: string[]): Promise<Hit[]> {
  const res = new Map<string, Hit | null>(), miss: string[] = []
  for (const id of ids) { const c = peek<Hit | null>('g:' + id); if (c === undefined) miss.push(id); else res.set(id, c) }
  for (let i = 0; i < miss.length; i += 25) {
    const part = miss.slice(i, i + 25)
    const j = await mb(`/release-group?query=${encodeURIComponent(`(${part.map(x => 'rgid:' + x).join(' OR ')}) AND primarytype:album`)}&limit=100`)
    const found = new Map<string, Hit | null>()
    for (const g of j['release-groups'] || []) found.set(g.id, (g['secondary-types'] || []).length ? null : toHit(g))
    for (const id of part) { const v = found.get(id) ?? null; put('g:' + id, v); res.set(id, v) }
  }
  return ids.map(id => res.get(id)).filter((h): h is Hit => !!h)
}
export async function plays(ids: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (let i = 0; i < ids.length; i += 25) {
    try {
      const url = `${LB}/popularity/release-group`
      const r = await fetch(url, auth(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ release_group_mbids: ids.slice(i, i + 25) }) }))
      if (r.ok) for (const x of await r.json()) out[x.release_group_mbid] = x.total_listen_count || 0
    } catch { /* sem popularidade: mantém a ordem por votos de tag do MusicBrainz */ }
  }
  return out
}
// Álbuns marcados com o gênero no MusicBrainz, ordenados por plays no ListenBrainz (desempate: votos da tag).
export const genreAlbums = (genre: string) => cached<Hit[]>('ga:' + genre.toLowerCase(), async () => {
  const j = await mb(`/release-group?query=${encodeURIComponent(`tag:"${genre}" AND primarytype:album`)}&limit=50`)
  const pool = (j['release-groups'] || []).filter((g: any) => !(g['secondary-types'] || []).length).map((g: any) => ({
    ...toHit(g), votes: (g.tags || []).find((t: any) => String(t.name).toLowerCase() === genre.toLowerCase())?.count || 0 }))
  const p = await plays(pool.map((x: Hit) => x.mbid))
  return pool.sort((a: any, b: any) => (p[b.mbid] || 0) - (p[a.mbid] || 0) || b.votes - a.votes)
    .map(({ votes, ...h }: any) => h as Hit).slice(0, 30)
})

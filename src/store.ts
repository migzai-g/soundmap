import { useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import { getUid, setUid } from './session'
export type Status = 'want' | 'listening' | 'listened'
export interface Track { n: number; title: string; ms?: number; id?: string } // id = gravação no MusicBrainz
// Uma audição concluída do álbum. date = dia local (AAAA-MM-DD), editável; at = quando foi registrada (desempate).
export interface Listen { id: string; date: string; at: number }
export interface Album {
  mbid: string; title: string; artist: string; year?: string; genres: string[]; tracks: Track[]
  status: Status; order: number; addedAt: number
  listenedOn?: string // data da audição mais recente (mantida em sincronia com listens, por compatibilidade com backups antigos)
  listens: Listen[]; tags: string[]; notes: string; rating?: number
}
export interface Collection { id: string; name: string; albums: string[]; createdAt: number }
export type NewAlbum = Pick<Album, 'mbid' | 'title' | 'artist' | 'genres' | 'tracks'> & { year?: string }

// Chaves do armazenamento antigo (global, sem conta). Continuam intactas: viram um backup e são oferecidas para importação.
const LEGACY_KEY = 'soundmap:albums:v1', LEGACY_CKEY = 'soundmap:collections:v1'
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
// Data local (toISOString usaria UTC e, à noite no Brasil, já daria o dia seguinte).
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const cleanTag = (t: string) => t.trim().toLowerCase().replace(/[,#]/g, '').replace(/\s+/g, ' ').slice(0, 30)
const DATE = /^\d{4}-\d{2}-\d{2}$/
const STATUSES = ['want', 'listening', 'listened']

// Aceita álbuns salvos por versões anteriores (sem os campos pessoais) e backups editados à mão.
function norm(a: any): Album {
  const listens: Listen[] = Array.isArray(a.listens)
    ? a.listens.filter((l: any) => l && DATE.test(l.date)).map((l: any) => ({ id: String(l.id || uid()), date: l.date, at: Number(l.at) || 0 }))
    : []
  if (!Array.isArray(a.listens) && typeof a.listenedOn === 'string' && DATE.test(a.listenedOn))
    listens.push({ id: uid(), date: a.listenedOn, at: a.addedAt || 0 })
  const rating = Number(a.rating)
  // Valida o que o banco exige (status, números, textos): um backup editado à mão não pode travar a sincronização.
  const num = (x: any, d: number) => Number.isFinite(Number(x)) && x !== null && x !== '' ? Math.round(Number(x)) : d
  const strs = (x: any) => (Array.isArray(x) ? x : []).filter((v: any) => typeof v === 'string' && v)
  return {
    ...a,
    mbid: String(a.mbid), title: String(a.title ?? ''), artist: a.artist ? String(a.artist) : 'Artista desconhecido',
    year: a.year ? String(a.year) : undefined,
    status: STATUSES.includes(a.status) ? a.status : 'want',
    order: Math.max(0, Math.min(2e9, num(a.order, 0))), addedAt: Math.max(0, num(a.addedAt, Date.now())),
    genres: strs(a.genres),
    tracks: (Array.isArray(a.tracks) ? a.tracks : []).filter((t: any) => t && typeof t.title === 'string')
      .map((t: any, i: number) => ({ ...t, n: num(t.n, i + 1), title: t.title, ms: Number(t.ms) > 0 ? Math.round(Number(t.ms)) : undefined })),
    listens,
    tags: [...new Set<string>((Array.isArray(a.tags) ? a.tags : []).map((t: any) => cleanTag(String(t))).filter(Boolean))],
    notes: typeof a.notes === 'string' ? a.notes : '',
    rating: rating >= 1 && rating <= 5 ? Math.round(rating) : undefined,
  }
}
const sync = (a: Album): Album => ({ ...a, listenedOn: a.listens.map(l => l.date).sort().pop() })
const normCol = (c: any): Collection => ({ id: String(c.id || uid()), name: String(c.name || 'Sem nome'), albums: Array.isArray(c.albums) ? c.albums.map(String) : [], createdAt: Math.max(0, Math.round(Number(c.createdAt)) || 0) })

// ---------- Estado em memória ----------
// A interface continua síncrona: lê e grava em `data`/`cols`. Cada alteração é gravada no cache local da conta
// e enviada ao Supabase em segundo plano (só as linhas que mudaram).
let data: Album[] = [], cols: Collection[] = []
const subs = new Set<() => void>()
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
const notify = () => subs.forEach(f => f())
export const useAlbums = () => useSyncExternalStore(sub, () => data)
export const useCollections = () => useSyncExternalStore(sub, () => cols)
export const find = (m: string) => data.find(a => a.mbid === m)
export const findCollection = (id: string) => cols.find(c => c.id === id)

export type SyncState = 'idle' | 'saving' | 'error'
export interface StoreMeta { ready: boolean; sync: SyncState; offline: boolean; pending: number; loadError: string }
const BLANK: StoreMeta = { ready: false, sync: 'idle', offline: false, pending: 0, loadError: '' }
let meta = BLANK
const setMeta = (p: Partial<StoreMeta>) => { meta = { ...meta, ...p }; notify() }
export const useStoreMeta = () => useSyncExternalStore(sub, () => meta)
export const currentUserId = getUid

// ---------- Cache local por conta ----------
const lk = (name: string) => `soundmap:u:${getUid()}:${name}`
// Os dados pessoais têm prioridade sobre o cache de consultas públicas: se faltar espaço, o cache é apagado e a gravação é repetida.
const save = (k: string, v: unknown) => {
  const s = JSON.stringify(v)
  try { localStorage.setItem(k, s) } catch {
    try {
      Object.keys(localStorage).filter(x => x.startsWith('soundmap:cache:')).forEach(x => localStorage.removeItem(x))
      localStorage.setItem(k, s)
    } catch { alert('Não foi possível salvar neste navegador: armazenamento cheio. Suas alterações continuam sendo enviadas à conta.') }
  }
}
const readList = <T>(k: string, f: (x: any) => T): T[] | null => {
  try { const j = JSON.parse(localStorage.getItem(k) || 'null'); return Array.isArray(j) ? j.map(f) : null } catch { return null }
}
const clearLocal = () => Object.keys(localStorage).filter(k => k.startsWith(`soundmap:u:${getUid()}:`)).forEach(k => localStorage.removeItem(k))

// ---------- Linhas do banco ----------
const toRow = (a: Album) => ({
  mbid: a.mbid, title: a.title, artist: a.artist, year: a.year ?? null, genres: a.genres, tracks: a.tracks, status: a.status,
  ord: a.order, added_at: a.addedAt, listens: a.listens, tags: a.tags, notes: a.notes, rating: a.rating ?? null,
})
const fromRow = (r: any): Album => sync(norm({
  mbid: r.mbid, title: r.title, artist: r.artist, year: r.year ?? undefined, genres: r.genres, tracks: r.tracks, status: r.status,
  order: Number(r.ord) || 0, addedAt: Number(r.added_at) || 0, listens: r.listens, tags: r.tags, notes: r.notes, rating: r.rating ?? undefined,
}))
const toColRow = (c: Collection) => ({ id: c.id, name: c.name, albums: c.albums, created_at: c.createdAt })
const fromColRow = (r: any): Collection => normCol({ id: r.id, name: r.name, albums: r.albums, createdAt: Number(r.created_at) || 0 })
// Hash curto só para detectar mudanças (as linhas são imutáveis: o hash de cada objeto é calculado uma vez).
function hash(s: string) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677) }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}
const hA = new WeakMap<Album, string>(), hC = new WeakMap<Collection, string>()
const hashA = (a: Album) => hA.get(a) ?? (hA.set(a, hash(JSON.stringify(toRow(a)))), hA.get(a)!)
const hashC = (c: Collection) => hC.get(c) ?? (hC.set(c, hash(JSON.stringify(toColRow(c)))), hC.get(c)!)

// ---------- Sincronização ----------
// synced = o que o servidor tem (hash por chave) segundo o último envio/leitura bem-sucedido; também fica no cache local.
let synced = { a: new Map<string, string>(), c: new Map<string, string>() }
let lastLoad = 0, loaded = false, gen = 0, pushing = -1, timer: ReturnType<typeof setTimeout> | undefined, retries = 0
const syncedObj = () => ({ a: Object.fromEntries(synced.a), c: Object.fromEntries(synced.c) })
const persistBase = () => save(lk('base'), syncedObj())
function diff() {
  const upA = data.filter(a => synced.a.get(a.mbid) !== hashA(a)), upC = cols.filter(c => synced.c.get(c.id) !== hashC(c))
  const have = new Set(data.map(a => a.mbid)), haveC = new Set(cols.map(c => c.id))
  const delA = [...synced.a.keys()].filter(k => !have.has(k)), delC = [...synced.c.keys()].filter(k => !haveC.has(k))
  return { upA, upC, delA, delC, n: upA.length + upC.length + delA.length + delC.length }
}
const refreshPending = () => { if (loaded) setMeta({ pending: diff().n }) }
const chunks = <T>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n))
function schedulePush(ms = 800) {
  if (!loaded) return
  clearTimeout(timer)
  timer = setTimeout(() => void push(), ms)
}
async function push() {
  const sb = supabase, id = getUid()
  if (!sb || !id || !loaded || pushing === gen) return
  const g = gen
  pushing = g
  try {
    for (;;) {
      const d = diff()
      if (!d.n) break
      setMeta({ sync: 'saving', pending: d.n })
      for (const part of chunks(d.upA, 100)) {
        const { error } = await sb.from('albums').upsert(part.map(a => ({ user_id: id, ...toRow(a) })), { onConflict: 'user_id,mbid' })
        if (error) throw error
        if (g !== gen) return
        part.forEach(a => synced.a.set(a.mbid, hashA(a)))
      }
      for (const part of chunks(d.upC, 100)) {
        const { error } = await sb.from('collections').upsert(part.map(c => ({ user_id: id, ...toColRow(c) })), { onConflict: 'user_id,id' })
        if (error) throw error
        if (g !== gen) return
        part.forEach(c => synced.c.set(c.id, hashC(c)))
      }
      for (const part of chunks(d.delA, 100)) {
        const { error } = await sb.from('albums').delete().eq('user_id', id).in('mbid', part)
        if (error) throw error
        if (g !== gen) return
        part.forEach(k => synced.a.delete(k))
      }
      for (const part of chunks(d.delC, 100)) {
        const { error } = await sb.from('collections').delete().eq('user_id', id).in('id', part)
        if (error) throw error
        if (g !== gen) return
        part.forEach(k => synced.c.delete(k))
      }
      persistBase()
    }
    retries = 0
    setMeta({ sync: 'idle', offline: false, pending: 0 })
  } catch {
    if (g !== gen) return
    retries++
    setMeta({ sync: 'error', pending: diff().n })
    schedulePush(Math.min(60000, 2000 * 2 ** retries))
  } finally { if (pushing === g) pushing = -1 }
}
// Tenta enviar tudo agora. Devolve quantas alterações continuam sem sincronizar.
export async function flush(): Promise<number> {
  clearTimeout(timer)
  const until = Date.now() + 8000
  while (loaded && diff().n && Date.now() < until) {
    if (pushing === gen) { await new Promise(r => setTimeout(r, 100)); continue }
    await push()
    if (meta.sync === 'error') break
  }
  return loaded ? diff().n : 0
}
if (typeof addEventListener !== 'undefined') {
  addEventListener('online', () => { if (loaded && meta.sync === 'error') schedulePush(0) })
  // Ao voltar para a aba (ou reconectar), traz o que foi alterado em outro aparelho. Só com tudo já enviado.
  const refresh = () => {
    if (!loaded || pushing === gen || diff().n || Date.now() - lastLoad < 30000) return
    void load(gen, true)
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh() })
  addEventListener('online', refresh)
  addEventListener('pagehide', () => { if (loaded && diff().n) void push() })
}

async function fetchAll(table: 'albums' | 'collections', key: string, id: string) {
  const out: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data: rows, error } = await supabase!.from(table).select('*').eq('user_id', id).order(key).range(from, from + 999)
    if (error) throw error
    out.push(...rows)
    if (rows.length < 1000) break
  }
  return out
}
// Junta o cache local (com alterações feitas offline) e o servidor, linha a linha: o que mudou localmente desde a última
// sincronização vence; o resto vem do servidor. Assim nada feito em outro aparelho é apagado por um cache velho.
function mergeBy<T>(local: T[], remote: T[], key: (x: T) => string, h: (x: T) => string, base: Map<string, string>): T[] {
  const L = new Map(local.map(x => [key(x), x])), R = new Map(remote.map(x => [key(x), x])), out: T[] = []
  for (const k of new Set([...L.keys(), ...R.keys()])) {
    const l = L.get(k), changed = (l ? h(l) : undefined) !== base.get(k)
    const pick = changed ? l : R.get(k)
    if (pick) out.push(pick)
  }
  return out
}
async function load(g: number, quiet = false) {
  const id = getUid()
  if (!supabase || !id) return
  try {
    const [ra, rc] = await Promise.all([fetchAll('albums', 'mbid', id), fetchAll('collections', 'id', id)])
    if (g !== gen) return
    const remoteA = ra.map(fromRow), remoteC = rc.map(fromColRow)
    const remoteBase = { a: new Map(remoteA.map(a => [a.mbid, hashA(a)])), c: new Map(remoteC.map(c => [c.id, hashC(c)])) }
    // `data`/`cols` aqui ainda são o cache local (carregado em openStore) mais o que o usuário tenha editado desde então.
    const base = loaded ? synced : readBase() // já em uso: o que o servidor tinha na última sincronização, em memória
    data = mergeBy(data, remoteA, a => a.mbid, hashA, base.a)
    cols = mergeBy(cols, remoteC, c => c.id, hashC, base.c)
    synced = remoteBase
    loaded = true; retries = 0; lastLoad = Date.now()
    save(lk('albums'), data); save(lk('collections'), cols); persistBase()
    setMeta({ ready: true, offline: false, loadError: '', pending: diff().n })
    if (diff().n) schedulePush(0)
  } catch (e: any) {
    if (g !== gen || quiet) return // atualização em segundo plano que falhou: segue com o que já está na tela
    const msg = e?.message ? String(e.message) : 'Não foi possível carregar sua biblioteca.'
    if (cacheLoaded) setMeta({ ready: true, offline: true, loadError: '' }) // usa a cópia deste navegador e tenta de novo
    else setMeta({ ready: false, loadError: msg })
    clearTimeout(loadTimer)
    loadTimer = setTimeout(() => void load(g), 10000)
  }
}
const readBase = () => {
  try {
    const j = JSON.parse(localStorage.getItem(lk('base')) || 'null')
    if (j?.a && j?.c) return { a: new Map<string, string>(Object.entries(j.a)), c: new Map<string, string>(Object.entries(j.c)) }
  } catch { /* sem base: tudo que existe só aqui conta como alteração local */ }
  return { a: new Map<string, string>(), c: new Map<string, string>() }
}
let cacheLoaded = false, loadTimer: ReturnType<typeof setTimeout> | undefined
export function openStore(id: string) {
  if (getUid() === id) return
  closeStore()
  gen++
  setUid(id)
  const la = readList(lk('albums'), a => sync(norm(a))), lc = readList(lk('collections'), normCol)
  cacheLoaded = !!la
  data = la || []; cols = lc || []
  synced = { a: new Map(), c: new Map() }
  loaded = false
  setMeta({ ...BLANK })
  void load(gen)
}
export const retryLoad = () => { clearTimeout(loadTimer); setMeta({ loadError: '' }); void load(gen) }
// Encerra a sessão local. clearCache = apaga a cópia deste navegador (só quando tudo já está no servidor).
export function closeStore(clearCache = false) {
  clearTimeout(timer); clearTimeout(loadTimer)
  if (clearCache && getUid()) clearLocal()
  gen++; loaded = false; cacheLoaded = false
  setUid(null)
  data = []; cols = []; synced = { a: new Map(), c: new Map() }
  meta = BLANK
  notify()
}
function commit(next: Album[], nextCols = cols) {
  data = next; cols = nextCols
  if (!getUid()) return
  save(lk('albums'), next); save(lk('collections'), nextCols)
  refreshPending()
  schedulePush()
  notify()
}

// ---------- Armazenamento antigo (antes das contas) ----------
const CLAIM = 'soundmap:legacy-claimed', LEGACY_TOKEN = 'soundmap:lb-token'
export function legacyInfo(): { albums: number; collections: number } | null {
  const id = getUid()
  if (!id) return null
  try {
    if (localStorage.getItem(CLAIM)) return null // já importado (por esta ou por outra conta): a oferta só acontece uma vez
    if (localStorage.getItem(`soundmap:legacy-dismissed:${id}`)) return null
  } catch { return null }
  const a = readList(LEGACY_KEY, norm)?.filter(x => x?.mbid && x.title) || [], c = readList(LEGACY_CKEY, normCol) || []
  return a.length || c.length ? { albums: a.length, collections: c.length } : null
}
export function importLegacy() {
  const id = getUid()
  if (!id || !loaded) return null
  const la = (readList(LEGACY_KEY, a => sync(norm(a))) || []).filter(x => x?.mbid && x.title), lc = readList(LEGACY_CKEY, normCol) || []
  const have = new Set(data.map(a => a.mbid)), haveC = new Set(cols.map(c => c.id))
  const addA = la.filter(a => !have.has(a.mbid)), allM = new Set([...have, ...addA.map(a => a.mbid)])
  const addC = lc.filter(c => !haveC.has(c.id)).map(c => ({ ...c, albums: c.albums.filter(m => allM.has(m)) }))
  commit([...data, ...addA], [...cols, ...addC])
  try {
    localStorage.setItem(CLAIM, id) // os dados antigos continuam no navegador, como backup
    const tk = localStorage.getItem(LEGACY_TOKEN)
    if (tk && !localStorage.getItem(`${LEGACY_TOKEN}:${id}`)) localStorage.setItem(`${LEGACY_TOKEN}:${id}`, tk)
  } catch { /* sem armazenamento */ }
  notify()
  return { albums: addA.length, collections: addC.length }
}
export function dismissLegacy() {
  try { localStorage.setItem(`soundmap:legacy-dismissed:${getUid()}`, '1') } catch { /* ignora */ }
  notify()
}

const upd = (m: string, f: (a: Album) => Album) => commit(data.map(a => a.mbid === m ? sync(f(a)) : a))
export const patch = (m: string, p: Partial<Album>) => upd(m, a => ({ ...a, ...p }))

export function add(a: NewAlbum, status: Status = 'want') {
  if (find(a.mbid)) return false
  const order = Math.max(0, ...data.map(x => x.order)) + 1
  commit([...data, sync({ ...a, status, order, addedAt: Date.now(), listens: status === 'listened' ? [{ id: uid(), date: today(), at: Date.now() }] : [], tags: [], notes: '' })])
  return true
}
// Adiciona vários álbuns de uma vez (uma única gravação). Os que já estão na biblioteca são ignorados.
// Não cria data de audição: quem importa ou marca "ouvido" em lote não informa quando ouviu.
export function addMany(list: NewAlbum[], status: Status = 'want') {
  const seen = new Set(data.map(a => a.mbid)), fresh: NewAlbum[] = []
  for (const a of list) if (!seen.has(a.mbid)) { seen.add(a.mbid); fresh.push(a) }
  if (!fresh.length) return 0
  let order = Math.max(0, ...data.map(x => x.order))
  const now = Date.now()
  commit([...data, ...fresh.map(a => sync({ ...a, status, order: ++order, addedAt: now, listens: [], tags: [], notes: '' }))])
  return fresh.length
}
// Ao marcar "ouvido" pela primeira vez, registra a conclusão de hoje (a data pode ser corrigida na página do álbum).
export const setStatus = (m: string, status: Status) => upd(m, a => ({
  ...a, status,
  listens: status === 'listened' && !a.listens.length ? [{ id: uid(), date: today(), at: Date.now() }] : a.listens,
}))
export const remove = (m: string) => commit(data.filter(a => a.mbid !== m), cols.map(c => ({ ...c, albums: c.albums.filter(x => x !== m) })))
export function move(m: string, dir: -1 | 1) {
  const q = data.filter(a => a.status === 'want').sort((a, b) => a.order - b.order)
  const i = q.findIndex(a => a.mbid === m), j = i + dir
  if (i < 0 || j < 0 || j >= q.length) return
  const [oa, ob] = [q[i].order, q[j].order]
  commit(data.map(a => a.mbid === q[i].mbid ? { ...a, order: ob } : a.mbid === q[j].mbid ? { ...a, order: oa } : a))
}

// ---------- Audições ----------
// Registrar uma audição conclui o álbum (se ainda não estiver "ouvido").
export const addListen = (m: string, date = today()) =>
  upd(m, a => ({ ...a, status: 'listened', listens: [...a.listens, { id: uid(), date, at: Date.now() }] }))
export const setListenDate = (m: string, id: string, date: string) =>
  DATE.test(date) && upd(m, a => ({ ...a, listens: a.listens.map(l => l.id === id ? { ...l, date } : l) }))
export const removeListen = (m: string, id: string) => upd(m, a => ({ ...a, listens: a.listens.filter(l => l.id !== id) }))

// ---------- Tags ----------
export const addTag = (m: string, raw: string) => { const t = cleanTag(raw); if (t) upd(m, a => a.tags.includes(t) ? a : { ...a, tags: [...a.tags, t] }) }
export const removeTag = (m: string, t: string) => upd(m, a => ({ ...a, tags: a.tags.filter(x => x !== t) }))
// Renomear para um nome que já existe une as duas tags. Nome vazio apaga a tag de todos os álbuns.
export function renameTag(from: string, raw: string) {
  const to = cleanTag(raw)
  commit(data.map(a => !a.tags.includes(from) ? a : { ...a, tags: [...new Set(a.tags.flatMap(t => t !== from ? [t] : to ? [to] : []))] }))
}

// ---------- Coleções ----------
export function createCollection(name: string, first?: string) {
  const c: Collection = { id: uid(), name: name.trim().slice(0, 80) || 'Sem nome', albums: first ? [first] : [], createdAt: Date.now() }
  commit(data, [...cols, c])
  return c.id
}
const updC = (id: string, f: (c: Collection) => Collection) => commit(data, cols.map(c => c.id === id ? f(c) : c))
export const renameCollection = (id: string, name: string) => name.trim() && updC(id, c => ({ ...c, name: name.trim().slice(0, 80) }))
export const deleteCollection = (id: string) => commit(data, cols.filter(c => c.id !== id))
export const toggleInCollection = (id: string, m: string) =>
  updC(id, c => ({ ...c, albums: c.albums.includes(m) ? c.albums.filter(x => x !== m) : [...c.albums, m] }))
export function moveInCollection(id: string, m: string, dir: -1 | 1) {
  updC(id, c => {
    const i = c.albums.indexOf(m), j = i + dir
    if (i < 0 || j < 0 || j >= c.albums.length) return c
    const albums = [...c.albums];
    [albums[i], albums[j]] = [albums[j], albums[i]]
    return { ...c, albums }
  })
}

// ---------- Backup ----------
// Formato novo: { version: 2, albums, collections }. A importação também aceita o formato antigo (lista de álbuns).
export const exportJson = () => {
  const u = URL.createObjectURL(new Blob([JSON.stringify({ version: 2, albums: data, collections: cols }, null, 2)], { type: 'application/json' }))
  Object.assign(document.createElement('a'), { href: u, download: `soundmap-${today()}.json` }).click()
  URL.revokeObjectURL(u)
}
export async function importJson(file: File) {
  try {
    const j = JSON.parse(await file.text())
    const list: any[] = Array.isArray(j) ? j : j.albums
    const inCols: any[] = Array.isArray(j) ? [] : j.collections || []
    if (!Array.isArray(list)) throw new Error()
    const nextAlbums = [...data], seen = new Set(data.map(a => a.mbid))
    let n = 0
    for (const a of list) if (a?.mbid && a.title && !seen.has(String(a.mbid))) { seen.add(String(a.mbid)); nextAlbums.push(sync(norm(a))); n++ }
    const ids = new Set(cols.map(c => c.id)), nextCols = [...cols]
    for (const c of inCols) if (c?.id && !ids.has(String(c.id))) { const n = normCol(c); nextCols.push({ ...n, albums: n.albums.filter(m => seen.has(m)) }) }
    const nc = nextCols.length - cols.length
    commit(nextAlbums, nextCols)
    alert(`${n} álbuns importados${nc ? ` e ${nc} coleções` : ''}.`)
  } catch { alert('Arquivo inválido.') }
}

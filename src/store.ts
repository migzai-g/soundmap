import { useSyncExternalStore } from 'react'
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

const KEY = 'soundmap:albums:v1', CKEY = 'soundmap:collections:v1'
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
// Data local (toISOString usaria UTC e, à noite no Brasil, já daria o dia seguinte).
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
export const cleanTag = (t: string) => t.trim().toLowerCase().replace(/[,#]/g, '').replace(/\s+/g, ' ').slice(0, 30)
const DATE = /^\d{4}-\d{2}-\d{2}$/

// Aceita álbuns salvos por versões anteriores (sem os campos pessoais) e backups editados à mão.
function norm(a: any): Album {
  const listens: Listen[] = Array.isArray(a.listens)
    ? a.listens.filter((l: any) => l && DATE.test(l.date)).map((l: any) => ({ id: String(l.id || uid()), date: l.date, at: Number(l.at) || 0 }))
    : []
  if (!Array.isArray(a.listens) && typeof a.listenedOn === 'string' && DATE.test(a.listenedOn))
    listens.push({ id: uid(), date: a.listenedOn, at: a.addedAt || 0 })
  const rating = Number(a.rating)
  return {
    ...a, genres: a.genres || [], tracks: a.tracks || [], listens,
    tags: [...new Set<string>((Array.isArray(a.tags) ? a.tags : []).map((t: any) => cleanTag(String(t))).filter(Boolean))],
    notes: typeof a.notes === 'string' ? a.notes : '',
    rating: rating >= 1 && rating <= 5 ? Math.round(rating) : undefined,
  }
}
const sync = (a: Album): Album => ({ ...a, listenedOn: a.listens.map(l => l.date).sort().pop() })

const read = <T>(k: string, f: (x: any) => T): T[] => { try { const j = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(j) ? j.map(f) : [] } catch { return [] } }
let data = read(KEY, norm)
let cols = read<Collection>(CKEY, c => ({ id: String(c.id || uid()), name: String(c.name || 'Sem nome'), albums: Array.isArray(c.albums) ? c.albums.map(String) : [], createdAt: c.createdAt || 0 }))
const subs = new Set<() => void>()
// Os dados pessoais têm prioridade sobre o cache: se faltar espaço, o cache é apagado e a gravação é repetida.
const save = (k: string, v: unknown) => {
  const s = JSON.stringify(v)
  try { localStorage.setItem(k, s) } catch {
    try {
      Object.keys(localStorage).filter(x => x.startsWith('soundmap:cache:')).forEach(x => localStorage.removeItem(x))
      localStorage.setItem(k, s)
    } catch { alert('Não foi possível salvar: armazenamento do navegador cheio.') }
  }
}
function commit(next: Album[], nextCols = cols) {
  data = next; cols = nextCols
  save(KEY, next); save(CKEY, nextCols)
  subs.forEach(f => f())
}
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const useAlbums = () => useSyncExternalStore(sub, () => data)
export const useCollections = () => useSyncExternalStore(sub, () => cols)
export const find = (m: string) => data.find(a => a.mbid === m)
export const findCollection = (id: string) => cols.find(c => c.id === id)

const upd = (m: string, f: (a: Album) => Album) => commit(data.map(a => a.mbid === m ? sync(f(a)) : a))
export const patch = (m: string, p: Partial<Album>) => upd(m, a => ({ ...a, ...p }))

export function add(a: NewAlbum, status: Status = 'want') {
  if (find(a.mbid)) return false
  const order = Math.max(0, ...data.map(x => x.order)) + 1
  commit([...data, sync({ ...a, status, order, addedAt: Date.now(), listens: status === 'listened' ? [{ id: uid(), date: today(), at: Date.now() }] : [], tags: [], notes: '' })])
  return true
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
    for (const a of list) if (a?.mbid && a.title && !seen.has(a.mbid)) { seen.add(a.mbid); nextAlbums.push(sync(norm(a))); n++ }
    const ids = new Set(cols.map(c => c.id)), nextCols = [...cols]
    for (const c of inCols) if (c?.id && !ids.has(c.id)) nextCols.push({ id: String(c.id), name: String(c.name || 'Sem nome'), albums: (Array.isArray(c.albums) ? c.albums.map(String) : []).filter((m: string) => seen.has(m)), createdAt: c.createdAt || 0 })
    const nc = nextCols.length - cols.length
    commit(nextAlbums, nextCols)
    alert(`${n} álbuns importados${nc ? ` e ${nc} coleções` : ''}.`)
  } catch { alert('Arquivo inválido.') }
}

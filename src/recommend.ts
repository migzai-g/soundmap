import { artistOf, similarArtists, topAlbums, albumsInfo, genreAlbums, artistGenres, type Hit, type Artist } from './api'
import type { Album } from './store'

// plays = reproduções globais do álbum no ListenBrainz (só com token); rel = quão ligado ao seu gosto (0 a 1);
// depth = posição do artista na lista de parecidos (0 = o mais óbvio, 1 = o mais distante). Servem para ordenar (finds.ts).
export interface Rec extends Hit { why: string; plays?: number; rel?: number; depth?: number }
export interface Related extends Artist { via: string[]; depth?: number }
export interface Group { title: string; albums: Rec[] }
export interface Profile { seeds: { rg: string; w: number; at: number }[]; genres: string[]; allGenres: Set<string>; names: Set<string> }

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
export const nameKeys = (s: string) => [s, ...s.split(/\s*(?:,|;|\/|&|\band\b|\bfeat\.?|\bft\.?|\bwith\b)\s*/i)].map(norm).filter(Boolean)

// Biblioteca inteira (quero ouvir, ouvindo, ouvido): nada disso pode ser recomendado.
export function knownFilter(lib: Album[]) {
  const ids = new Set(lib.map(a => a.mbid)), keys = new Set(lib.map(a => norm(a.title) + '|' + norm(a.artist)))
  return (h: Hit) => ids.has(h.mbid) || keys.has(norm(h.title) + '|' + norm(h.artist))
}
// Escolhe álbuns sem repetir (used é compartilhado entre seções) e limita quantos por artista.
export function pick<T extends Hit>(list: T[], known: (h: Hit) => boolean, used: Set<string>, perArtist: number, max: number): T[] {
  const n = new Map<string, number>(), out: T[] = []
  for (const h of list) {
    if (out.length >= max) break
    if (known(h) || used.has(h.mbid) || (n.get(h.artist) || 0) >= perArtist) continue
    n.set(h.artist, (n.get(h.artist) || 0) + 1); used.add(h.mbid); out.push(h)
  }
  return out
}

// Gostos a partir da biblioteca: artistas-semente e gêneros. "Quero ouvir" pesa metade de ouvido/ouvindo.
// chosen = gêneros que a pessoa marcou em explorar > gêneros: cada um vale dois álbuns, então contam mesmo com a biblioteca vazia.
export function profile(lib: Album[], chosen: string[] = []): Profile {
  const w = (a: Album) => a.status === 'want' ? 0.5 : 1
  const by = new Map<string, { rg: string; w: number; at: number }>(), gen = new Map<string, number>(), names = new Set<string>()
  for (const g of chosen) gen.set(g.toLowerCase(), 2)
  for (const a of lib) {
    nameKeys(a.artist).forEach(k => names.add(k))
    for (const g of a.genres) gen.set(g.toLowerCase(), (gen.get(g.toLowerCase()) || 0) + w(a))
    if (/^various artists$/i.test(a.artist)) continue
    const e = by.get(a.artist)
    by.set(a.artist, { rg: !e || a.addedAt > e.at ? a.mbid : e.rg, w: (e?.w || 0) + w(a), at: Math.max(e?.at || 0, a.addedAt) })
  }
  const ranked = [...gen.entries()].sort((a, b) => b[1] - a[1])
  return {
    seeds: [...by.values()].sort((a, b) => b.w - a.w || b.at - a.at).slice(0, 5),
    genres: ranked.slice(0, 3).map(x => x[0]), allGenres: new Set(ranked.map(x => x[0])), names,
  }
}

// Artistas relacionados: similares (ListenBrainz) aos artistas-semente, somando a similaridade normalizada.
// Quem já está na biblioteca fica de fora.
export async function related(p: Profile): Promise<Related[]> {
  const seeds = new Map<string, { artist: Artist; w: number }>()
  let last: unknown
  for (const s of p.seeds) {
    try { const a = await artistOf(s.rg); const e = seeds.get(a.mbid); seeds.set(a.mbid, { artist: a, w: (e?.w || 0) + s.w }) } catch (e) { last = e }
  }
  if (!seeds.size) throw last || new Error('Biblioteca sem artistas para usar como base.')
  const acc = new Map<string, Related>()
  let ok = 0
  for (const { artist, w } of seeds.values()) {
    let list: Artist[]
    try { list = await similarArtists(artist.mbid); ok++ } catch (e) { last = e; continue }
    const max = Math.max(1, ...list.map(x => x.score || 0))
    for (const x of list) {
      if (seeds.has(x.mbid) || nameKeys(x.name).some(k => p.names.has(k))) continue
      const r = acc.get(x.mbid) || { ...x, score: 0, via: [] }
      r.score = (r.score || 0) + w * (x.score || 0) / max
      if (!r.via.includes(artist.name)) r.via.push(artist.name)
      acc.set(x.mbid, r)
    }
  }
  if (!ok) throw last
  return [...acc.values()].sort((a, b) => (b.score || 0) - (a.score || 0))
}

// Álbuns mais ouvidos de uma lista de artistas, confirmados como álbuns de estúdio no MusicBrainz.
async function albumsOf<T extends Related>(artists: T[], per: number, why: (r: T) => string): Promise<Rec[]> {
  const cand: { id: string; r: T; plays: number }[] = []
  let ok = 0, last: unknown
  for (const r of artists) {
    try { (await topAlbums(r.mbid)).slice(0, per).forEach(t => cand.push({ id: t.mbid, r, plays: t.plays })); ok++ } catch (e) { last = e }
  }
  if (artists.length && !ok) throw last
  const info = new Map((await albumsInfo(cand.map(c => c.id))).map(h => [h.mbid, h]))
  return cand.flatMap(c => { const h = info.get(c.id); return h ? [{ ...h, why: why(c.r), plays: c.plays, rel: c.r.score, depth: c.r.depth }] : [] })
}

// pool = quantos artistas consultar; per = quantos álbuns de cada. Quem chama pode passar a lista já na ordem que prefere.
export const similarAlbums = (rel: Related[], pool = 8, per = 5) =>
  albumsOf(rel.slice(0, pool), per, r => `parecido com ${r.via.slice(0, 2).join(' e ')}`)

export async function byGenre(p: Profile): Promise<Group[]> {
  const out: Group[] = []
  let ok = 0, last: unknown
  for (const g of p.genres) {
    try { out.push({ title: g, albums: (await genreAlbums(g)).map(h => ({ ...h, why: `gênero: ${g}` })) }); ok++ } catch (e) { last = e }
  }
  if (p.genres.length && !ok) throw last
  return out
}

// Fora da zona de conforto: artistas ligados ao seu gosto pelo ListenBrainz (fora do topo da lista),
// mas cujos gêneros principais no MusicBrainz não aparecem em nenhum álbum da biblioteca.
export async function outsideComfort(rel: Related[], p: Profile): Promise<Rec[]> {
  const found: (Related & { genre: string })[] = []
  let looked = 0, ok = 0, last: unknown
  for (const r of rel.slice(12)) {
    if (found.length >= 6 || looked >= 14) break
    looked++
    try {
      const g = await artistGenres(r.mbid); ok++
      if (g.length && g.slice(0, 2).every(x => !p.allGenres.has(x.toLowerCase()))) found.push({ ...r, genre: g[0] })
    } catch (e) { last = e }
  }
  if (looked && !ok) throw last
  return albumsOf(found, 3, r => `novo para você: ${r.genre}`)
}

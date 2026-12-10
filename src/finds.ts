// Lógica da página "descobrir": ordenação que evita repetir e valoriza o menos conhecido, lançamentos recentes e descobertas ao acaso.
// Usa só as fontes que o app já usa (MusicBrainz e ListenBrainz, via api.ts).
import { mb, cached, plays, toHit, type Hit } from './api'
import type { Rec, Related } from './recommend'
import { genreLabel } from './prefs'
import { today } from './store'

// ---------- Ordenação ----------
// seen: quantas vezes cada item já apareceu (seen.ts); seed: muda a cada visita à página, para empates e quase-empates variarem.
export interface Ctx { seen: Map<string, number>; seed: number }

const h32 = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
// Número entre 0 e 1 que depende só do seed e do id: o mesmo item tem sempre o mesmo valor numa visita, e outro na seguinte.
export function unit(seed: number, id: string) {
  let t = ((seed ^ h32(id)) + 0x6D2B79F5) >>> 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
export function rng(seed: number) {
  let n = 0
  return () => unit(seed, 'r' + n++)
}
export function shuffle<T>(list: T[], r: () => number): T[] {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] }
  return a
}

// Quanto já apareceu pesa bastante (1 vez = 40% do valor, 2 = 25%), mas não exclui: se faltar novidade, o já visto preenche.
export const fresh = (id: string, c: Ctx) => 1 / (1 + 1.5 * (c.seen.get(id) || 0))
export const wobble = (id: string, c: Ctx) => 0.85 + 0.3 * unit(c.seed, id)
// Ordena do melhor para o pior: valor de base de cada seção x novidade x uma pequena variação por visita.
export function order<T extends { mbid: string }>(list: T[], base: (x: T, i: number) => number, c: Ctx): T[] {
  return list.map((x, i) => ({ x, s: Math.max(base(x, i), 1e-6) * fresh(x.mbid, c) * wobble(x.mbid, c) }))
    .sort((a, b) => b.s - a.s).map(e => e.x)
}
// Fica entre 1 (sem reproduções) e 0 (muito ouvido): 5 mil plays ≈ 0,77; 500 mil ≈ 0,33; 50 milhões ≈ 0,2.
export const obscure = (n: number) => 1 / (1 + Math.log10(1 + n / 5000))
// Álbum de um artista parecido: mais ligado ao seu gosto e menos conhecido vem antes. Sem contagem de plays (sem token do
// ListenBrainz), o artista mais afastado na lista de parecidos, que é o menos óbvio, ganha um pequeno impulso.
export const similarBase = (r: Rec) => (r.rel ?? 0.5) * (r.plays != null ? obscure(r.plays) : 1 + 0.4 * (r.depth ?? 0))
// score já normalizado (0 a 1) e depth de 0 a 1 na lista de parecidos
export const artistBase = (r: Related) => (r.score || 0) * (1 + 0.4 * (r.depth || 0))
// Lista já vem na ordem certa (ex.: mais ouvidos primeiro): a posição vira o valor de base.
export const byPosition = (n: number) => (_: unknown, i: number) => (n - i) / n

// Normaliza a similaridade (0 a 1) e marca a posição de cada artista, para artistBase e similarBase.
export function prepare(rel: Related[], n = 40): Related[] {
  const top = rel.slice(0, n), max = Math.max(1e-6, ...top.map(x => x.score || 0))
  return top.map((x, i) => ({ ...x, score: (x.score || 0) / max, depth: top.length > 1 ? i / (top.length - 1) : 0 }))
}

// ---------- Datas ----------
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
// O MusicBrainz guarda datas parciais: "2026", "2026-11" ou "2026-11-05".
export const when = (d: string) => d.length >= 10 ? d.slice(0, 10).split('-').reverse().join('/') : d.length === 7 ? d.split('-').reverse().join('/') : d
const esc = (s: string) => s.replace(/[\\"]/g, '\\$&')
const studio = (g: any) => !(g['secondary-types'] || []).length

// ---------- Lançamentos recentes ----------
export interface Dated extends Rec { date: string }
// Álbuns e EPs lançados nos últimos `days` dias por estes artistas (os que você ouve e os parecidos) e, para quem ainda não
// tem artistas, nos gêneros indicados. Lançamento novo costuma não ter tag ainda, por isso o artista vem primeiro.
// Uma consulta de busca cobre até 15 artistas. O resultado fica em cache só por aquele dia.
export async function recentReleases(artistIds: string[], genres: string[], days = 180): Promise<Dated[]> {
  const to = today(), from = iso(new Date(Date.now() - days * 864e5))
  const ids = artistIds.filter(x => /^[0-9a-f-]{36}$/i.test(x))
  const jobs: string[] = []
  for (let i = 0; i < ids.length; i += 15) jobs.push('(' + ids.slice(i, i + 15).map(x => 'arid:' + x).join(' OR ') + ')')
  for (const g of genres.slice(0, 2)) jobs.push(`tag:"${esc(g)}"`)
  const out = new Map<string, Dated>()
  let ok = 0, last: unknown
  for (const job of jobs) {
    try {
      const list = await cached<Dated[]>(`rc:${h32(job).toString(36)}:${to}:${days}`, async () => {
        const q = `${job} AND (primarytype:album OR primarytype:ep) AND firstreleasedate:[${from} TO ${to}]`
        const j = await mb(`/release-group?query=${encodeURIComponent(q)}&limit=100`)
        return (j['release-groups'] || []).filter(studio).map((g: any) => ({ ...toHit(g), date: g['first-release-date'] || '', why: '' }))
      })
      ok++
      for (const r of list) if (r.date >= from && r.date <= to && !out.has(r.mbid)) out.set(r.mbid, { ...r, why: 'lançado em ' + when(r.date) })
    } catch (e) { last = e }
  }
  if (jobs.length && !ok) throw last
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date))
}
// Mais novo primeiro: de 1 (hoje) a perto de 0 (no limite da janela).
export const recencyBase = (days = 180) => (r: Dated) => {
  const t = Date.parse(r.date.length === 4 ? r.date + '-07-01' : r.date.length === 7 ? r.date + '-15' : r.date)
  return Number.isFinite(t) ? Math.max(0.05, 1 - (Date.now() - t) / (days * 864e5)) : 0.05
}

// ---------- Descobertas ao acaso ----------
// Um trecho fundo da lista de álbuns de um gênero (posição sorteada): quanto mais fundo, menos votos de tag e mais obscuro o disco.
// Se o sorteio cair além do fim da lista, sorteia de novo dentro do tamanho real.
async function deepSlice(genre: string, r: () => number): Promise<Rec[]> {
  const get = (o: number) => cached<{ n: number; list: Hit[] }>(`rf:${genre.toLowerCase()}:${o}`, async () => {
    const j = await mb(`/release-group?query=${encodeURIComponent(`tag:"${esc(genre)}" AND primarytype:album`)}&limit=25&offset=${o}`)
    return { n: Number(j.count) || 0, list: (j['release-groups'] || []).filter(studio).map(toHit) }
  })
  let s = await get(40 + Math.floor(r() * 360))
  if (!s.list.length && s.n > 25) s = await get(Math.floor(r() * (s.n - 25)))
  const p = await plays(s.list.map(h => h.mbid)) // sem token volta vazio: a ordenação então ignora popularidade
  return s.list.map(h => ({ ...h, plays: p[h.mbid], why: `sorteado em ${genreLabel(genre)}` }))
}
// Até dois gêneros sorteados entre os seus. Cada chamada com um seed diferente traz outros discos.
export async function randomFinds(genres: string[], seed: number): Promise<Rec[]> {
  const r = rng(seed), chosen = shuffle(genres, r).slice(0, 2)
  const out: Rec[] = []
  let ok = 0, last: unknown
  for (const g of chosen) {
    try { out.push(...await deepSlice(g, r)); ok++ } catch (e) { last = e }
  }
  if (chosen.length && !ok) throw last
  return out
}
// Ao acaso, mas o pouco ouvido vem antes quando há contagem de plays.
export const randomBase = (r: Rec) => r.plays != null ? obscure(r.plays) : 1

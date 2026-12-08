import type { Album } from './store'

export interface Row { id: string; album: Album; date: string; at: number; n: number } // n = é a n-ésima audição daquele álbum
export interface Bar { key: string; label: string; value: number }

// Todas as audições registradas, da mais recente para a mais antiga.
export function listenRows(all: Album[]): Row[] {
  const rows: Row[] = []
  for (const album of all) {
    [...album.listens].sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at)
      .forEach((l, i) => rows.push({ id: l.id, album, date: l.date, at: l.at, n: i + 1 }))
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
}

const top = (m: Map<string, number>, n: number): Bar[] =>
  [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(([k, v]) => ({ key: k, label: k, value: v }))
const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) || 0) + 1)
export const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export interface Explored { album: Album; count: number; last: string }
export interface Stats {
  years: string[]; listens: number; distinct: number; ms: number
  timeline: Bar[]; explored: Explored[]; genres: Bar[]; artists: Bar[]; decades: Bar[]
  ratings: { stars: number; value: number }[]; avgRating?: number; rated: number
}
// year = null considera todas as audições. Notas (rating) olham a biblioteca inteira, não o período.
export function stats(all: Album[], year: string | null): Stats {
  const every = listenRows(all)
  const years = [...new Set(every.map(r => r.date.slice(0, 4)))].sort().reverse()
  if (year && !years.includes(year)) year = null
  const rows = year ? every.filter(r => r.date.startsWith(year)) : every
  const per = new Map<string, Explored>(), genres = new Map<string, number>(), artists = new Map<string, number>(), decades = new Map<string, number>()
  const months = new Map<string, number>()
  let ms = 0
  for (const r of rows) {
    const a = r.album
    const e = per.get(a.mbid) || { album: a, count: 0, last: '' }
    e.count++; if (r.date > e.last) e.last = r.date
    per.set(a.mbid, e)
    a.genres.forEach(g => bump(genres, g.toLowerCase()))
    bump(artists, a.artist)
    if (a.year && /^\d{4}$/.test(a.year)) bump(decades, a.year.slice(0, 3) + '0s')
    bump(months, year ? r.date.slice(0, 7) : r.date.slice(0, 4))
    ms += a.tracks.reduce((s, t) => s + (t.ms || 0), 0)
  }
  const timeline: Bar[] = year
    ? MONTHS.map((m, i) => { const k = `${year}-${String(i + 1).padStart(2, '0')}`; return { key: k, label: m, value: months.get(k) || 0 } })
    : [...years].reverse().map(y => ({ key: y, label: y, value: months.get(y) || 0 }))
  const rated = all.filter(a => a.rating)
  return {
    years, listens: rows.length, distinct: per.size, ms, timeline,
    explored: [...per.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last) || a.album.title.localeCompare(b.album.title)).slice(0, 10),
    genres: top(genres, 8), artists: top(artists, 8),
    decades: [...decades.entries()].sort().map(([k, v]) => ({ key: k, label: k, value: v })),
    ratings: [1, 2, 3, 4, 5].map(s => ({ stars: s, value: rated.filter(a => a.rating === s).length })),
    avgRating: rated.length ? rated.reduce((s, a) => s + (a.rating || 0), 0) / rated.length : undefined,
    rated: rated.length,
  }
}
export const hours = (ms: number) => ms < 36e5 ? `${Math.round(ms / 6e4)} min` : `${(ms / 36e5).toFixed(ms < 36e6 ? 1 : 0).replace('.', ',')} h`

// Leitura de CSV de outros serviços (Last.fm, Spotify, Discogs) e agrupamento por álbum. Sem rede e sem React.
export interface Cand { artist: string; album: string; plays: number }
export interface Analysis { source: string; rows: number; cands: Cand[] }

// Separador detectado pela linha de cabeçalho (vírgula, ponto e vírgula ou tab); aspas duplas protegem o separador.
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '')
  const head = t.split(/\r?\n/, 1)[0] || ''
  const sep = [',', ';', '\t'].map(c => [c, head.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = [], cell = '', q = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]
    if (q) {
      if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++ } else q = false } else cell += c
    } else if (c === '"') q = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(x => x.trim())) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some(x => x.trim())) rows.push(row)
  return rows
}

// Texto comparável: sem acento, sem pontuação, "&" = "and".
export const key = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '')
const headKey = (s: string) => key(s)

const ARTIST = ['albumartistname', 'albumartistnames', 'albumartist', 'artistnames', 'artistname', 'artist', 'artista']
const ALBUM = ['albumname', 'album', 'albumtitle', 'albumtitulo']
const TRACK = ['trackname', 'track', 'tracktitle', 'song', 'musica']
const JUNK = new Set(['', 'null', 'undefined', 'unknown', 'unknownalbum', 'variousartists', 'various'])

// Reconhece as colunas pelo nome do cabeçalho. Exige artista e álbum.
export function analyze(rows: string[][]): Analysis {
  if (rows.length < 2) throw new Error('O arquivo está vazio.')
  const heads = rows[0].map(headKey)
  const col = (names: string[]) => { for (const n of names) { const i = heads.indexOf(n); if (i >= 0) return i } return -1 }
  const ca = col(ARTIST), hasTrack = col(TRACK) >= 0
  const cb = col(ALBUM) >= 0 ? col(ALBUM) : hasTrack ? -1 : col(['title', 'titulo'])
  if (ca < 0 || cb < 0) throw new Error('Não encontrei as colunas de artista e álbum. O cabeçalho precisa ter algo como "artist" e "album" (Last.fm), "Artist Name(s)" e "Album Name" (Spotify) ou "Artist" e "Title" (Discogs).')
  const source = heads.includes('releaseid') || heads.includes('catalog') ? 'Discogs'
    : heads.includes('albumname') && heads.includes('trackname') ? 'Spotify'
    : heads.includes('uts') || heads.includes('utctime') || (hasTrack && (heads.includes('timestamp') || heads.includes('date') || heads.includes('data'))) ? 'Last.fm'
    : 'CSV'
  const by = new Map<string, Cand>()
  for (const r of rows.slice(1)) {
    // Discogs acrescenta " (2)" a artistas homônimos; Spotify separa vários artistas por ";".
    const artist = (r[ca] || '').split(';')[0].replace(/\s*\(\d+\)\s*$/, '').trim()
    const album = (r[cb] || '').trim()
    if (JUNK.has(key(artist)) || JUNK.has(key(album))) continue
    const k = key(artist) + '|' + key(album), c = by.get(k)
    if (c) c.plays++; else by.set(k, { artist, album, plays: 1 })
  }
  // Mais ouvidos primeiro; em empate (ex.: coleção do Discogs) vale a ordem do arquivo.
  const cands = [...by.values()].map((c, i) => [c, i] as const).sort((a, b) => b[0].plays - a[0].plays || a[1] - b[1]).map(x => x[0])
  return { source, rows: rows.length - 1, cands }
}

// Tira "(Remastered 2011)", "- Deluxe Edition" e parecidos do nome do álbum antes de buscar.
export const cleanAlbum = (t: string) => t
  .replace(/\s*[([][^)\]]*(remaster|deluxe|edition|expanded|anniversary|version|bonus)[^)\]]*[)\]]/gi, '')
  .replace(/\s+-\s+[^-]*(remaster|deluxe|edition|anniversary|version)[^-]*$/i, '')
  .trim() || t

// Escolhe, entre os resultados da busca, o que tem o mesmo artista e o mesmo título (ou título que começa igual).
// Se houver várias edições com o mesmo título (reedições, remasterizações), fica a de lançamento mais antigo.
export function best<T extends { title: string; artist: string; year?: string }>(hits: T[], artist: string, title: string): T | null {
  const na = key(artist), nt = key(cleanAlbum(title))
  if (!na || !nt) return null
  const ok = hits.filter(h => { const a = key(h.artist); return a && (a.includes(na) || na.includes(a)) })
  const oldest = (l: T[]) => l.reduce<T | null>((m, h) => !m || (h.year || '9999') < (m.year || '9999') ? h : m, null)
  return oldest(ok.filter(h => key(h.title) === nt))
    || ok.find(h => { const x = key(h.title); return x.length > 2 && nt.length > 2 && (x.startsWith(nt) || nt.startsWith(x)) })
    || null
}

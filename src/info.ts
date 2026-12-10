// Dados das páginas de artista e faixa. MusicBrainz e ListenBrainz (api.ts), Wikidata, Wikipédia e Wikimedia Commons.
import { mb, mbQuery, normQuery, retryAbort, cached, lbJson, type Hit } from './api'

export interface Credit { mbid: string; name: string; join: string }
const credits = (list: any[] = []): Credit[] => list.filter(c => c.artist?.id).map(c => ({ mbid: c.artist.id, name: c.name, join: c.joinphrase || '' }))
const creditText = (list: any[] = []) => list.map(c => c.name + (c.joinphrase || '')).join('') || 'Artista desconhecido'
const byVotes = (g: any[] = []) => [...g].sort((a, b) => b.count - a.count).slice(0, 6).map(x => x.name as string)

export const albumCredits = (rg: string) => cached<Credit[]>('cr:' + rg, async () =>
  credits((await mb(`/release-group/${rg}?inc=artist-credits`))['artist-credit']))

export interface ArtistHit { mbid: string; name: string; note: string }
export const searchArtists = (q: string, signal?: AbortSignal) => retryAbort(() => searchArtistsOnce(q, signal), signal)
const searchArtistsOnce = (q: string, signal?: AbortSignal) => cached<ArtistHit[]>('sar:' + normQuery(q).toLowerCase(), async () => {
  // prioridade média: a lista de álbuns (a busca principal) passa na frente
  const j = await mbQuery(x => `/artist?query=${encodeURIComponent(x)}&limit=6`, normQuery(q), { prio: 'mid', signal })
  return (j.artists || []).filter((a: any) => a.score >= 70)
    .map((a: any) => ({ mbid: a.id, name: a.name, note: a.disambiguation || a.area?.name || '' }))
})

// ---------- Links ----------
export type Link = [label: string, url: string]
const HOSTS: [RegExp, string][] = [
  [/(^|\.)spotify\.com$/, 'Spotify'], [/(^|\.)bandcamp\.com$/, 'Bandcamp'], [/^music\.apple\.com$/, 'Apple Music'],
  [/^music\.youtube\.com$/, 'YouTube Music'], [/(^|\.)youtube\.com$|^youtu\.be$/, 'YouTube'], [/(^|\.)deezer\.com$/, 'Deezer'],
  [/(^|\.)soundcloud\.com$/, 'SoundCloud'], [/(^|\.)tidal\.com$/, 'Tidal'],
]
// Só links https/http cadastrados no MusicBrainz para serviços de escuta conhecidos, mais o site oficial.
function links(rels: any[] = []): Link[] {
  const out = new Map<string, string>()
  for (const r of rels) {
    if (r.ended || !r.url?.resource) continue
    try {
      const u = new URL(r.url.resource)
      if (!/^https?:$/.test(u.protocol)) continue
      const label = r.type === 'official homepage' ? 'Site oficial' : HOSTS.find(([re]) => re.test(u.hostname))?.[1]
      if (label && !out.has(label)) out.set(label, u.href)
    } catch { /* URL inválida */ }
  }
  return [...out]
}

// ---------- Artista ----------
export interface ArtistInfo { name: string; note: string; facts: string[]; genres: string[]; links: Link[]; wikidata?: string }
const TYPES: Record<string, string> = { Person: 'pessoa', Group: 'grupo', Orchestra: 'orquestra', Choir: 'coral', Character: 'personagem' }
export const artistInfo = (mbid: string) => cached<ArtistInfo>('ai:' + mbid, async () => {
  const a = await mb(`/artist/${mbid}?inc=url-rels+genres`)
  const s = a['life-span'] || {}, begin = (s.begin || '').slice(0, 4), end = (s.end || '').slice(0, 4)
  const wd = (a.relations || []).find((r: any) => r.type === 'wikidata')?.url?.resource?.match(/Q\d+$/)?.[0]
  return {
    name: a.name, note: a.disambiguation || '',
    facts: [TYPES[a.type], a.area?.name, begin && (end ? `${begin} a ${end}` : `desde ${begin}`)].filter(Boolean) as string[],
    genres: byVotes(a.genres), links: links(a.relations), wikidata: wd,
  }
})

async function wiki(url: string) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`Wikimedia respondeu ${r.status}`)
  return r.json()
}
export interface Bio { text: string; url: string; lang: 'pt' | 'en' }
export interface Photo { src: string; page: string; author: string; license: string }
const plain = (html: string) => new DOMParser().parseFromString(html, 'text/html').body.textContent?.trim() || ''
// A foto só é usada quando o Commons informa a licença, para o crédito aparecer junto.
async function photoOf(file: string): Promise<Photo | null> {
  const j = await wiki(`https://commons.wikimedia.org/w/api.php?action=query&titles=${encodeURIComponent('File:' + file)}&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=500&format=json&formatversion=2&origin=*`)
  const i = j.query?.pages?.[0]?.imageinfo?.[0], m = i?.extmetadata || {}
  const license = m.LicenseShortName?.value
  if (!i?.thumburl || !license) return null
  return { src: i.thumburl, page: i.descriptionurl, author: plain(m.Artist?.value || '') || 'autor não informado', license }
}
export const artistMedia = (wd: string) => cached<{ bio: Bio | null; photo: Photo | null }>('wm:' + wd, async () => {
  const j = await wiki(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${wd}&props=claims|sitelinks&sitefilter=ptwiki|enwiki&format=json&origin=*`)
  const e = j.entities?.[wd] || {}
  const lang = e.sitelinks?.ptwiki ? 'pt' : e.sitelinks?.enwiki ? 'en' : null
  const file = e.claims?.P18?.[0]?.mainsnak?.datavalue?.value
  // uma falha aqui rejeita tudo, para não guardar "sem biografia" no cache por causa de erro de rede
  const [bio, photo] = await Promise.all([
    lang ? wiki(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(e.sitelinks[lang + 'wiki'].title.replace(/ /g, '_'))}`)
      .then(s => s.extract ? { text: s.extract as string, url: s.content_urls?.desktop?.page as string, lang } as Bio : null) : null,
    file ? photoOf(file) : null,
  ])
  return { bio, photo }
})

// ---------- Discografia ----------
export interface Release extends Hit { type: string; date: string }
export const KINDS = ['álbuns', 'EPs', 'singles', 'ao vivo e coletâneas', 'outros']
const kindOf = (g: any) => {
  const sec: string[] = g['secondary-types'] || []
  if (sec.includes('Live') || sec.includes('Compilation')) return 'ao vivo e coletâneas'
  if (sec.length) return 'outros'
  return ({ Album: 'álbuns', EP: 'EPs', Single: 'singles' } as Record<string, string>)[g['primary-type']] || 'outros'
}
const toRelease = (g: any): Release => ({
  mbid: g.id, title: g.title, artist: creditText(g['artist-credit']), type: kindOf(g),
  date: g['first-release-date'] || '', year: (g['first-release-date'] || '').slice(0, 4) || undefined,
})
// Uma página de 100 itens. "website-default" esconde o que só existe como bootleg ou promo, como no site do MusicBrainz.
export const discography = (artist: string, offset: number) => cached<{ total: number; list: Release[] }>(`dg:${artist}:${offset}`, async () => {
  const j = await mb(`/release-group?artist=${artist}&inc=artist-credits&release-group-status=website-default&limit=100&offset=${offset}`)
  return { total: j['release-group-count'] || 0, list: (j['release-groups'] || []).map(toRelease) }
})
// Álbuns de estúdio e EPs do artista, do mais novo para o mais antigo (sem singles, ao vivo e coletâneas). Uma consulta só:
// serve para mostrar "mais do artista" sem carregar a discografia inteira.
export const mainReleases = (artist: string) => cached<Release[]>('mr:' + artist, async () => {
  const j = await mb(`/release-group?artist=${artist}&type=album%7Cep&inc=artist-credits&release-group-status=website-default&limit=100`)
  return (j['release-groups'] || []).map(toRelease).filter((r: Release) => r.type === 'álbuns' || r.type === 'EPs')
    .sort((a: Release, b: Release) => b.date.localeCompare(a.date))
})

// ---------- Músicas populares (ListenBrainz) ----------
export interface TopTrack { id: string; title: string; ms?: number; album?: string; cover?: string; plays: number }
export const topTracks = (artist: string) => cached<TopTrack[]>('tr:' + artist, async () => {
  const j = await lbJson(`https://api.listenbrainz.org/1/popularity/top-recordings-for-artist/${artist}`)
  if (!Array.isArray(j)) throw new Error('Resposta inesperada do ListenBrainz (músicas populares).')
  return j.filter((x: any) => x.recording_mbid && x.recording_name)
    .sort((a: any, b: any) => (b.total_listen_count || 0) - (a.total_listen_count || 0)).slice(0, 10)
    .map((x: any) => ({
      id: x.recording_mbid, title: x.recording_name, ms: x.length || undefined, album: x.release_name, plays: x.total_listen_count || 0,
      cover: x.caa_release_mbid && x.caa_id ? `https://coverartarchive.org/release/${x.caa_release_mbid}/${x.caa_id}-250.jpg` : undefined,
    }))
})

// ---------- Faixa ----------
export interface TrackInfo {
  title: string; artist: string; credits: Credit[]; ms?: number; date?: string
  album?: { mbid: string; title: string }; genres: string[]; links: Link[]; works: string[]
}
export const trackInfo = (id: string, rg: string) => cached<TrackInfo>(`tk:${id}:${rg}`, async () => {
  const r = await mb(`/recording/${id}?inc=artist-credits+releases+release-groups+genres+url-rels+work-rels`)
  // Álbum: o de onde a pessoa veio; senão, o álbum de estúdio oficial mais antigo entre os lançamentos retornados.
  const score = (x: any) => {
    const g = x['release-group']
    return [g.id === rg ? 0 : 1, x.status === 'Official' ? 0 : 1, (g['secondary-types'] || []).length ? 1 : 0, g['primary-type'] === 'Album' ? 0 : 1, x.date || '9999'].join('|')
  }
  const best = (r.releases || []).filter((x: any) => x['release-group']).sort((a: any, b: any) => score(a).localeCompare(score(b)))[0]
  let album = best && { mbid: best['release-group'].id, title: best['release-group'].title }
  // O MusicBrainz devolve no máximo 25 lançamentos aqui; se o álbum de origem ficou fora, busca direto.
  if (rg && album?.mbid !== rg) {
    const g = await mb(`/release-group/${rg}`)
    album = { mbid: rg, title: g.title }
  }
  return {
    title: r.title, artist: creditText(r['artist-credit']), credits: credits(r['artist-credit']),
    ms: r.length || undefined, date: r['first-release-date'] || undefined, album, genres: byVotes(r.genres), links: links(r.relations),
    works: (r.relations || []).filter((x: any) => x.work?.id).map((x: any) => x.work.id as string),
  }
})
// Letras: o soundmap não copia o texto. Só aponta para as páginas de letra cadastradas na obra no MusicBrainz.
export const lyricsLinks = (work: string) => cached<Link[]>('ly:' + work, async () =>
  ((await mb(`/work/${work}?inc=url-rels`)).relations || []).flatMap((r: any) => {
    if (r.type !== 'lyrics') return []
    try { const u = new URL(r.url.resource); return /^https?:$/.test(u.protocol) ? [[u.hostname.replace(/^www\./, ''), u.href] as Link] : [] } catch { return [] }
  }))

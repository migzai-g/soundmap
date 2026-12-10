// Importar direto do Last.fm e do Spotify, sem passar por CSV. Sem React.
import type { Analysis, Cand } from './csv'

// ---------- Last.fm ----------
// Só precisa do nome de usuário: a chave de API é do app (pública, não é segredo) e vem do build.
const LF_KEY = import.meta.env.VITE_LASTFM_API_KEY as string | undefined
export const lastfmReady = !!LF_KEY
export type LfPeriod = 'overall' | '12month' | '6month' | '3month' | '1month'
export const LF_PERIODS: [LfPeriod, string][] = [['overall', 'desde sempre'], ['12month', 'últimos 12 meses'], ['6month', 'últimos 6 meses'], ['3month', 'últimos 3 meses'], ['1month', 'último mês']]
export const LF_USER_RE = /^[A-Za-z][A-Za-z0-9_-]{1,14}$/

function lfError(code: number): string {
  switch (code) {
    case 6: return 'Esse usuário não existe no Last.fm.'
    case 17: return 'Esse perfil é privado. Em last.fm/settings/privacy, desmarca "esconder dados de audição" e tenta de novo.'
    case 10: case 26: return 'A chave do Last.fm do app foi recusada. Confere o VITE_LASTFM_API_KEY.'
    case 29: return 'O Last.fm limitou as consultas por agora. Tenta de novo daqui a pouco.'
    default: return 'O Last.fm não respondeu direito. Tenta de novo daqui a pouco.'
  }
}

export async function lastfmAlbums(user: string, period: LfPeriod, signal?: AbortSignal): Promise<Analysis> {
  if (!LF_KEY) throw new Error('Falta a chave do Last.fm no build do app.')
  const cands: Cand[] = []
  const seen = new Set<string>()
  let pages = 1
  for (let page = 1; page <= Math.min(pages, 5); page++) { // até 1000 álbuns
    const q = new URLSearchParams({ method: 'user.gettopalbums', user, period, limit: '200', page: String(page), api_key: LF_KEY, format: 'json' })
    let j: any
    try { j = await (await fetch('https://ws.audioscrobbler.com/2.0/?' + q, { signal })).json() }
    catch (e: any) { if (e?.name === 'AbortError') throw e; throw new Error('Sem conexão com o Last.fm. Verifica a internet e tenta de novo.') }
    if (j?.error) throw new Error(lfError(Number(j.error)))
    const ta = j?.topalbums
    pages = Number(ta?.['@attr']?.totalPages || 1)
    for (const a of ta?.album ?? []) {
      const artist = String(a?.artist?.name ?? '').trim(), album = String(a?.name ?? '').trim()
      if (!artist || !album || album === '(null)') continue
      const k = artist.toLowerCase() + '|' + album.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k); cands.push({ artist, album, plays: Number(a?.playcount) || 0 })
    }
  }
  if (!cands.length) throw new Error('Esse usuário não tem álbuns nesse período.')
  return { source: 'Last.fm', rows: cands.length, cands }
}

// ---------- Spotify ----------
// Login com PKCE direto do navegador (sem servidor). O Spotify devolve para /spotify-callback.html (public/), que guarda
// o retorno e volta para #/import: o ?code= nunca chega na página do app, onde o Supabase o confundiria com o dele.
const SP_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined
export const spotifyReady = !!SP_ID
export type SpWhat = 'saved' | 'top'
const SP_CB = 'sm_sp_cb', SP_ST = 'sm_sp'
export const spotifyRedirect = () => location.origin + '/spotify-callback.html'

const rand = (n: number) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return b64(a) }
const b64 = (a: Uint8Array) => btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function spotifyLogin(what: SpWhat) {
  if (!SP_ID) throw new Error('Falta o client id do Spotify no build do app.')
  const verifier = rand(48), state = rand(12)
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
  sessionStorage.setItem(SP_ST, JSON.stringify({ verifier, state, what }))
  location.href = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: SP_ID, response_type: 'code', redirect_uri: spotifyRedirect(), scope: 'user-library-read user-top-read',
    code_challenge_method: 'S256', code_challenge: challenge, state,
  })
}

export const spotifyPending = () => !!sessionStorage.getItem(SP_CB)

const FORBIDDEN = 'O Spotify não liberou essa conta. O app está em modo de desenvolvimento e só aceita quem foi adicionado no painel do Spotify (no máximo 5 pessoas).'

async function sp(token: string, path: string): Promise<any> {
  let r: Response
  try { r = await fetch('https://api.spotify.com/v1' + path, { headers: { Authorization: 'Bearer ' + token } }) }
  catch { throw new Error('Sem conexão com o Spotify. Verifica a internet e tenta de novo.') }
  if (r.status === 429) throw new Error('O Spotify limitou as consultas do app por agora. Tenta de novo mais tarde.')
  if (r.status === 403) throw new Error(FORBIDDEN)
  if (!r.ok) throw new Error(`O Spotify respondeu com erro (${r.status}).`)
  return r.json()
}

// Termina o login (troca o code pelo token) e já busca o que o usuário escolheu antes de sair do app.
export async function spotifyFinish(): Promise<{ an: Analysis; name: string }> {
  const back = sessionStorage.getItem(SP_CB), saved = JSON.parse(sessionStorage.getItem(SP_ST) || 'null')
  sessionStorage.removeItem(SP_CB); sessionStorage.removeItem(SP_ST) // o code só vale uma vez
  if (!SP_ID || !back) throw new Error('Não deu pra terminar o login do Spotify. Tenta de novo.')
  const p = new URLSearchParams(back)
  if (p.get('error')) throw new Error(p.get('error') === 'access_denied' ? 'Você cancelou a autorização no Spotify.' : `O Spotify recusou o login (${p.get('error')}).`)
  if (!saved || p.get('state') !== saved.state || !p.get('code')) throw new Error('A volta do Spotify veio incompleta. Tenta de novo.')
  let tr: Response
  try {
    tr = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: SP_ID, grant_type: 'authorization_code', code: p.get('code')!, redirect_uri: spotifyRedirect(), code_verifier: saved.verifier }),
    })
  } catch { throw new Error('Sem conexão com o Spotify. Verifica a internet e tenta de novo.') }
  const tj = await tr.json().catch(() => null)
  if (!tr.ok || !tj?.access_token) throw new Error(tr.status === 403 ? FORBIDDEN : 'O Spotify não aceitou o login. Tenta de novo.')
  const token = tj.access_token as string
  const by = new Map<string, Cand>()
  const put = (artist: unknown, album: unknown, n: number) => {
    const ar = String(artist ?? '').trim(), al = String(album ?? '').trim()
    if (!ar || !al) return
    const k = ar.toLowerCase() + '|' + al.toLowerCase(), c = by.get(k)
    if (c) c.plays += n; else by.set(k, { artist: ar, album: al, plays: n })
  }
  if (saved.what === 'saved') {
    for (let off = 0; off < 1000; off += 50) { // até 1000 álbuns salvos
      const j = await sp(token, `/me/albums?limit=50&offset=${off}`)
      for (const it of j?.items ?? []) put(it?.album?.artists?.[0]?.name, it?.album?.name, 1)
      if (!j?.next) break
    }
    if (!by.size) throw new Error('Não achei álbuns salvos nessa conta do Spotify.')
    return { an: { source: 'Spotify', rows: by.size, cands: [...by.values()] }, name: 'Spotify · álbuns salvos' }
  }
  // "Mais ouvidos": o Spotify só dá faixas; agrupa por álbum (ignora singles de 1 ou 2 faixas).
  for (const off of [0, 49]) {
    const j = await sp(token, `/me/top/tracks?time_range=long_term&limit=50&offset=${off}`)
    for (const t of j?.items ?? []) {
      const a = t?.album
      if (a?.album_type === 'single' && Number(a?.total_tracks) < 3) continue
      put(a?.artists?.[0]?.name, a?.name, 1)
    }
  }
  if (!by.size) throw new Error('O Spotify não devolveu faixas mais ouvidas dessa conta.')
  const cands = [...by.values()].sort((x, y) => y.plays - x.plays)
  return { an: { source: 'Spotify', rows: cands.length, cands }, name: 'Spotify · mais ouvidos' }
}

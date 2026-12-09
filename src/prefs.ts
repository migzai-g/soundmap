import { useMemo, useSyncExternalStore } from 'react'
import { currentUserId } from './store'

// Gêneros escolhidos no primeiro acesso (ou depois, em explorar > gêneros). Ficam só neste navegador, por conta:
// não há coluna para isso no banco e o backend não é alterado.
// tag = nome usado na busca do MusicBrainz; label = como aparece na tela.
export const GENRES: { tag: string; label: string }[] = [
  { tag: 'rap', label: 'rap' }, { tag: 'hip hop', label: 'hip-hop' }, { tag: 'rock', label: 'rock' }, { tag: 'indie', label: 'indie' },
  { tag: 'jazz', label: 'jazz' }, { tag: 'electronic', label: 'eletrônica' }, { tag: 'r&b', label: 'R&B' }, { tag: 'mpb', label: 'MPB' },
  { tag: 'samba', label: 'samba' }, { tag: 'bossa nova', label: 'bossa nova' }, { tag: 'pop', label: 'pop' }, { tag: 'metal', label: 'metal' },
  { tag: 'punk', label: 'punk' }, { tag: 'post-punk', label: 'pós-punk' }, { tag: 'shoegaze', label: 'shoegaze' }, { tag: 'folk', label: 'folk' },
  { tag: 'soul', label: 'soul' }, { tag: 'funk', label: 'funk' }, { tag: 'blues', label: 'blues' }, { tag: 'reggae', label: 'reggae' },
  { tag: 'classical', label: 'clássica' }, { tag: 'ambient', label: 'ambient' }, { tag: 'house', label: 'house' }, { tag: 'techno', label: 'techno' },
]
export const genreLabel = (tag: string) => GENRES.find(g => g.tag === tag)?.label || tag

export type PrefStatus = 'unset' | 'set' | 'skipped'
export interface GenrePrefs { status: PrefStatus; genres: string[] }

const EV = 'soundmap:genres'
const key = () => 'soundmap:genres:' + (currentUserId() || '')
const mem = new Map<string, string>() // se o navegador bloquear o localStorage, vale até fechar a aba
const read = () => { try { return localStorage.getItem(key()) ?? mem.get(key()) ?? '' } catch { return mem.get(key()) ?? '' } }
function write(p: GenrePrefs) {
  const v = JSON.stringify(p)
  mem.set(key(), v)
  try { localStorage.setItem(key(), v) } catch { /* sem armazenamento: fica em memória */ }
  dispatchEvent(new Event(EV))
}
const subscribe = (f: () => void) => { addEventListener(EV, f); addEventListener('storage', f); return () => { removeEventListener(EV, f); removeEventListener('storage', f) } }

export function usePrefs(): GenrePrefs {
  const raw = useSyncExternalStore(subscribe, read)
  return useMemo(() => {
    try {
      const j = JSON.parse(raw || 'null')
      if (j && (j.status === 'set' || j.status === 'skipped') && Array.isArray(j.genres)) return { status: j.status, genres: j.genres.filter((g: unknown) => typeof g === 'string') }
    } catch { /* valor inválido: trata como não escolhido */ }
    return { status: 'unset', genres: [] }
  }, [raw])
}
export const saveGenres = (genres: string[]) => write({ status: 'set', genres })
export const skipGenres = () => write({ status: 'skipped', genres: [] })

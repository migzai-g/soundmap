import { search, type Hit } from './api'
import { best, cleanAlbum } from './csv'

// Dez discos de gêneros e épocas diferentes, para a primeira visita não cair numa tela vazia.
// Só guardamos artista e título: o MusicBrainz resolve o identificador na hora (e o resultado fica em cache).
export const STARTER: { artist: string; title: string }[] = [
  { artist: 'Pink Floyd', title: 'The Dark Side of the Moon' },
  { artist: 'The Beatles', title: 'Abbey Road' },
  { artist: 'Miles Davis', title: 'Kind of Blue' },
  { artist: 'Marvin Gaye', title: "What's Going On" },
  { artist: 'Caetano Veloso', title: 'Transa' },
  { artist: 'Michael Jackson', title: 'Thriller' },
  { artist: 'Nirvana', title: 'Nevermind' },
  { artist: 'Radiohead', title: 'OK Computer' },
  { artist: 'Daft Punk', title: 'Discovery' },
  { artist: 'Kendrick Lamar', title: 'To Pimp a Butterfly' },
]

const esc = (s: string) => s.replace(/[\\"]/g, '\\$&')
// Procura um álbum pelo artista e título. Se vários artistas vierem juntos ("A, B"), tenta de novo só com o primeiro.
export async function resolveAlbum(artist: string, title: string, signal?: AbortSignal): Promise<Hit | null> {
  const first = artist.split(/\s*(?:,|&|\sfeat\.?\s|\sand\s)\s*/i)[0]
  const names = first && first !== artist ? [artist, first] : [artist]
  for (const a of names) {
    const hits = await search(`releasegroup:"${esc(cleanAlbum(title))}" AND artist:"${esc(a)}"`, signal)
    const h = best(hits, a, title)
    if (h) return h
  }
  return null
}

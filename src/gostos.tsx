import { useEffect, useState } from 'react'
import { genreAlbums, type Hit } from './api'
import { GENRES, genreLabel, usePrefs, saveGenres, skipGenres } from './prefs'
import { HitGrid } from './views'

function Picker({ value, onChange }: { value: string[]; onChange: (g: string[]) => void }) {
  // ao marcar, já começa a buscar o gênero (resultado fica em cache), para a próxima tela abrir sem esperar
  const toggle = (t: string) => { if (!value.includes(t)) genreAlbums(t).catch(() => { /* o erro aparece na tela do gênero */ }); onChange(value.includes(t) ? value.filter(x => x !== t) : [...value, t]) }
  return (
    <div className="genres" role="group" aria-label="Gêneros">
      {GENRES.map(g => <button key={g.tag} className={value.includes(g.tag) ? 'on' : ''} aria-pressed={value.includes(g.tag)} onClick={() => toggle(g.tag)}>{g.label}</button>)}
    </div>
  )
}

// Primeiro acesso: aparece no início enquanto a biblioteca está vazia e nada foi escolhido nem dispensado.
export function Welcome() {
  const [sel, setSel] = useState<string[]>([])
  return (
    <section className="hero welcome">
      <h1>Do que você gosta?</h1>
      <p className="dim">Escolha quantos gêneros quiser. Em seguida você vê álbuns e artistas desses gêneros para adicionar à biblioteca. Dá para mudar depois, em explorar, gêneros.</p>
      <Picker value={sel} onChange={setSel} />
      <div className="acts start-acts">
        <button className="on" disabled={!sel.length} onClick={() => { saveGenres(sel); location.hash = '/generos' }}>continuar{sel.length > 0 && ` (${sel.length})`}</button>
        <button className="ghost" onClick={skipGenres}>pular</button>
      </div>
      <p className="dim small">Prefere trazer o que já ouve? <a href="#/import" className="u">Importe um CSV</a> do Last.fm, Spotify ou Discogs.</p>
    </section>
  )
}

const PAGE = 12
// Álbuns do gênero (mesma fonte de "descobrir": MusicBrainz, ordenados por plays no ListenBrainz) e os artistas deles.
function Explore({ genre }: { genre: string }) {
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [err, setErr] = useState('')
  const [n, setN] = useState(PAGE)
  useEffect(() => {
    let live = true
    genreAlbums(genre).then(h => live && setHits(h), e => live && setErr(e instanceof Error ? e.message : 'Erro inesperado.'))
    return () => { live = false }
  }, [genre])
  if (err) return <p className="err">{err}</p>
  if (!hits) return <p className="dim">Buscando no MusicBrainz...</p>
  if (!hits.length) return <p className="empty">Nenhum álbum encontrado para {genreLabel(genre)}.</p>
  const artists = new Map<string, Hit>()
  for (const h of hits) if (!artists.has(h.artist)) artists.set(h.artist, h)
  return (
    <>
      <h2>Artistas</h2>
      <ul className="rel">{[...artists.values()].slice(0, 12).map(h => <li key={h.artist}><a href={'#/by/' + h.mbid}>{h.artist}<span>{h.title}{h.year ? `, ${h.year}` : ''}</span></a></li>)}</ul>
      <h2>Álbuns</h2>
      <HitGrid hits={hits.slice(0, n)} />
      {n < hits.length && <div className="acts start-acts"><button onClick={() => setN(n + PAGE)}>ver mais</button></div>}
    </>
  )
}

// Explorar > gêneros: escolher ou trocar os gêneros a qualquer momento e navegar pelos álbuns de cada um.
export function Genres() {
  const p = usePrefs()
  const [cur, setCur] = useState('')
  const active = p.genres.includes(cur) ? cur : p.genres[0]
  return (
    <>
      <h1>Gêneros</h1>
      <p className="dim">Seus gêneros ficam salvos neste navegador. Toque para marcar ou desmarcar.</p>
      <Picker value={p.genres} onChange={saveGenres} />
      {!p.genres.length && <p className="empty">Marque ao menos um gênero para ver álbuns e artistas.</p>}
      {active && <>
        <div className="tabs" role="group" aria-label="Gênero em exibição">
          {p.genres.map(g => <button key={g} className={g === active ? 'on' : ''} aria-pressed={g === active} onClick={() => setCur(g)}>{genreLabel(g)}</button>)}
        </div>
        <Explore key={active} genre={active} />
      </>}
    </>
  )
}

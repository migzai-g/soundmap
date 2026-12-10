import { useEffect, useMemo, useState } from 'react'
import { search, searchCached, details, prefetchDetails, normQuery, isAbort, fmt, listenLinks, type Hit, type Details } from './api'
import { useAlbums, add, find, setStatus, patch, remove, move, renameTag, cleanTag, exportJson, importJson, type Status, type Album } from './store'
import { Cover, Meta, Grid, SecHead, LABEL, fmtDate } from './ui'
import { listenRows } from './stats'
import { ArtistMatches, Credits, MoreByArtist } from './artist'
import { Personal } from './personal'
import { Starter } from './onboarding'
import { Welcome } from './gostos'
import { usePrefs } from './prefs'
import { SearchField } from './suggest'
import { ListMenu, ensureInLibrary } from './save'

function SearchBox() {
  const [v, setV] = useState('')
  return <SearchField value={v} onChange={setV} onSubmit={t => { if (normQuery(t)) location.hash = '/search?q=' + encodeURIComponent(normQuery(t)) }} />
}
export function Home() {
  const all = useAlbums()
  const prefs = usePrefs()
  // Decidido na entrada: quem chega com a biblioteca vazia vê as sugestões até dispensá-las, mesmo depois de adicionar o primeiro disco.
  const [intro, setIntro] = useState(() => all.length === 0)
  const n = (s: Status) => all.filter(a => a.status === s).length
  const recent = [...all].sort((a, b) => b.addedAt - a.addedAt).slice(0, 10)
  const now = all.filter(a => a.status === 'listening')
  const queue = all.filter(a => a.status === 'want').sort((a, b) => a.order - b.order).slice(0, 6)
  const rows = useMemo(() => listenRows(all).slice(0, 6), [all])
  const best = all.filter(a => (a.rating || 0) >= 4).sort((a, b) => (b.rating || 0) - (a.rating || 0) || b.addedAt - a.addedAt).slice(0, 5)
  const year = String(new Date().getFullYear())
  const plays = all.reduce((s, a) => s + a.listens.filter(l => l.date.startsWith(year)).length, 0)
  if (all.length === 0 && prefs.status === 'unset') return <Welcome />
  return (
    <>
      <section className="hero">
        <h1>Minha biblioteca de discos.</h1>
        {all.length === 0
          ? <p className="dim">Sua biblioteca está vazia. Busque um álbum, escolha entre as sugestões abaixo ou <a href="#/import" className="u">importe o que você já ouve</a> (CSV do Last.fm, Spotify ou Discogs).</p>
          : <p className="dim">{all.length} álbuns: {n('want')} para ouvir, {n('listening')} em andamento, {n('listened')} ouvidos.{plays > 0 && <> {plays} {plays === 1 ? 'audição' : 'audições'} em {year}. <a href="#/stats">ver estatísticas</a></>}</p>}
        <SearchBox />
      </section>
      {now.length > 0 && <section className="sec"><SecHead title="Ouvindo agora" /><Grid list={now} /></section>}
      {intro && <Starter onClose={() => setIntro(false)} />}
      {recent.length > 0 && <section className="sec"><SecHead title="Biblioteca" to="/library" more="ver toda a biblioteca" /><Grid list={recent} className="peek" /></section>}
      {!intro && recent.length === 0 && <p className="empty">Biblioteca vazia. Busque um álbum acima para começar.</p>}
      {(rows.length > 0 || queue.length > 0) && <div className="pair">
        {rows.length > 0 && <section className="sec"><SecHead title="Atividade recente" to="/history" more="ver histórico" />
          <ol className="lines">{rows.map(r => <li key={r.id}>
            <span className="dim">{fmtDate(r.date).slice(0, 5)}</span>
            <Meta a={r.album} />
          </li>)}</ol></section>}
        {queue.length > 0 && <section className="sec"><SecHead title="Na fila" to="/want" more="ver fila" />
          <ol className="lines">{queue.map((a, i) => <li key={a.mbid}>
            <span className="dim">{i + 1}</span>
            <Meta a={a} />
          </li>)}</ol></section>}
      </div>}
      {best.length > 0 && <section className="sec"><SecHead title="Destaques" to="/library" more="ver biblioteca" /><Grid list={best} className="best" /></section>}
      <footer className="foot">
        <span className="dim">Dados salvos na sua conta.</span>
        <a href="#/import" className="ghost u">importar de CSV</a>
        <button className="ghost" onClick={exportJson}>exportar backup</button>
        <label className="ghost">importar backup<input type="file" accept="application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} /></label>
      </footer>
    </>
  )
}

// onDismiss: quando existe (nas recomendações), cada capa ganha "dispensar": o álbum não volta a ser recomendado.
export function HitGrid({ hits, onDismiss }: { hits: (Hit & { why?: string })[]; onDismiss?: (h: Hit) => void }) {
  useAlbums()
  const [busy, setBusy] = useState<string | null>(null)
  async function addHit(h: Hit, s: Status) {
    setBusy(h.mbid)
    try { await ensureInLibrary(h, s) } finally { setBusy(null) }
  }
  return <div className="grid">{hits.map(h => {
    const own = find(h.mbid)
    return (
      <div key={h.mbid} className="item">
        <a href={'#/album/' + h.mbid} aria-label={h.title}><Cover {...h} /></a><Meta a={h} />
        {h.why && <span className="why">{h.why}</span>}
        <div className="itemacts">
          {own ? <span className="tag">{LABEL[own.status]}</span> : busy === h.mbid ? <span className="dim">importando...</span> :
            <div className="acts" onPointerEnter={e => { const x = prefetchDetails(h.mbid); e.currentTarget.addEventListener('pointerleave', x, { once: true }) }}
              onFocus={e => { const x = prefetchDetails(h.mbid); e.currentTarget.addEventListener('focusout', x, { once: true }) }}><button onClick={() => addHit(h, 'want')}>quero ouvir</button><button onClick={() => addHit(h, 'listened')}>já ouvi</button></div>}
          <div className="acts quiet">
            <ListMenu hit={h} />
            {onDismiss && !own && <button className="ghost" title="Não recomendar este álbum de novo" onClick={() => onDismiss(h)}>dispensar</button>}
          </div>
        </div>
      </div>
    )
  })}</div>
}

// Álbuns da biblioteca que combinam com o texto: aparecem na hora, sem esperar a rede.
function LibraryMatches({ q }: { q: string }) {
  const all = useAlbums()
  const t = q.toLowerCase()
  const hits = all.filter(a => `${a.title} ${a.artist}`.toLowerCase().includes(t)).slice(0, 6)
  if (!hits.length) return null
  return <><h2>Na biblioteca</h2><ul className="rel">{hits.map(a => <li key={a.mbid}><a href={'#/album/' + a.mbid}>{a.title}<span>{a.artist} · {LABEL[a.status]}</span></a></li>)}</ul></>
}

const MIN_Q = 2, DEBOUNCE = 300
// Busca ao digitar: espera o usuário parar (DEBOUNCE), cancela a consulta anterior que ainda estava na fila e atualiza o
// endereço sem criar entradas no histórico. Enter busca na hora. Resultados já em cache aparecem sem esperar; enquanto os
// novos não chegam, os anteriores ficam na tela, apagados, em vez de sumir.
export function Search({ q }: { q: string }) {
  const [v, setV] = useState(q)
  const [cur, setCur] = useState(normQuery(q))
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  function commit(text: string) {
    const n = normQuery(text)
    setCur(n)
    const url = '#/search' + (n ? '?q=' + encodeURIComponent(n) : '')
    if (location.hash !== url) { history.replaceState(history.state, '', url); dispatchEvent(new Event('hashchange')) }
  }
  useEffect(() => { if (normQuery(q) !== cur) { setV(q); setCur(normQuery(q)) } }, [q]) // navegação externa para outra busca
  useEffect(() => {
    if (normQuery(v) === cur) return
    const t = setTimeout(() => commit(v), DEBOUNCE)
    return () => clearTimeout(t)
  }, [v])
  useEffect(() => {
    setErr('')
    if (cur.length < MIN_Q) { setHits(null); setLoading(false); return }
    const c = searchCached(cur)
    if (c) { setHits(c); setLoading(false); return }
    setLoading(true)
    const ac = new AbortController()
    search(cur, ac.signal).then(r => { if (!ac.signal.aborted) { setHits(r); setLoading(false) } },
      e => { if (!ac.signal.aborted && !isAbort(e)) { setHits(null); setLoading(false); setErr(e.message) } })
    return () => ac.abort()
  }, [cur])
  const waiting = normQuery(v) !== cur && normQuery(v).length >= MIN_Q
  return (
    <>
      <SearchField value={v} onChange={setV} onSubmit={commit} suggest={false} autoFocus={!q} />
      {cur.length < MIN_Q && <p className="empty">{v.trim() ? `Digite pelo menos ${MIN_Q} letras.` : 'Digite o nome de um álbum ou artista.'}</p>}
      {cur.length >= MIN_Q && <LibraryMatches q={cur} />}
      {cur.length >= MIN_Q && <ArtistMatches q={cur} />}
      {cur.length >= MIN_Q && !hits && !err && <p className="dim" role="status">Buscando no MusicBrainz...</p>}
      {err && <p className="err">{err}</p>}
      {hits && !hits.length && !loading && <p className="empty">Nenhum álbum encontrado para "{cur}".</p>}
      {hits && !!hits.length && <h2>Álbuns</h2>}
      {hits && <div className={waiting || loading ? 'stale' : ''}><HitGrid hits={hits} /></div>}
    </>
  )
}

export function Library({ tag }: { tag: string }) {
  const all = useAlbums()
  const [f, setF] = useState<Status | 'all'>('all')
  const [t, setT] = useState('')
  const tags = new Map<string, number>()
  all.forEach(a => a.tags.forEach(x => tags.set(x, (tags.get(x) || 0) + 1)))
  const list = all.filter(a => (f === 'all' || a.status === f) && (!tag || a.tags.includes(tag)) &&
    `${a.title} ${a.artist} ${a.genres.join(' ')} ${a.tags.join(' ')}`.toLowerCase().includes(t.toLowerCase())).sort((a, b) => b.addedAt - a.addedAt)
  return (
    <>
      <h1>Biblioteca</h1>
      <div className="tabs" role="group" aria-label="Estado">
        {(['all', 'want', 'listening', 'listened'] as const).map(s =>
          <button key={s} className={f === s ? 'on' : ''} aria-pressed={f === s} onClick={() => setF(s)}>{s === 'all' ? 'todos' : LABEL[s]} <span className="dim">{s === 'all' ? all.length : all.filter(a => a.status === s).length}</span></button>)}
      </div>
      <input className="find" value={t} onChange={e => setT(e.target.value)} placeholder="filtrar por título, artista, gênero ou tag" aria-label="Filtrar biblioteca" />
      {tags.size > 0 && <details className="tagbox" open={!!tag}>
        <summary>tags <span className="dim">{tags.size}</span></summary>
        <div className="chips" aria-label="Tags">
          <a href="#/library" className={'chip' + (!tag ? ' on' : '')}>todas as tags</a>
          {[...tags.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([x, n]) =>
            <a key={x} href={'#/library?tag=' + encodeURIComponent(x)} className={'chip' + (tag === x ? ' on' : '')}>{x} <span className="dim">{n}</span></a>)}
        </div>
      </details>}
      {tag && <div className="filters">
        <span className="dim">tag "{tag}"</span>
        <button onClick={() => { const n = prompt(`Renomear a tag "${tag}" em todos os álbuns (use um nome já existente para unir):`, tag); if (n !== null && n.trim()) { renameTag(tag, n); location.hash = '/library?tag=' + encodeURIComponent(cleanTag(n)) } }}>renomear</button>
        <button className="ghost" onClick={() => { if (confirm(`Apagar a tag "${tag}" de todos os álbuns?`)) { renameTag(tag, ''); location.hash = '/library' } }}>apagar tag</button>
      </div>}
      <Grid list={list} />
    </>
  )
}

export function Want() {
  const q = useAlbums().filter(a => a.status === 'want').sort((a, b) => a.order - b.order)
  return (
    <>
      <h1>Quero ouvir</h1>
      {!q.length && <p className="empty">A fila está vazia. Adicione álbuns pela busca.</p>}
      <ol className="queue">{q.map((a, i) =>
        <li key={a.mbid}>
          <a href={'#/album/' + a.mbid} className="qcover"><Cover {...a} /></a>
          <div className="qinfo"><Meta a={a} /><span className="dim">{a.genres.join(', ')}</span></div>
          <div className="acts">
            <button disabled={i === 0} onClick={() => move(a.mbid, -1)} aria-label="Subir">subir</button>
            <button disabled={i === q.length - 1} onClick={() => move(a.mbid, 1)} aria-label="Descer">descer</button>
            <button onClick={() => setStatus(a.mbid, 'listened')}>ouvido</button>
            <button className="ghost" onClick={() => confirm(`Remover "${a.title}"?`) && remove(a.mbid)}>remover</button>
          </div>
        </li>)}</ol>
    </>
  )
}

export function AlbumPage({ mbid }: { mbid: string }) {
  useAlbums()
  const own = find(mbid)
  const [d, setD] = useState<Details | null>(null)
  const [err, setErr] = useState('')
  const needs = !own || !own.tracks.length
  // álbuns salvos antes não têm o id das gravações: busca só para os links, sem alterar o que está salvo
  const noIds = !needs && own!.tracks.some(t => !t.id)
  useEffect(() => {
    if (noIds) { details(mbid).then(setD).catch(() => { /* faixas continuam visíveis, sem link */ }); return }
    if (!needs) return
    details(mbid).then(r => { setD(r); if (own && r.tracks.length) patch(mbid, { genres: r.genres, tracks: r.tracks, year: own.year || r.year }) }).catch(e => setErr(e.message))
  }, [mbid])
  const a = own || d
  if (!a) return err ? <p className="err">{err}</p> : <p className="dim">Carregando...</p>
  const tracks = own?.tracks.length ? own.tracks : d?.tracks || []
  const genres = own?.genres.length ? own.genres : d?.genres || []
  const idOf = (t: { n: number; title: string; id?: string }) => t.id
    || (d?.tracks.find(x => x.n === t.n && x.title === t.title) || d?.tracks.find(x => x.title === t.title))?.id
  return (
    <>
    <article className="album">
      <Cover mbid={mbid} title={a.title} artist={a.artist} size={500} />
      <div className="ainfo">
        <h1>{a.title}</h1>
        <p className="artist"><Credits rg={mbid} fallback={a.artist} /></p>
        <p className="dim">{[a.year, genres.join(', ')].filter(Boolean).join(' / ') || 'Sem gêneros cadastrados'}</p>
        {own ? (
          <div className="filters">
            {(['want', 'listening', 'listened'] as const).map(s => <button key={s} className={own.status === s ? 'on' : ''} onClick={() => setStatus(mbid, s)}>{LABEL[s]}</button>)}
            <button className="ghost" onClick={() => { if (confirm(`Remover "${a.title}" da biblioteca? Suas notas, tags e audições deste álbum também serão apagadas.`)) { remove(mbid); location.hash = '/library' } }}>remover</button>
          </div>
        ) : (
          <div className="acts">
            <button onClick={() => add({ mbid, title: a.title, artist: a.artist, year: a.year, genres, tracks }, 'want')}>quero ouvir</button>
            <button onClick={() => add({ mbid, title: a.title, artist: a.artist, year: a.year, genres, tracks }, 'listened')}>já ouvi</button>
            <ListMenu hit={{ mbid, title: a.title, artist: a.artist, year: a.year }} />
          </div>
        )}
        {own?.listenedOn && <p className="dim">Última audição em {fmtDate(own.listenedOn)}.</p>}
        {own && <Personal a={own} />}
        <h2>Ouvir</h2>
        <p className="links">{listenLinks(a.title, a.artist).map(([n, u]) => <a key={n} href={u} target="_blank" rel="noreferrer">{n}</a>)}</p>
        <h2>Faixas</h2>
        {err && <p className="err">{err}</p>}
        {tracks.length ? <ol className="tracks">{tracks.map(t => <li key={t.n}><span className="dim">{t.n}</span>{idOf(t) ? <a href={`#/track/${idOf(t)}?rg=${mbid}`}>{t.title}</a> : <span>{t.title}</span>}<span className="dim">{fmt(t.ms)}</span></li>)}</ol>
          : !err && needs ? <p className="dim">Buscando faixas...</p> : <p className="empty">Tracklist indisponível no MusicBrainz.</p>}
      </div>
    </article>
    <MoreByArtist rg={mbid} />
    </>
  )
}

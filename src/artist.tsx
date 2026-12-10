import { useEffect, useState, type DependencyList } from 'react'
import { similarArtists, genreAlbums, listenLinks, fmt, lbToken, setLbToken, NEEDS_TOKEN } from './api'
import {
  albumCredits, searchArtists, artistInfo, type ArtistHit, artistMedia, discography, mainReleases, topTracks, trackInfo, lyricsLinks, KINDS,
  type Release, type Link, type Credit,
} from './info'
import { similarAlbums, knownFilter, pick, nameKeys, type Rec } from './recommend'
import { useAlbums } from './store'
import { Cover, Grid, artistHref, fmtDate } from './ui'
import { HitGrid } from './views'

function useLoad<T>(fn: () => Promise<T> | null, deps: DependencyList) {
  const [s, set] = useState<{ data?: T; err?: string; busy: boolean }>({ busy: true })
  useEffect(() => {
    let live = true
    const p = fn()
    set({ busy: !!p })
    p?.then(data => live && set({ data, busy: false }), e => live && set({ err: e instanceof Error ? e.message : 'Erro inesperado.', busy: false }))
    return () => { live = false }
  }, deps)
  return s
}
const Status = ({ s }: { s: { err?: string; busy: boolean } }) =>
  s.err ? <p className="err">{s.err}</p> : s.busy ? <p className="dim">Buscando...</p> : null
const Links = ({ list }: { list: Link[] }) =>
  <p className="links">{list.map(([n, u]) => <a key={n + u} href={u} target="_blank" rel="noreferrer">{n}</a>)}</p>
// Links cadastrados no MusicBrainz primeiro; para os demais serviços, uma busca pelo nome.
function Listen({ direct, search }: { direct: Link[]; search: string[][] }) {
  const rest = (search as Link[]).filter(([n]) => !direct.some(d => d[0] === n))
  return <>
    {!!direct.length && <Links list={direct} />}
    {!!rest.length && <div className="searchin"><span className="dim">{direct.length ? 'buscar também em' : 'buscar em'}</span><Links list={rest} /></div>}
  </>
}

export function TokenBox({ show }: { show: boolean }) {
  const [v, setV] = useState('')
  const has = !!lbToken()
  if (!show) return null
  return (
    <div className="token">
      <p className="dim">{NEEDS_TOKEN} Copie o seu em <a className="u" href="https://listenbrainz.org/settings/" target="_blank" rel="noreferrer">listenbrainz.org/settings</a> e cole aqui. Ele fica só neste navegador e não entra no backup.</p>
      <form className="inline" onSubmit={e => { e.preventDefault(); if (v.trim()) { setLbToken(v); location.reload() } }}>
        <input type="password" value={v} onChange={e => setV(e.target.value)} placeholder="token do ListenBrainz" aria-label="Token do ListenBrainz" autoComplete="off" />
        <button>salvar</button>
        {has && <button type="button" className="ghost" onClick={() => { setLbToken(''); location.reload() }}>apagar</button>}
      </form>
    </div>
  )
}

export function Credits({ rg, fallback }: { rg: string; fallback: string }) {
  const s = useLoad(() => albumCredits(rg), [rg])
  return s.data?.length ? <CreditLinks list={s.data} /> : <a href={'#/by/' + rg}>{fallback}</a>
}
const CreditLinks = ({ list }: { list: Credit[] }) =>
  <>{list.map(c => <span key={c.mbid}><a href={artistHref(c.mbid, c.name)}>{c.name}</a>{c.join}</span>)}</>

// Destino do clique num nome de artista da biblioteca.
export function ByAlbum({ rg }: { rg: string }) {
  const s = useLoad(() => albumCredits(rg), [rg])
  const one = s.data?.length === 1 ? s.data[0] : null
  useEffect(() => { if (one) location.replace(artistHref(one.mbid, one.name)) }, [one])
  if (!s.data) return <Status s={s} />
  if (!s.data.length) return <p className="empty">O MusicBrainz não informa o artista deste álbum.</p>
  if (one) return <p className="dim">Abrindo {one.name}...</p>
  return <><h1>Artistas deste álbum</h1><ul className="rel">{s.data.map(c => <li key={c.mbid}><a href={artistHref(c.mbid, c.name)}>{c.name}</a></li>)}</ul></>
}

// A lista anterior fica na tela, apagada, até a nova chegar. O título "Álbuns" que vem depois é de quem usa (a busca).
export function ArtistMatches({ q }: { q: string }) {
  const [data, setData] = useState<{ q: string; list: ArtistHit[] } | null>(null)
  useEffect(() => {
    const ac = new AbortController()
    searchArtists(q, ac.signal).then(list => !ac.signal.aborted && setData({ q, list }), () => { /* artistas são um complemento: falha não atrapalha a busca de álbuns */ })
    return () => ac.abort()
  }, [q])
  if (!data?.list.length) return null
  return <div className={data.q === q ? '' : 'stale'}><h2>Artistas</h2><ul className="rel">{data.list.map(a =>
    <li key={a.mbid}><a href={artistHref(a.mbid, a.name)}>{a.name}<span>{a.note}</span></a></li>)}</ul></div>
}

// Mais álbuns e EPs do artista do disco que está aberto, com atalho para a discografia completa.
export function MoreByArtist({ rg }: { rg: string }) {
  const s = useLoad(async () => {
    const c = (await albumCredits(rg))[0]
    if (!c) return null
    return { c, list: (await mainReleases(c.mbid)).filter(r => r.mbid !== rg).slice(0, 6) }
  }, [rg])
  const d = s.data
  if (!d?.list.length) return null // é um complemento: sem dados ou com erro, a página do álbum segue sem ele
  return <>
    <h2>Mais de {d.c.name}</h2>
    <HitGrid hits={d.list} />
    <p className="more"><a className="u" href={artistHref(d.c.mbid, d.c.name)}>ver a discografia completa</a></p>
  </>
}

function Similar({ mbid }: { mbid: string }) {
  const s = useLoad(() => similarArtists(mbid), [mbid])
  return <>
    <h2>Artistas semelhantes</h2>
    <Status s={s} />
    {s.data && (s.data.length
      ? <ul className="rel">{s.data.slice(0, 12).map(a => <li key={a.mbid}><a href={artistHref(a.mbid, a.name)}>{a.name}</a></li>)}</ul>
      : <p className="empty">O ListenBrainz não tem artistas semelhantes para este.</p>)}
  </>
}

function RelatedAlbums({ mbid, name, genre }: { mbid: string; name: string; genre?: string }) {
  const lib = useAlbums()
  const s = useLoad(async () => {
    // 1) álbuns mais ouvidos de artistas semelhantes (precisa do token); 2) senão, álbuns do mesmo gênero.
    let token = false
    try {
      const sim = await similarArtists(mbid)
      const list = await similarAlbums(sim.slice(0, 6).map(a => ({ ...a, via: [name] })))
      if (list.length) return { list, token }
    } catch (e) { if (e instanceof Error && /token/.test(e.message)) token = true; else if (!genre) throw e }
    const list: Rec[] = genre ? (await genreAlbums(genre)).filter(h => !nameKeys(h.artist).some(k => nameKeys(name).includes(k))).map(h => ({ ...h, why: `gênero: ${genre}` })) : []
    return { list, token }
  }, [mbid, genre])
  const list = s.data && pick(s.data.list, knownFilter(lib), new Set(), 2, 6)
  return <>
    <h2>Álbuns relacionados</h2>
    <Status s={s} />
    {s.data?.token && <p className="dim">Com o token do ListenBrainz (campo em músicas populares), esta lista passa a usar álbuns de artistas semelhantes.</p>}
    {list && (list.length ? <HitGrid hits={list} /> : <p className="empty">Nenhum álbum relacionado fora da sua biblioteca.</p>)}
  </>
}

function Popular({ mbid }: { mbid: string }) {
  const s = useLoad(() => topTracks(mbid), [mbid])
  return <>
    <h2>Músicas mais populares</h2>
    {s.err && /token/.test(s.err) ? <TokenBox show /> : <Status s={s} />}
    {s.data && (s.data.length ? <>
      <ol className="top-tracks">{s.data.map(t => <li key={t.id}>
        <span className="thumb">{t.cover && <img src={t.cover} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none' }} />}</span>
        <span className="qinfo"><a href={'#/track/' + t.id}>{t.title}</a><span className="dim">{t.album}</span></span>
        <span className="dim">{t.plays.toLocaleString('pt-BR')} plays</span>
        <span className="dim">{fmt(t.ms)}</span>
      </li>)}</ol>
      <p className="dim">Contagem global de reproduções enviadas ao ListenBrainz. Não são as suas audições.</p>
    </> : <p className="empty">O ListenBrainz não tem reproduções registradas para este artista.</p>)}
  </>
}

function Discography({ mbid }: { mbid: string }) {
  const [list, setList] = useState<Release[]>([])
  const [total, setTotal] = useState(0)
  const [next, setNext] = useState(0)
  const [goal, setGoal] = useState(300) // até 3 consultas automáticas; o resto sob pedido
  const [err, setErr] = useState('')
  const [kind, setKind] = useState('')
  const [newest, setNewest] = useState(true)
  const [shown, setShown] = useState(18)
  const loading = !err && (next === 0 || (next < total && next < goal))
  useEffect(() => {
    if (!loading) return
    let live = true
    discography(mbid, next).then(p => {
      if (!live) return
      setList(l => [...l, ...p.list]); setTotal(p.total); setNext(p.list.length ? next + 100 : Infinity)
    }, e => live && setErr(e.message))
    return () => { live = false }
  }, [mbid, next, loading])
  const kinds = KINDS.filter(k => list.some(r => r.type === k))
  const cur = kinds.includes(kind) ? kind : kinds[0]
  // sem data fica sempre no fim, em qualquer ordem
  const items = list.filter(r => r.type === cur).sort((a, b) => !a.date || !b.date ? Number(!a.date) - Number(!b.date) : (newest ? -1 : 1) * a.date.localeCompare(b.date))
  return <>
    <h2>Discografia {total > 0 && <span>({Math.min(list.length, total)} de {total})</span>}</h2>
    {!!kinds.length && <div className="filters">{kinds.map(k =>
      <button key={k} className={cur === k ? 'on' : ''} onClick={() => { setKind(k); setShown(18) }}>{k} ({list.filter(r => r.type === k).length})</button>)}
      <button className="ghost" onClick={() => setNewest(n => !n)}>{newest ? 'mais antigos primeiro' : 'mais recentes primeiro'}</button></div>}
    <HitGrid hits={items.slice(0, shown)} />
    {loading && <p className="dim">Buscando no MusicBrainz...</p>}
    {err && <p className="err">{err} <button onClick={() => setErr('')}>tentar de novo</button></p>}
    {!loading && !err && !list.length && <p className="empty">Nenhum lançamento cadastrado no MusicBrainz.</p>}
    <div className="acts more">
      {items.length > shown && <button onClick={() => setShown(shown + 36)}>mostrar mais {cur}</button>}
      {!loading && !err && next < total && <button onClick={() => setGoal(next + 300)}>carregar o restante da discografia</button>}
    </div>
  </>
}

export function ArtistPage({ mbid, name }: { mbid: string; name: string }) {
  const lib = useAlbums()
  const info = useLoad(() => artistInfo(mbid), [mbid])
  const wd = info.data?.wikidata
  const media = useLoad(() => wd ? artistMedia(wd) : null, [wd])
  const [broken, setBroken] = useState(false)
  const i = info.data, title = i?.name || name || 'Artista'
  const photo = broken ? null : media.data?.photo, bio = media.data?.bio
  const keys = nameKeys(title)
  const mine = i || name ? lib.filter(a => nameKeys(a.artist).some(k => keys.includes(k))) : []
  return (
    <>
      <header className="ahead">
        <figure>
          <div className="photo">{photo ? <img src={photo.src} alt={`Foto de ${title}`} onError={() => setBroken(true)} />
            : <span aria-hidden="true">{title.slice(0, 1)}</span>}</div>
          {photo && <figcaption className="dim">Foto: <a className="u" href={photo.page} target="_blank" rel="noreferrer">{photo.author}, {photo.license}</a>, Wikimedia Commons</figcaption>}
        </figure>
        <div>
          <h1>{title}</h1>
          {i && <p className="dim">{[i.note, ...i.facts].filter(Boolean).join(' / ')}</p>}
          <Status s={info} />
          {!!i?.genres.length && <div className="chips">{i.genres.map(g => <span key={g} className="chip">{g}</span>)}</div>}
          {bio ? <>
            <p className="bio">{bio.text}</p>
            <p className="dim">Texto da <a className="u" href={bio.url} target="_blank" rel="noreferrer">Wikipédia{bio.lang === 'en' ? ' em inglês' : ''}</a>, licença CC BY-SA 4.0.</p>
          </> : media.err ? <p className="err">Biografia e foto indisponíveis: {media.err}</p>
            : i && !media.busy && <p className="dim">Sem biografia disponível.</p>}
          <h2>Ouvir</h2>
          <Listen direct={i?.links || []} search={listenLinks('', title).map(([n, u]) => [n, u.replace('&item_type=a', '&item_type=b')])} />
        </div>
      </header>
      {!!mine.length && <><h2>Na sua biblioteca</h2><Grid list={mine} /></>}
      <Popular mbid={mbid} />
      <Discography mbid={mbid} />
      <Similar mbid={mbid} />
      {i && <RelatedAlbums mbid={mbid} name={i.name} genre={i.genres[0]} />}
      <p className="foot dim">Dados: MusicBrainz, ListenBrainz, Cover Art Archive, Wikidata, Wikipédia e Wikimedia Commons.</p>
    </>
  )
}

export function TrackPage({ mbid, rg }: { mbid: string; rg: string }) {
  const s = useLoad(() => trackInfo(mbid, rg), [mbid, rg])
  const t = s.data
  const ly = useLoad(() => t ? Promise.all(t.works.slice(0, 2).map(lyricsLinks)).then(x => x.flat()) : null, [t])
  if (!t) return <Status s={s} />
  const date = t.date && (t.date.length === 10 ? fmtDate(t.date) : t.date.split('-').reverse().join('/'))
  return (
    <>
      <article className="album">
        {t.album ? <a href={'#/album/' + t.album.mbid} aria-label={t.album.title}><Cover mbid={t.album.mbid} title={t.album.title} artist={t.artist} /></a>
          : <div className="cover" />}
        <div className="ainfo">
          <h1>{t.title}</h1>
          <p className="artist"><CreditLinks list={t.credits} /></p>
          <dl className="facts">
            <dt>álbum</dt><dd>{t.album ? <a className="u" href={'#/album/' + t.album.mbid}>{t.album.title}</a> : 'não informado'}</dd>
            <dt>duração</dt><dd>{fmt(t.ms) || 'não informada'}</dd>
            <dt>primeiro lançamento</dt><dd>{date || 'não informado'}</dd>
            {!!t.genres.length && <><dt>gêneros</dt><dd>{t.genres.join(', ')}</dd></>}
          </dl>
          <h2>Ouvir</h2>
          <Listen direct={t.links} search={listenLinks(t.title, t.artist, 't')} />
          <h2>Letra</h2>
          <Status s={ly} />
          {ly.data && (ly.data.length
            ? <><p className="dim">O soundmap não reproduz letras. Páginas cadastradas no MusicBrainz:</p><Links list={ly.data} /></>
            : <p className="empty">Nenhuma página de letra cadastrada para esta música.</p>)}
        </div>
      </article>
      {t.credits[0] && <Similar mbid={t.credits[0].mbid} />}
      <p className="foot dim">Dados: MusicBrainz, ListenBrainz e Cover Art Archive. <a className="u" href={`https://musicbrainz.org/recording/${mbid}`} target="_blank" rel="noreferrer">Ver no MusicBrainz</a></p>
    </>
  )
}

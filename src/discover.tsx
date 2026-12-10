import { useEffect, useMemo, useRef, useState } from 'react'
import { artistOf, type Hit } from './api'
import { related, similarAlbums, byGenre, outsideComfort, profile, knownFilter, pick, type Rec, type Related, type Group } from './recommend'
import { recentReleases, randomFinds, order, prepare, artistBase, similarBase, recencyBase, randomBase, byPosition, type Ctx, type Dated } from './finds'
import { useAlbums } from './store'
import { usePrefs, genreLabel } from './prefs'
import { markSeen, seenCounts, useHidden, hide, restoreHidden } from './seen'
import { artistHref, SecHead } from './ui'
import { HitGrid } from './views'
import { TokenBox } from './artist'

type K = 'related' | 'similar' | 'recent' | 'genre' | 'random' | 'outside'
interface R { similar?: Rec[]; recent?: Dated[]; genre?: Group[]; random?: Rec[]; outside?: Rec[]; err: Partial<Record<K, string>> }

const msg = (e: unknown) => e instanceof Error ? e.message : 'Erro inesperado.'
const human = (l: string[]) => l.length > 1 ? `${l.slice(0, -1).join(', ')} e ${l[l.length - 1]}` : l[0] || ''

// Fica true quando o elemento chega perto da tela e nunca volta a false. As seções só pedem dados quando vão ser vistas:
// a fila do MusicBrainz atende uma consulta por segundo e não deve gastar tempo com o que está lá embaixo.
function useNear<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const el = ref.current
    if (near || !el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNear(true); io.disconnect() } }, { rootMargin: '500px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  return [ref, near] as const
}

export function Discover() {
  const lib = useAlbums()
  const prefs = usePrefs()
  const hidden = useHidden()
  const snap = useRef(lib) // as recomendações partem da biblioteca ao abrir a página; adicionar um álbum só o tira da lista
  // Foto do que já foi visto e um seed por visita: a ordem não muda enquanto a página está aberta, mas muda de uma visita para outra.
  const ctx = useRef<Ctx>({ seen: seenCounts(), seed: Math.floor(Math.random() * 2 ** 31) })
  const p = useMemo(() => profile(snap.current, prefs.genres), [prefs.genres])
  // "Já na biblioteca" vale no instante em que a página abre: quem guarda uma recomendação continua vendo o cartão (agora com a
  // etiqueta de status e o menu de coleções) em vez de ele sumir no meio do gesto. Na próxima visita ela já não aparece.
  const known = useMemo(() => knownFilter(snap.current), [])
  const skip = (h: Hit) => known(h) || hidden.has(h.mbid)
  const taste = p.seeds.length > 0 || p.genres.length > 0
  const genres = useMemo(() => [...p.allGenres].slice(0, 8), [p])

  const [rel, setRel] = useState<Related[] | null>(null)
  const [r, setR] = useState<R>({ err: {} })
  const [roll, setRoll] = useState(0)
  const upd = (x: Partial<R>) => setR(o => ({ ...o, ...x, err: { ...o.err, ...x.err } }))
  const [forYouRef, nearForYou] = useNear<HTMLElement>(), [recentRef, nearRecent] = useNear<HTMLElement>()
  const [genreRef, nearGenre] = useNear<HTMLElement>(), [randomRef, nearRandom] = useNear<HTMLElement>(), [outsideRef, nearOutside] = useNear<HTMLElement>()

  // Artistas parecidos, normalizados e na ordem preferida: os menos óbvios e menos vistos sobem.
  const ranked = useMemo(() => rel && order(prepare(rel), artistBase, ctx.current), [rel])
  const relDone = !p.seeds.length || !!rel || !!r.err.related

  useEffect(() => {
    if (!p.seeds.length) return
    let live = true
    related(p).then(x => live && setRel(x), e => live && upd({ err: { related: msg(e), similar: msg(e), outside: msg(e) } }))
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (!ranked || !nearForYou) return
    let live = true
    similarAlbums(ranked, 10, 4).then(v => live && upd({ similar: v }), e => live && upd({ err: { similar: msg(e) } }))
    return () => { live = false }
  }, [ranked, nearForYou])
  useEffect(() => {
    if (!nearRecent || !relDone || !taste) return
    let live = true
    ;(async () => {
      const seeds = (await Promise.all(p.seeds.map(s => artistOf(s.rg).then(a => a.mbid, () => '')))).filter(Boolean)
      return recentReleases([...new Set([...seeds, ...(ranked || []).slice(0, 20).map(a => a.mbid)])], p.genres)
    })().then(v => live && upd({ recent: v }), e => live && upd({ err: { recent: msg(e) } }))
    return () => { live = false }
  }, [nearRecent, relDone])
  useEffect(() => {
    if (!nearGenre || !p.genres.length) return
    let live = true
    byGenre(p).then(v => live && upd({ genre: v }), e => live && upd({ err: { genre: msg(e) } }))
    return () => { live = false }
  }, [nearGenre])
  useEffect(() => {
    if (!nearRandom || !genres.length) return
    let live = true
    randomFinds(genres, ctx.current.seed + roll * 7919).then(v => live && upd({ random: v }), e => live && upd({ err: { random: msg(e) } }))
    return () => { live = false }
  }, [nearRandom, roll])
  useEffect(() => {
    if (!rel || !nearOutside) return
    let live = true
    outsideComfort(rel, p).then(v => live && upd({ outside: v }), e => live && upd({ err: { outside: msg(e) } }))
    return () => { live = false }
  }, [rel, nearOutside])

  // O que aparece, na ordem das seções; `used` impede o mesmo álbum de aparecer em duas seções.
  const c = ctx.current, used = new Set<string>()
  const artists = ranked?.slice(0, 12)
  const similar = r.similar && pick(order(r.similar, similarBase, c), skip, used, 2, 12)
  const recent = r.recent && pick(order(r.recent, recencyBase(), c), skip, used, 2, 12)
  const genre = r.genre?.map(g => ({ title: g.title, albums: pick(order(g.albums, byPosition(g.albums.length), c), skip, used, 2, 6) }))
  const random = r.random && pick(order(r.random, randomBase, c), skip, used, 1, 8)
  const outside = r.outside && pick(order(r.outside, () => 1, c), skip, used, 2, 8)

  // Registra como visto o que apareceu (uma vez por item nesta visita), para a próxima rodada trazer outras coisas.
  const marked = useRef(new Set<string>())
  const ids = [...(artists || []).map(a => a.mbid), ...[similar, recent, random, outside, ...(genre || []).map(g => g.albums)].flatMap(l => (l || []).map(h => h.mbid))]
  const sig = ids.join()
  useEffect(() => {
    const fresh = ids.filter(id => !marked.current.has(id))
    fresh.forEach(id => marked.current.add(id))
    markSeen(fresh)
  }, [sig])

  if (!taste) return <><h1>Descobrir</h1><p className="empty">Adicione álbuns à biblioteca ou <a href="#/generos" className="u">escolha seus gêneros</a> para receber recomendações.</p></>
  const Wait = ({ k, v }: { k: K; v: unknown }) => r.err[k] ? <p className="err">{r.err[k]}</p> : v ? null : <p className="dim" role="status">Buscando...</p>
  const needsToken = Object.values(r.err).some(e => /token/.test(e || ''))
  const dismiss = (h: Hit) => hide(h.mbid)
  return (
    <>
      <h1>Descobrir</h1>
      <p className="dim">
        {p.genres.length > 0 && <>Partindo de {human(p.genres.map(genreLabel))}. </>}
        Nada que já está na biblioteca aparece aqui; o que você já viu ou dispensou fica para trás. <a href="#/generos" className="u">ajustar gêneros</a>
      </p>
      <TokenBox show={needsToken} />

      {p.seeds.length > 0 && <section className="sec">
        <SecHead title="Artistas para conhecer" />
        <p className="dim note">Parecidos com o que você ouve, com preferência para os nomes menos óbvios.</p>
        <Wait k="related" v={artists} />
        {artists && !artists.length && <p className="empty">O ListenBrainz não tem artistas similares para os seus artistas.</p>}
        {!!artists?.length && <ul className="rel">{artists.map(a =>
          <li key={a.mbid}><a href={artistHref(a.mbid, a.name)}>{a.name}<span>parecido com {a.via.slice(0, 2).join(' e ')}</span></a></li>)}</ul>}
      </section>}

      {p.seeds.length > 0 && <section className="sec" ref={forYouRef}>
        <SecHead title="Para você" />
        <p className="dim note">Discos desses artistas. Os menos tocados e os que você ainda não viu aqui vêm primeiro.</p>
        <Wait k="similar" v={similar} />
        {similar && (similar.length ? <HitGrid hits={similar} onDismiss={dismiss} /> : <p className="empty">Nenhum álbum novo encontrado.</p>)}
      </section>}

      <section className="sec" ref={recentRef}>
        <SecHead title="Lançamentos recentes" />
        <p className="dim note">Álbuns e EPs dos últimos seis meses, de artistas ligados ao seu gosto.</p>
        <Wait k="recent" v={recent} />
        {recent && (recent.length ? <HitGrid hits={recent} onDismiss={dismiss} /> : <p className="empty">Nenhum lançamento recente encontrado para o seu gosto.</p>)}
      </section>

      {p.genres.length > 0 ? <>
        <section className="sec" ref={genreRef}>
          <SecHead title="Populares nos seus gêneros" />
          <p className="dim note">Os mais ouvidos de cada gênero no ListenBrainz. Sem o token, vale a votação de tags do MusicBrainz.</p>
          <Wait k="genre" v={genre} />
          {genre && !genre.some(g => g.albums.length) && <p className="empty">Nenhum álbum novo encontrado nesses gêneros.</p>}
          {genre?.map(g => g.albums.length > 0 && <div key={g.title}><h3 className="sub">{genreLabel(g.title)}</h3><HitGrid hits={g.albums} onDismiss={dismiss} /></div>)}
        </section>

        <section className="sec" ref={randomRef}>
          <SecHead title="Descobertas ao acaso" />
          <p className="dim note">Discos sorteados no fundo dos seus gêneros, onde moram os menos conhecidos.</p>
          <Wait k="random" v={random} />
          {random && (random.length ? <HitGrid hits={random} onDismiss={dismiss} /> : <p className="empty">Nada novo nesta rodada.</p>)}
          <div className="acts more">
            <button disabled={!random && !r.err.random} onClick={() => { upd({ random: undefined, err: { random: undefined } }); setRoll(n => n + 1) }}>sortear de novo</button>
          </div>
        </section>
      </> : <p className="dim">Os seus álbuns ainda não têm gêneros cadastrados. <a href="#/generos" className="u">Escolha alguns</a> para ver os populares de cada um e descobertas ao acaso.</p>}

      {p.seeds.length > 0 && <section className="sec" ref={outsideRef}>
        <SecHead title="Fora da sua zona de conforto" />
        <p className="dim note">Artistas ligados ao seu gosto, mas de gêneros que ainda não estão na sua biblioteca.</p>
        <Wait k="outside" v={outside} />
        {outside && (outside.length ? <HitGrid hits={outside} onDismiss={dismiss} /> : <p className="empty">Nenhum artista próximo ao seu gosto com gêneros novos foi encontrado.</p>)}
      </section>}

      {hidden.size > 0 && <p className="dim small">
        <button className="ghost" onClick={restoreHidden}>restaurar {hidden.size} {hidden.size === 1 ? 'dispensado' : 'dispensados'}</button>
      </p>}
    </>
  )
}

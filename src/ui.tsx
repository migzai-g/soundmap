import { useEffect, useRef, useState } from 'react'
import { coverUrl, cachedCover, findCover, sizedCover } from './api'
import { useAlbums, type Album, type Status } from './store'

export const LABEL: Record<Status, string> = { want: 'quero ouvir', listening: 'ouvindo', listened: 'ouvido' }
export const fmtDate = (d: string) => d.split('-').reverse().join('/')

// size: 250 nas grades (bem mais leve), 500 na página do álbum.
export function Cover(p: { mbid: string; title: string; artist: string; size?: 250 | 500 }) {
  return <CoverImg key={p.mbid + (p.size || 250)} {...p} size={p.size || 250} />
}
// 1) capa do release group (ou a que já deu certo antes, vinda do cache); 2) se falhar, busca de outra capa, só enquanto
// o componente está visível; 3) texto.
function CoverImg({ mbid, title, artist, size }: { mbid: string; title: string; artist: string; size: 250 | 500 }) {
  const full = useRef<string | null>(null) // URL no tamanho original, para tentar se a miniatura falhar
  const pick = (u: string | null) => { full.current = u; return u && size === 250 ? sizedCover(u, 250) : u }
  const [src, setSrc] = useState<string | null>(() => { const c = cachedCover(mbid); return pick(c === undefined ? coverUrl(mbid) : c) })
  const [searching, setSearching] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [visible, setVisible] = useState(typeof IntersectionObserver === 'undefined')
  const box = useRef<HTMLDivElement>(null), searched = useRef(false)
  useEffect(() => {
    const el = box.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  useEffect(() => {
    if (!searching || !visible) return
    const h = findCover(mbid)
    let live = true
    h.promise.then(u => { if (live && u !== undefined) { searched.current = true; setSearching(false); setLoaded(false); setSrc(pick(u)) } })
    return () => { live = false; h.release() }
  }, [searching, visible, mbid])
  function failed() {
    // miniatura que falhou: tenta o tamanho original antes de procurar outra capa
    if (full.current && src !== full.current) { const f = full.current; setLoaded(false); setSrc(f); return }
    setSrc(null)
    if (!searched.current) setSearching(true)
  }
  return (
    <div ref={box} className={'cover' + (searching || (src && !loaded) ? ' loading' : '')}>
      {src ? <img src={src} alt={`Capa de ${title}`} loading="lazy" decoding="async" onLoad={() => setLoaded(true)} onError={failed} />
        : searching ? null : <div className="nocover"><b>{title}</b><span>{artist}</span></div>}
    </div>
  )
}
export const artistHref = (mbid: string, name: string) => `#/artist/${mbid}?n=${encodeURIComponent(name)}`
// A biblioteca guarda só o nome do artista; o MBID é resolvido a partir do álbum quando o nome é clicado.
export const Meta = ({ a }: { a: { mbid: string; title: string; artist: string; year?: string } }) =>
  <div className="meta"><b><a href={'#/album/' + a.mbid}>{a.title}</a></b><span><a href={'#/by/' + a.mbid}>{a.artist}</a>{a.year ? `, ${a.year}` : ''}</span></div>

// Título de seção com um link opcional à direita (para a página completa).
export const SecHead = ({ title, to, more }: { title: string; to?: string; more?: string }) =>
  <div className="sechead"><h2>{title}</h2>{to && <a href={'#' + to}>{more || 'ver tudo'}</a>}</div>

export function Grid({ list, className = '' }: { list: Album[]; className?: string }) {
  if (!list.length) return <p className="empty">Nada por aqui ainda.</p>
  return <div className={'grid ' + className}>{list.map(a =>
    <div key={a.mbid} className="item"><a href={'#/album/' + a.mbid} aria-label={a.title}><Cover {...a} /></a><Meta a={a} /></div>)}</div>
}

// Barras horizontais de uma série só. O valor sempre aparece em texto; a barra é só reforço visual.
export function Bars({ items, unit = '' }: { items: { key: string; label: string; value: number; href?: string }[]; unit?: string }) {
  const max = Math.max(1, ...items.map(i => i.value))
  return (
    <ul className="bars">{items.map(i =>
      <li key={i.key} title={`${i.label}: ${i.value}${unit}`}>
        {i.href ? <a href={i.href}>{i.label}</a> : <span>{i.label}</span>}
        <i><b style={{ width: `${(i.value / max) * 100}%` }} /></i>
        <em>{i.value}{unit}</em>
      </li>)}</ul>
  )
}

// Campo de busca na biblioteca para escolher um álbum (usado em coleções e no histórico).
export function AlbumPicker({ onPick, exclude, placeholder }: { onPick: (a: Album) => void; exclude?: string[]; placeholder: string }) {
  const all = useAlbums()
  const [t, setT] = useState('')
  const q = t.trim().toLowerCase()
  const hits = q ? all.filter(a => !exclude?.includes(a.mbid) && `${a.title} ${a.artist}`.toLowerCase().includes(q)).slice(0, 8) : []
  return (
    <div className="picker">
      <input value={t} onChange={e => setT(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {q && (hits.length
        ? <ul>{hits.map(a => <li key={a.mbid}><button onClick={() => { onPick(a); setT('') }}>{a.title} <span className="dim">{a.artist}</span></button></li>)}</ul>
        : <p className="dim">Nenhum álbum da biblioteca encontrado.</p>)}
    </div>
  )
}

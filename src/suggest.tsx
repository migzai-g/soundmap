import { Fragment, useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { search, searchCached, normQuery, type Hit } from './api'
import { searchArtists, type ArtistHit } from './info'
import { useAlbums } from './store'
import { artistHref, LABEL } from './ui'

const MIN = 2, WAIT = 220
// Se a última palavra ainda está sendo digitada, vira prefixo (curinga): "radiohe" já acha Radiohead. Palavra seguida de espaço,
// ou com símbolos (AC/DC), vai como foi digitada.
const asPrefix = (raw: string) => {
  const q = normQuery(raw)
  return !/\s$/.test(raw) && /(^|\s)[\p{L}\p{N}]{2,}$/u.test(q) ? q + '*' : q
}

// Resultado antigo só continua na tela enquanto o texto for uma continuação ou um recuo do que foi buscado (digitar mais, apagar uma letra).
const sameStem = (a: string, b: string) => {
  const x = a.replace(/\*$/, '').toLowerCase(), y = b.replace(/\*$/, '').toLowerCase()
  return !!x && !!y && (x.startsWith(y) || y.startsWith(x))
}

interface Item { key: string; href: string; title: string; sub: string; group: string }
interface Props {
  value: string; onChange: (v: string) => void; onSubmit: (v: string) => void
  suggest?: boolean; autoFocus?: boolean; placeholder?: string
}

// Campo de busca. Com `suggest`, abre uma lista enquanto a pessoa digita: primeiro o que já está na biblioteca (na hora, sem rede),
// depois artistas e álbuns do MusicBrainz. Usa as mesmas consultas, o mesmo cache e a mesma fila da página de busca, então o que
// já apareceu aqui não é pedido de novo. Setas escolhem, Enter abre, Esc fecha.
export function SearchField({ value, onChange, onSubmit, suggest = true, autoFocus, placeholder = 'álbum ou artista' }: Props) {
  const id = useId()
  const lib = useAlbums()
  const [open, setOpen] = useState(false)
  const [act, setAct] = useState(-1)
  const q = normQuery(value), key = asPrefix(value)
  const [dq, setDq] = useState('')
  const [alb, setAlb] = useState<{ q: string; list: Hit[] }>({ q: '', list: [] })
  const [art, setArt] = useState<{ q: string; list: ArtistHit[] }>({ q: '', list: [] })

  useEffect(() => {
    if (!suggest) return
    if (q.length < MIN) { setDq(''); return }
    const t = setTimeout(() => setDq(key), searchCached(key) ? 0 : WAIT)
    return () => clearTimeout(t)
  }, [key, q.length, suggest])
  // Os resultados antigos ficam na tela até os novos chegarem (cada lista troca por conta própria, sem piscar).
  useEffect(() => {
    if (!dq) return
    const ac = new AbortController()
    const ok = () => !ac.signal.aborted
    search(dq, ac.signal).then(list => ok() && setAlb({ q: dq, list }), () => { /* sugestão é um extra: erro não aparece */ })
    searchArtists(dq, ac.signal).then(list => ok() && setArt({ q: dq, list }), () => { /* idem */ })
    return () => ac.abort()
  }, [dq])

  const items = useMemo<Item[]>(() => {
    if (!suggest || q.length < MIN) return []
    const t = q.toLowerCase(), out: Item[] = []
    const mine = lib.filter(a => `${a.title} ${a.artist}`.toLowerCase().includes(t)).slice(0, 3)
    for (const a of mine) out.push({ key: 'l' + a.mbid, href: '#/album/' + a.mbid, title: a.title, sub: `${a.artist} · ${LABEL[a.status]}`, group: 'na biblioteca' })
    const artists = sameStem(art.q, key) ? art.list : [], albums = sameStem(alb.q, key) ? alb.list : []
    for (const a of artists.slice(0, 4)) out.push({ key: 'a' + a.mbid, href: artistHref(a.mbid, a.name), title: a.name, sub: a.note || 'artista', group: 'artistas' })
    const have = new Set(mine.map(a => a.mbid))
    for (const h of albums.filter(h => !have.has(h.mbid)).slice(0, 5)) out.push({ key: 'g' + h.mbid, href: '#/album/' + h.mbid, title: h.title, sub: [h.artist, h.year].filter(Boolean).join(', '), group: 'álbuns' })
    return out
  }, [suggest, q, key, lib, alb, art])
  const show = open && items.length > 0
  useEffect(() => { setAct(-1) }, [items.length, q])

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (!suggest) return
    if (e.key === 'Escape') { setOpen(false); setAct(-1); return }
    if (!items.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      setOpen(true)
      const d = e.key === 'ArrowDown' ? 1 : -1
      setAct(a => a < 0 ? (d > 0 ? 0 : items.length - 1) : (a + d + items.length) % items.length)
    } else if (e.key === 'Enter' && show && act >= 0) {
      e.preventDefault()
      setOpen(false)
      location.hash = items[act].href.slice(1)
    }
  }
  let last = ''
  return (
    <form className="sbox" role="search" onSubmit={e => { e.preventDefault(); setOpen(false); onSubmit(value) }}>
      <div className="sfield" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }}>
        <input
          value={value} onChange={e => { onChange(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onKeyDown={onKey}
          placeholder={placeholder} aria-label="Buscar álbum ou artista" autoFocus={autoFocus} type="search" autoComplete="off" spellCheck={false}
          role={suggest ? 'combobox' : undefined} aria-expanded={suggest ? show : undefined} aria-controls={suggest ? id : undefined}
          aria-autocomplete={suggest ? 'list' : undefined} aria-activedescendant={show && act >= 0 ? `${id}-${act}` : undefined}
        />
        {show && (
          <ul id={id} className="sug" role="listbox" aria-label="Sugestões" onMouseDown={e => e.preventDefault()}>
            {items.map((it, i) => {
              const head = it.group !== last
              last = it.group
              return (
                <Fragment key={it.key}>
                  {head && <li role="presentation" className="h">{it.group}</li>}
                  <li role="presentation">
                    <a id={`${id}-${i}`} role="option" aria-selected={i === act} href={it.href} onClick={() => setOpen(false)} onMouseEnter={() => setAct(i)}>
                      {it.title}<span>{it.sub}</span>
                    </a>
                  </li>
                </Fragment>
              )
            })}
          </ul>
        )}
      </div>
      <button>buscar</button>
    </form>
  )
}

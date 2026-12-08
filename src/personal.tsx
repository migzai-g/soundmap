import { useEffect, useMemo, useRef, useState } from 'react'
import {
  useAlbums, useCollections, find, today, patch, addListen, setListenDate, removeListen, addTag, removeTag,
  createCollection, renameCollection, deleteCollection, toggleInCollection, moveInCollection, type Album,
} from './store'
import { listenRows, stats, hours, type Explored } from './stats'
import { Cover, Meta, Bars, AlbumPicker, LABEL, fmtDate } from './ui'

// ---------- Página do álbum: a parte pessoal ----------
function Notes({ a }: { a: Album }) {
  const [v, setV] = useState(a.notes)
  const dirty = useRef(false), cur = useRef(v)
  cur.current = v
  const flush = () => { if (dirty.current) { dirty.current = false; patch(a.mbid, { notes: cur.current }) } }
  useEffect(() => { if (!dirty.current) return; const t = setTimeout(flush, 600); return () => clearTimeout(t) }, [v])
  useEffect(() => flush, []) // salva ao sair da página
  return <textarea className="notes" rows={6} value={v} aria-label="Notas e pensamentos sobre o álbum"
    placeholder="O que você achou? Faixas favoritas, lembranças, o que ouvir de novo..."
    onChange={e => { dirty.current = true; setV(e.target.value) }} onBlur={flush} />
}

export function Personal({ a }: { a: Album }) {
  const cols = useCollections()
  const known = [...new Set(useAlbums().flatMap(x => x.tags))].sort()
  const [d, setD] = useState(today())
  const [tag, setTag] = useState('')
  const [nc, setNc] = useState('')
  const listens = [...a.listens].sort((x, y) => y.date.localeCompare(x.date) || y.at - x.at)
  return (
    <>
      <h2>Minha audição</h2>
      <div className="rate"><span className="dim">nota</span>
        {[1, 2, 3, 4, 5].map(n => <button key={n} className={a.rating === n ? 'on' : ''} aria-pressed={a.rating === n} aria-label={`Nota ${n} de 5`}
          onClick={() => patch(a.mbid, { rating: a.rating === n ? undefined : n })}>{n}</button>)}
      </div>
      {listens.length
        ? <ul className="listens">{listens.map((l, i) => <li key={l.id}>
          <span className="dim">{listens.length - i}ª audição</span>
          <input type="date" value={l.date} max={today()} aria-label={`Data da ${listens.length - i}ª audição`} onChange={e => setListenDate(a.mbid, l.id, e.target.value)} />
          <button className="ghost" onClick={() => removeListen(a.mbid, l.id)}>remover</button></li>)}</ul>
        : <p className="dim">Nenhuma audição registrada.{a.status !== 'listened' && ' Marcar como ouvido registra a de hoje.'}</p>}
      <div className="acts">
        <input type="date" value={d} max={today()} onChange={e => setD(e.target.value)} aria-label="Data da nova audição" />
        <button onClick={() => d && addListen(a.mbid, d)}>registrar audição</button>
      </div>

      <h3 className="sub">Tags</h3>
      {!!a.tags.length && <div className="chips">{a.tags.map(t =>
        <span key={t} className="chip"><a href={'#/library?tag=' + encodeURIComponent(t)}>{t}</a>
          <button aria-label={`Remover tag ${t}`} onClick={() => removeTag(a.mbid, t)}>×</button></span>)}</div>}
      <form className="inline" onSubmit={e => { e.preventDefault(); addTag(a.mbid, tag); setTag('') }}>
        <input list="known-tags" value={tag} onChange={e => setTag(e.target.value)} placeholder="nova tag" aria-label="Nova tag" maxLength={30} />
        <datalist id="known-tags">{known.filter(t => !a.tags.includes(t)).map(t => <option key={t} value={t} />)}</datalist>
        <button>adicionar</button>
      </form>

      <h3 className="sub">Coleções</h3>
      {cols.map(c => <label key={c.id} className="chk">
        <input type="checkbox" checked={c.albums.includes(a.mbid)} onChange={() => toggleInCollection(c.id, a.mbid)} />
        <a href={'#/collection/' + c.id}>{c.name}</a></label>)}
      <form className="inline" onSubmit={e => { e.preventDefault(); if (nc.trim()) { createCollection(nc, a.mbid); setNc('') } }}>
        <input value={nc} onChange={e => setNc(e.target.value)} placeholder="nova coleção com este álbum" aria-label="Nome da nova coleção" maxLength={80} />
        <button>criar</button>
      </form>

      <h3 className="sub">Notas e pensamentos</h3>
      <Notes a={a} />
    </>
  )
}

// ---------- Histórico ----------
export function History() {
  const all = useAlbums()
  const rows = useMemo(() => listenRows(all), [all])
  const groups: { month: string; rows: typeof rows }[] = []
  for (const r of rows) {
    const k = r.date.slice(0, 7), g = groups[groups.length - 1]
    if (g && g.month === k) g.rows.push(r); else groups.push({ month: k, rows: [r] })
  }
  const name = (k: string) => new Date(+k.slice(0, 4), +k.slice(5) - 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
  return (
    <>
      <h1>Histórico</h1>
      <p className="dim">Cada audição concluída que você registrou, da mais recente para a mais antiga. Datas e remoções ficam na página de cada álbum.</p>
      <h2>Registrar audição de hoje</h2>
      <AlbumPicker placeholder="buscar na biblioteca" onPick={a => addListen(a.mbid)} />
      {!rows.length && <p className="empty">Nenhuma audição registrada ainda.</p>}
      {groups.map(g => <section key={g.month}>
        <h2>{name(g.month)} <span className="dim">({g.rows.length})</span></h2>
        <ol className="queue">{g.rows.map(r => <li key={r.id}>
          <a href={'#/album/' + r.album.mbid} className="qcover"><Cover {...r.album} /></a>
          <div className="qinfo"><Meta a={r.album} /></div>
          <span className="dim">{fmtDate(r.date)}{r.n > 1 ? ` / ${r.n}ª audição` : ''}</span>
        </li>)}</ol>
      </section>)}
    </>
  )
}

// ---------- Estatísticas ----------
function Columns({ items }: { items: { key: string; label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map(i => i.value))
  return (
    <ul className="cols" role="list">{items.map(i =>
      <li key={i.key} title={`${i.label}: ${i.value}`}>
        <em>{i.value || ''}</em><i><b style={{ height: `${(i.value / max) * 100}%` }} /></i><span>{i.label}</span>
      </li>)}</ul>
  )
}
function Explore({ list }: { list: Explored[] }) {
  const max = Math.max(1, ...list.map(e => e.count))
  return (
    <ol className="explore">{list.map(e =>
      <li key={e.album.mbid} title={`${e.album.title}: ${e.count} audições, última em ${fmtDate(e.last)}`}>
        <a href={'#/album/' + e.album.mbid} className="qcover"><Cover {...e.album} /></a>
        <div><Meta a={e.album} /><i><b style={{ width: `${(e.count / max) * 100}%` }} /></i></div>
        <em>{e.count}×</em>
      </li>)}</ol>
  )
}
const Tile = ({ k, v }: { k: string; v: string | number }) => <div><dt>{k}</dt><dd>{v}</dd></div>

export function Stats() {
  const all = useAlbums()
  const [y, setY] = useState<string | null>(null)
  const s = useMemo(() => stats(all, y), [all, y])
  const year = y && s.years.includes(y) ? y : null
  const n = (st: Album['status']) => all.filter(a => a.status === st).length
  return (
    <>
      <h1>Estatísticas</h1>
      <p className="dim">Tudo calculado a partir da sua biblioteca e das audições que você registrou, neste navegador.</p>
      {!all.length && <p className="empty">Adicione álbuns e registre audições para ver seus números.</p>}
      {!!all.length && <>
        <h2>Biblioteca</h2>
        <dl className="tiles">
          <Tile k="álbuns" v={all.length} /><Tile k="quero ouvir" v={n('want')} /><Tile k="ouvindo" v={n('listening')} /><Tile k="ouvidos" v={n('listened')} />
          <Tile k="nota média" v={s.avgRating ? `${s.avgRating.toFixed(1).replace('.', ',')} (${s.rated})` : 'sem notas'} />
        </dl>
        <h2>Audições</h2>
        {!s.years.length ? <p className="empty">Nenhuma audição registrada ainda. Marque um álbum como ouvido ou registre uma audição na página dele.</p> : <>
          <div className="filters">
            <button className={!year ? 'on' : ''} onClick={() => setY(null)}>sempre</button>
            {s.years.map(x => <button key={x} className={year === x ? 'on' : ''} onClick={() => setY(x)}>{x}</button>)}
          </div>
          <dl className="tiles">
            <Tile k="audições" v={s.listens} /><Tile k="álbuns diferentes" v={s.distinct} />
            {s.ms > 0 && <Tile k="tempo estimado" v={hours(s.ms)} />}
          </dl>
          <h2>{year ? `Audições por mês em ${year}` : 'Audições por ano'}</h2>
          <Columns items={s.timeline} />
          <h2>Álbuns mais explorados</h2>
          <p className="dim">Os álbuns que você mais revisitou: quantas audições cada um tem{year ? ` em ${year}` : ''}.</p>
          <Explore list={s.explored} />
          <div className="two">
            <div><h2>Gêneros mais ouvidos</h2>{s.genres.length ? <Bars items={s.genres} /> : <p className="empty">Sem gêneros cadastrados.</p>}</div>
            <div><h2>Artistas mais ouvidos</h2><Bars items={s.artists.map(b => { const al = all.find(a => a.artist === b.key); return { ...b, href: al && '#/by/' + al.mbid } })} /></div>
          </div>
          {!!s.decades.length && <><h2>Por década de lançamento</h2><Columns items={s.decades} /></>}
        </>}
        {s.rated > 0 && <><h2>Suas notas</h2><Bars items={s.ratings.map(r => ({ key: String(r.stars), label: `nota ${r.stars}`, value: r.value }))} /></>}
      </>}
    </>
  )
}

// ---------- Coleções ----------
export function Collections() {
  const cols = useCollections()
  const [name, setName] = useState('')
  return (
    <>
      <h1>Coleções</h1>
      <p className="dim">Agrupamentos seus, com a ordem que você quiser: discos de viagem, para dias de chuva, sobre um tema.</p>
      <form className="inline" onSubmit={e => { e.preventDefault(); if (name.trim()) { location.hash = '/collection/' + createCollection(name); setName('') } }}>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="nome da nova coleção" aria-label="Nome da nova coleção" maxLength={80} />
        <button>criar</button>
      </form>
      {!cols.length && <p className="empty">Nenhuma coleção ainda.</p>}
      <div className="grid cgrid">{cols.map(c => {
        const covers = c.albums.slice(0, 4).map(find).filter((a): a is Album => !!a)
        return (
          <a key={c.id} href={'#/collection/' + c.id} className="item">
            {covers.length >= 4 ? <div className="mosaic">{covers.map(a => <Cover key={a.mbid} {...a} />)}</div>
              : covers.length ? <Cover {...covers[0]} /> : <div className="cover" />}
            <div className="meta"><b>{c.name}</b><span>{c.albums.length} {c.albums.length === 1 ? 'álbum' : 'álbuns'}</span></div>
          </a>)
      })}</div>
    </>
  )
}

export function CollectionPage({ id }: { id: string }) {
  const c = useCollections().find(x => x.id === id)
  useAlbums()
  if (!c) return <><h1>Coleção</h1><p className="empty">Coleção não encontrada. <a href="#/collections">Ver coleções</a></p></>
  const albums = c.albums.map(find).filter((a): a is Album => !!a)
  return (
    <>
      <p className="dim"><a href="#/collections">coleções</a></p>
      <h1>{c.name}</h1>
      <div className="filters">
        <button onClick={() => { const n = prompt('Novo nome da coleção:', c.name); if (n) renameCollection(c.id, n) }}>renomear</button>
        <button className="ghost" onClick={() => { if (confirm(`Excluir a coleção "${c.name}"? Os álbuns continuam na biblioteca.`)) { deleteCollection(c.id); location.hash = '/collections' } }}>excluir coleção</button>
      </div>
      <AlbumPicker placeholder="adicionar álbum da biblioteca" exclude={c.albums} onPick={a => toggleInCollection(c.id, a.mbid)} />
      {!albums.length && <p className="empty">Coleção vazia. Adicione álbuns acima ou pela página de cada álbum.</p>}
      <ol className="queue">{albums.map((a, i) =>
        <li key={a.mbid}>
          <a href={'#/album/' + a.mbid} className="qcover"><Cover {...a} /></a>
          <div className="qinfo"><Meta a={a} /><span className="dim">{LABEL[a.status]}{a.rating ? ` / nota ${a.rating}` : ''}</span></div>
          <div className="acts">
            <button disabled={i === 0} onClick={() => moveInCollection(c.id, a.mbid, -1)} aria-label="Subir">subir</button>
            <button disabled={i === albums.length - 1} onClick={() => moveInCollection(c.id, a.mbid, 1)} aria-label="Descer">descer</button>
            <button className="ghost" onClick={() => toggleInCollection(c.id, a.mbid)}>tirar</button>
          </div>
        </li>)}</ol>
    </>
  )
}

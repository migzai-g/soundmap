import { useEffect, useMemo, useState } from 'react'
import { useAlbums, useCollections } from './store'
import { AlbumPicker, Cover, Meta } from './ui'

// Aparência do perfil. Vive só no frontend: fica no localStorage deste navegador, por conta.
// Nenhuma coluna, tabela ou política do banco é tocada.
export type Layout = 'padrao' | 'mural' | 'lista' | 'capa'
export interface Look {
  layout: Layout
  bg: string | null; tx: string | null; ac: string | null
  head: string; text: string
  cover: string | null
  albums: string[]; artists: string[]; tracks: string[]; cols: string[]
}
export const DEFAULT_LOOK: Look = { layout: 'padrao', bg: null, tx: null, ac: null, head: 'serif', text: 'mono', cover: null, albums: [], artists: [], tracks: [], cols: [] }

export const LAYOUTS: [Layout, string, string][] = [
  ['padrao', 'padrão', 'texto à esquerda, biblioteca em grade de ritmo irregular'],
  ['mural', 'mural', 'capas coladas umas nas outras, a primeira maior que as demais'],
  ['lista', 'lista', 'só texto, coluna estreita, como o índice de um blog'],
  ['capa', 'capa', 'imagem larga com o nome enorme invadindo por cima'],
]
export const HEADS: Record<string, [string, string]> = {
  serif: ['Newsreader (serifa)', "'Newsreader',Georgia,serif"],
  display: ['Instrument Serif (display)', "'Instrument Serif','Newsreader',Georgia,serif"],
  grotesk: ['Space Grotesk (grotesca)', "'Space Grotesk',system-ui,sans-serif"],
  mono: ['JetBrains Mono (mono)', "'JetBrains Mono',ui-monospace,monospace"],
}
export const TEXTS: Record<string, [string, string]> = {
  mono: ['JetBrains Mono (mono)', "'JetBrains Mono',ui-monospace,monospace"],
  grotesk: ['Space Grotesk (grotesca)', "'Space Grotesk',system-ui,sans-serif"],
  serif: ['Newsreader (serifa)', "'Newsreader',Georgia,serif"],
}
const HEX = /^#[0-9a-f]{6}$/i
const MAX = { albums: 8, artists: 8, tracks: 8, cols: 4 }
const key = (id: string) => `soundmap:look:${id}`

const strs = (x: unknown, n: number, len = 80): string[] =>
  (Array.isArray(x) ? x : []).filter((v): v is string => typeof v === 'string' && !!v).map(v => v.slice(0, len)).slice(0, n)

export function loadLook(id: string | null | undefined): Look | null {
  if (!id) return null
  try {
    const j = JSON.parse(localStorage.getItem(key(id)) || 'null')
    if (!j || typeof j !== 'object') return null
    return {
      layout: LAYOUTS.some(l => l[0] === j.layout) ? j.layout : 'padrao',
      bg: HEX.test(j.bg) ? j.bg : null, tx: HEX.test(j.tx) ? j.tx : null, ac: HEX.test(j.ac) ? j.ac : null,
      head: j.head in HEADS ? j.head : 'serif', text: j.text in TEXTS ? j.text : 'mono',
      cover: typeof j.cover === 'string' && j.cover.startsWith('data:image/') ? j.cover : null,
      albums: strs(j.albums, MAX.albums, 40), artists: strs(j.artists, MAX.artists), tracks: strs(j.tracks, MAX.tracks), cols: strs(j.cols, MAX.cols, 40),
    }
  } catch { return null }
}
function saveLook(id: string, l: Look): boolean {
  try { localStorage.setItem(key(id), JSON.stringify(l)); return true } catch { return false }
}
export const useLook = (id: string | null | undefined) => useMemo(() => loadLook(id), [id])

// ---------- legibilidade: nenhuma combinação de cores deixa o texto ilegível ----------
const lum = (h: string) => {
  const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}
const ratio = (a: string, b: string) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const dark = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches
const DEF = (d: boolean) => ({ bg: d ? '#111111' : '#f1eee6', tx: d ? '#e0ded6' : '#1c1c1a', ac: d ? '#899477' : '#566343' })

export function themeVars(l: Look): Record<string, string> {
  const v: Record<string, string> = { '--head': HEADS[l.head][1], '--text': TEXTS[l.text][1] }
  if (l.bg || l.tx || l.ac) {
    const d = DEF(dark())
    const bg = l.bg || d.bg
    let tx = l.tx || d.tx
    if (ratio(bg, tx) < 4.5) tx = lum(bg) > 0.4 ? '#1c1c1a' : '#f1eee6'
    let ac = l.ac || d.ac
    if (ratio(bg, ac) < 3) ac = tx
    v['--bg'] = bg; v['--tx'] = tx; v['--ac'] = ac
    v['color-scheme'] = lum(bg) > 0.4 ? 'light' : 'dark'
  }
  return v
}

// Aplica a aparência na página inteira (cabeçalho incluso) enquanto a tela estiver aberta.
export function useApplyLook(look: Look | null) {
  useEffect(() => {
    if (!look) return
    const s = document.documentElement.style, v = themeVars(look)
    Object.entries(v).forEach(([k, x]) => s.setProperty(k, x))
    return () => Object.keys(v).forEach(k => s.removeProperty(k))
  }, [look])
}

// ---------- destaques na página pessoal ----------
interface FeatAlbum { mbid: string; title: string; artist: string; year: string | null }
interface FeatCol { id: string; name: string; albums: string[] }
export function Featured({ look, albums, cols, mine }: { look: Look; albums: FeatAlbum[]; cols: FeatCol[]; mine: boolean }) {
  const byId = new Map(albums.map(a => [a.mbid, a]))
  const fa = look.albums.map(id => byId.get(id)).filter((x): x is FeatAlbum => !!x)
  const fc = look.cols.map(id => cols.find(c => c.id === id)).filter((x): x is FeatCol => !!x)
  if (!fa.length && !look.artists.length && !look.tracks.length && !fc.length) return null
  return (
    <section className="lk-feat" aria-label="Destaques">
      {fa.length > 0 && (
        <div className="lk-albums">
          <h2>álbuns que não saem da cabeça</h2>
          <div className="lk-cov">{fa.map(a => (
            <div key={a.mbid} className="item">
              <a href={'#/album/' + a.mbid} aria-label={a.title}><Cover mbid={a.mbid} title={a.title} artist={a.artist} /></a>
              <Meta a={{ ...a, year: a.year ?? undefined }} />
            </div>))}</div>
        </div>)}
      {look.artists.length > 0 && <div><h2>artistas</h2><ol className="lk-text">{look.artists.map(n => <li key={n}><b>{n}</b></li>)}</ol></div>}
      {look.tracks.length > 0 && <div><h2>músicas</h2><ol className="lk-text">{look.tracks.map(n => <li key={n}><b>{n}</b></li>)}</ol></div>}
      {fc.length > 0 && <div><h2>coleções</h2><ol className="lk-text">{fc.map(c => (
        <li key={c.id}><b>{mine ? <a href={'#/collection/' + c.id}>{c.name}</a> : c.name}</b><span>{c.albums.length} {c.albums.length === 1 ? 'álbum' : 'álbuns'}</span></li>))}</ol></div>}
    </section>
  )
}

// ---------- editor (na tela de perfil) ----------
async function toCover(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('img')); i.src = url })
    const w = Math.min(1400, img.naturalWidth), s = w / img.naturalWidth
    const sh = Math.min(img.naturalHeight, img.naturalWidth * 0.5) // corta ao centro: faixa larga, arquivo leve
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round(sh * s)
    c.getContext('2d')!.drawImage(img, 0, (img.naturalHeight - sh) / 2, img.naturalWidth, sh, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.8)
  } finally { URL.revokeObjectURL(url) }
}

function Picks({ label, items, max, list, placeholder, onChange }: { label: string; items: string[]; max: number; list: string[]; placeholder: string; onChange: (x: string[]) => void }) {
  const [v, setV] = useState('')
  const id = 'dl-' + label
  const add = () => { const t = v.trim().slice(0, 80); if (t && !items.includes(t) && items.length < max) onChange([...items, t]); setV('') }
  return (
    <>
      <h2>{label} ({items.length}/{max})</h2>
      {items.length > 0 && <div className="chips">{items.map(x => <span key={x} className="chip">{x}<button type="button" aria-label={`Remover ${x}`} onClick={() => onChange(items.filter(y => y !== x))}>×</button></span>)}</div>}
      <form className="inline" onSubmit={e => { e.preventDefault(); add() }}>
        <input value={v} onChange={e => setV(e.target.value)} list={id} placeholder={placeholder} aria-label={label} maxLength={80} disabled={items.length >= max} />
        <datalist id={id}>{list.map(x => <option key={x} value={x} />)}</datalist>
        <button type="submit" disabled={!v.trim() || items.length >= max}>adicionar</button>
      </form>
    </>
  )
}

export function LookEditor({ uid }: { uid: string }) {
  const albums = useAlbums(), cols = useCollections()
  const [look, setLook] = useState<Look>(() => loadLook(uid) || DEFAULT_LOOK)
  const [err, setErr] = useState('')
  useApplyLook(look) // pré-visualização ao vivo na própria página
  const update = (p: Partial<Look>) => {
    const n = { ...look, ...p }
    setLook(n); setErr(saveLook(uid, n) ? '' : 'Não coube no armazenamento deste navegador. Tente uma imagem menor.')
  }
  const d = DEF(dark())
  const color = (k: 'bg' | 'tx' | 'ac', label: string) => (
    <label>{label}
      <input type="color" value={look[k] || d[k]} onChange={e => update({ [k]: e.target.value } as Partial<Look>)} />
      {look[k] && <button type="button" className="ghost" onClick={() => update({ [k]: null } as Partial<Look>)}>padrão</button>}
    </label>)
  async function pickCover(f: File | undefined) {
    if (!f) return
    if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) return setErr('Use uma imagem JPG, PNG, WebP ou GIF.')
    if (f.size > 8 * 1024 * 1024) return setErr('A imagem passa de 8 MB.')
    try { update({ cover: await toCover(f) }) } catch { setErr('Não foi possível ler essa imagem.') }
  }
  const favAlbums = look.albums.map(m => albums.find(a => a.mbid === m)).filter((a): a is NonNullable<typeof a> => !!a)
  const artists = [...new Set(albums.map(a => a.artist))].sort()
  const tracks = albums.flatMap(a => a.tracks.map(t => `${t.title} — ${a.artist}`)).slice(0, 400)
  const warn = look.tx && look.bg && ratio(look.bg, look.tx) < 4.5
  return (
    <section className="lk-edit" aria-label="Aparência do perfil">
      <h2>aparência</h2>
      <p className="dim">Cores, fontes, capa e destaques da sua página. A prévia vale para esta tela inteira.</p>
      <p className="dim small">Fica guardado neste navegador, nesta conta: por enquanto só você enxerga a sua aparência. Foto, nome e bio acima continuam públicos como antes.</p>

      <h2>disposição</h2>
      <div className="lk-opts" role="radiogroup" aria-label="Layout do perfil">
        {LAYOUTS.map(([k, n, s]) => (
          <label key={k} className="lk-opt"><input type="radio" name="layout" checked={look.layout === k} onChange={() => update({ layout: k })} /><b>{n}</b><span>{s}</span></label>))}
      </div>

      <h2>cores</h2>
      <div className="lk-row">{color('bg', 'fundo')}{color('tx', 'texto')}{color('ac', 'destaque')}</div>
      {warn && <p className="dim small">Esse contraste é baixo: o texto é ajustado sozinho para continuar legível.</p>}

      <h2>fontes</h2>
      <div className="lk-row">
        <label>títulos<select value={look.head} onChange={e => update({ head: e.target.value })}>{Object.entries(HEADS).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select></label>
        <label>texto<select value={look.text} onChange={e => update({ text: e.target.value })}>{Object.entries(TEXTS).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select></label>
      </div>

      <h2>imagem de capa</h2>
      {look.cover && <div className="lk-coverprev" style={{ backgroundImage: `url(${look.cover})` }} role="img" aria-label="Prévia da capa" />}
      <div className="acts">
        <label className="ghost">{look.cover ? 'trocar capa' : 'enviar capa'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={e => { void pickCover(e.target.files?.[0]); e.target.value = '' }} /></label>
        {look.cover && <button type="button" className="ghost" onClick={() => update({ cover: null })}>remover</button>}
      </div>

      <h2>álbuns em destaque ({favAlbums.length}/{MAX.albums})</h2>
      {favAlbums.length > 0 && <div className="chips">{favAlbums.map(a => <span key={a.mbid} className="chip">{a.title}<button type="button" aria-label={`Remover ${a.title}`} onClick={() => update({ albums: look.albums.filter(m => m !== a.mbid) })}>×</button></span>)}</div>}
      {look.albums.length < MAX.albums && <AlbumPicker onPick={a => update({ albums: [...look.albums, a.mbid] })} exclude={look.albums} placeholder="buscar na sua biblioteca" />}

      <Picks label="artistas em destaque" items={look.artists} max={MAX.artists} list={artists} placeholder="nome do artista" onChange={x => update({ artists: x })} />
      <Picks label="músicas em destaque" items={look.tracks} max={MAX.tracks} list={tracks} placeholder="música — artista" onChange={x => update({ tracks: x })} />

      <h2>coleções em destaque ({look.cols.length}/{MAX.cols})</h2>
      {cols.length === 0 ? <p className="dim">Você ainda não tem coleções.</p> : cols.map(c => (
        <label key={c.id} className="chk">
          <input type="checkbox" checked={look.cols.includes(c.id)} disabled={!look.cols.includes(c.id) && look.cols.length >= MAX.cols}
            onChange={e => update({ cols: e.target.checked ? [...look.cols, c.id] : look.cols.filter(x => x !== c.id) })} />
          {c.name} <span className="dim">({c.albums.length})</span>
        </label>))}

      {err && <p className="err" role="alert">{err}</p>}
      <div className="acts" style={{ marginTop: 28 }}>
        <button type="button" className="ghost" onClick={() => { if (confirm('Voltar a aparência ao padrão? Os destaques também são limpos.')) { setLook(DEFAULT_LOOK); try { localStorage.removeItem(key(uid)) } catch { /* ignora */ } } }}>restaurar padrão</button>
      </div>
    </section>
  )
}

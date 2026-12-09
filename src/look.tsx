import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from './supabase'
import { useAlbums, useCollections } from './store'
import { AlbumPicker, Cover, Meta } from './ui'

// Aparência do perfil. Fica em profiles.look (migration 0003): quem pode ver o perfil vê a aparência.
// A capa vive no bucket "covers"; `cover` guarda só o caminho (<user_id>/<arquivo>).
// Uma cópia local (localStorage) serve de cache e de reserva enquanto a migration não foi aplicada.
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

const COVER_PATH = /^[0-9a-f-]{36}\/[\w.-]{1,80}$/i
// Lê uma aparência vinda do servidor ou do cache local, sem confiar em nada: cada campo é validado.
// `uid` é o dono: a capa só vale se estiver na pasta dele. Imagem embutida (data:) só vale se for do cache local.
export function parseLook(j: any, uid: string, local = false): Look | null {
  if (!j || typeof j !== 'object' || Array.isArray(j) || !Object.keys(j).length) return null
  const c = typeof j.cover === 'string' ? j.cover : ''
  const cover = local && c.startsWith('data:image/') ? c : COVER_PATH.test(c) && c.startsWith(uid + '/') ? c : null
  return {
    layout: LAYOUTS.some(l => l[0] === j.layout) ? j.layout : 'padrao',
    bg: HEX.test(j.bg) ? j.bg : null, tx: HEX.test(j.tx) ? j.tx : null, ac: HEX.test(j.ac) ? j.ac : null,
    head: typeof j.head === 'string' && j.head in HEADS ? j.head : 'serif', text: typeof j.text === 'string' && j.text in TEXTS ? j.text : 'mono',
    cover,
    albums: strs(j.albums, MAX.albums, 40), artists: strs(j.artists, MAX.artists), tracks: strs(j.tracks, MAX.tracks), cols: strs(j.cols, MAX.cols, 40),
  }
}
export function loadLook(id: string | null | undefined): Look | null {
  if (!id) return null
  try { return parseLook(JSON.parse(localStorage.getItem(key(id)) || 'null'), id, true) } catch { return null }
}
function saveLook(id: string, l: Look): boolean {
  try { localStorage.setItem(key(id), JSON.stringify(l)); return true } catch { return false }
}
// O que vai para o banco: só campos conhecidos e a capa já no storage (nunca imagem embutida).
const toJson = (l: Look) => ({ ...l, cover: l.cover && !l.cover.startsWith('data:') ? l.cover : null })
export const useLook = (id: string | null | undefined) => useMemo(() => loadLook(id), [id])
export function coverSrc(c: string | null | undefined): string | null {
  if (!c) return null
  if (c.startsWith('data:')) return c
  return supabase ? supabase.storage.from('covers').getPublicUrl(c).data.publicUrl : null
}
export const coverCss = (c: string | null | undefined) => { const u = coverSrc(c); return u ? { backgroundImage: `url(${JSON.stringify(u)})` } : undefined }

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
export function Featured({ look, albums, cols, mine, plain }: { look: Look; albums: FeatAlbum[]; cols: FeatCol[]; mine: boolean; plain?: boolean }) {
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
              {plain ? <Cover mbid={a.mbid} title={a.title} artist={a.artist} /> : <a href={'#/album/' + a.mbid} aria-label={a.title}><Cover mbid={a.mbid} title={a.title} artist={a.artist} /></a>}
              {plain ? <div className="meta"><b>{a.title}</b><span>{a.artist}{a.year ? `, ${a.year}` : ''}</span></div> : <Meta a={{ ...a, year: a.year ?? undefined }} />}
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
const MAX_COVER = 8 * 1024 * 1024
async function toBlob(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('img')); i.src = url })
    const w = Math.min(1400, img.naturalWidth), s = w / img.naturalWidth
    const sh = Math.min(img.naturalHeight, img.naturalWidth * 0.5) // corta ao centro: faixa larga, arquivo leve
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round(sh * s)
    c.getContext('2d')!.drawImage(img, 0, (img.naturalHeight - sh) / 2, img.naturalWidth, sh, 0, 0, c.width, c.height)
    return await new Promise<Blob>((ok, no) => c.toBlob(b => (b ? ok(b) : no(new Error('blob'))), 'image/jpeg', 0.8))
  } finally { URL.revokeObjectURL(url) }
}
function explainLook(e: { code?: string; message?: string }): string {
  const m = e.message || ''
  if (e.code === '42703' || /column .*look|schema cache|bucket not found/i.test(m)) return 'Falta aplicar a migration 0003 no Supabase. Por enquanto a aparência fica só neste navegador.'
  if (e.code === '23514') return 'A aparência passou do tamanho permitido. Tire alguns destaques.'
  if (e.code === '42501' || /row-level security|not authorized|unauthorized/i.test(m)) return 'Sem permissão para esta alteração. Entre de novo e tente outra vez.'
  if (/exceeded the maximum|too large|payload/i.test(m)) return 'A imagem passa de 3 MB depois de reduzida. Tente outra.'
  if (/failed to fetch|network|load failed/i.test(m)) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível concluir (${m || 'erro desconhecido'}).`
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
  const [status, setStatus] = useState(''), [err, setErr] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout>>(), pending = useRef<Look | null>(null)
  const onServer = useRef<string | null>(null) // capa que está no servidor agora (para apagar a antiga)
  useApplyLook(look) // pré-visualização ao vivo na própria página

  const upload = async (blob: Blob) => {
    const path = `${uid}/${Date.now()}.jpg` // nome novo a cada troca: evita cache da capa antiga
    const r = await supabase!.storage.from('covers').upload(path, blob, { contentType: blob.type || 'image/jpeg', cacheControl: '31536000' })
    if (r.error) throw r.error
    return path
  }
  async function sync(l: Look) {
    if (!supabase) return
    setStatus('salvando...'); setErr('')
    try {
      let cover = l.cover
      if (cover?.startsWith('data:')) { // capa de antes da migration (só local): sobe para o storage
        cover = await upload(await (await fetch(cover)).blob())
        setLook(x => (x.cover === l.cover ? { ...x, cover } : x))
        saveLook(uid, { ...l, cover })
      }
      const { error } = await supabase.from('profiles').update({ look: toJson({ ...l, cover }) }).eq('user_id', uid)
      if (error) throw error
      const old = onServer.current
      if (old && old !== cover) void supabase.storage.from('covers').remove([old])
      onServer.current = cover
      setStatus('salvo')
    } catch (x: any) { setStatus(''); setErr(explainLook(x)) }
  }
  function flush() { clearTimeout(timer.current); const n = pending.current; pending.current = null; if (n) void sync(n) }
  useEffect(() => () => flush(), []) // não perde a última alteração ao sair da tela
  useEffect(() => { // aparência salva no servidor tem prioridade sobre a cópia local
    if (!supabase) return
    let live = true
    void supabase.from('profiles').select('look').eq('user_id', uid).maybeSingle().then(({ data, error }) => {
      if (!live) return
      if (error) return setErr(explainLook(error))
      const s = parseLook((data as { look?: unknown } | null)?.look, uid)
      onServer.current = s?.cover ?? null
      if (s) { setLook(s); saveLook(uid, s) }
      else { const l = loadLook(uid); if (l) void sync(l) } // só existia neste navegador: sobe
    })
    return () => { live = false }
  }, [uid])

  const update = (p: Partial<Look>) => {
    const n = { ...look, ...p }
    setLook(n); saveLook(uid, n); pending.current = n; setStatus('')
    clearTimeout(timer.current); timer.current = setTimeout(flush, 700)
  }
  const d = DEF(dark())
  const color = (k: 'bg' | 'tx' | 'ac', label: string) => (
    <label>{label}
      <input type="color" value={look[k] || d[k]} onChange={e => update({ [k]: e.target.value } as Partial<Look>)} />
      {look[k] && <button type="button" className="ghost" onClick={() => update({ [k]: null } as Partial<Look>)}>padrão</button>}
    </label>)
  async function pickCover(f: File | undefined) {
    if (!f) return
    setErr('')
    if (!/^image\/(jpeg|png|webp|gif)$/.test(f.type)) return setErr('Use uma imagem JPG, PNG, WebP ou GIF.')
    if (f.size > MAX_COVER) return setErr('A imagem passa de 8 MB.')
    try { setStatus('enviando capa...'); update({ cover: await upload(await toBlob(f)) }) } catch (x: any) { setStatus(''); setErr(x?.message === 'img' ? 'Não foi possível ler essa imagem.' : explainLook(x)) }
  }
  const favAlbums = look.albums.map(m => albums.find(a => a.mbid === m)).filter((a): a is NonNullable<typeof a> => !!a)
  const artists = [...new Set(albums.map(a => a.artist))].sort()
  const tracks = albums.flatMap(a => a.tracks.map(t => `${t.title} — ${a.artist}`)).slice(0, 400)
  const warn = look.tx && look.bg && ratio(look.bg, look.tx) < 4.5
  return (
    <section className="lk-edit" aria-label="Aparência do perfil">
      <h2>aparência</h2>
      <p className="dim">Cores, fontes, capa e destaques da sua página. A prévia vale para esta tela inteira.</p>
      <p className="dim small">Quem pode ver o seu perfil vê a sua aparência. Os destaques de álbuns só aparecem para quem pode ver a sua biblioteca.</p>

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
      {look.cover && <div className="lk-coverprev" style={coverCss(look.cover)} role="img" aria-label="Prévia da capa" />}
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
      {status && <p className="dim small" role="status">{status}</p>}
      <div className="acts" style={{ marginTop: 28 }}>
        <button type="button" className="ghost" onClick={() => {
          if (!confirm('Voltar a aparência ao padrão? Os destaques e a capa também são limpos.')) return
          setLook(DEFAULT_LOOK); try { localStorage.removeItem(key(uid)) } catch { /* ignora */ }
          pending.current = DEFAULT_LOOK; flush()
        }}>restaurar padrão</button>
      </div>
    </section>
  )
}

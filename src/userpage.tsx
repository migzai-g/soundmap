import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { avatarUrl, type ProfileRow } from './profile'
import { Cover, Meta, LABEL } from './ui'
import type { Status } from './store'
import { Featured, coverCss, parseLook, useApplyLook, useLook, type Look } from './look'

interface Alb { mbid: string; title: string; artist: string; year: string | null; status: Status; rating: number | null; added_at: number }
interface Col { id: string; name: string; albums: string[]; created_at: number }
interface Rel { id: string; requester_id: string; addressee_id: string; status: 'pending' | 'accepted' | 'declined' }
const COLS = 'user_id, username, display_name, bio, avatar_path, is_public, library_visibility'
const USERNAME_RE = /^[a-z0-9_]{3,20}$/
const TABS: ['all' | Status, string][] = [['all', 'todos'], ['listened', LABEL.listened], ['listening', LABEL.listening], ['want', LABEL.want]]

function explain(e: { code?: string; message?: string }): string {
  if (e.code === '23505') return 'Já existe um pedido ou uma amizade com essa pessoa.'
  if (/failed to fetch|network|load failed/i.test(e.message || '')) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível concluir (${e.message || 'erro desconhecido'}).`
}

function Grid({ list }: { list: Alb[] }) {
  if (!list.length) return <p className="empty">Nada por aqui.</p>
  return (
    <div className="grid">{list.map(a => (
      <div key={a.mbid} className="item">
        <a href={'#/album/' + a.mbid} aria-label={a.title}><Cover mbid={a.mbid} title={a.title} artist={a.artist} /></a>
        <Meta a={{ mbid: a.mbid, title: a.title, artist: a.artist, year: a.year ?? undefined }} />
        {a.rating ? <span className="dim" aria-label={`nota ${a.rating} de 5`}>{'★'.repeat(a.rating)}</span> : null}
      </div>))}
    </div>
  )
}

export function UserPage({ username }: { username: string }) {
  const { user } = useAuth()
  const me = user?.id
  const u = username.toLowerCase()
  const [who, setWho] = useState<ProfileRow | null>(null)
  const [rel, setRel] = useState<Rel | null>(null)
  const [albums, setAlbums] = useState<Alb[]>([])
  const [cols, setCols] = useState<Col[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(''), [msg, setMsg] = useState('')
  const [tab, setTab] = useState<'all' | Status>('all')
  const [asVisitor, setAsVisitor] = useState(false) // pré-visualização: como outra pessoa vê o seu perfil
  const [theirs, setTheirs] = useState<Look | null>(null) // aparência salva no perfil (profiles.look)
  const mylook = useLook(who && who.user_id === me ? me : null) // cópia local: reserva enquanto a migration 0003 não existe
  const look = theirs ?? mylook
  useApplyLook(look)
  useEffect(() => {
    setTheirs(null)
    if (!supabase || !who) return
    const id = who.user_id
    let live = true
    void supabase.from('profiles').select('look').eq('user_id', id).maybeSingle().then(({ data, error }) => {
      if (live && !error) setTheirs(parseLook((data as { look?: unknown } | null)?.look, id))
    })
    return () => { live = false }
  }, [who?.user_id])

  const load = useCallback(async (quiet = false) => {
    if (!supabase || !me) return
    if (!quiet) setLoading(true)
    if (!USERNAME_RE.test(u)) { setWho(null); setLoading(false); return }
    const p = await supabase.from('profiles').select(COLS).eq('username', u).maybeSingle()
    if (p.error) { setErr(explain(p.error)); setLoading(false); return }
    const w = (p.data as ProfileRow | null) ?? null
    setWho(w)
    if (!w) { setRel(null); setAlbums([]); setCols([]); setLoading(false); return }
    let r: Rel | null = null
    if (w.user_id !== me) {
      // a RLS só devolve pedidos em que você participa
      const f = await supabase.from('friendships').select('id, requester_id, addressee_id, status')
        .or(`requester_id.eq.${w.user_id},addressee_id.eq.${w.user_id}`).maybeSingle()
      if (f.error) setErr(explain(f.error))
      r = (f.data as Rel | null) ?? null
    }
    setRel(r)
    const shared = w.user_id === me || (w.library_visibility === 'public' && w.is_public) || (w.library_visibility === 'friends' && r?.status === 'accepted')
    if (shared) {
      const [a, c] = await Promise.all([
        supabase.from('shared_albums').select('mbid, title, artist, year, status, rating, added_at').eq('user_id', w.user_id).order('added_at', { ascending: false }),
        supabase.from('shared_collections').select('id, name, albums, created_at').eq('user_id', w.user_id).order('created_at', { ascending: false }),
      ])
      if (a.error) setErr(explain(a.error)); if (c.error) setErr(explain(c.error))
      setAlbums((a.data ?? []) as Alb[]); setCols((c.data ?? []) as Col[])
    } else { setAlbums([]); setCols([]) }
    setLoading(false)
  }, [me, u])
  useEffect(() => { void load() }, [load])

  async function run(fn: () => PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>, ok: string) {
    if (busy) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const { data, error } = await fn()
      if (error) setErr(explain(error))
      else if (!data || !data.length) setErr('Nada foi alterado: o pedido pode ter mudado. A página foi atualizada.')
      else setMsg(ok)
      await load(true)
    } catch (x: any) { setErr(explain(x)) } finally { setBusy(false) }
  }

  if (loading) return <p className="dim center">Carregando...</p>
  if (!who) return (
    <div>
      <h1>Perfil não encontrado</h1>
      <p className="dim">Não existe ninguém com o username <b>@{u}</b>, ou o perfil é privado. <a className="u" href="#/friends">Buscar amigos</a></p>
    </div>
  )
  const own = who.user_id === me
  const mine = own && !asVisitor
  const url = avatarUrl(who.avatar_path)
  const vis = who.library_visibility
  const shared = mine || (vis === 'public' && who.is_public) || (vis === 'friends' && (own || rel?.status === 'accepted'))

  let action = null
  if (!own) {
    if (!rel) action = <button className="on" disabled={busy} onClick={() => void run(() => supabase!.from('friendships').insert({ addressee_id: who.user_id }).select('id'), 'Pedido enviado.')}>pedir amizade</button>
    else if (rel.status === 'accepted') action = <span className="ok">amigos</span>
    else if (rel.status === 'pending' && rel.requester_id === me) action = <span className="dim">pedido enviado</span>
    else if (rel.status === 'pending') action = <button className="on" disabled={busy} onClick={() => void run(() => supabase!.from('friendships').update({ status: 'accepted' }).eq('id', rel.id).select('id'), 'Amizade aceita.')}>aceitar pedido</button>
    else if (rel.requester_id === me) action = <span className="dim">pedido recusado</span>
  }

  const hidden = vis === 'friends' ? `A biblioteca de ${who.display_name} é visível só para amigos.` : 'Esta pessoa não compartilha a biblioteca.'
  const shown = tab === 'all' ? albums : albums.filter(a => a.status === tab)
  const byMbid = new Map(albums.map(a => [a.mbid, a]))
  const n = (s: Status) => albums.filter(a => a.status === s).length

  return (
    <div className={'lk lk-' + (look?.layout ?? 'padrao')}>
      {look?.cover && <div className="lk-cover" style={coverCss(look.cover)} role="img" aria-label="Imagem de capa" />}
      <div className="lk-head">
        <div className="pav big">{url ? <img src={url} alt={`Foto de ${who.display_name}`} /> : <span aria-hidden="true">{who.display_name.charAt(0).toUpperCase()}</span>}</div>
        <div className="lk-id">
          <h1>{who.display_name}</h1>
          <p className="dim">@{who.username}</p>
          {who.bio && <p className="bio">{who.bio}</p>}
          <div className="acts">{action}{mine && <a className="u" href="#/profile">editar meu perfil</a>}{own && <button className="ghost" onClick={() => setAsVisitor(v => !v)}>{asVisitor ? 'voltar à minha visão' : 'ver como visitante'}</button>}</div>
          {asVisitor && <p className="dim small">Visão de visitante: sem os botões de edição e só com o que a sua configuração de privacidade deixa à mostra.</p>}
        </div>
      </div>
      {look && shared && <Featured look={look} albums={albums} cols={cols} mine={mine} />}
      {err && <p className="err" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}

      {!shared ? (
        <p className="empty">{hidden}</p>
      ) : (
        <>
          <h2>biblioteca ({albums.length})</h2>
          {albums.length === 0 ? <p className="empty">Biblioteca vazia.</p> : <>
            <div className="filters">{TABS.map(([k, l]) => (
              <button key={k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>
                {l} ({k === 'all' ? albums.length : n(k)})
              </button>))}
            </div>
            <Grid list={shown} />
          </>}
          {cols.length > 0 && <>
            <h2>coleções ({cols.length})</h2>
            {cols.map(c => {
              const list = c.albums.map(id => byMbid.get(id)).filter((x): x is Alb => !!x)
              return (
                <details key={c.id} className="coll">
                  <summary>{c.name} <span className="dim">({list.length} {list.length === 1 ? 'álbum' : 'álbuns'})</span></summary>
                  <Grid list={list} />
                </details>)
            })}
          </>}
          <p className="dim small">Notas, tags e histórico de audições não são compartilhados.</p>
        </>
      )}
    </div>
  )
}

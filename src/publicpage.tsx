import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { avatarUrl } from './profile'
import { Cover, LABEL } from './ui'
import { Featured, coverCss, parseLook, useApplyLook, type Look } from './look'
import type { Status } from './store'

// Página aberta sem login (#/u/username). Lê só pelas funções public_* da migration 0004:
// nada aqui usa uma sessão, e nenhum link leva a telas que exigem conta.
interface Pub { user_id: string; username: string; display_name: string; bio: string; avatar_path: string | null; look: unknown; show_library: boolean }
interface Alb { mbid: string; title: string; artist: string; year: string | null; status: Status; rating: number | null }
interface Col { id: string; name: string; albums: string[] }
const USERNAME_RE = /^[a-z0-9_]{3,20}$/
const TABS: ['all' | Status, string][] = [['all', 'todos'], ['listened', LABEL.listened], ['listening', LABEL.listening], ['want', LABEL.want]]

function Grid({ list }: { list: Alb[] }) {
  if (!list.length) return <p className="empty">Nada por aqui.</p>
  return (
    <div className="grid">{list.map(a => (
      <div key={a.mbid} className="item">
        <Cover mbid={a.mbid} title={a.title} artist={a.artist} />
        <div className="meta"><b>{a.title}</b><span>{a.artist}{a.year ? `, ${a.year}` : ''}</span></div>
        {a.rating ? <span className="dim" aria-label={`nota ${a.rating} de 5`}>{'★'.repeat(a.rating)}</span> : null}
      </div>))}
    </div>
  )
}

export function PublicPage({ username }: { username: string }) {
  const u = username.toLowerCase()
  const [who, setWho] = useState<Pub | null>(null)
  const [look, setLook] = useState<Look | null>(null)
  const [albums, setAlbums] = useState<Alb[]>([])
  const [cols, setCols] = useState<Col[]>([])
  const [state, setState] = useState<'loading' | 'none' | 'error' | 'ok'>('loading')
  const [tab, setTab] = useState<'all' | Status>('all')
  useApplyLook(look)

  useEffect(() => {
    if (!supabase) return
    if (!USERNAME_RE.test(u)) { setState('none'); return }
    let live = true
    setState('loading')
    void (async () => {
      const p = await supabase!.rpc('public_profile', { p_username: u })
      if (!live) return
      if (p.error) { setState('error'); return }
      const w = ((p.data ?? []) as Pub[])[0]
      if (!w) { setState('none'); return }
      setWho(w); setLook(parseLook(w.look, w.user_id))
      if (w.show_library) {
        const [a, c] = await Promise.all([supabase!.rpc('public_library', { p_username: u }), supabase!.rpc('public_collections', { p_username: u })])
        if (!live) return
        setAlbums((a.data ?? []) as Alb[])
        setCols(((c.data ?? []) as Col[]).map(x => ({ ...x, albums: Array.isArray(x.albums) ? x.albums.filter(m => typeof m === 'string') : [] })))
      }
      setState('ok')
    })()
    return () => { live = false }
  }, [u])
  useEffect(() => {
    if (who) document.title = `${who.display_name} (@${who.username}) · soundmap`
    return () => { document.title = 'soundmap' }
  }, [who])

  const head = (
    <header className="top">
      <a href="#/" className="logo">soundmap</a>
      <nav><a href="#/">entrar</a><a href="#/">criar conta</a></nav>
    </header>
  )
  if (state === 'loading') return <>{head}<main><p className="dim center">Carregando...</p></main></>
  if (state === 'error') return <>{head}<main><h1>Não foi possível carregar</h1><p className="err" role="alert">Tente de novo em instantes.</p></main></>
  if (state === 'none' || !who) return (
    <>{head}<main>
      <h1>Perfil não encontrado</h1>
      <p className="dim">Não existe ninguém com o username <b>@{u}</b>, ou a página não é pública. <a className="u" href="#/">Entrar no soundmap</a></p>
    </main></>
  )

  const url = avatarUrl(who.avatar_path)
  const shown = tab === 'all' ? albums : albums.filter(a => a.status === tab)
  const byMbid = new Map(albums.map(a => [a.mbid, a]))
  const n = (s: Status) => albums.filter(a => a.status === s).length
  return (
    <>
      {head}
      <main>
        <div className={'lk lk-' + (look?.layout ?? 'padrao')}>
          {look?.cover && <div className="lk-cover" style={coverCss(look.cover)} role="img" aria-label="Imagem de capa" />}
          <div className="lk-head">
            <div className="pav big">{url ? <img src={url} alt={`Foto de ${who.display_name}`} /> : <span aria-hidden="true">{who.display_name.charAt(0).toUpperCase()}</span>}</div>
            <div className="lk-id">
              <h1>{who.display_name}</h1>
              <p className="dim">@{who.username}</p>
              {who.bio && <p className="bio">{who.bio}</p>}
            </div>
          </div>
          {look && who.show_library && <Featured look={look} albums={albums} cols={cols} mine={false} plain />}
          {look && !who.show_library && (look.artists.length > 0 || look.tracks.length > 0) && <Featured look={look} albums={[]} cols={[]} mine={false} plain />}
          {who.show_library && <>
            <h2>biblioteca ({albums.length})</h2>
            {albums.length === 0 ? <p className="empty">Biblioteca vazia.</p> : <>
              <div className="filters">{TABS.map(([k, l]) => (
                <button key={k} className={tab === k ? 'on' : 'ghost'} onClick={() => setTab(k)}>{l} ({k === 'all' ? albums.length : n(k)})</button>))}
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
          </>}
        </div>
        <footer className="foot">
          <span className="dim">Notas, tags e histórico de audições nunca são compartilhados.</span>
          <a className="u" href="#/">quer ter a sua? crie uma conta</a>
        </footer>
      </main>
    </>
  )
}

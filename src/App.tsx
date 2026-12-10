import { useEffect, useMemo, useState } from 'react'
import { AuthProvider, AuthScreen, ResetPassword, SetupNotice, signOut, useAuth } from './auth'
import { configured } from './supabase'
import { openStore, closeStore, currentUserId, retryLoad, useStoreMeta, legacyInfo, importLegacy, dismissLegacy, flush } from './store'
import { Home, Search, Library, Want, AlbumPage } from './views'
import { Discover } from './discover'
import { ArtistPage, TrackPage, ByAlbum } from './artist'
import { History, Stats, Collections, CollectionPage } from './personal'
import { Profile } from './profile'
import { Friends } from './friends'
import { Users } from './users'
import { useMe } from './me'
import { Feed } from './feed'
import { UserPage } from './userpage'
import { PublicPage } from './publicpage'
import { ImportPage } from './onboarding'
import { Genres } from './gostos'
const useHash = () => {
  const [h, setH] = useState(location.hash.slice(1) || '/')
  useEffect(() => {
    let prev = (location.hash.slice(1) || '/').split('?')[0]
    // só volta ao topo ao mudar de página; trocar o texto da busca (mesma página) não mexe na rolagem
    const f = () => { const n = location.hash.slice(1) || '/'; setH(n); if (n.split('?')[0] !== prev) scrollTo(0, 0); prev = n.split('?')[0] }
    addEventListener('hashchange', f); return () => removeEventListener('hashchange', f)
  }, [])
  return h
}
// Navegação em grupos: cada grupo tem uma entrada no menu principal e, quando há mais de uma página, um submenu.
// `own` lista os caminhos (exatos ou por prefixo, terminados em /) que pertencem ao grupo.
interface Group { to: string; label: string; own: string[]; sub?: [string, string][] }
const GROUPS: Group[] = [
  { to: '/', label: 'início', own: ['/'] },
  { to: '/library', label: 'biblioteca', own: ['/library', '/want', '/collections', '/collection/', '/import'],
    sub: [['/library', 'álbuns'], ['/want', 'quero ouvir'], ['/collections', 'coleções'], ['/import', 'importar']] },
  { to: '/search', label: 'explorar', own: ['/search', '/discover', '/generos'], sub: [['/search', 'buscar'], ['/discover', 'descobrir'], ['/generos', 'gêneros']] },
  { to: '/history', label: 'audições', own: ['/history', '/stats'], sub: [['/history', 'histórico'], ['/stats', 'estatísticas']] },
  { to: '/feed', label: 'pessoas', own: ['/feed', '/friends', '/users', '/u/'], sub: [['/feed', 'ouvindo agora'], ['/users', 'todo mundo'], ['/friends', 'meus amigos']] },
]
const inGroup = (g: Group, path: string) => g.own.some(o => (o.endsWith('/') && o !== '/' ? path.startsWith(o) : path === o))
function Shell() {
  const h = useHash()
  const [path, qs] = h.split('?')
  const params = new URLSearchParams(qs || '')
  const q = params.get('q') || ''
  let page
  if (path.startsWith('/album/')) page = <AlbumPage key={path} mbid={path.slice(7)} />
  else if (path.startsWith('/artist/')) page = <ArtistPage key={path} mbid={path.slice(8)} name={params.get('n') || ''} />
  else if (path.startsWith('/track/')) page = <TrackPage key={h} mbid={path.slice(7)} rg={params.get('rg') || ''} />
  else if (path.startsWith('/by/')) page = <ByAlbum key={path} rg={path.slice(4)} />
  else if (path === '/discover') page = <Discover />
  else if (path === '/generos') page = <Genres />
  else if (path === '/search') page = <Search q={q} />
  else if (path.startsWith('/collection/')) page = <CollectionPage key={path} id={path.slice(12)} />
  else if (path === '/collections') page = <Collections />
  else if (path === '/history') page = <History />
  else if (path === '/stats') page = <Stats />
  else if (path === '/library') page = <Library tag={params.get('tag') || ''} />
  else if (path === '/want') page = <Want />
  else if (path === '/profile') page = <Profile />
  else if (path === '/friends') page = <Friends />
  else if (path === '/users') page = <Users />
  else if (path === '/feed') page = <Feed />
  else if (path === '/import') page = <ImportPage />
  else if (path.startsWith('/u/')) page = <UserPage key={path} username={decodeURIComponent(path.slice(3))} />
  else page = <Home />
  const group = GROUPS.find(g => inGroup(g, path))
  return (
    <>
      <header className="top">
        <a href="#/" className="logo">soundmap</a>
        <nav className="main" aria-label="Principal">{GROUPS.map(g => <a key={g.to} href={'#' + g.to} className={g === group ? 'on' : ''} aria-current={g === group ? 'page' : undefined}>{g.label}</a>)}</nav>
        <Account />
      </header>
      {group?.sub && <nav className="subnav" aria-label={group.label}>{group.sub.map(([p, l]) => <a key={p} href={'#' + p} className={path === p || (p === '/collections' && path.startsWith('/collection/')) ? 'on' : ''}>{l}</a>)}</nav>}
      <LegacyBanner />
      <main>{page}</main>
    </>
  )
}

function Account() {
  const { user } = useAuth()
  const m = useStoreMeta()
  const me = useMe(user?.id)
  const st = m.sync === 'error' || m.offline ? `sem sincronizar${m.pending ? ` (${m.pending})` : ''}` : m.sync === 'saving' ? 'salvando...' : 'salvo'
  return (
    <div className="account">
      <span className={'sync' + (m.sync === 'error' || m.offline ? ' bad' : '')} role="status" aria-live="polite">{st}</span>
      {me && <a href={'#/u/' + me.username} className="dim who" title={'@' + me.username}>{me.display_name}</a>}
      <a href="#/profile" className="u">perfil</a>
      <button className="ghost" onClick={() => void signOut()}>sair</button>
    </div>
  )
}

function LegacyBanner() {
  const { user } = useAuth()
  const me = useMe(user?.id)
  const m = useStoreMeta()
  const [n, setN] = useState(0)
  const info = useMemo(() => (m.ready && !m.offline ? legacyInfo() : null), [m.ready, m.offline, user?.id, n])
  if (!info) return null
  const parts = [`${info.albums} ${info.albums === 1 ? 'álbum' : 'álbuns'}`, info.collections ? `${info.collections} ${info.collections === 1 ? 'coleção' : 'coleções'}` : ''].filter(Boolean).join(' e ')
  return (
    <div className="banner" role="region" aria-label="Dados antigos">
      <span>Tem {parts} salvos neste navegador de antes das contas. Quer trazer {me ? <>pra conta de <b>{me.display_name}</b></> : 'pra sua conta'}?</span>
      <span className="acts">
        <button className="on" onClick={() => { const r = importLegacy(); if (r) alert(`${r.albums} álbuns${r.collections ? ` e ${r.collections} coleções` : ''} importados. O que estava no navegador continua lá como backup.`); setN(x => x + 1) }}>importar</button>
        <button className="ghost" onClick={() => { dismissLegacy(); setN(x => x + 1) }}>agora não</button>
      </span>
    </div>
  )
}

// Libera o app só com sessão ativa e a biblioteca da conta carregada.
function Gate() {
  const { phase, user } = useAuth()
  const m = useStoreMeta()
  const h = useHash()
  const id = user?.id
  useEffect(() => {
    if (phase !== 'in' || !id) return
    openStore(id)
    return () => {
      // Sessão encerrada ou trocada: só apaga a cópia local se tudo já estiver no servidor.
      if (currentUserId() !== id) return
      void flush().then(left => { if (currentUserId() === id) closeStore(left === 0) }) // não fecha a conta que acabou de entrar
    }
  }, [phase, id])
  if (!configured) return <SetupNotice />
  if (phase === 'loading') return <p className="dim center">Carregando...</p>
  if (phase === 'recovery') return <ResetPassword />
  if (phase === 'out') {
    // Página pública de perfil (#/u/username): abre sem login. Todo o resto exige conta.
    const pub = h.split('?')[0].match(/^\/u\/([^/]+)$/)
    return pub ? <PublicPage key={pub[1]} username={decodeURIComponent(pub[1])} /> : <AuthScreen />
  }
  if (m.loadError) return <div className="auth"><h1>Não foi possível carregar</h1><p className="err">{m.loadError}</p><button onClick={retryLoad}>tentar de novo</button> <button className="ghost" onClick={() => void signOut()}>sair</button></div>
  if (!m.ready) return <p className="dim center">Carregando sua biblioteca...</p>
  return <Shell />
}
export default function App() { return <AuthProvider><Gate /></AuthProvider> }

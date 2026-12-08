import { useEffect, useState } from 'react'
import { Home, Search, Library, Want, AlbumPage, Discover } from './views'
import { ArtistPage, TrackPage, ByAlbum } from './artist'
import { History, Stats, Collections, CollectionPage } from './personal'
const useHash = () => {
  const [h, setH] = useState(location.hash.slice(1) || '/')
  useEffect(() => { const f = () => { setH(location.hash.slice(1) || '/'); scrollTo(0, 0) }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  return h
}
const NAV: [string, string][] = [['/', 'início'], ['/search', 'buscar'], ['/library', 'biblioteca'], ['/collections', 'coleções'], ['/want', 'quero ouvir'], ['/history', 'histórico'], ['/stats', 'estatísticas'], ['/discover', 'descobrir']]
export default function App() {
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
  else if (path === '/search') page = <Search key={q} q={q} />
  else if (path.startsWith('/collection/')) page = <CollectionPage key={path} id={path.slice(12)} />
  else if (path === '/collections') page = <Collections />
  else if (path === '/history') page = <History />
  else if (path === '/stats') page = <Stats />
  else if (path === '/library') page = <Library tag={params.get('tag') || ''} />
  else if (path === '/want') page = <Want />
  else page = <Home />
  return (
    <>
      <header className="top">
        <a href="#/" className="logo">soundmap</a>
        <nav>{NAV.map(([p, l]) => <a key={p} href={'#' + p} className={path === p ? 'on' : ''}>{l}</a>)}</nav>
      </header>
      <main>{page}</main>
    </>
  )
}

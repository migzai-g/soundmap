import { useId, useState } from 'react'
import { details, type Hit, type Details } from './api'
import { add, find, useAlbums, useCollections, toggleInCollection, createCollection, type Status } from './store'

// Coloca um álbum de fora da biblioteca nela (com gêneros e faixas, se o MusicBrainz responder a tempo). Se já estiver, não faz nada.
export async function ensureInLibrary(h: Hit, status: Status = 'want') {
  if (find(h.mbid)) return
  let d: Partial<Details> = {}
  try { d = await details(h.mbid) } catch { /* adiciona com dados básicos; detalhes carregam na página do álbum */ }
  add({ mbid: h.mbid, title: h.title, artist: h.artist, year: h.year, genres: d.genres || [], tracks: d.tracks || [] }, status)
}

// Guardar um álbum em uma coleção, de qualquer lugar (busca, descobrir, discografia). Quem ainda não está na biblioteca entra em
// "quero ouvir": coleções só guardam álbuns da biblioteca.
export function ListMenu({ hit }: { hit: Hit }) {
  const id = useId()
  const cols = useCollections()
  const own = useAlbums().some(a => a.mbid === hit.mbid)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const inN = cols.filter(c => c.albums.includes(hit.mbid)).length
  async function run(f: () => void) {
    setBusy(true)
    try { await ensureInLibrary(hit); f() } finally { setBusy(false) }
  }
  return (
    <div className="lmenu" onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
      <button className="ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}>
        {inN ? `em ${inN} ${inN === 1 ? 'coleção' : 'coleções'}` : 'adicionar a coleção'}
      </button>
      {open && (
        <div id={id} className="lpop" role="group" aria-label="Coleções">
          {cols.map(c => (
            <label key={c.id} className="chk">
              <input type="checkbox" checked={c.albums.includes(hit.mbid)} disabled={busy} onChange={() => void run(() => toggleInCollection(c.id, hit.mbid))} />
              <span>{c.name}</span>
            </label>
          ))}
          <form className="inline" onSubmit={e => { e.preventDefault(); if (name.trim() && !busy) void run(() => { createCollection(name, hit.mbid); setName('') }) }}>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="nova coleção" aria-label="Nome da nova coleção" maxLength={80} />
            <button disabled={busy || !name.trim()}>criar</button>
          </form>
          {busy ? <p className="dim small" role="status">Salvando...</p>
            : !own && <p className="dim small">O álbum também entra em "quero ouvir".</p>}
        </div>
      )}
    </div>
  )
}

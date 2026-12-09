import { useEffect, useRef, useState } from 'react'
import { isAbort, type Hit } from './api'
import { addMany, find, useAlbums, type Status } from './store'
import { parseCsv, analyze, type Analysis } from './csv'
import { STARTER, resolveAlbum } from './starter'
import { HitGrid } from './views'

const toNew = (h: Hit) => ({ mbid: h.mbid, title: h.title, artist: h.artist, year: h.year, genres: [], tracks: [] })

// Sugestões para a primeira visita: dez discos clássicos com os botões de sempre ("quero ouvir" / "já ouvi").
export function Starter({ onClose }: { onClose?: () => void }) {
  const lib = useAlbums()
  const [hits, setHits] = useState<Hit[]>([])
  const [state, setState] = useState<'loading' | 'done' | 'error'>('loading')
  useEffect(() => {
    const ac = new AbortController()
    ;(async () => {
      const out: Hit[] = []
      let fails = 0
      for (const s of STARTER) {
        if (ac.signal.aborted) return
        try {
          const h = await resolveAlbum(s.artist, s.title, ac.signal)
          if (h) { out.push(h); setHits([...out]) }
        } catch (e) {
          if (isAbort(e)) return
          if (++fails >= 3) { setState('error'); return }
        }
      }
      if (!ac.signal.aborted) setState(out.length ? 'done' : 'error')
    })()
    return () => ac.abort()
  }, [])
  const missing = hits.filter(h => !lib.some(a => a.mbid === h.mbid))
  return (
    <section className="start">
      <h2>comece por aqui</h2>
      <p className="dim">Dez discos que muita gente considera essenciais. Marque o que você já ouviu ou quer ouvir, e sua biblioteca já nasce com algo.</p>
      {hits.length > 0 && <HitGrid hits={hits} />}
      {state === 'loading' && <p className="dim">Buscando no MusicBrainz... {hits.length}/{STARTER.length}</p>}
      {state === 'error' && <p className="err">Não foi possível carregar as sugestões agora. Use a busca acima ou importe um CSV.</p>}
      <div className="acts start-acts">
        {missing.length > 0 && <button onClick={() => addMany(missing.map(toNew), 'want')}>adicionar todos em "quero ouvir"</button>}
        {onClose && <button className="ghost" onClick={onClose}>dispensar sugestões</button>}
      </div>
    </section>
  )
}

interface Result { added: number; had: number; missed: string[]; stopped: boolean; error: string }

// Importa um CSV do Last.fm, Spotify ou Discogs: agrupa por álbum, procura cada um no MusicBrainz (1 consulta por segundo)
// e adiciona tudo de uma vez ao final, ou o que já foi encontrado se o usuário parar.
export function ImportCsv() {
  const lib = useAlbums()
  const [an, setAn] = useState<Analysis | null>(null)
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [limit, setLimit] = useState(50)
  const [status, setStatus] = useState<Status>('listened')
  const [run, setRun] = useState<{ done: number; total: number } | null>(null)
  const [res, setRes] = useState<Result | null>(null)
  const ac = useRef<AbortController | null>(null)
  useEffect(() => () => ac.current?.abort(), [])

  async function pick(f?: File) {
    setErr(''); setRes(null); setAn(null)
    if (!f) return
    try {
      const a = analyze(parseCsv(await f.text()))
      if (!a.cands.length) throw new Error('Nenhum álbum encontrado no arquivo.')
      setName(f.name); setAn(a); setLimit(Math.min(50, a.cands.length))
    } catch (e: any) { setErr(e?.message || 'Não foi possível ler o arquivo.') }
  }
  async function start() {
    if (!an || run) return
    const c = new AbortController()
    ac.current = c
    const list = an.cands.slice(0, limit), found: Hit[] = [], missed: string[] = []
    let fails = 0, error = ''
    setRes(null); setRun({ done: 0, total: list.length })
    for (let i = 0; i < list.length && !c.signal.aborted; i++) {
      const x = list[i]
      try {
        const h = await resolveAlbum(x.artist, x.album, c.signal)
        if (h) found.push(h); else missed.push(`${x.artist} — ${x.album}`)
        fails = 0
      } catch (e) {
        if (isAbort(e)) break
        missed.push(`${x.artist} — ${x.album}`)
        if (++fails >= 3) { error = 'O MusicBrainz parou de responder. O que já foi encontrado foi adicionado; tente de novo daqui a pouco.'; break }
      }
      setRun({ done: i + 1, total: list.length })
    }
    const had = found.filter(h => find(h.mbid)).length
    const added = addMany(found.map(toNew), status)
    setRun(null); ac.current = null
    setRes({ added, had, missed, stopped: c.signal.aborted, error })
  }

  return (
    <section className="import">
      <p className="dim small">Aceita o CSV exportado do Last.fm (colunas artist e album), do Spotify (como o do Exportify: Album Name e Artist Name(s)) ou do Discogs (coleção: Artist e Title). Os álbuns são agrupados e os mais ouvidos vêm primeiro.</p>
      <label className="ghost">escolher arquivo CSV<input type="file" accept=".csv,text/csv,text/plain" hidden disabled={!!run} onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} /></label>
      {err && <p className="err">{err}</p>}
      {an && (
        <div className="imp-box">
          <p><b>{name}</b> <span className="dim">· {an.source} · {an.rows} linhas · {an.cands.length} álbuns diferentes</span></p>
          <div className="lk-row">
            <label>importar os primeiros
              <select value={limit} disabled={!!run} onChange={e => setLimit(Number(e.target.value))}>
                {[...new Set([10, 25, 50, 100, 200, an.cands.length].filter(n => n <= an.cands.length))].sort((a, b) => a - b).map(n => <option key={n} value={n}>{n === an.cands.length ? `todos (${n})` : n}</option>)}
              </select>
            </label>
            <label>marcar como
              <select value={status} disabled={!!run} onChange={e => setStatus(e.target.value as Status)}>
                <option value="listened">ouvido</option><option value="want">quero ouvir</option>
              </select>
            </label>
          </div>
          {!run && <button className="on" onClick={() => void start()}>importar {limit} {limit === 1 ? 'álbum' : 'álbuns'}</button>}
          {run && (
            <div className="prog" role="status" aria-live="polite">
              <p>Procurando no MusicBrainz: {run.done}/{run.total}. São cerca de {Math.max(1, Math.ceil((run.total - run.done) * 1.2))}s restantes.</p>
              <progress value={run.done} max={run.total} />
              <button onClick={() => ac.current?.abort()}>parar e adicionar o que já foi encontrado</button>
            </div>
          )}
        </div>
      )}
      {res && (
        <div className="imp-box" role="status">
          <p>{res.stopped ? 'Importação interrompida. ' : ''}{res.added} {res.added === 1 ? 'álbum adicionado' : 'álbuns adicionados'}{res.had ? `, ${res.had} já estavam na biblioteca` : ''}{res.missed.length ? `, ${res.missed.length} sem correspondência` : ''}.</p>
          {res.error && <p className="err">{res.error}</p>}
          {res.missed.length > 0 && <details><summary className="dim">ver os que não foram encontrados</summary><ul className="miss">{res.missed.slice(0, 50).map(m => <li key={m}>{m}</li>)}</ul>{res.missed.length > 50 && <p className="dim small">e mais {res.missed.length - 50}.</p>}</details>}
          <p><a href="#/library" className="u">ver biblioteca</a>{lib.length ? <span className="dim"> · {lib.length} álbuns no total</span> : null}</p>
        </div>
      )}
    </section>
  )
}

export function ImportPage() {
  return (
    <>
      <section className="hero"><h1>Importar de outro lugar.</h1></section>
      <ImportCsv />
    </>
  )
}

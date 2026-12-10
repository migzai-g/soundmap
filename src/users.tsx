import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { avatarUrl } from './profile'

interface Row { user_id: string; username: string; display_name: string; bio: string; avatar_path: string | null }
const PAGE = 40

// Tira o que quebraria o filtro .or() do PostgREST e os curingas do ilike.
const clean = (s: string) => s.replace(/[%_,()*\\]/g, ' ').trim()

export function Users() {
  const { user } = useAuth()
  const me = user?.id
  const [q, setQ] = useState(''), [term, setTerm] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true), [more, setMore] = useState(false)
  const [err, setErr] = useState('')

  async function fetchPage(from: number, t: string) {
    if (!supabase) return null
    let query = supabase.from('profiles')
      .select('user_id, username, display_name, bio, avatar_path', { count: 'exact' })
      .order('created_at', { ascending: false }).order('user_id').range(from, from + PAGE - 1)
    const c = clean(t)
    if (c) query = query.or(`username.ilike.%${c}%,display_name.ilike.%${c}%`)
    const r = await query
    if (r.error) { setErr('Não deu pra carregar a lista agora. Tenta de novo daqui a pouco.'); return null }
    setErr('')
    return { list: (r.data ?? []) as Row[], count: r.count ?? 0 }
  }

  useEffect(() => {
    let live = true
    setLoading(true)
    void fetchPage(0, term).then(r => {
      if (!live) return
      if (r) { setRows(r.list); setTotal(r.count) }
      setLoading(false)
    })
    return () => { live = false }
  }, [term])

  async function loadMore() {
    if (more) return
    setMore(true)
    const r = await fetchPage(rows.length, term)
    if (r) { setRows(x => [...x, ...r.list.filter(n => !x.some(o => o.user_id === n.user_id))]); setTotal(r.count) }
    setMore(false)
  }

  const submit = (e: FormEvent) => { e.preventDefault(); setTerm(q) }

  return (
    <div>
      <h1>Todo mundo</h1>
      <p className="dim">Quem já tem conta no soundmap. Abre um perfil pra ver o que a pessoa ouve.</p>
      <form className="sbox" onSubmit={submit} noValidate>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="nome ou @username" aria-label="Buscar pessoas" autoComplete="off" autoCapitalize="none" spellCheck={false} />
        <button className="on">buscar</button>
        {term && <button type="button" className="ghost" onClick={() => { setQ(''); setTerm('') }}>limpar</button>}
      </form>
      {err && <p className="err" role="alert">{err}</p>}
      {loading ? <p className="dim center">Carregando...</p> : rows.length === 0 && !err ? (
        <p className="empty">{term ? `Ninguém com "${term}".` : 'Ninguém por aqui ainda.'}</p>
      ) : (
        <>
          <ul className="people">
            {rows.map(w => {
              const url = avatarUrl(w.avatar_path)
              return (
                <li key={w.user_id}>
                  <div className="pav">{url ? <img src={url} alt="" /> : <span aria-hidden="true">{(w.display_name || w.username).charAt(0).toUpperCase()}</span>}</div>
                  <div className="qinfo">
                    <b><a href={'#/u/' + w.username}>{w.display_name}</a></b>
                    <span className="dim">@{w.username}{w.user_id === me ? ' · você' : ''}</span>
                    {w.bio && <span className="dim small">{w.bio}</span>}
                  </div>
                </li>
              )
            })}
          </ul>
          {rows.length < total && <p><button onClick={() => void loadMore()} disabled={more}>{more ? 'carregando...' : `ver mais (${total - rows.length})`}</button></p>}
        </>
      )}
    </div>
  )
}

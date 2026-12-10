import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { avatarUrl } from './profile'

type St = 'pending' | 'accepted' | 'declined'
interface Row { id: string; requester_id: string; addressee_id: string; status: St; created_at: string }
interface Who { user_id: string; username: string; display_name: string; avatar_path: string | null }
const USERNAME_RE = /^[a-z0-9_]{3,20}$/

function explain(e: { code?: string; message?: string }): string {
  if (e.code === '23505') return 'Já existe um pedido ou uma amizade com essa pessoa.'
  if (e.code === '23514') return 'Não é possível pedir amizade a si mesmo.'
  if (e.code === '42501' || /row-level security|not authorized|unauthorized/i.test(e.message || '')) return 'Sem permissão para esta ação. Entre de novo e tente outra vez.'
  if (/failed to fetch|network|load failed/i.test(e.message || '')) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível concluir (${e.message || 'erro desconhecido'}).`
}

function Person({ w, note, children }: { w?: Who; note?: string; children?: ReactNode }) {
  const url = avatarUrl(w?.avatar_path ?? null)
  const name = w?.display_name || 'Usuário'
  return (
    <li>
      <div className="pav">{url ? <img src={url} alt="" /> : <span aria-hidden="true">{name.charAt(0).toUpperCase()}</span>}</div>
      <div className="qinfo">
        <b>{w ? <a href={'#/u/' + w.username}>{name}</a> : name}</b>
        <span className="dim">{w ? '@' + w.username : 'perfil privado'}{note ? ` · ${note}` : ''}</span>
      </div>
      <span className="acts">{children}</span>
    </li>
  )
}

export function Friends() {
  const { user } = useAuth()
  const me = user?.id
  const [rows, setRows] = useState<Row[]>([])
  const [people, setPeople] = useState<Record<string, Who>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(''), [msg, setMsg] = useState('')
  const [q, setQ] = useState(''), [found, setFound] = useState<Who | null>(null), [none, setNone] = useState(false), [serr, setSerr] = useState('')

  const load = useCallback(async () => {
    if (!supabase || !me) return
    const r = await supabase.from('friendships').select('id, requester_id, addressee_id, status, created_at').order('created_at', { ascending: false })
    if (r.error) { setErr(explain(r.error)); setLoading(false); return }
    const list = (r.data ?? []) as Row[]
    const ids = [...new Set(list.map(x => (x.requester_id === me ? x.addressee_id : x.requester_id)))]
    const map: Record<string, Who> = {}
    if (ids.length) {
      // a RLS só devolve quem tem perfil público, é amigo ou tem pedido pendente com você
      const p = await supabase.from('profiles').select('user_id, username, display_name, avatar_path').in('user_id', ids)
      if (p.error) setErr(explain(p.error))
      for (const w of (p.data ?? []) as Who[]) map[w.user_id] = w
    }
    setRows(list); setPeople(map); setLoading(false)
  }, [me])
  useEffect(() => { void load() }, [load])

  async function run(fn: () => PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>, ok: string) {
    if (busy) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const { data, error } = await fn()
      if (error) setErr(explain(error))
      else if (!data || !data.length) setErr('Nada foi alterado: o pedido pode ter mudado. A lista foi atualizada.')
      else setMsg(ok)
      await load()
    } catch (x: any) { setErr(explain(x)) } finally { setBusy(false) }
  }
  const request = (uid: string) => run(() => supabase!.from('friendships').insert({ addressee_id: uid }).select('id'), 'Pedido enviado.')
  const answer = (id: string, status: 'accepted' | 'declined') =>
    run(() => supabase!.from('friendships').update({ status }).eq('id', id).select('id'), status === 'accepted' ? 'Amizade aceita.' : 'Pedido recusado.')
  const remove = (id: string, ok: string) => run(() => supabase!.from('friendships').delete().eq('id', id).select('id'), ok)

  async function search(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    const u = q.trim().replace(/^@/, '').toLowerCase()
    setFound(null); setNone(false); setSerr('')
    if (!USERNAME_RE.test(u)) return setSerr('Digite o username completo: 3 a 20 caracteres, só a-z, 0-9 e _.')
    const { data, error } = await supabase.rpc('find_user_by_username', { p_username: u })
    if (error) return setSerr(explain(error))
    const w = ((data ?? []) as Who[])[0]
    if (w) setFound(w); else setNone(true)
  }

  if (loading) return <p className="dim center">Carregando amigos...</p>
  const of = (r: Row) => people[r.requester_id === me ? r.addressee_id : r.requester_id]
  const received = rows.filter(r => r.status === 'pending' && r.addressee_id === me)
  const sent = rows.filter(r => r.requester_id === me && r.status !== 'accepted')
  const friends = rows.filter(r => r.status === 'accepted')
  const refused = rows.filter(r => r.status === 'declined' && r.addressee_id === me)
  const rel = found ? rows.find(r => r.requester_id === found.user_id || r.addressee_id === found.user_id) : undefined

  let action: ReactNode = null
  if (found) {
    if (!rel) action = <button className="on" disabled={busy} onClick={() => void request(found.user_id)}>pedir amizade</button>
    else if (rel.status === 'accepted') action = <span className="dim">já são amigos</span>
    else if (rel.status === 'pending' && rel.requester_id === me) action = <span className="dim">pedido enviado</span>
    else if (rel.status === 'pending') action = <button className="on" disabled={busy} onClick={() => void answer(rel.id, 'accepted')}>aceitar pedido</button>
    else if (rel.requester_id === me) action = <span className="dim">pedido recusado</span>
    else action = <button disabled={busy} onClick={() => void answer(rel.id, 'accepted')}>aceitar (você recusou antes)</button>
  }

  return (
    <div>
      <h1>Amigos</h1>
      <p className="dim">Acha alguém pelo username ou olha <a className="u" href="#/users">todo mundo</a>. Aceitou o pedido, cada um vê o que o outro deixou aberto.</p>
      <form className="sbox" onSubmit={search} noValidate>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="@username" aria-label="username" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={21} />
        <button className="on">buscar</button>
      </form>
      {serr && <p className="err" role="alert">{serr}</p>}
      {none && <p className="dim">Ninguém com esse username.</p>}
      {found && <ul className="people"><Person w={found}>{action}</Person></ul>}
      {err && <p className="err" role="alert">{err}</p>}
      {msg && <p className="ok" role="status">{msg}</p>}

      {received.length > 0 && <>
        <h2>pedidos recebidos ({received.length})</h2>
        <ul className="people">{received.map(r => (
          <Person key={r.id} w={of(r)}>
            <button className="on" disabled={busy} onClick={() => void answer(r.id, 'accepted')}>aceitar</button>
            <button className="ghost" disabled={busy} onClick={() => void answer(r.id, 'declined')}>recusar</button>
          </Person>))}</ul>
      </>}

      <h2>amigos ({friends.length})</h2>
      {friends.length === 0 ? <p className="empty">Nenhum amigo ainda.</p> :
        <ul className="people">{friends.map(r => (
          <Person key={r.id} w={of(r)}>
            <button className="ghost" disabled={busy} onClick={() => { if (confirm('Desfazer esta amizade?')) void remove(r.id, 'Amizade desfeita.') }}>desfazer</button>
          </Person>))}</ul>}

      {sent.length > 0 && <>
        <h2>pedidos enviados</h2>
        <ul className="people">{sent.map(r => (
          <Person key={r.id} w={of(r)} note={r.status === 'declined' ? 'recusado' : 'aguardando'}>
            {r.status === 'pending' && <button className="ghost" disabled={busy} onClick={() => void remove(r.id, 'Pedido cancelado.')}>cancelar</button>}
          </Person>))}</ul>
      </>}

      {refused.length > 0 && <>
        <h2>pedidos que você recusou</h2>
        <ul className="people">{refused.map(r => (
          <Person key={r.id} w={of(r)}>
            <button disabled={busy} onClick={() => void answer(r.id, 'accepted')}>aceitar</button>
            <button className="ghost" disabled={busy} onClick={() => void remove(r.id, 'Pedido apagado.')}>apagar</button>
          </Person>))}</ul>
      </>}
    </div>
  )
}

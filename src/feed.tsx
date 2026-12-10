import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { Cover, LABEL } from './ui'
import type { Status } from './store'

// O que os amigos andam ouvindo. Só leitura, e só com o que a biblioteca de cada amigo já deixa à mostra
// (view shared_albums): nunca notas, tags nem histórico. A ordem é pela data em que o álbum entrou na biblioteca,
// porque a coluna updated_at também muda quando a pessoa edita uma nota, e isso não deve aparecer para os outros.
interface Row { user_id: string; mbid: string; title: string; artist: string; year: string | null; status: Status; rating: number | null; added_at: number }
interface Who { user_id: string; username: string; display_name: string; avatar_path: string | null }
const LIMIT = 80

function explain(e: { message?: string }): string {
  if (/failed to fetch|network|load failed/i.test(e.message || '')) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível carregar (${e.message || 'erro desconhecido'}).`
}
function ago(ms: number): string {
  const d = Math.floor((Date.now() - ms) / 86400000)
  if (d <= 0) return 'hoje'
  if (d === 1) return 'ontem'
  if (d < 30) return `há ${d} dias`
  if (d < 365) { const m = Math.floor(d / 30); return `há ${m} ${m === 1 ? 'mês' : 'meses'}` }
  return new Date(ms).toLocaleDateString('pt-BR')
}

function Items({ rows, who }: { rows: Row[]; who: Record<string, Who> }) {
  return (
    <ol className="queue">{rows.map(a => {
      const w = who[a.user_id]
      return (
        <li key={a.user_id + a.mbid}>
          <a href={'#/album/' + a.mbid} className="qcover" aria-label={a.title}><Cover mbid={a.mbid} title={a.title} artist={a.artist} /></a>
          <div className="qinfo">
            <div className="meta"><b><a href={'#/album/' + a.mbid}>{a.title}</a></b><span>{a.artist}{a.year ? `, ${a.year}` : ''}</span></div>
            <span className="dim">
              {w ? <a href={'#/u/' + w.username}>{w.display_name}</a> : 'amigo'} · {LABEL[a.status]}
              {a.rating ? <> · <span aria-label={`nota ${a.rating} de 5`}>{'★'.repeat(a.rating)}</span></> : null} · {ago(a.added_at)}
            </span>
          </div>
        </li>)
    })}</ol>
  )
}

export function Feed() {
  const { user } = useAuth()
  const me = user?.id
  const [rows, setRows] = useState<Row[]>([])
  const [who, setWho] = useState<Record<string, Who>>({})
  const [friends, setFriends] = useState(0)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  const load = useCallback(async () => {
    if (!supabase || !me) return
    setErr('')
    const f = await supabase.from('friendships').select('requester_id, addressee_id').eq('status', 'accepted')
    if (f.error) { setErr(explain(f.error)); setLoading(false); return }
    const ids = [...new Set((f.data ?? []).map((x: { requester_id: string; addressee_id: string }) => (x.requester_id === me ? x.addressee_id : x.requester_id)))]
    setFriends(ids.length)
    if (!ids.length) { setRows([]); setWho({}); setLoading(false); return }
    const [a, p] = await Promise.all([
      supabase.from('shared_albums').select('user_id, mbid, title, artist, year, status, rating, added_at').in('user_id', ids).order('added_at', { ascending: false }).limit(LIMIT),
      supabase.from('profiles').select('user_id, username, display_name, avatar_path').in('user_id', ids),
    ])
    if (a.error) setErr(explain(a.error)); else if (p.error) setErr(explain(p.error))
    const map: Record<string, Who> = {}
    for (const w of (p.data ?? []) as Who[]) map[w.user_id] = w
    setRows((a.data ?? []) as Row[]); setWho(map); setLoading(false)
  }, [me])
  useEffect(() => { void load() }, [load])

  if (loading) return <p className="dim center">Carregando...</p>
  const now = rows.filter(r => r.status === 'listening')
  const rest = rows.filter(r => r.status !== 'listening')
  return (
    <div>
      <h1>Amigos ouvindo</h1>
      <p className="dim">O que seus amigos andam botando na biblioteca. Só aparece o que cada um deixou aberto.</p>
      <div className="acts"><button className="ghost" onClick={() => { setLoading(true); void load() }}>atualizar</button></div>
      {err && <p className="err" role="alert">{err}</p>}
      {!err && friends === 0 && <p className="empty">Sem amigos por aqui ainda. <a className="u" href="#/users">Dá uma olhada em todo mundo</a> ou <a className="u" href="#/friends">procura alguém pelo username.</a></p>}
      {!err && friends > 0 && rows.length === 0 && <p className="empty">Nenhum amigo seu abriu a biblioteca ainda.</p>}
      {now.length > 0 && <><h2>Ouvindo agora</h2><Items rows={now} who={who} /></>}
      {rest.length > 0 && <><h2>Adicionados recentemente</h2><Items rows={rest} who={who} /></>}
    </div>
  )
}

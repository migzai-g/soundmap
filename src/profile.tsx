import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { LookEditor } from './look'
import { WebPublic } from './webpublic'
import { setMe } from './me'

type Vis = 'private' | 'friends' | 'public'
export interface ProfileRow {
  user_id: string; username: string; display_name: string; bio: string
  avatar_path: string | null; is_public: boolean; library_visibility: Vis
}
const COLS = 'user_id, username, display_name, bio, avatar_path, is_public, library_visibility'
const USERNAME_RE = /^[a-z0-9_]{3,20}$/
const MAX_AVATAR = 2 * 1024 * 1024
const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }
const VIS: [Vis, string][] = [['private', 'só eu'], ['friends', 'só amigos'], ['public', 'qualquer usuário logado']]

export const avatarUrl = (path: string | null) =>
  path && supabase ? supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl : null

function explain(e: { code?: string; message?: string }): string {
  if (e.code === '23505') return 'Este username já está em uso. Escolha outro.'
  if (e.code === '23514') return 'Algum campo está fora do limite permitido.'
  if (e.code === '42501' || /row-level security|not authorized|unauthorized/i.test(e.message || '')) return 'Sem permissão para esta alteração. Entre de novo e tente outra vez.'
  if (/exceeded the maximum|too large|payload/i.test(e.message || '')) return 'A imagem passa de 2 MB.'
  if (/mime|not supported|invalid.*type/i.test(e.message || '')) return 'Formato não aceito. Use JPG, PNG, WebP ou GIF.'
  if (/failed to fetch|network|load failed/i.test(e.message || '')) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível concluir (${e.message || 'erro desconhecido'}).`
}

export function Profile() {
  const { user } = useAuth()
  const id = user?.id
  const [saved, setSaved] = useState<ProfileRow | null>(null) // o que está no servidor
  const [f, setF] = useState<ProfileRow | null>(null)         // o que está no formulário
  const [loading, setLoading] = useState(true)
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false), [up, setUp] = useState(false)
  const [err, setErr] = useState(''), [ok, setOk] = useState('')

  useEffect(() => {
    if (!supabase || !id) return
    let live = true
    setLoading(true); setErr('')
    void supabase.from('profiles').select(COLS).eq('user_id', id).maybeSingle().then(({ data, error }) => {
      if (!live) return
      if (error) setErr(explain(error))
      setSaved((data as ProfileRow | null) ?? null); setF((data as ProfileRow | null) ?? null); setLoading(false)
      if (data) setMe(id, { display_name: (data as ProfileRow).display_name, username: (data as ProfileRow).username })
    })
    return () => { live = false }
  }, [id, tick])

  const set = (p: Partial<ProfileRow>) => { setOk(''); setF(x => (x ? { ...x, ...p } : x)) }
  const dirty = !!f && !!saved && (f.username !== saved.username || f.display_name !== saved.display_name || f.bio !== saved.bio
    || f.is_public !== saved.is_public || f.library_visibility !== saved.library_visibility)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supabase || !f || !id || busy) return
    setErr(''); setOk('')
    const username = f.username.trim().toLowerCase(), name = f.display_name.trim()
    if (!USERNAME_RE.test(username)) return setErr('Username: de 3 a 20 caracteres, só letras minúsculas, números e _.')
    if (!name || name.length > 50) return setErr('Nome: de 1 a 50 caracteres.')
    if (f.bio.length > 160) return setErr('A bio pode ter no máximo 160 caracteres.')
    setBusy(true)
    try {
      const { data, error } = await supabase.from('profiles')
        .update({ username, display_name: name, bio: f.bio, is_public: f.is_public, library_visibility: f.library_visibility })
        .eq('user_id', id).select(COLS).single()
      if (error) setErr(explain(error))
      else { const d = data as ProfileRow; setSaved(d); setF(d); setMe(id, { display_name: d.display_name, username: d.username }); setOk('Perfil salvo.') }
    } catch (x: any) { setErr(explain(x)) } finally { setBusy(false) }
  }

  async function pickAvatar(file: File | undefined) {
    if (!file || !supabase || !id || up) return
    setErr(''); setOk('')
    const ext = TYPES[file.type]
    if (!ext) return setErr('Use uma imagem JPG, PNG, WebP ou GIF.')
    if (file.size > MAX_AVATAR) return setErr('A imagem passa de 2 MB.')
    setUp(true)
    try {
      const path = `${id}/${Date.now()}.${ext}` // nome novo a cada troca: evita cache da foto antiga
      const bucket = supabase.storage.from('avatars')
      const up1 = await bucket.upload(path, file, { contentType: file.type, cacheControl: '31536000' })
      if (up1.error) return setErr(explain(up1.error))
      const up2 = await supabase.from('profiles').update({ avatar_path: path }).eq('user_id', id)
      if (up2.error) { await bucket.remove([path]); return setErr(explain(up2.error)) }
      const old = saved?.avatar_path
      if (old) void bucket.remove([old])
      setSaved(x => (x ? { ...x, avatar_path: path } : x)); setF(x => (x ? { ...x, avatar_path: path } : x))
      setOk('Foto atualizada.')
    } catch (x: any) { setErr(explain(x)) } finally { setUp(false) }
  }

  async function removeAvatar() {
    if (!supabase || !id || up || !saved?.avatar_path) return
    setErr(''); setOk(''); setUp(true)
    try {
      const old = saved.avatar_path
      const { error } = await supabase.from('profiles').update({ avatar_path: null }).eq('user_id', id)
      if (error) return setErr(explain(error))
      void supabase.storage.from('avatars').remove([old])
      setSaved(x => (x ? { ...x, avatar_path: null } : x)); setF(x => (x ? { ...x, avatar_path: null } : x))
      setOk('Foto removida.')
    } catch (x: any) { setErr(explain(x)) } finally { setUp(false) }
  }

  if (loading) return <p className="dim center">Carregando perfil...</p>
  if (!f || !saved) return (
    <div>
      <h1>Perfil</h1>
      <p className="err" role="alert">{err || 'Seu perfil ainda não existe. Confere se a migration 0002 rodou no Supabase.'}</p>
      <button onClick={() => setTick(t => t + 1)}>tentar de novo</button>
    </div>
  )
  const url = avatarUrl(saved.avatar_path)
  return (
    <div>
      <h1>Perfil</h1>
      <p className="dim">É isso que os outros veem. Suas notas ficam só com você.</p>
      <div className="pf">
        <div className="pf-avatar">
          <div className="photo">{url ? <img src={url} alt={`Foto de ${saved.display_name}`} /> : <span aria-hidden="true">{(saved.display_name || saved.username).charAt(0).toUpperCase()}</span>}</div>
          <div className="acts">
            <label className="ghost" aria-disabled={up}>
              {up ? 'enviando...' : url ? 'trocar foto' : 'enviar foto'}
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden disabled={up}
                onChange={e => { void pickAvatar(e.target.files?.[0]); e.target.value = '' }} />
            </label>
            {url && <button className="ghost" disabled={up} onClick={() => void removeAvatar()}>remover</button>}
          </div>
          <span className="dim small">JPG, PNG, WebP ou GIF, até 2 MB.</span>
        </div>
        <form onSubmit={submit} noValidate>
          <label>username
            <input value={f.username} onChange={e => set({ username: e.target.value.toLowerCase() })} maxLength={20} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <span className="dim small">3 a 20 caracteres: minúsculas, números e _. É por ele que te acham.</span>
          </label>
          <label>nome de exibição
            <input value={f.display_name} onChange={e => set({ display_name: e.target.value })} maxLength={50} />
          </label>
          <label>bio
            <textarea value={f.bio} onChange={e => set({ bio: e.target.value })} maxLength={160} rows={3} />
            <span className="dim small">{f.bio.length}/160</span>
          </label>
          <label className="chk">
            <input type="checkbox" checked={f.is_public}
              onChange={e => set({ is_public: e.target.checked, library_visibility: !e.target.checked && f.library_visibility === 'public' ? 'friends' : f.library_visibility })} />
            perfil público (nome, bio e foto aparecem pra qualquer um que esteja logado)
          </label>
          <fieldset>
            <legend>quem pode ver minha biblioteca</legend>
            {VIS.map(([v, l]) => {
              const blocked = v === 'public' && !f.is_public
              return (
                <label key={v} className="chk">
                  <input type="radio" name="vis" checked={f.library_visibility === v} disabled={blocked} onChange={() => set({ library_visibility: v })} />
                  {l}{blocked && <span className="dim small"> (precisa do perfil público)</span>}
                </label>
              )
            })}
            <span className="dim small">Quem pode ver vê álbuns, notas de 1 a 5 e coleções. Suas anotações, tags e histórico de audições não saem daqui.</span>
          </fieldset>
          {err && <p className="err" role="alert">{err}</p>}
          {ok && <p className="ok" role="status">{ok}</p>}
          <div className="acts">
            <button className="on" disabled={busy || !dirty}>{busy ? 'salvando...' : 'salvar'}</button>
            {dirty && <button type="button" className="ghost" onClick={() => { setF(saved); setErr(''); setOk('') }}>descartar</button>}
          </div>
        </form>
      </div>
      <WebPublic uid={saved.user_id} username={saved.username} isPublic={saved.is_public} libVis={saved.library_visibility} />
      <LookEditor uid={saved.user_id} />
    </div>
  )
}

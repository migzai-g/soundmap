import { createContext, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase, configured } from './supabase'
import { closeStore, flush } from './store'

type Phase = 'loading' | 'out' | 'in' | 'recovery'
interface Auth { phase: Phase; user: User | null }
const Ctx = createContext<Auth>({ phase: 'loading', user: null })
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [s, setS] = useState<Auth>({ phase: configured ? 'loading' : 'out', user: null })
  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      // Não chamar a API do Supabase aqui dentro (pode travar); só atualiza o estado.
      if (event === 'PASSWORD_RECOVERY') setS({ phase: 'recovery', user: session?.user ?? null })
      else if (!session) setS({ phase: 'out', user: null })
      else setS(x => x.phase === 'recovery' && event !== 'SIGNED_OUT' ? x : { phase: 'in', user: session.user })
    })
    return () => data.subscription.unsubscribe()
  }, [])
  return <Ctx.Provider value={s}>{children}</Ctx.Provider>
}

// Sai da conta. Se alguma alteração ainda não chegou ao servidor, avisa e mantém a cópia deste navegador.
export async function signOut() {
  if (!supabase) return
  const left = await flush()
  if (left && !confirm(`${left} alteraç${left === 1 ? 'ão ainda não foi enviada' : 'ões ainda não foram enviadas'} à sua conta (sem conexão?). Elas ficam salvas neste navegador e serão enviadas quando você entrar de novo. Sair mesmo assim?`)) return
  await supabase.auth.signOut()
  closeStore(left === 0)
}

// Mensagens do Supabase Auth em português, pelo código de erro (message só como último recurso).
function explain(e: { code?: string; message?: string; status?: number }): string {
  switch (e.code) {
    case 'invalid_credentials': return 'E-mail ou senha incorretos.'
    case 'email_not_confirmed': return 'Confirme seu e-mail antes de entrar: procure a mensagem de confirmação na sua caixa de entrada.'
    case 'user_already_exists': case 'email_exists': return 'Este e-mail já tem cadastro. Use "entrar" ou recupere a senha.'
    case 'weak_password': return 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.'
    case 'same_password': return 'A nova senha precisa ser diferente da atual.'
    case 'over_request_rate_limit': case 'over_email_send_rate_limit': return 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.'
    case 'validation_failed': case 'email_address_invalid': return 'Confira o e-mail digitado.'
    case 'signup_disabled': return 'Novos cadastros estão desativados neste projeto.'
    case 'session_not_found': case 'refresh_token_not_found': case 'session_expired': return 'Sua sessão expirou. Entre de novo.'
  }
  if (/failed to fetch|network|load failed/i.test(e.message || '')) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível concluir (${e.message || 'erro desconhecido'}).`
}
const redirect = () => location.origin + location.pathname
const MIN = 8

type Mode = 'login' | 'signup' | 'forgot'
export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [info, setInfo] = useState('')
  const go = (m: Mode) => { setMode(m); setErr(''); setInfo(''); setPw(''); setPw2('') }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supabase || busy) return
    setErr(''); setInfo('')
    const mail = email.trim()
    if (!mail) return setErr('Informe seu e-mail.')
    if (mode !== 'forgot' && !pw) return setErr('Informe a senha.')
    if (mode === 'signup') {
      if (pw.length < MIN) return setErr(`A senha precisa ter pelo menos ${MIN} caracteres.`)
      if (pw !== pw2) return setErr('As senhas não coincidem.')
    }
    setBusy(true)
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email: mail, password: pw })
        if (error) setErr(explain(error))
      } else if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email: mail, password: pw, options: { emailRedirectTo: redirect() } })
        if (error) setErr(explain(error))
        else if (!data.session) { setInfo('Enviamos um e-mail para confirmar o cadastro. Abra o link neste mesmo navegador para entrar. Se não chegar, veja a caixa de spam.'); setPw(''); setPw2('') }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(mail, { redirectTo: redirect() })
        if (error) setErr(explain(error))
        else setInfo('Se este e-mail tiver cadastro, enviamos um link para criar uma nova senha. Abra o link neste mesmo navegador.')
      }
    } catch (x: any) { setErr(explain(x)) } finally { setBusy(false) }
  }
  const title = mode === 'login' ? 'Entrar' : mode === 'signup' ? 'Criar conta' : 'Recuperar senha'
  return (
    <div className="auth">
      <a href="#/" className="logo">soundmap</a>
      <h1>{title}</h1>
      <p className="dim">{mode === 'forgot' ? 'Informe seu e-mail para receber o link de redefinição.' : 'Sua biblioteca, notas, avaliações, coleções e histórico ficam salvos na sua conta.'}</p>
      <form onSubmit={submit} noValidate>
        <label>e-mail<input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" autoFocus required /></label>
        {mode !== 'forgot' && <label>senha<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'signup' ? MIN : undefined} required /></label>}
        {mode === 'signup' && <label>repita a senha<input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" required /></label>}
        {err && <p className="err" role="alert">{err}</p>}
        {info && <p className="ok" role="status">{info}</p>}
        <button className="on" disabled={busy}>{busy ? 'aguarde...' : title.toLowerCase()}</button>
      </form>
      <div className="auth-links">
        {mode !== 'login' && <button className="ghost" onClick={() => go('login')}>já tenho conta</button>}
        {mode !== 'signup' && <button className="ghost" onClick={() => go('signup')}>criar conta</button>}
        {mode === 'login' && <button className="ghost" onClick={() => go('forgot')}>esqueci a senha</button>}
      </div>
    </div>
  )
}

// Aberto pelo link de recuperação de senha enviado por e-mail.
export function ResetPassword() {
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false), [err, setErr] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!supabase || busy) return
    if (pw.length < MIN) return setErr(`A senha precisa ter pelo menos ${MIN} caracteres.`)
    if (pw !== pw2) return setErr('As senhas não coincidem.')
    setBusy(true); setErr('')
    try {
      const { data, error } = await supabase.auth.updateUser({ password: pw })
      if (error) setErr(explain(error))
      else if (data.user) location.reload() // volta ao app já com a sessão ativa
    } catch (x: any) { setErr(explain(x)) } finally { setBusy(false) }
  }
  return (
    <div className="auth">
      <a href="#/" className="logo">soundmap</a>
      <h1>Nova senha</h1>
      <p className="dim">Escolha a nova senha da sua conta.</p>
      <form onSubmit={submit} noValidate>
        <label>nova senha<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" autoFocus required /></label>
        <label>repita a nova senha<input type="password" value={pw2} onChange={e => setPw2(e.target.value)} autoComplete="new-password" required /></label>
        {err && <p className="err" role="alert">{err}</p>}
        <button className="on" disabled={busy}>{busy ? 'aguarde...' : 'salvar senha'}</button>
      </form>
    </div>
  )
}

export function SetupNotice() {
  return (
    <div className="auth">
      <a href="#/" className="logo">soundmap</a>
      <h1>Configuração necessária</h1>
      <p className="dim">Defina <code>VITE_SUPABASE_URL</code> e <code>VITE_SUPABASE_ANON_KEY</code> em um arquivo <code>.env.local</code> (veja <code>.env.example</code> e <code>SETUP-SUPABASE.md</code>) e reinicie o servidor.</p>
    </div>
  )
}

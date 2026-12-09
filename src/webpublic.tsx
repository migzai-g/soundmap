import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// Opt-in da página aberta sem login (migration 0004). Fica separado do formulário do perfil:
// grava na hora, e a tela de perfil continua funcionando mesmo antes da migration ser aplicada.
interface Web { web_public: boolean; web_library: boolean }

function explain(e: { code?: string; message?: string }): string {
  if (e.code === '42703' || /column .*web_|schema cache/i.test(e.message || '')) return 'Falta aplicar a migration 0004 no Supabase.'
  if (e.code === '42501' || /row-level security|not authorized|unauthorized/i.test(e.message || '')) return 'Sem permissão para esta alteração. Entre de novo e tente outra vez.'
  if (/failed to fetch|network|load failed/i.test(e.message || '')) return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  return `Não foi possível concluir (${e.message || 'erro desconhecido'}).`
}

export function WebPublic({ uid, username, isPublic, libVis }: { uid: string; username: string; isPublic: boolean; libVis: string }) {
  const [w, setW] = useState<Web | null>(null)
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!supabase) return
    let live = true
    void supabase.from('profiles').select('web_public, web_library').eq('user_id', uid).maybeSingle().then(({ data, error }) => {
      if (!live) return
      if (error) setErr(explain(error)); else setW((data as Web | null) ?? { web_public: false, web_library: false })
    })
    return () => { live = false }
  }, [uid])

  async function set(p: Partial<Web>, ask?: string) {
    if (!supabase || !w || busy) return
    if (ask && !confirm(ask)) return
    setBusy(true); setErr('')
    try {
      const { error } = await supabase.from('profiles').update(p).eq('user_id', uid)
      if (error) setErr(explain(error)); else setW({ ...w, ...p })
    } catch (x: any) { setErr(explain(x)) } finally { setBusy(false) }
  }
  const link = `${location.origin}${location.pathname}#/u/${username}`
  const on = !!w?.web_public && isPublic
  const libOk = on && libVis === 'public'
  async function copy() { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { /* sem permissão: o link está na tela */ } }

  return (
    <section className="lk-edit" aria-label="Página aberta sem login">
      <h2>página aberta</h2>
      <p className="dim">Deixa o seu perfil abrir para qualquer pessoa com o link, mesmo sem conta. É uma escolha à parte do "perfil público", que vale só para quem está logado.</p>
      {!w && !err && <p className="dim">Carregando...</p>}
      {w && <>
        <label className="chk">
          <input type="checkbox" checked={on} disabled={busy || !isPublic}
            onChange={e => void set({ web_public: e.target.checked, ...(e.target.checked ? {} : { web_library: false }) },
              e.target.checked ? 'Qualquer pessoa na internet com o link poderá ver o seu nome, bio, foto e aparência, sem precisar de conta. Continuar?' : undefined)} />
          abrir minha página sem login{!isPublic && <span className="dim small"> (precisa do perfil público)</span>}
        </label>
        <label className="chk">
          <input type="checkbox" checked={!!w.web_library && libOk} disabled={busy || !libOk}
            onChange={e => void set({ web_library: e.target.checked },
              e.target.checked ? 'Qualquer pessoa na internet com o link poderá ver os seus álbuns, avaliações e coleções, sem precisar de conta. Notas, tags e histórico continuam só seus. Continuar?' : undefined)} />
          mostrar também biblioteca e coleções
          {on && libVis !== 'public' && <span className="dim small"> (precisa de "qualquer usuário logado" em quem pode ver minha biblioteca)</span>}
        </label>
        {on && <div className="lk-row">
          <span className="dim small">{link}</span>
          <button type="button" className="ghost" onClick={() => void copy()}>{copied ? 'copiado' : 'copiar link'}</button>
        </div>}
      </>}
      {err && <p className="err" role="alert">{err}</p>}
    </section>
  )
}

import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const configured = !!(url && key)
// PKCE: os links de e-mail (confirmação e recuperação de senha) voltam com ?code=..., sem usar o #, que o app já usa para as rotas.
export const supabase = configured
  ? createClient(url!, key!, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } })
  : null

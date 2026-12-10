import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export interface Me { display_name: string; username: string }

// Nome e username da conta logada, guardados em memória para o cabeçalho não depender do e-mail.
let cache: { uid: string; me: Me } | null = null
const subs = new Set<() => void>()

export function setMe(uid: string, me: Me) {
  cache = { uid, me }
  subs.forEach(f => f())
}

export function useMe(uid?: string): Me | null {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick(x => x + 1)
    subs.add(f)
    return () => { subs.delete(f) }
  }, [])
  useEffect(() => {
    if (!supabase || !uid || cache?.uid === uid) return
    let live = true
    void supabase.from('profiles').select('display_name, username').eq('user_id', uid).maybeSingle().then(({ data }) => {
      if (live && data) setMe(uid, data as Me)
    })
    return () => { live = false }
  }, [uid])
  return cache && cache.uid === uid ? cache.me : null
}

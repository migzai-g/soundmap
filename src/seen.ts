import { useSyncExternalStore } from 'react'
import { currentUserId } from './store'

// Memória das recomendações: o que já foi mostrado (para não repetir) e o que a pessoa dispensou.
// Fica só neste navegador, por conta, como os gêneros em prefs.ts: não há coluna para isso no banco e o backend não muda.
// n = quantas vezes apareceu; t = última vez; o terceiro valor (1) marca um item dispensado.
type Entry = [n: number, t: number] | [n: number, t: number, hidden: 1]
type Book = Record<string, Entry>

const EV = 'soundmap:seen'
const MAX = 1500 // entradas guardadas; passando disso saem as mais antigas que não foram dispensadas
const FRESH = 45 * 864e5 // depois de 45 dias, algo já visto volta a valer como novo
const key = () => 'soundmap:seen:' + (currentUserId() || '')
const mem = new Map<string, string>() // se o navegador bloquear o localStorage, vale até fechar a aba
const read = () => { try { return localStorage.getItem(key()) ?? mem.get(key()) ?? '' } catch { return mem.get(key()) ?? '' } }
const entry = (n: number, t: number, hidden: boolean): Entry => hidden ? [n, t, 1] : [n, t]

let parsed: { raw: string; book: Book; hidden: Set<string>; hiddenKey: string } | null = null
function state() {
  const raw = read()
  if (parsed && parsed.raw === raw) return parsed
  const book: Book = {}
  try {
    const j = JSON.parse(raw || 'null')
    if (j && typeof j === 'object' && !Array.isArray(j)) {
      for (const [id, e] of Object.entries(j as Record<string, unknown>)) {
        if (Array.isArray(e) && typeof e[0] === 'number' && typeof e[1] === 'number') book[id] = entry(e[0], e[1], !!e[2])
      }
    }
  } catch { /* valor inválido: começa do zero */ }
  const ids = Object.keys(book).filter(id => book[id][2])
  const hiddenKey = ids.sort().join(',')
  // mantém o mesmo conjunto enquanto a lista de dispensados não muda
  parsed = { raw, book, hidden: parsed && parsed.hiddenKey === hiddenKey ? parsed.hidden : new Set(ids), hiddenKey }
  return parsed
}

function write(book: Book) {
  const ids = Object.keys(book)
  if (ids.length > MAX) ids.filter(id => !book[id][2]).sort((a, b) => book[a][1] - book[b][1]).slice(0, ids.length - MAX).forEach(id => delete book[id])
  const v = JSON.stringify(book)
  mem.set(key(), v)
  try { localStorage.setItem(key(), v) } catch { /* sem armazenamento: fica em memória */ }
  dispatchEvent(new Event(EV))
}
const subscribe = (f: () => void) => { addEventListener(EV, f); addEventListener('storage', f); return () => { removeEventListener(EV, f); removeEventListener('storage', f) } }

// Quantas vezes cada item apareceu nos últimos 45 dias. É uma foto do momento: quem ordena recomendações usa uma só
// por página aberta, para a lista não se reembaralhar enquanto o que está na tela é registrado como visto.
export function seenCounts(): Map<string, number> {
  const out = new Map<string, number>(), min = Date.now() - FRESH
  for (const [id, e] of Object.entries(state().book)) if (!e[2] && e[1] >= min) out.set(id, e[0])
  return out
}
// Registra que estes itens apareceram agora (mais uma vez cada).
export function markSeen(ids: string[]) {
  if (!ids.length) return
  const book = { ...state().book }, now = Date.now()
  for (const id of new Set(ids)) {
    const e = book[id]
    book[id] = entry((e && now - e[1] < FRESH ? e[0] : 0) + 1, now, !!e?.[2])
  }
  write(book)
}
export function hide(id: string) { const book = { ...state().book }; book[id] = entry(book[id]?.[0] || 0, Date.now(), true); write(book) }
export function restoreHidden() {
  const book = { ...state().book }
  for (const id of Object.keys(book)) if (book[id][2]) book[id] = entry(book[id][0], book[id][1], false)
  write(book)
}
// Conjunto dos dispensados. Só muda de identidade quando a lista muda: marcar itens como vistos não redesenha a tela.
export function useHidden(): Set<string> {
  useSyncExternalStore(subscribe, () => state().hiddenKey)
  return state().hidden
}

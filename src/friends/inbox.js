// LA BANDEJA DE SOLICITUDES, en los dos sentidos: las que te llegan (`dir: 'in'`) y las que
// mandaste (`dir: 'out'`, esperando a que acepten). Son mensajes de CONTROL entre las dos
// puntas: nunca llevan texto y nunca entran a un chat. Nadie es amigo de nadie hasta que el
// otro acepta.
//
// EFÍMERA y local a este aparato: 24 h (calza con la cola offline del proxio) y se purga
// sola. Los desconocidos no entran en la libreta hasta que aceptas.
import { sameKey } from './book.js'

export const REQUEST_TTL_MS = 24 * 60 * 60 * 1000

/**
 * @typedef {import('./types.js').FriendRequest} FriendRequest
 * @typedef {import('./types.js').KeyValueStorage} KeyValueStorage
 */

/**
 * Lo que se guarda en memoria cuando no hay almacén (Node, pruebas).
 * @returns {KeyValueStorage}
 */
export function memoryStorage () {
  /** @type {Map<string, string>} */
  const m = new Map()
  return { getItem: (k) => (m.has(k) ? /** @type {string} */ (m.get(k)) : null), setItem: (k, v) => { m.set(k, String(v)) } }
}

/**
 * @param {object} o
 * @param {string | (() => string)} o.key  la clave del almacén. Por CUENTA: una solicitud es para
 *   una identidad, y sin separar por cuenta las de una aparecían al entrar con otra
 * @param {KeyValueStorage} [o.storage]  `localStorage` por defecto
 * @param {number} [o.ttlMs]  cuánto vive una solicitud
 * @param {() => number} [o.now]
 * @returns {import('./types.js').RequestInbox}
 */
export function createRequestInbox ({ key, storage = globalThis.localStorage || memoryStorage(), ttlMs = REQUEST_TTL_MS, now = () => Date.now() }) {
  const k = () => (typeof key === 'function' ? key() : key)
  /** @type {Set<() => void>} */
  const listeners = new Set()
  const changed = () => { for (const f of listeners) { try { f() } catch (_) {} } }

  /** @returns {FriendRequest[]} */
  const load = () => {
    try {
      const arr = JSON.parse(storage.getItem(k()) || '[]')
      return Array.isArray(arr) ? arr.filter((/** @type {FriendRequest} */ r) => r && now() - (r.ts || 0) < ttlMs) : []
    } catch (_) { return [] }
  }
  let list = load()
  const persist = () => { try { storage.setItem(k(), JSON.stringify(list)) } catch (_) {} }
  const prune = () => {
    const before = list.length
    list = list.filter((r) => now() - (r.ts || 0) < ttlMs)
    if (list.length !== before) { persist(); changed() }
  }
  /**
   * @param {Partial<FriendRequest>} r
   * @returns {'in' | 'out'}
   */
  const dirOf = (r) => r.dir || 'in'

  /** Inserta o actualiza (conserva el `ts` original para el TTL). */
  /** @param {Partial<FriendRequest> & { pubkey: string }} entry */
  const upsert = (entry) => {
    prune()
    const dir = dirOf(entry)
    const i = list.findIndex((r) => sameKey(r.pubkey, entry.pubkey) && dirOf(r) === dir)
    if (i >= 0) list[i] = { ...list[i], ...entry, dir, ts: list[i].ts }
    // Una nueva entra con lo que traiga: quien llama la da completa (`nickname`, `token`).
    else list = [/** @type {FriendRequest} */ ({ ...entry, dir, ts: entry.ts || now() }), ...list]
    persist(); changed()
  }

  /** Quita las de esa persona: las de un sentido, o las dos si no se dice. */
  /**
   * @param {string} pubkey
   * @param {'in' | 'out'} [dir]
   */
  const remove = (pubkey, dir) => {
    const before = list.length
    list = list.filter((r) => !(sameKey(r.pubkey, pubkey) && (!dir || dirOf(r) === dir)))
    if (list.length !== before) { persist(); changed() }
  }

  /**
   * @param {string} pubkey
   * @param {'in' | 'out'} [dir]
   */
  const get = (pubkey, dir = 'in') => { prune(); return list.find((r) => sameKey(r.pubkey, pubkey) && dirOf(r) === dir) || null }

  return {
    upsert, remove, get, prune,
    /** Vuelve a leer el almacén (cambió la cuenta). */
    reload () { list = load(); changed() },
    get all () { prune(); return [...list] },
    get incoming () { prune(); return list.filter((r) => dirOf(r) === 'in') },
    get outgoing () { prune(); return list.filter((r) => dirOf(r) === 'out') },
    /** @param {() => void} f */
    onChange (f) { listeners.add(f); return () => listeners.delete(f) },
  }
}

// LA MARCA DEL TIMBRE, lo que sabe la libreta: qué merece cada mensaje del messenger y de los amigos, y
// si se le cree a la que llega. El formato y el sellado son de `@dotrino/proxy-client` (ring-mark.js).
// Es la misma regla que `RingMark.of` y `RingMark.read` de `dotrino-native`: si cambia, cambian las tres.
export const REQUEST = 'CONTACT_REQUEST'
/** Lo más viejo y lo más adelantado que puede ser un timbre. */
export const RING_MAX_AGE_MS = 48 * 60 * 60 * 1000
export const RING_MAX_AHEAD_MS = 10 * 60 * 1000
const ID = /^[\x21-\x7e]{1,64}$/
const isId = (/** @type {unknown} */ v) => typeof v === 'string' && ID.test(v)

/**
 * Qué marca lleva un mensaje. Solo los que van al messenger: de lo que otra app se manda, esta tabla
 * no sabe nada, y callarlo por no conocerlo dejaría a esa app sin avisos.
 * `none` es «no se avisa», y el pilar lo manda callado. `null`: timbra sin marca.
 * @type {import('./types.js').RingMarkFn}
 */
export function friendsRingMark (payload, { app } = { app: null }) {
  if (app !== 'messenger') return null
  if (payload?.type === REQUEST) return { k: 'req' }
  if (payload?.type !== 'DM') return { k: 'none' }
  const chat = payload.chat == null ? '' : payload.chat.id
  // Un id que no puede viajar en la marca: el mensaje avisa igual, sin ella.
  if (!isId(payload.mid) || (chat !== '' && !isId(chat))) return null
  return { k: 'msg', c: chat, m: payload.mid }
}

/**
 * QUÉ DICE UN TIMBRE, una vez sabido QUIÉN lo dice. El nombre sale de la libreta o del acta, nunca de
 * la marca: una falsa no habla por nadie.
 * @param {{ k: string, c: string, m: string, t: number }} mark
 * @param {{ own: import('./types.js').OwnDevice | null, peer: import('./types.js').Peer | null }} who
 * @param {number} [now]
 * @returns {import('./types.js').RingReading}
 */
export function judgeRing (mark, { own, peer }, now = Date.now()) {
  const unmarked = (/** @type {string} */ why) => /** @type {const} */ ({ kind: 'unmarked', why })
  if (now - mark.t > RING_MAX_AGE_MS || mark.t - now > RING_MAX_AHEAD_MS) return unmarked('old')
  if (!own && peer?.blocked) return { kind: 'silent' }
  const from = own?.pub || (peer?.isContact ? peer.publickey : null)
  switch (mark.k) {
    case 'req': return from ? unmarked('already-a-contact') : { kind: 'request' }
    case 'none': return from ? { kind: 'silent' } : unmarked('unknown-sender')
    case 'seen': return own ? { kind: 'seen', message: mark.m } : unmarked('not-my-device')
    case 'msg':
      if (!from) return unmarked('unknown-sender')
      if (mark.c && !own) return unmarked('not-my-device')
      return { kind: 'message', from, chat: mark.c || null, message: mark.m, name: own ? own.label || own.pub.slice(0, 8) : peer?.nickname || '' }
    default: return unmarked('bad-kind')
  }
}

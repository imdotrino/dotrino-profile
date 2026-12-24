// EL PROTOCOLO DE AMIGOS: pedir, aceptar y escribirle a un amigo en todos sus aparatos. Salió del
// messenger (dueño, 2026-10-23: «que los amigos no sean exclusivos de messenger») para que
// cualquier app añada amigos y los reciba. Todo va SELLADO por el pilar (`requireSealed`,
// CONVENCIONES §4.1): el proxio no ve ni el tipo ni el contenido.
//
//   CONTACT_REQUEST { nickname, v, card? }   «quiero añadirte»: va a la bandeja del otro, NUNCA
//                                            a un chat
//   CONTACT_ACCEPT  { nickname, v, card? }   «aceptado»: solo cuenta si yo lo pedí
//
// QUIÉN ESCRIBIÓ lo dice la llave que selló el sobre (`meta.senderEncPub`): se compara con las
// llaves que ya conozco de ese amigo, o con la llave de cifrado que esa identidad anunció
// FIRMADA (`encPubOf`). El token no dice nada y el saludo del transporte no autentica.
import { createFriendBook, sameKey, sanitizeNickname } from './book.js'
import { createRequestInbox } from './inbox.js'
import { REQUEST, friendsRingMark, judgeRing } from './ring.js'

/**
 * @typedef {import('./types.js').Peer} Peer
 * @typedef {import('./types.js').Who} Who
 * @typedef {import('./types.js').FriendPayload} FriendPayload
 * @typedef {import('./types.js').MessageMeta} MessageMeta
 * @typedef {import('./types.js').ProfileCard} ProfileCard
 * @typedef {import('./types.js').RedeemResult} RedeemResult
 * @typedef {import('./types.js').Thrown} Thrown
 */

// Del mejor camino al peor (la escalera del transporte), para decir por dónde va un amigo con
// varios aparatos. Lo que no esté en la lista cuenta como el peor.
const ROUTE_ORDER = ['socket', 'direct', 'bluetooth', 'turn', 'webrtc', 'proxy', 'offline']
/** @param {string} r */
const rank = (r) => { const i = ROUTE_ORDER.indexOf(r); return i < 0 ? ROUTE_ORDER.length : i }

export { REQUEST }
export const ACCEPT = 'CONTACT_ACCEPT'

/** El alfabeto de los códigos del proxio, sin lo que se confunde al leer o al dictar. */
export const CODE_RE = /^[1-9ACDEFHJKMNOPQRTUVWXY]{6}$/
/** @type {Record<string, string>} */
const CONFUSABLES = { I: '1', L: '1', S: '5', Z: '2', B: '8', G: '6', 0: 'O' }

/**
 * Normaliza lo tecleado: mayúsculas, sin separadores, y lo que nunca se emite traducido.
 * @param {unknown} raw
 * @returns {string}
 */
export const normalizeCode = (raw) => [...String(raw || '').toUpperCase()]
  .filter((c) => c !== ' ' && c !== '-' && c !== '_')
  .map((c) => CONFUSABLES[c] ?? c)
  .join('')

/**
 * El código de lo que devolvió un escáner: un enlace con `#add=` o el código pelado.
 * @param {unknown} text
 * @returns {string}
 */
export const codeFromText = (text) => {
  const raw = String(text || '').trim()
  const m = raw.match(/[#&?]add=([^&\s]+)/i)
  return normalizeCode(m ? m[1] : raw).slice(0, 6)
}

/**
 * Las opciones, una a una (`FriendsOptions` en `types.d.ts`):
 *   - `identity`  `@dotrino/identity` (lo que usa: `FriendsIdentity`)
 *   - `client`    `@dotrino/proxy-client` (WebSocketProxyClient), ya con `requireSealed`
 *   - `nickname`  tu apodo, tal cual lo enseña la app
 *   - `version`   lo que tu app anuncia de sí (`@dotrino/compat`, §14)
 *   - `book`      una libreta ya hecha (`createFriendBook`)
 *   - `inbox`     una bandeja ya hecha (`createRequestInbox`)
 *   - `inboxKey`  la clave de la bandeja, si no se pasa `inbox`
 *   - `hooks`     `onProfile` (llegó su versión/tarjeta), `onMoved` (un amigo pasó de aparato a
 *                 cuenta), `onFriend` (ya sois amigos), `onRequest` (llegó una solicitud a la
 *                 bandeja), `isVouched` (¿alguien de tu red lo avala?)
 *
 * @param {import('./types.js').FriendsOptions} o
 * @returns {import('./types.js').Friends}
 */
export function createFriends ({ identity, client, nickname, version = null, book: givenBook = null, inbox: givenInbox = null, inboxKey = 'dotrino-friends:requests', hooks = {}, pinned = [] }) {
  const book = givenBook || createFriendBook({ identity, pinned })
  const inbox = givenInbox || createRequestInbox({ key: inboxKey })
  // LA MARCA DEL TIMBRE va en el cliente y no en cada `send`: así vale también para lo que la app manda
  // por su cuenta y para lo que el pilar reenvía. Si la app puso la suya, manda la suya.
  const marked = /** @type {{ ringMark?: import('./types.js').RingMarkFn | null, openRing?: (sealed: string) => Promise<{ mark: { k: string, c: string, m: string, t: number }, from: string }> }} */ (/** @type {unknown} */ (client))
  if (!marked.ringMark) marked.ringMark = friendsRingMark

  // Presencia de ESTA sesión: qué token tiene cada amigo ahora, y qué token tiene cada aparato.
  /** @type {Map<string, string>} */
  const online = new Map()          // cuenta → token
  /** @type {Map<string, string>} */
  const deviceTokens = new Map()    // pubkey de aparato → token
  /** @type {Set<string>} */
  const greeted = new Set()         // tokens a los que ya saludó el transporte
  /** @type {Set<() => void>} */
  const listeners = new Set()
  const changed = () => { for (const f of listeners) { try { f() } catch (_) {} } }
  inbox.onChange(changed)
  book.onChange(changed)

  // ---------- tu código para que te añadan ----------

  /** @type {string | null} */
  let code = null
  /** @type {ReturnType<typeof setTimeout> | null} */
  let codeTimer = null
  /**
   * Pide al proxio un código de 6 caracteres (una CITA: caduca en minutos y resuelve a esta
   * conexión, en el proxio que sea) y lo renueva antes de que caduque. Un código es de UN uso:
   * cuando alguien lo canjea, se pide otro solo.
   */
  const refreshCode = async () => {
    if (codeTimer) { clearTimeout(codeTimer); codeTimer = null }
    try {
      const res = await client.requestPairingCode()
      code = res?.code || null
      const left = (res?.expiresAt || 0) - Date.now()
      // `unref`: en Node, renovar el código no mantiene vivo el proceso.
      // (En el navegador `setTimeout` da un número y no hay `unref`: de ahí el `?.`.)
      if (left > 10000) { codeTimer = setTimeout(refreshCode, left - 5000); /** @type {{ unref?: () => void }} */ (codeTimer).unref?.() }
    } catch (_) { code = null }
    changed()
    return code
  }

  const waitConnected = async (ms = 8000) => {
    const t0 = Date.now()
    while (!client.isConnected && Date.now() - t0 < ms) await new Promise((r) => setTimeout(r, 150))
    return client.isConnected
  }

  /**
   * Canjea el código de otra persona. `reason` distingue «no hay red» de «ese código no vale»:
   * se arreglan distinto, y decir lo segundo cuando pasa lo primero manda a buscar un problema
   * que no existe. Se mira `e.code`, nunca el texto.
   * @param {unknown} raw
   * @returns {Promise<RedeemResult>}
   */
  const redeemCode = async (raw) => {
    const c = normalizeCode(raw)
    if (!CODE_RE.test(c)) return { ok: false, reason: 'invalid' }
    if (c === code) return { ok: false, reason: 'own' }
    if (!(await waitConnected())) return { ok: false, reason: 'offline' }
    try {
      const res = await client.redeemPairingCode(c)
      if (res?.ok && res.instance) return res
      return { ok: false, reason: 'invalid' }
    } catch (thrown) {
      const e = /** @type {Thrown | undefined} */ (thrown)
      const offline = e?.code === 'NOT_CONNECTED' || e?.code === 'REQUEST_TIMEOUT'
      return { ok: false, reason: offline ? 'offline' : 'invalid' }
    }
  }

  // ---------- quién soy, quién escribe ----------

  /** Lo que mando de mí: apodo, versión y mi tarjeta de perfil (para que me escriban a TODOS mis aparatos). */
  const me = async () => {
    const card = await identity.profileCard?.().catch(() => null)
    return { nickname: nickname?.() || '', ...(version ? { v: version } : {}), ...(card ? { card } : {}) }
  }

  /** Todas las llaves de cifrado que conozco de un amigo: la guardada y las de su tarjeta. */
  /**
   * @param {Peer | null | undefined} c
   * @returns {string[]}
   */
  const knownEncPubs = (c) => {
    const out = []
    if (c?.encryptionPubkey) out.push(c.encryptionPubkey)
    for (const k of (book.cardOf(c?.publickey)?.keys || [])) if (k.encPub) out.push(k.encPub)
    return out
  }

  // ---------- mis otros aparatos ----------
  //
  // Un mensaje de otro aparato de MI cuenta (el agente de terminal de mi PC, mi otro navegador)
  // no es de un amigo: quién es lo dice el ACTA, firmada por la cuenta, no la libreta. Se acepta
  // si la llave que selló el sobre es la que el acta tiene apuntada para ese aparato.

  /** @typedef {{ members?: Array<{ pub: string, encPub?: string, label?: string, cn?: string, vault?: string }> } | null} OwnActa */
  /** @type {OwnActa} */
  let ownActa = null
  let ownAt = 0
  /** Con `fresh`, se trae el acta aunque se tenga (un aparato recién emparejado), con un freno de 10 s. */
  const loadOwnActa = async (fresh = false) => {
    const age = Date.now() - ownAt
    if (ownActa && (fresh ? age < 10_000 : age < 60_000)) return ownActa
    if (!fresh && !ownActa && age < 10_000) return null
    ownAt = Date.now()
    try { ownActa = (await identity.profileActa?.())?.acta || null } catch (_) { ownActa = null }
    return ownActa
  }
  /** @param {OwnActa} acta @returns {import('./types.js').OwnDevice[]} */
  const ownMembers = (acta) => {
    // La MAESTRA de una bóveda no es un aparato (la nombra su llave de comunicación, `cn: 'vault'`).
    const masters = (acta?.members || []).filter((m) => m?.cn === 'vault' && typeof m.vault === 'string').map((m) => /** @type {string} */ (m.vault))
    return (acta?.members || [])
      .filter((m) => m && typeof m.pub === 'string' && typeof m.encPub === 'string' && m.encPub && !m.cn &&
        !sameKey(m.pub, identity.me?.publickey) && !masters.some((v) => sameKey(v, m.pub)))
      .map((m) => ({ pub: m.pub, label: m.label || null, encPub: /** @type {string} */ (m.encPub) }))
  }
  // EL ACTA SE QUEDA ATRÁS (2026-12-11): un aparato emparejado después no está en la copia de este
  // navegador, y todo lo suyo se tiraba como de un extraño (el agente de WhatsApp: no llegó ni un
  // mensaje). La identidad la pone al día al pedir la lista a la bóveda. Como mucho una vez por
  // minuto, que también la provoca el mensaje de un extraño; quien llega mientras, espera a esa.
  /** @type {Promise<void> | null} */
  let catchingUp = null
  let caughtUpAt = 0
  const refreshOwnActa = () => {
    if (catchingUp) return catchingUp
    if (!identity.listVaultDevices || Date.now() - caughtUpAt < 60_000) return Promise.resolve()
    catchingUp = identity.listVaultDevices()
      .then(() => { ownAt = 0; ownActa = null }, (/** @type {unknown} */ thrown) => {
        console.warn("[friends] could not bring the account's record up to date:", /** @type {Thrown | undefined} */ (thrown)?.message || thrown)
      })
      .then(() => { caughtUpAt = Date.now(); catchingUp = null })
    return catchingUp
  }
  const ownDevices = async () => ownMembers(await loadOwnActa())
  /** @param {string} pub */
  const ownDevice = async (pub) => {
    if (typeof pub !== 'string' || !pub) return null
    const find = (/** @type {OwnActa} */ a) => ownMembers(a).find((m) => sameKey(m.pub, pub)) || null
    return find(await loadOwnActa()) || find(await loadOwnActa(true))
  }
  /**
   * A QUÉ APP VA: a la misma que escribe (de messenger a messenger). Sin decirla, el proxio lo
   * entrega y lo encola, pero NO TIMBRA a ninguna app con nombre: desde el 2026-12-11 un mensaje de
   * la web no hacía sonar el teléfono.
   */
  const toApp = () => {
    const { app } = /** @type {{ app?: string | null }} */ (/** @type {unknown} */ (client))
    return app ? { app } : {}
  }

  /**
   * Por pubkey siempre: así el proxio dice quién manda (`fromPubkey`) y, si el aparato está
   * apagado, espera en la cola.
   * @param {string} pub @param {unknown} payload @param {{ quiet?: boolean }} [opts]
   */
  const sendOwn = async (pub, payload, { quiet = false } = {}) => {
    const m = await ownDevice(pub)
    if (!m) throw Object.assign(new Error('friends: not a device of this account'), { code: 'not-own-device' })
    await client.sendSealed(m.pub, payload, { peerEncPub: m.encPub, quiet, ...toApp() })
  }

  /**
   * QUÉ DICE EL `sealed` DE UN TIMBRE, sin red: se abre con la identidad y se mira quién lo selló en el
   * acta y en la libreta. Lo que no se abre o no es de fiar es `unmarked`: se trata como un timbre sin
   * marca. Si un mensaje ya se leyó o ya se avisó lo sabe la app, que tiene el hilo (`message`).
   * @param {string} sealed
   * @returns {Promise<import('./types.js').RingReading>}
   */
  const readRing = async (sealed) => {
    let opened
    try {
      if (!marked.openRing) throw Object.assign(new Error('friends: this proxy-client cannot open a ring'), { code: 'no-ring-support' })
      opened = await marked.openRing(sealed)
    } catch (e) { return { kind: 'unmarked', why: /** @type {Thrown} */ (e)?.code || 'not-opened' } }
    const { mark, from } = opened
    const own = (await ownDevices()).find((d) => sameKey(d.encPub, from)) || null
    if (!own && !book.peers.length) await book.refresh()
    const theirs = own ? [] : book.peers.filter((p) => knownEncPubs(p).some((k) => sameKey(k, from)))
    return judgeRing(mark, { own, peer: theirs.find((p) => p.isContact) || theirs[0] || null })
  }

  /**
   * QUIÉN MANDÓ ESTO, de verdad. Su identidad la dice el proxio (`fromPubkey`, por pubkey) o el
   * saludo (por token); vale solo si la llave que selló el sobre es de esa identidad.
   * @param {string | null} fromToken
   * @param {MessageMeta} meta
   * @returns {Promise<Who | null>}
   */
  const authenticate = async (fromToken, meta) => {
    // Sin token no hay a quién preguntar (`pubkeyOfToken(null)` daba null igual).
    let claimed = meta.fromPubkey || (fromToken && client.pubkeyOfToken?.(fromToken)) || null
    if (!claimed && fromToken) claimed = await client.whoIs(fromToken).catch(() => null)
    const senderEncPub = meta.senderEncPub
    if (!claimed || !senderEncPub) return null
    const contact = book.findBySender(claimed)
    if (contact && knownEncPubs(contact).some((k) => sameKey(k, senderEncPub))) {
      return { pubkey: contact.publickey, contact, encPub: senderEncPub, device: claimed }
    }
    if (!contact) {
      let own = await ownDevice(claimed)
      if (!own) { await refreshOwnActa(); own = await ownDevice(claimed) }
      if (own) {
        if (!sameKey(own.encPub, senderEncPub)) {
          console.warn("[friends] message from one of my devices sealed with a key that is not its key in the record: dropped")
          return null
        }
        return { pubkey: own.pub, contact: null, encPub: senderEncPub, device: claimed, own }
      }
    }
    let announced = null
    try { announced = await client.encPubOf(claimed) } catch (thrown) {
      const e = /** @type {Thrown | undefined} */ (thrown)
      console.warn('[friends] could not verify the sender key:', e?.code || '', e?.message)
      return null
    }
    if (!sameKey(announced, senderEncPub)) {
      console.warn("[friends] message sealed with a key that is not the sender's: dropped")
      return null
    }
    return { pubkey: contact?.publickey || claimed, contact: contact || null, encPub: senderEncPub, device: claimed }
  }

  /**
   * Su versión y su tarjeta, venga en el mensaje que venga.
   * @param {string} pubkey
   * @param {FriendPayload | null | undefined} payload
   */
  const noteProfile = async (pubkey, payload) => {
    try { await hooks.onProfile?.(pubkey, payload) } catch (_) {}
    if (!payload?.card) return
    try {
      const r = await book.adoptCard(payload.card)
      if (r && !r.adopted && r.reason === 'master-changed') {
        console.warn('[friends] the card of %s is signed by another device: not adopted silently', String(pubkey).slice(0, 24))
      }
    } catch (e) { console.warn('[friends] adoptPeerCard:', /** @type {Thrown | undefined} */ (e)?.message || e) }
  }

  /**
   * La CUENTA de quien escribe: la de su tarjeta si la firmó su perfil y la trajo el propio aparato.
   * @param {Who} who
   * @param {FriendPayload | null | undefined} payload
   * @returns {string}
   */
  const accountOf = (who, payload) => who.contact?.publickey || book.accountFromCard(payload?.card, who.device) || who.pubkey

  /**
   * Un amigo guardado por la llave de un aparato pasa a su cuenta cuando ese aparato trae la tarjeta.
   * @param {Who} who
   * @param {FriendPayload | null | undefined} payload
   * @returns {Promise<Peer | null>}
   */
  const upgradeToAccount = async (who, payload) => {
    const c = who.contact
    if (!c || !sameKey(c.publickey, who.device)) return c
    const account = book.accountFromCard(payload?.card, who.device)
    if (!account || sameKey(account, c.publickey)) return c
    try {
      await book.moveToAccount(c.publickey, account)
      const token = online.get(c.publickey)
      if (token) { online.delete(c.publickey); online.set(account, token) }
      await hooks.onMoved?.(c.publickey, account)
    } catch (thrown) {
      const e = /** @type {Thrown | undefined} */ (thrown)
      console.warn('[friends] could not move the contact to its account:', e?.code || '', e?.message)
      return c
    }
    return book.find(account) || c
  }

  // ---------- presencia ----------

  /**
   * @param {string} pubkey
   * @param {string | null | undefined} token
   */
  const markOnline = (pubkey, token) => {
    if (!token) return
    online.set(pubkey, token)
    if (book.find(pubkey)) book.update(pubkey, { lastToken: token }).catch(() => {})
    changed()
  }
  /** @param {string} token */
  const markOffline = (token) => {
    let any = false
    for (const [pk, tk] of online) if (tk === token) { online.delete(pk); any = true }
    for (const [pk, tk] of deviceTokens) if (tk === token) deviceTokens.delete(pk)
    greeted.delete(token)
    if (any) changed()
  }

  // ---------- escribirle a un amigo ----------

  /**
   * Sella `payload` a un amigo: a TODOS los aparatos de su cuenta. LO QUE SE AVISA VA POR SU LLAVE
   * (dueño, 2026-12-22: «las notificaciones se las come»): el proxio lo entrega si está conectado,
   * lo guarda 24 h si no y timbra siempre, y el pilar usa el canal directo si hay uno abierto. Por
   * token, un teléfono dormido con el socket ya muerto se tragaba el mensaje sin timbre ni cola. Lo
   * que no avisa (`quiet`) sigue por token si está en línea en esta sesión. Falla solo si no llegó a ninguno; el mismo
   * mensaje dos veces lo descarta el otro lado por su id. `quiet`: sin timbrar su teléfono.
   * `queue`: por pubkey aunque esté en línea — la cola del proxio, que lo guarda 24 h y se lo
   * entrega al reconectar. Es el reintento de lo que salió en vivo y nadie confirmó.
   */
  /**
   * @param {string} pubkey
   * @param {unknown} payload
   * @param {{ quiet?: boolean, queue?: boolean }} [opts]
   */
  const send = async (pubkey, payload, { quiet = false, queue = false } = {}) => {
    const c = book.find(pubkey)
    if (!c) throw Object.assign(new Error('friends: not a contact'), { code: 'not-contact' })
    const recipients = book.recipientsOf(c.publickey)
    if (!recipients.length) throw Object.assign(new Error('friends: no device of this account is known yet'), { code: 'no-devices' })
    let sent = 0
    /** @type {unknown} */
    let last = null
    for (const r of recipients) {
      const token = (queue || !quiet) ? null : (deviceTokens.get(r.pubkey) || (recipients.length === 1 ? online.get(c.publickey) : null))
      try {
        if (token) {
          if (!greeted.has(token)) { try { client.helloTo(token) } catch (_) {} greeted.add(token) }
          // `quiet` también aquí: si el token está muerto, el pilar lo reenvía por la cola.
          const opts = { peerPubkey: r.pubkey, peerEncPub: r.encPub, quiet, ...toApp() }
          await client.sendSealedTo(token, payload, opts)
        } else await client.sendSealed(r.pubkey, payload, { peerEncPub: r.encPub, quiet, ...toApp() })
        sent++
      } catch (e) { last = e }
    }
    if (!sent) throw last
  }

  /**
   * POR DÓNDE VA un amigo ahora: el mejor camino entre sus aparatos conectados, u `offline` si no
   * hay ninguno (lo suyo espera en el proxio).
   */
  /**
   * @param {string} pubkey
   * @returns {Promise<string>}
   */
  const routeOf = async (pubkey) => {
    const c = book.find(pubkey)
    if (!c || !online.has(c.publickey)) return 'offline'
    /** @type {Set<string>} */
    const tokens = new Set()
    for (const r of book.recipientsOf(c.publickey)) { const t = deviceTokens.get(r.pubkey); if (t) tokens.add(t) }
    const live = online.get(c.publickey)
    if (live) tokens.add(live)
    let best = 'offline'
    for (const t of tokens) {
      const r = await client.routeTo(t)
      if (rank(r) < rank(best)) best = r
    }
    return best
  }

  // ---------- solicitudes ----------

  /**
   * @param {string} pubkey
   * @param {{ nickname?: string, token?: string | null, encryptionPubkey?: string, device?: string | null }} o
   */
  const becomeFriends = async (pubkey, { nickname: nick, token, encryptionPubkey, device = null }) => {
    const existing = book.find(pubkey)
    await book.add({
      pubkey: existing?.publickey || pubkey,
      nickname: existing?.nickname || nick || String(pubkey).slice(0, 8),
      token: token || undefined,
      encryptionPubkey: encryptionPubkey || existing?.encryptionPubkey,
    })
    inbox.remove(pubkey)
    if (device && device !== pubkey) inbox.remove(device)
    try { await hooks.onFriend?.(existing?.publickey || pubkey, { token, device }) } catch (_) {}
  }

  /**
   * No se avisa (`quiet`), y va por su llave (`queue`): por un token muerto a medias se perdería, y con
   * él la amistad.
   * @param {string} pubkey
   */
  const replyAccept = async (pubkey) => send(pubkey, { type: ACCEPT, ...(await me()) }, { quiet: true, queue: true })

  /**
   * Pide ser amigos. Le llega a su BANDEJA; nadie es amigo de nadie hasta que acepte. `token` +
   * `pubkey` salen de canjear su código; con su `card` (un enlace `#to=`) se le escribe a todos
   * sus aparatos con las llaves de cifrado que ella misma lista.
   */
  /** @param {{ token?: string | null, pubkey: string, alias?: string, card?: ProfileCard | null }} o */
  const request = async ({ token = null, pubkey, alias = '', card = null }) => {
    if (!pubkey) throw Object.assign(new Error('friends: the code did not say whose it is'), { code: 'no-peer-identity' })
    // Si ya me lo pidió, esto es aceptar: los dos lo quieren.
    if (inbox.get(pubkey, 'in')) { await accept(pubkey); return }
    const payload = { type: REQUEST, ...(await me()) }
    let account = null
    if (card) {
      try { await book.adoptCard(card); account = book.accountFromCard(card, pubkey) } catch (e) {
        console.warn('[friends] the card in the link could not be adopted:', /** @type {Thrown | undefined} */ (e)?.message || e)
      }
    }
    if (account) {
      let sent = 0
      /** @type {unknown} */
      let last = null
      for (const r of book.recipientsOf(account)) {
        try { await client.sendSealed(r.pubkey, payload, { peerEncPub: r.encPub, ...toApp() }); sent++ } catch (e) { last = e }
      }
      if (!sent) throw last || Object.assign(new Error('friends: no device of this account is known'), { code: 'no-devices' })
      inbox.upsert({ pubkey: account, dir: 'out', nickname: sanitizeNickname(alias), token: null, ts: Date.now() })
      return
    }
    if (token) await client.sendSealedTo(token, payload, { peerPubkey: pubkey, ...toApp() })
    else await client.sendSealed(pubkey, payload, toApp())
    inbox.upsert({ pubkey, dir: 'out', nickname: sanitizeNickname(alias), token: token || null, ts: Date.now() })
  }

  /** Canjea un código y pide ser amigos. Lanza con `code`: `invalid`, `own`, `offline`, `no-peer-identity`. */
  /**
   * @param {unknown} raw
   * @param {string} [alias]
   */
  const requestByCode = async (raw, alias = '') => {
    const res = await redeemCode(raw)
    if (!res.ok) throw Object.assign(new Error(`friends: the code was not redeemed (${res.reason})`), { code: res.reason })
    // Con `ok`, `redeemCode` garantiza `instance` (sin ella devuelve `invalid`).
    const instance = /** @type {string} */ (res.instance)
    const pubkey = res.publickey || await client.whoIs(instance).catch(() => null)
    if (!pubkey) throw Object.assign(new Error('friends: nobody answered for that code'), { code: 'offline' })
    await request({ token: instance, pubkey, alias })
  }

  /** Acepta una solicitud: amigos en los dos lados. Nada entra a ningún chat. */
  /** @param {string} pubkey */
  const accept = async (pubkey) => {
    const r = inbox.get(pubkey, 'in')
    if (!r) return
    await becomeFriends(pubkey, { nickname: r.nickname, token: r.token, encryptionPubkey: r.encryptionPubkey })
    if (r.token) markOnline(pubkey, r.token)
    await replyAccept(pubkey)
  }

  /** Descarta una que llegó, o cancela una que mandé. Al otro no se le dice. */
  /**
   * @param {string} pubkey
   * @param {'in' | 'out'} [dir]
   */
  const dismiss = (pubkey, dir = 'in') => inbox.remove(pubkey, dir)

  /**
   * @param {string | null} fromToken
   * @param {Who} who
   * @param {FriendPayload} payload
   */
  const onRequest = async (fromToken, who, payload) => {
    const nick = sanitizeNickname(payload.nickname)
    await noteProfile(who.pubkey, payload)
    const contact = await upgradeToAccount(who, payload)
    const account = contact?.publickey || accountOf(who, payload)
    if (book.isBlocked(account)) return
    const known = contact || book.find(account)
    // Alguien canjeó tu código: es de UN uso, así que el de la pantalla ya no vale.
    refreshCode().catch(() => {})
    markOnline(account, fromToken)
    // Ya es amigo (reinstaló, nos perdió…) o yo también se lo pedí: los dos lo quieren.
    if (known || inbox.get(who.device, 'out') || inbox.get(account, 'out')) {
      await becomeFriends(account, { nickname: nick, token: fromToken, encryptionPubkey: who.encPub, device: who.device })
      await replyAccept(account)
      return
    }
    const vouched = !!(await hooks.isVouched?.(account).catch(() => false))
    /** @type {import('./types.js').FriendRequest} */
    const entry = { pubkey: account, dir: 'in', nickname: nick, token: fromToken, encryptionPubkey: who.encPub, ts: Date.now(), vouched }
    inbox.upsert(entry)
    try { await hooks.onRequest?.(entry) } catch (_) {}
  }

  /**
   * @param {string | null} fromToken
   * @param {Who} who
   * @param {FriendPayload} payload
   */
  const onAccept = async (fromToken, who, payload) => {
    await noteProfile(who.pubkey, payload)
    const contact = await upgradeToAccount(who, payload)
    const account = contact?.publickey || accountOf(who, payload)
    // Solo cuenta si lo pedí (a ese aparato o a su cuenta), o si ya es amigo. Nadie se añade solo.
    const mine = inbox.get(who.device, 'out') || inbox.get(account, 'out')
    if (!mine && !contact && !book.find(account)) return
    await becomeFriends(account, { nickname: mine?.nickname || sanitizeNickname(payload.nickname), token: fromToken, encryptionPubkey: who.encPub, device: who.device })
    markOnline(account, fromToken)
  }

  /**
   * LO QUE LLEGA. Autentica, descarta lo de quien bloqueaste y atiende las solicitudes. Devuelve
   * `null` si no hay que mirarlo más (sin sellar, sin autenticar, bloqueado), o `{ who, handled }`:
   * `handled` si era del protocolo de amigos; si no, la app sigue con `who` (que trae `contact`
   * solo si es amigo: lo de un desconocido no va a ningún sitio).
   */
  /**
   * @param {string | null} fromToken
   * @param {any} payload  lo que llegó, sin validar: aquí mismo se mira que sea un objeto con `type`
   * @param {MessageMeta} [meta]
   */
  const receive = async (fromToken, payload, meta = {}) => {
    if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') return null
    if (!meta.sealed) return null
    const who = await authenticate(fromToken, meta)
    if (!who) return null
    if (fromToken) deviceTokens.set(who.device, fromToken)
    if (book.isBlocked(who.pubkey) || (meta.fromPubkey && book.isBlocked(meta.fromPubkey))) return null
    if (payload.type === REQUEST) { await onRequest(fromToken, who, payload); return { who, handled: true } }
    if (payload.type === ACCEPT) { await onAccept(fromToken, who, payload); return { who, handled: true } }
    return { who, handled: false }
  }

  return {
    book, inbox,
    // tu código
    get code () { return code }, refreshCode, redeemCode,
    // solicitudes
    request, requestByCode, accept, dismiss,
    get incoming () { return inbox.incoming }, get outgoing () { return inbox.outgoing },
    // llegar y escribir
    receive, send, routeOf, readRing, authenticate, ownDevices, ownDevice, sendOwn, noteProfile, upgradeToAccount, accountOf, me,
    // presencia
    markOnline, markOffline,
    /** @param {string} pubkey */
    isOnline: (pubkey) => online.has(pubkey),
    /** @param {string} pubkey */
    liveTokenFor: (pubkey) => online.get(pubkey) || null,
    /** @param {string} pubkey */
    tokenFor: (pubkey) => online.get(pubkey) || book.find(pubkey)?.lastToken || null,
    /** @param {string} token */
    forgetDevice: (token) => { for (const [pk, tk] of deviceTokens) if (tk === token) deviceTokens.delete(pk); greeted.delete(token) },
    /** @param {() => void} f */
    onChange (f) { listeners.add(f); return () => listeners.delete(f) },
    close () { if (codeTimer) clearTimeout(codeTimer); codeTimer = null },
  }
}

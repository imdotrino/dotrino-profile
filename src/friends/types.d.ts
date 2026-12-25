/**
 * Las formas de datos de los amigos (`@dotrino/profile/friends`). Solo tipos.
 *
 * `identity` se describe aquí por lo que de verdad se usa (`FriendsIdentity`), y no con el tipo de
 * `@dotrino/identity`: su `index.d.ts` no declara `adoptPeerCard` ni `profileCard`, ni los campos
 * de contacto de un peer (`isContact`, `card`, `lastToken`, `contactNotes`).
 */
import type { WebSocketProxyClient } from '@dotrino/proxy-client'

/** Un aparato de la tarjeta de perfil: su llave de firma y la de cifrado. */
export interface ProfileCardKey { pub: string; encPub?: string }

/** La tarjeta de perfil firmada (los aparatos de una cuenta). Lleva más campos; estos son los que se leen. */
export interface ProfileCard {
  profileId: string
  sealedBy?: string
  keys?: ProfileCardKey[]
}

/** Un peer de la libreta de la identidad. */
export interface Peer {
  publickey: string
  nickname?: string
  encryptionPubkey?: string
  isContact?: boolean
  lastSeen?: number
  lastToken?: string
  contactNotes?: string
  /** La nota privada de la tarjeta. */
  notes?: string
  blocked?: boolean
  card?: ProfileCard | null
  myRating?: { rating?: number; notes?: string } | null
}

/** Lo que dice la identidad al adoptar una tarjeta. */
export type AdoptResult = { adopted?: boolean; reason?: string } | null | undefined

/** Lo que los amigos usan de `@dotrino/identity`. */
export interface FriendsIdentity {
  listPeers (): Promise<Peer[]>
  addContact (c: { publickey: string; nickname?: string; encryptionPubkey?: string; lastToken?: string; notes?: string }): Promise<unknown>
  updateContact (publickey: string, patch: Partial<Record<'nickname' | 'lastToken' | 'encryptionPubkey' | 'contactNotes', string>>): Promise<unknown>
  removeContact (publickey: string): Promise<unknown>
  setRating (publickey: string, rating: number, notes?: string): Promise<unknown>
  /** `@dotrino/identity` ≥ 0.146.5: la nota sin calificar. */
  setPeerNotes? (publickey: string, notes: string): Promise<unknown>
  adoptPeerCard (card: ProfileCard): Promise<AdoptResult>
  profileCard? (): Promise<ProfileCard | null>
  /** El acta de la cuenta: de ella salen MIS OTROS APARATOS (0.22.0). */
  /** Pide la lista a la bóveda y, con ella, pone al día el acta (para un aparato recién emparejado). */
  listVaultDevices? (): Promise<unknown>
  profileActa? (): Promise<{ acta: { members?: Array<{ pub: string; encPub?: string; label?: string; cn?: string; vault?: string }> } } | null>
  me?: { publickey?: string } | null
}

/** Otro aparato de MI cuenta (un miembro del acta con llave de cifrado que no es un servicio). */
export interface OwnDevice { pub: string; label: string | null; encPub: string }

/** Qué marca del timbre merece un mensaje (`ringMark` de `@dotrino/proxy-client`). `null`: timbra sin marca. */
export type RingMarkFn = (payload: any, ctx?: { app: string | null }) => { k: 'msg' | 'req' | 'none' | 'seen'; c?: string; m?: string } | null

/** Lo que dice un timbre, ya comprobado quién lo mandó (`readRing`). */
export type RingReading =
  /** Sin marca, o no es de fiar: solo se sabe que hay algo esperando. */
  | { kind: 'unmarked'; why: string }
  /** No se enseña nada. */
  | { kind: 'silent' }
  /** Ya se leyó en otro aparato mío: su aviso se quita. */
  | { kind: 'seen'; message: string }
  /** Alguien que no es contacto pide serlo; no se dice quién. */
  | { kind: 'request' }
  /** `from`: el contacto, o mi aparato. `chat`: por quién habla ese aparato mío. `name`: como lo tengo guardado. */
  | { kind: 'message'; from: string; chat: string | null; message: string; name: string }

/** El cliente del transporte: `WebSocketProxyClient` de `@dotrino/proxy-client`, ya con `requireSealed`. */
export type FriendsClient = WebSocketProxyClient

/**
 * Un mensaje dirigido, tal como llega. Viene de la red sin validar: lo que importa se comprueba al
 * leerlo (`receive` mira que `type` sea texto antes de nada).
 */
export interface FriendPayload {
  type?: string
  nickname?: string
  v?: unknown
  card?: ProfileCard | null
  [k: string]: unknown
}

/** Lo que el transporte dice de un mensaje. */
export interface MessageMeta {
  sealed?: boolean
  fromPubkey?: string | null
  senderEncPub?: string | null
}

export interface FriendRequest { pubkey: string; dir: 'in' | 'out'; nickname: string; token: string | null; encryptionPubkey?: string; ts: number; vouched?: boolean }
export interface Who { pubkey: string; contact: Peer | null; encPub: string; device: string; /** si lo mandó otro aparato de MI cuenta (0.22.0) */ own?: OwnDevice | null }
export interface Recipient { pubkey: string; encPub?: string }

export interface FriendBook {
  readonly peers: Peer[]
  refresh (): Promise<void>
  contacts (): Peer[]
  peer (pubkey: string): Peer | null
  find (pubkey: string): Peer | null
  findBySender (pubkey: string): Peer | null
  cardOf (pubkey: string | null | undefined): ProfileCard | null
  ownCard (card: ProfileCard | null | undefined): boolean
  accountFromCard (card: ProfileCard | null | undefined, devicePubkey: string): string | null
  recipientsOf (pubkey: string): Recipient[]
  isBlocked (pubkey: string): boolean
  isPinned (pubkey: string): boolean
  add (c: { pubkey: string; nickname?: string; token?: string; encryptionPubkey?: string; notes?: string }): Promise<Peer | null>
  update (pubkey: string, patch: Partial<Record<'nickname' | 'lastToken' | 'encryptionPubkey' | 'contactNotes', string>>): Promise<void>
  remove (pubkey: string): Promise<void>
  moveToAccount (from: string, account: string): Promise<void>
  adoptCard (card: ProfileCard): Promise<AdoptResult>
  onChange (f: () => void): () => void
}

export interface KeyValueStorage { getItem (k: string): string | null; setItem (k: string, v: string): void }

export interface RequestInbox {
  readonly all: FriendRequest[]
  readonly incoming: FriendRequest[]
  readonly outgoing: FriendRequest[]
  upsert (r: Partial<FriendRequest> & { pubkey: string }): void
  remove (pubkey: string, dir?: 'in' | 'out'): void
  get (pubkey: string, dir?: 'in' | 'out'): FriendRequest | null
  prune (): void
  reload (): void
  onChange (f: () => void): () => void
}

export type RedeemResult = { ok: boolean; instance?: string; publickey?: string | null; reason?: 'offline' | 'invalid' | 'own' }

export interface FriendsHooks {
  onProfile?: (pubkey: string, payload: FriendPayload | null | undefined) => unknown
  onMoved?: (from: string, to: string) => unknown
  onFriend?: (account: string, o: { token?: string | null; device?: string | null }) => unknown
  onRequest?: (r: FriendRequest) => unknown
  isVouched?: (account: string) => Promise<boolean>
}

export interface FriendsOptions {
  identity: FriendsIdentity
  client: FriendsClient
  nickname: () => string
  /** Lo que tu app anuncia de sí (`@dotrino/compat`, CONVENCIONES §14). */
  version?: unknown
  book?: FriendBook | null
  inbox?: RequestInbox | null
  inboxKey?: string | (() => string)
  pinned?: { publickey: string; nickname: string }[]
  hooks?: FriendsHooks
}

export interface Friends {
  readonly book: FriendBook
  readonly inbox: RequestInbox
  readonly code: string | null
  readonly incoming: FriendRequest[]
  readonly outgoing: FriendRequest[]
  refreshCode (): Promise<string | null>
  redeemCode (code: string): Promise<RedeemResult>
  request (o: { token?: string | null; pubkey: string; alias?: string; card?: ProfileCard | null }): Promise<void>
  requestByCode (code: string, alias?: string): Promise<void>
  accept (pubkey: string): Promise<void>
  dismiss (pubkey: string, dir?: 'in' | 'out'): void
  receive (fromToken: string | null, payload: unknown, meta?: MessageMeta): Promise<{ who: Who; handled: boolean } | null>
  send (pubkey: string, payload: unknown, opts?: { quiet?: boolean, queue?: boolean }): Promise<void>
  routeOf (pubkey: string): Promise<string>
  /** Qué dice el `sealed` de un timbre, sin red. */
  readRing (sealed: string): Promise<RingReading>
  /** Mis otros aparatos, según el acta (0.22.0). */
  ownDevices (): Promise<OwnDevice[]>
  /** El aparato de mi cuenta con esa llave, o null; trae el acta si no lo conoce. */
  ownDevice (pub: string): Promise<OwnDevice | null>
  /** Sella `payload` a otro aparato de mi cuenta, por su pubkey (cola de 24 h si está apagado). */
  sendOwn (pub: string, payload: unknown, opts?: { quiet?: boolean }): Promise<void>
  authenticate (fromToken: string | null, meta: MessageMeta): Promise<Who | null>
  noteProfile (pubkey: string, payload: FriendPayload | null | undefined): Promise<void>
  upgradeToAccount (who: Who, payload: FriendPayload | null | undefined): Promise<Peer | null>
  accountOf (who: Who, payload: FriendPayload | null | undefined): string
  me (): Promise<{ nickname: string; v?: unknown; card?: ProfileCard }>
  markOnline (pubkey: string, token: string | null | undefined): void
  markOffline (token: string): void
  isOnline (pubkey: string): boolean
  liveTokenFor (pubkey: string): string | null
  tokenFor (pubkey: string): string | null
  forgetDevice (token: string): void
  onChange (f: () => void): () => void
  close (): void
}

/** Lo que llega en un `catch`: casi siempre un `Error`, a veces con `code`. */
export type Thrown = Error & { code?: string }

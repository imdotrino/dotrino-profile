import type {
  Friends, FriendsOptions, FriendBook, RequestInbox, KeyValueStorage, FriendsIdentity, ProfileCard, OwnDevice, Peer, RingMarkFn, RingReading
} from './types.js'

export type {
  ProfileCardKey, ProfileCard, Peer, AdoptResult, FriendsIdentity, FriendsClient, FriendPayload, MessageMeta,
  FriendRequest, Who, Recipient, FriendBook, KeyValueStorage, RequestInbox, RedeemResult, FriendsHooks,
  FriendsOptions, Friends, OwnDevice, RingMarkFn, RingReading
} from './types.js'

/** What each message of the friends and the messenger deserves in the ring; `null` for other apps. `createFriends` sets it on its client. */
export const friendsRingMark: RingMarkFn
/** Whether a mark is to be believed, once known who sealed it. */
export function judgeRing (mark: { k: string; c: string; m: string; t: number }, who: { own: OwnDevice | null; peer: Peer | null }, now?: number): RingReading
export function createFriends (o: FriendsOptions): Friends
export function createFriendBook (o: { identity: FriendsIdentity; pinned?: { publickey: string; nickname: string }[] }): FriendBook
export function createRequestInbox (o: { key: string | (() => string); storage?: KeyValueStorage; ttlMs?: number; now?: () => number }): RequestInbox
export function memoryStorage (): KeyValueStorage
export function normalizeCode (raw: unknown): string
export function codeFromText (text: unknown): string
export function sameKey (a: string | null | undefined, b: string | null | undefined): boolean
export function sanitizeNickname (s: unknown): string
export const CODE_RE: RegExp
export const REQUEST: 'CONTACT_REQUEST'
export const ACCEPT: 'CONTACT_ACCEPT'
export const REQUEST_TTL_MS: number
export class DotrinoAddFriend extends HTMLElement {
  friends: Friends | null
  peer: { pubkey: string; nickname?: string; card?: ProfileCard | null } | null
}
export class DotrinoFriendRequests extends HTMLElement { friends: Friends | null }

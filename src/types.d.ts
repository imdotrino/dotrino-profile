/**
 * Las formas de datos de `<dotrino-profile>` y de su provider. Solo tipos. `index.d.ts`
 * reexporta las públicas.
 *
 * `identity` y `reputation` se describen por lo que de verdad se usa (todo opcional: el provider
 * mira cada método antes de llamarlo), así que cualquier versión de los dos pilares encaja.
 */

export interface Endorsement {
  ratedBy?: string
  rating?: number
  issuedAt?: number
}

export interface CloudIndicator {
  score: number | null
  confidence: number
  trustedCount: number
}

export interface CloudReputation {
  score: number | null
  confidence: number
  trustedCount: number
  rawCount: number
  txBoundCount: number
  indicators?: Record<string, CloudIndicator>
  samples?: unknown[]
}

/** Un eje que no has puesto, o que no se pudo leer, no va: no es lo mismo que un 0. */
export interface MyRating {
  confianza?: number
  afinidad?: number
  notes: string
}

/** Un enlace o red del perfil (la misma forma que `ProfileLink` de `@dotrino/identity`). */
export interface ProfileLink { id: string; type: string; value: string; visible?: boolean }
/** Un dato libre del perfil (la misma forma que `ProfileField` de `@dotrino/identity`). */
export interface ProfileField { id: string; label: string; value: string; visible?: boolean }

/** Los campos personales fijos. */
export type StdKey = 'nombres' | 'apellidos' | 'email' | 'telefono' | 'direccion'

/** Tu perfil completo, el que se edita en `mode="self"` (la parte editable de `Me` de `@dotrino/identity`). */
export type MyProfile = {
  avatar?: string | null
  avatarVisible?: boolean
  links?: ProfileLink[]
  fields?: ProfileField[]
} & { [K in StdKey]?: string } & { [K in `${StdKey}Visible`]?: boolean }

/** Un perfil de este aparato (el conmutador de perfiles). */
export interface ProfileEntry {
  id: string
  name?: string
  pubkey?: string
  current?: boolean
  avatar?: string
}

/** Un indicador derivado (p. ej. ELO por juego). */
export interface DerivedValue { value: number | null | undefined; count?: number | null }

/** Adapter de datos que la app inyecta en `<dotrino-profile>.provider`. Todo es opcional. */
export interface ProfileProvider {
  getMyRating?(pubkey: string): Promise<MyRating>
  getEndorsements?(pubkey: string): Promise<{ endorsements: Endorsement[]; derived: number | null }>
  getCloudReputation?(pubkey: string): Promise<CloudReputation | null>
  /** Un indicador derivado; `{ elo, games }` también vale (forma antigua). */
  getDerived?(pubkey: string, name: string, scope?: string): Promise<(DerivedValue & { elo?: number; games?: number }) | null>
  /**
   * `indicators`: los ejes que se conocen (`confianza`, `afinidad`). `changed`: los que la persona
   * tocó, y `notes` si tocó la nota; es lo único que hay que publicar. La nota es privada.
   */
  rate?(pubkey: string, indicators: Record<string, number>, notes: string, opts?: { changed?: string[] }): Promise<unknown>
  getBlocked?(pubkey: string): Promise<boolean>
  setBlocked?(pubkey: string, blocked: boolean): Promise<unknown>
  myPubkey?(): string | null
  getMyName?(): string | null
  setMyName?(name: string): Promise<unknown>
  getMyProfile?(): Promise<MyProfile | null>
  setMyProfile?(patch: Partial<MyProfile>): Promise<unknown>
  profilesSupported?(): boolean
  listProfiles?(): Promise<ProfileEntry[]>
  currentProfile?(): Promise<{ id: string; name?: string; pubkey?: string } | null>
  createProfile?(name: string): Promise<unknown>
  switchProfile?(id: string): Promise<unknown>
  renameProfile?(id: string, name: string): Promise<unknown>
  deleteProfile?(id: string): Promise<unknown>
}

/** Una calificación firmada, tal como la guarda la identidad. */
export interface SignedRatingLike { rating?: number; notes?: string; ratedBy?: string; issuedAt?: number }

/** Lo que el provider usa de `@dotrino/identity`. */
export interface VaultIdentityLike {
  me?: { publickey?: string; nickname?: string } | null
  getRatingsForSubject?(pubkey: string): Promise<{ mine?: SignedRatingLike | null; endorsements?: SignedRatingLike[] } | null>
  setRating?(pubkey: string, rating: number, notes?: string): Promise<unknown>
  /** La ficha: de ella sale la nota privada (`notes`). */
  getPeer?(pubkey: string): Promise<{ blocked?: boolean; notes?: string } | null>
  /** Guarda la nota privada sin calificar; `''` la borra (`@dotrino/identity` ≥ 0.146.5). */
  setPeerNotes?(pubkey: string, notes: string): Promise<unknown>
  setBlocked?(pubkey: string, blocked: boolean): Promise<unknown>
  setMyNickname?(name: string): Promise<unknown>
  getMe?(): Promise<MyProfile | null>
  updateMe?(patch: Partial<MyProfile>): Promise<{ me?: MyProfile } | null | undefined>
  listProfiles?(): Promise<ProfileEntry[]>
  currentProfile?(): Promise<{ id: string; name?: string; pubkey?: string } | null>
  createProfile?(name: string): Promise<unknown>
  switchProfile?(id: string): Promise<unknown>
  renameProfile?(id: string, name: string): Promise<unknown>
  deleteProfile?(id: string): Promise<unknown>
}

/** Lo que el provider usa de `@dotrino/reputation` (`createVaultReputation`). */
export interface ReputationLike {
  myIndicatorsFor?(pubkey: string): Promise<Record<string, number> | null>
  getRatings?(pubkey: string): Promise<{ attestations?: Array<{ issuer?: string; indicators?: Record<string, number> } | null> }>
  reputationOf?(pubkey: string): Promise<CloudReputation | null>
  eloOf?(pubkey: string, scope?: string): Promise<{ elo: number; games: number } | null>
  client?: { getDerived?(pubkey: string, name: string, scope?: string): Promise<DerivedValue | null> }
  rate?(pubkey: string, indicators: Record<string, number>): Promise<unknown>
}

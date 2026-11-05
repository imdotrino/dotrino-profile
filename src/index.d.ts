import type { ProfileProvider, VaultIdentityLike, ReputationLike } from './types.js'

export type {
  Endorsement, CloudIndicator, CloudReputation, MyRating, ProfileLink, ProfileField, StdKey, MyProfile,
  ProfileEntry, DerivedValue, ProfileProvider, SignedRatingLike, VaultIdentityLike, ReputationLike
} from './types.js'

/** El elemento `<dotrino-profile>`. El módulo lo exporta por defecto (no con nombre). */
declare class DotrinoProfile extends HTMLElement {
  provider: ProfileProvider | null
  reload(): Promise<void>
}
export type { DotrinoProfile }

/** Cablea un provider a los paquetes estándar del ecosistema (1 línea). */
export function createVaultProfileProvider(cfg: {
  identity: VaultIdentityLike
  reputation: ReputationLike
}): ProfileProvider

export default DotrinoProfile

declare global {
  interface HTMLElementTagNameMap {
    'dotrino-profile': DotrinoProfile
  }
}

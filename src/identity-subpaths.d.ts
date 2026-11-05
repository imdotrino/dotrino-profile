// Dos subrutas de `@dotrino/identity` que no traen tipos (su `index.d.ts` solo cubre la raíz).
// Se declara aquí lo que se usa, con la firma que tiene el código de identity.
declare module '@dotrino/identity/capabilities' {
  /** El identicon determinista de una llave, como data-URI SVG. */
  export function avatarDataUri (seed: string, opts?: { size?: number }): string
}
declare module '@dotrino/identity/keyid' {
  /** La huella legible de una llave pública JWK (`AB12-CD34`). */
  export function keyLabel (publicJwkStr: string): Promise<string>
}

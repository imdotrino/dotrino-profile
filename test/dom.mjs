// La tarjeta de verdad en Node: lo mínimo del DOM y lo que hace la persona (en navegador: `browser.mjs`).
/** Un control de los que pinta la tarjeta: atributos y eventos. */
const control = (attrs = {}) => Object.assign(new EventTarget(), { getAttribute: (k) => attrs[k] ?? null })
const AXES = ['trust', 'affinity']
const STARS = AXES.flatMap((k) => [1, 2, 3, 4, 5].map((n) => ({ 'data-star': k, 'data-n': String(n) })))
globalThis.HTMLElement = class extends EventTarget {
  #attrs = new Map()
  isConnected = false
  /** Los controles del último pintado: los que la persona puede tocar. */
  controls = { stars: [], clears: [], notes: null }
  attachShadow () {
    const c = this.controls
    return {
      innerHTML: '',
      childElementCount: 0,
      querySelector: (s) => s === 'textarea' ? (c.notes = control()) : null,
      querySelectorAll: (s) => {
        if (s === '[data-star]') return (c.stars = STARS.map(control))
        if (s === '[data-clear]') return (c.clears = AXES.map((k) => control({ 'data-clear': k })))
        return []
      },
    }
  }
  getAttribute (n) { return this.#attrs.get(n) ?? null }
  hasAttribute (n) { return this.#attrs.has(n) }
  setAttribute (n, v) { this.#attrs.set(n, String(v)) }
}
globalThis.document = Object.assign(new EventTarget(), { documentElement: { lang: 'es' } })
globalThis.location = new URL('https://app.dotrino.com/mesa/?x=1#room=SECRETO')

export const { default: DotrinoProfile, createVaultProfileProvider } = await import('../src/index.js')

/** Lo que hace la persona: pulsar una estrella, «Quitar», o escribir la nota. */
export const star = (el, kind, n) => el.controls.stars
  .find((b) => b.getAttribute('data-star') === kind && b.getAttribute('data-n') === String(n)).dispatchEvent(new Event('click'))
export const clear = (el, kind) => el.controls.clears.find((b) => b.getAttribute('data-clear') === kind).dispatchEvent(new Event('click'))
export const write = (el, text) => { el.controls.notes.value = text; el.controls.notes.dispatchEvent(new Event('input')) }

/** La tarjeta pintada, sin cargar todavía. */
export function mount (provider) {
  const el = new DotrinoProfile()
  el.setAttribute('pubkey', 'PK')
  el.provider = provider
  el._render()
  return el
}
/** La tarjeta ya cargada con ese mundo. */
export async function card (w) {
  const el = mount(createVaultProfileProvider(w))
  await el.reload()
  return el
}

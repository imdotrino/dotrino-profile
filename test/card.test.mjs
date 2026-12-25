// Lo de la tarjeta que se puede probar sin navegador: el provider, que es un contrato publicado
// (los ejes viajan firmados con estos nombres), y lo que comparte con las pantallas de amigos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { langOf, escapeHtml } from '../src/shared.js'

// `index.js` declara un custom element: en Node basta con que la clase base exista.
globalThis.HTMLElement ??= class {}
const { createVaultProfileProvider } = await import('../src/index.js')

/** Pone el idioma de la página y del navegador mientras corre `fn`. */
function withPage (page, browser, fn) {
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  Object.defineProperty(globalThis, 'document', { value: { documentElement: { lang: page } }, configurable: true })
  Object.defineProperty(globalThis, 'navigator', { value: { language: browser }, configurable: true })
  try { fn() } finally {
    for (const [k, d] of [['document', doc], ['navigator', nav]]) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k] }
  }
}
const el = (lang) => ({ getAttribute: () => lang })

test('idioma: manda el atributo; `auto` o nada siguen a la página, y sin página al navegador', () => {
  withPage('en', 'es-EC', () => {
    assert.equal(langOf(el('es')), 'es')
    assert.equal(langOf(el('auto')), 'en')
    assert.equal(langOf(el(null)), 'en')
  })
  withPage('', 'en-US', () => assert.equal(langOf(el('auto')), 'en'))
  withPage('', 'fr', () => assert.equal(langOf(el('auto')), 'es'))
})

test('escapeHtml: escapa las cinco y no pinta null ni undefined', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  assert.equal(escapeHtml(null) + escapeHtml(undefined), '')
  assert.equal(escapeHtml(0), '0')
})

test('mi calificación sale con los nombres publicados de los ejes', async () => {
  const p = createVaultProfileProvider({
    identity: { me: { publickey: 'ME' }, async getRatingsForSubject () { return { mine: { rating: 4, notes: 'n' }, endorsements: [] } } },
    reputation: { async myIndicatorsFor () { return { confianza: 1, afinidad: 3 } } },
  })
  // Los dos ejes, del registro; la nota, de este aparato.
  assert.deepEqual(await p.getMyRating('PK'), { confianza: 1, afinidad: 3, notes: 'n' })
})

test('con un registro sin `myIndicatorsFor`, junta mis atestaciones y no las de otros', async () => {
  const p = createVaultProfileProvider({
    identity: { me: { publickey: 'ME' } },
    reputation: { async getRatings () { return { attestations: [
      { issuer: 'ME', indicators: { confianza: 5 } }, { issuer: 'ME', indicators: { afinidad: 2 } }, { issuer: 'X', indicators: { afinidad: 5 } },
    ] } } },
  })
  assert.equal((await p.getMyRating('PK')).afinidad, 2)
})

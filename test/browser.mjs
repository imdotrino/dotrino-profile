// La tarjeta en un navegador de verdad: estrellas, nota, Escape y los enlaces con `?return=`.
// Identidad y registro son simulados, y toda petición que no sea al servidor local se corta.
//
//   npm run test:browser -- ../dotrino-support/package.json
//
// Playwright no es dependencia de este repo: el argumento dice de qué paquete tomarlo.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const from = process.argv[2]
const { chromium } = createRequire(from ? resolve(from) : import.meta.url)('playwright')
const root = fileURLToPath(new URL('..', import.meta.url))

const html = `<!doctype html><html lang="es"><meta charset="utf-8">
<script type="importmap">{"imports":{
  "@dotrino/identity/capabilities":"/node_modules/@dotrino/identity/vault/capabilities.js",
  "@dotrino/identity/keyid":"/node_modules/@dotrino/identity/vault/keyid.js"}}</script>
<body><script type="module">
import { createVaultProfileProvider } from '/src/index.js'
const w = window.w = { mine: null, note: '', registry: { confianza: 5 }, sent: [] }
// Como la identidad que separa la nota: lo que contesta la calificación no la lleva.
const identity = {
  me: { publickey: 'ME' },
  async getRatingsForSubject () { return { mine: w.mine, endorsements: [] } },
  async getPeer () { return { notes: w.note } },
  async setPeerNotes (_pk, notes) { w.note = notes },
  async setRating (_pk, rating, notes) { w.mine = { rating: Number(rating) || 0, notes: '' }; if (notes) w.note = notes },
  async listProfiles () { return [{ id: 'a', name: 'Ada', current: true }] },
}
const reputation = {
  async myIndicatorsFor () { if (w.down) throw new Error('down'); return { ...w.registry } },
  async reputationOf () { return null },
  async rate (pk, ind, opts) {
    w.sent.push([ind, opts])
    if (typeof ind.confianza === 'number') await identity.setRating(pk, ind.confianza, opts?.notes)
    Object.assign(w.registry, ind); return { ok: true }
  },
}
// Lo que hace una app: monta la tarjeta, y la quita cuando pide cerrarse.
window.mount = (attrs) => {
  const el = document.createElement('dotrino-profile')
  for (const [k, v] of Object.entries({ pubkey: 'PK', name: 'Ada', ...attrs })) el.setAttribute(k, v)
  el.provider = createVaultProfileProvider({ identity, reputation })
  el.addEventListener('cc-profile-close', () => el.remove())
  document.body.append(el)
}
// La capa de abajo, como @dotrino/nav: en window, y solo si nadie usó la tecla.
w.below = 0
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) w.below++ })
window.ready = true
</script></body></html>`

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  if (path === '/mesa/') { res.setHeader('content-type', 'text/html'); return res.end(html) }
  try {
    const body = await readFile(root + path.slice(1))
    res.setHeader('content-type', 'text/javascript'); res.end(body)
  } catch { res.statusCode = 404; res.end() }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = `http://127.0.0.1:${server.address().port}`

const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  const errors = []; const external = []
  page.setDefaultTimeout(5000)
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.route('**/*', (r) => {
    if (r.request().url().startsWith(origin + '/') || r.request().url().startsWith('data:')) return r.continue()
    external.push(r.request().url()); return r.abort()
  })
  const open = async (attrs) => {
    await page.goto(`${origin}/mesa/?x=1#room=SECRETO`)
    await page.reload()
    await page.waitForFunction(() => window.ready)
    await page.evaluate((a) => window.mount(a), attrs)
  }
  const w = () => page.evaluate(() => window.w)
  const shown = (row) => page.locator(`[data-row="${row}"] .filled`).count()
  // Un clic como el de una mano: el ratón llega, se queda un momento, y pulsar dura 80 ms. Si la
  // tarjeta se repinta con el ratón quieto, el botón cambia entre pulsar y soltar y no hay clic.
  const pick = async (row, n) => {
    const box = await page.locator(`[data-star="${row}"][data-n="${n}"]`).boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(100)
    await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up()
  }
  const step = async (name, fn) => { await fn(); console.log('✓ ' + name) }

  await step('otro aparato: se ve la confianza publicada, y guardar la afinidad y la nota no la toca', async () => {
    await open({ modal: '' })
    await page.locator('[data-clear="trust"]').waitFor()
    assert.equal(await shown('trust'), 5)
    await pick('affinity', 4)
    await page.locator('textarea').fill('me debe 20')
    await page.locator('[data-save]').click()
    await page.locator('dotrino-profile').waitFor({ state: 'detached' })
    const s = await w()
    assert.deepEqual(s.registry, { confianza: 5, afinidad: 4 })
    assert.deepEqual([s.mine, s.note], [{ rating: 5, notes: '' }, 'me debe 20'])
    assert.equal(s.sent.length, 1)
    assert.ok(!JSON.stringify(s.sent).includes('me debe'))
  })

  await step('la nota de la ficha se ve al reabrir, y vaciarla la borra', async () => {
    // La tarjeta se cerró al guardar: se monta otra en la misma página, con lo ya guardado.
    await page.evaluate(() => window.mount({ modal: '' }))
    await page.locator('[data-clear="trust"]').waitFor()
    assert.equal(await page.locator('textarea').inputValue(), 'me debe 20')
    await page.locator('textarea').fill('')
    await page.locator('[data-save]').click()
    await page.locator('dotrino-profile').waitFor({ state: 'detached' })
    const s = await w()
    assert.equal(s.note, '')
    assert.equal(s.sent.length, 1, 'borrar la nota no publica nada')
  })

  await step('registro caído: no se publica un 0', async () => {
    await open({ modal: '' })
    await page.evaluate(() => { window.w.down = true; document.querySelector('dotrino-profile').remove(); window.mount({ modal: '' }) })
    await pick('affinity', 2)
    await page.locator('[data-save]').click()
    await page.locator('dotrino-profile').waitFor({ state: 'detached' })
    assert.deepEqual((await w()).registry, { confianza: 5, afinidad: 2 })
  })

  await step('Escape cierra la tarjeta y no la capa de abajo; el siguiente sí llega', async () => {
    await open({ modal: '' })
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('dotrino-profile').count(), 0)
    assert.equal((await w()).below, 0)
    await page.keyboard.press('Escape')
    assert.equal((await w()).below, 1)
  })

  await step('Escape sin modal: es de la capa de abajo', async () => {
    await open({})
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('dotrino-profile').count(), 1)
    assert.equal((await w()).below, 1)
  })

  await step('?return= sin #fragment ni query', async () => {
    await open({ mode: 'self' })
    for (const sel of ['.prof-new', '.prof-adopt']) {
      const href = new URL(await page.locator(sel).getAttribute('href'))
      assert.equal(href.searchParams.get('return'), `${origin}/mesa/`)
    }
  })

  assert.deepEqual(errors, [])
  assert.deepEqual(external, [], 'nada sale a la red')
} finally {
  await browser.close()
  server.close()
}

// Calificar a alguien, el Escape del modal y el `?return=`: la tarjeta de verdad con la identidad y
// el registro simulados en memoria. Los simulados copian lo que importa de los pilares:
//   - `identity.setRating` guarda SIEMPRE nota y número (sin nota, la borra; sin número, un 0);
//   - `reputation.rate` publica cada eje que recibe y llama a `identity.setRating` si va la confianza.
import { test } from 'node:test'
import assert from 'node:assert/strict'

import { DotrinoProfile, createVaultProfileProvider, star, clear, write, mount, card } from './dom.mjs'

/**
 * Un aparato: su libro local y el registro, que es de todos.
 * @param {{ mine?: { rating: number, notes?: string } | null, registry?: Record<string, number>, down?: boolean, publishFails?: boolean }} [o]
 */
function world ({ mine = null, registry = {}, down = false, publishFails = false } = {}) {
  const w = {
    mine, registry: { ...registry }, down, published: [], rateArgs: [],
    identity: {
      me: { publickey: 'ME' },
      async getRatingsForSubject () { return { mine: w.mine, endorsements: [] } },
      async setRating (_pk, rating, notes) { w.mine = { rating: Number(rating) || 0, notes: notes || '' } },
    },
    reputation: {
      async myIndicatorsFor () { if (w.down) throw new Error('registry down'); return { ...w.registry } },
      async reputationOf () { return null },
      async rate (pk, indicators, opts) {
        w.rateArgs.push([pk, indicators, opts])
        if (typeof indicators.confianza === 'number') await w.identity.setRating(pk, indicators.confianza, opts?.notes)
        if (publishFails) return { ok: false }
        w.published.push(indicators); Object.assign(w.registry, indicators)
        return { ok: true }
      },
    },
  }
  return w
}

test('en otro aparato, la confianza sale del registro y no se pisa al guardar la afinidad', async () => {
  const w = world({ registry: { confianza: 5 } })
  const el = await card(w)
  star(el, 'affinity', 4)
  await el._save()
  assert.deepEqual(w.registry, { confianza: 5, afinidad: 4 })
  assert.deepEqual(w.published, [{ afinidad: 4 }], 'solo se publica lo que se tocó')
  assert.equal(w.mine.rating, 5, 'el libro de este aparato se queda con la del registro')
})

test('la del registro manda sobre una vieja de este aparato', async () => {
  const el = await card(world({ mine: { rating: 2 }, registry: { confianza: 5 } }))
  assert.equal(el._my.trust, 5)
})

test('un 0 publicado es una calificación y se lee como tal', async () => {
  const w = world({ mine: { rating: 4 }, registry: { confianza: 0, afinidad: 0 } })
  const r = await createVaultProfileProvider(w).getMyRating('PK')
  assert.deepEqual([r.confianza, r.afinidad], [0, 0])
})

test('quien nunca calificó y marca solo la afinidad no publica confianza', async () => {
  const w = world()
  const el = await card(w)
  star(el, 'affinity', 3)
  await el._save()
  assert.deepEqual(w.published, [{ afinidad: 3 }])
  assert.equal(w.mine, null, 'tampoco se guarda aquí una confianza que nadie puso')
})

test('si el registro no contesta, no se publica un 0 en lugar de lo que no se pudo leer', async () => {
  const w = world({ registry: { confianza: 5, afinidad: 2 }, down: true })
  const el = await card(w)
  star(el, 'affinity', 4)
  await el._save()
  assert.deepEqual(w.registry, { confianza: 5, afinidad: 4 })
})

test('si el registro no contesta, la confianza de este aparato se ve pero no se republica', async () => {
  const w = world({ mine: { rating: 2 }, registry: { confianza: 5 }, down: true })
  const el = await card(w)
  assert.equal(el._my.trust, 2)
  star(el, 'affinity', 4)
  await el._save()
  assert.equal(w.registry.confianza, 5)
})

test('quitar una calificación sí publica el 0: lo puso la persona', async () => {
  const w = world({ registry: { confianza: 5, afinidad: 3 } })
  const el = await card(w)
  clear(el, 'affinity')
  await el._save()
  assert.deepEqual(w.published, [{ afinidad: 0 }])
})

test('lo marcado mientras carga no lo pisa la respuesta del registro', async () => {
  const w = world({ registry: { confianza: 5, afinidad: 1 } })
  const el = mount(createVaultProfileProvider(w))
  const loading = el.reload()
  star(el, 'trust', 2)
  await loading
  assert.deepEqual([el._my.trust, el._my.affinity], [2, 1])
})

test('la nota llega a la identidad y nunca a la reputación', async () => {
  const w = world({ registry: { confianza: 4 } })
  const el = await card(w)
  star(el, 'trust', 5)
  write(el, 'me debe 20')
  await el._save()
  assert.ok(!JSON.stringify(w.rateArgs).includes('me debe'))
  assert.equal(w.rateArgs.length, 1)
  assert.deepEqual(w.mine, { rating: 5, notes: 'me debe 20' })
})

test('guardar solo la nota no publica nada', async () => {
  const w = world({ registry: { confianza: 4 } })
  const el = await card(w)
  write(el, 'nota')
  await el._save()
  assert.deepEqual(w.rateArgs, [])
  assert.deepEqual(w.mine, { rating: 4, notes: 'nota' })
})

test('guardar antes de que cargue no borra la nota que ya había', async () => {
  const w = world({ mine: { rating: 3, notes: 'vieja' } })
  const el = mount(createVaultProfileProvider(w))
  star(el, 'trust', 5)
  await el._save()
  assert.deepEqual(w.mine, { rating: 5, notes: 'vieja' })
})

test('si el registro rechaza la calificación, se dice y no se da por guardada', async () => {
  const w = world({ publishFails: true })
  const el = await card(w)
  let rated = 0
  el.addEventListener('cc-profile-rate', () => rated++)
  star(el, 'trust', 5)
  write(el, 'nota')
  await el._save()
  assert.equal(rated, 0)
  assert.equal(el._error, 'Error al guardar')
  assert.deepEqual(w.mine, { rating: 5, notes: 'nota' }, 'lo de este aparato sí queda')
})

test('un provider propio sigue recibiendo los valores que se conocen, y además qué se tocó', async () => {
  const calls = []
  const el = mount({
    async getMyRating () { return { confianza: 4, afinidad: 0, notes: 'n' } },
    async rate (...args) { calls.push(args) },
  })
  await el.reload()
  star(el, 'affinity', 2)
  await el._save()
  assert.deepEqual(calls, [['PK', { confianza: 4, afinidad: 2 }, 'n', { changed: ['afinidad'] }]])
})

/** Pulsa Escape con esos datos; devuelve si la tarjeta cerró y si marcó el evento. */
function pressEscape (extra = {}, { modal = true, prevented = false } = {}) {
  const el = new DotrinoProfile()
  if (modal) el.setAttribute('modal', '')
  let closed = 0
  el.addEventListener('cc-profile-close', () => closed++)
  const e = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape', ...extra })
  if (prevented) e.preventDefault()
  el._onKeydown(e)
  return { closed, marked: e.defaultPrevented }
}

test('Escape: cierra el modal y marca el evento', () => {
  assert.deepEqual(pressEscape(), { closed: 1, marked: true })
})

test('Escape: sin modal no cierra ni marca', () => {
  assert.deepEqual(pressEscape({}, { modal: false }), { closed: 0, marked: false })
})

test('Escape: ignora el que otro ya usó y el que cancela una composición', () => {
  assert.equal(pressEscape({}, { prevented: true }).closed, 0)
  assert.deepEqual(pressEscape({ isComposing: true }), { closed: 0, marked: false })
  assert.deepEqual(pressEscape({ keyCode: 229 }), { closed: 0, marked: false })
})

test('?return= lleva solo origen y ruta: ni #fragment ni query', () => {
  const el = new DotrinoProfile()
  const back = '?return=' + encodeURIComponent('https://app.dotrino.com/mesa/')
  assert.equal(el._createUrl(), 'https://profile.dotrino.com/create' + back)
  assert.equal(el._adoptUrl(), 'https://vault.dotrino.com/d' + back)
})

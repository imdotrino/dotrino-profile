// La nota privada se lee y se guarda en la FICHA (`getPeer`, `setPeerNotes`), no en la calificación.
// Con el código de verdad de `@dotrino/identity`, el publicado y el que separa la nota de lo firmado:
//
//   node test/notes.test.mjs <copia de dotrino-identity con setPeerNotes>
//
// Sin argumento (así en `npm test`) se usa el repo vecino. El publicado sale de su etiqueta. Lo que falte se omite.
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createVaultProfileProvider, star, write, card } from './dom.mjs'
import { createFriendBook } from '../src/friends/index.js'

process.env.DOTRINO_IDENTITY_SOCKET = '/nonexistent' // nunca la identidad real de esta máquina

const PUBLISHED = 'v0.146.4'
const repo = path.resolve(process.argv[2] ||
  path.join(path.dirname(fileURLToPath(import.meta.url)), '../../dotrino-identity'))
const temps = []
after(() => { for (const d of temps) fs.rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-notes-')); temps.push(d); return d }

async function load (dir) {
  try { return (await import(pathToFileURL(path.join(dir, 'src/node.js')).href)).Identity } catch { return null }
}
async function published () {
  try {
    const tar = execFileSync('git', ['archive', PUBLISHED, 'vault', 'src', 'package.json'], { cwd: repo, stdio: 'pipe', maxBuffer: 1 << 28 })
    const dir = tmp()
    execFileSync('tar', ['-x', '-C', dir], { input: tar })
    fs.symlinkSync(path.join(repo, 'node_modules'), path.join(dir, 'node_modules'))
    return await load(dir)
  } catch { return null }
}
const current = await load(repo)
const before = { name: PUBLISHED, Identity: await published(), splits: false }
const split = { name: 'la que separa la nota', Identity: current?.prototype.setPeerNotes ? current : null, splits: true }

const PK = 'PK'
/** Un aparato con su identidad de verdad y un registro en memoria, que califica como el pilar. */
async function world (Identity, { registry = {} } = {}) {
  const identity = await Identity.connect({ dir: tmp() })
  const w = {
    identity, registry: { ...registry }, sent: [],
    reputation: {
      async myIndicatorsFor () { return { ...w.registry } },
      async reputationOf () { return null },
      async rate (pk, indicators, opts) {
        w.sent.push(indicators)
        if (typeof indicators.confianza === 'number') await identity.setRating(pk, indicators.confianza, opts?.notes)
        Object.assign(w.registry, indicators)
        return { ok: true }
      },
    },
    peer: () => identity.getPeer(PK),
  }
  return w
}
const reopen = async (w) => (await card(w))._my.notes

for (const { name, Identity, splits } of [before, split]) {
  const opts = { skip: Identity ? false : `no está el código de ${name} en ${repo}` }

  test(`${name}: la nota guardada se ve al abrir la tarjeta`, opts, async () => {
    const w = await world(Identity)
    await w.identity.setRating(PK, 4, 'me debe 20')
    assert.equal(await reopen(w), 'me debe 20')
  })

  test(`${name}: calificar con nota la deja en la ficha y se vuelve a ver`, opts, async () => {
    const w = await world(Identity)
    const el = await card(w)
    star(el, 'trust', 5)
    write(el, 'cumple')
    await el._save()
    assert.equal((await w.peer()).notes, 'cumple')
    assert.equal((await w.peer()).myRating.rating, 5)
    assert.equal(await reopen(w), 'cumple')
  })

  test(`${name}: cambiar la confianza o la afinidad no toca la nota`, opts, async () => {
    const w = await world(Identity, { registry: { confianza: 3 } })
    await w.identity.setRating(PK, 3, 'vieja')
    for (const [kind, n] of [['trust', 4], ['affinity', 2]]) {
      const el = await card(w)
      star(el, kind, n)
      await el._save()
      assert.equal((await w.peer()).notes, 'vieja', kind)
    }
  })

  test(`${name}: solo la nota se guarda y no publica nada`, opts, async () => {
    const w = await world(Identity)
    const el = await card(w)
    write(el, 'solo nota')
    await el._save()
    assert.equal((await w.peer()).notes, 'solo nota')
    assert.deepEqual(w.sent, [])
    assert.equal(await reopen(w), 'solo nota')
    // Con la nota aparte no hay calificación ninguna; la publicada no sabe guardarla sin un 0.
    assert.equal((await w.peer()).myRating?.rating, splits ? undefined : 0)
  })

  test(`${name}: solo la nota no vuelve a firmar la calificación que ya había`, { skip: opts.skip || !splits }, async () => {
    const w = await world(Identity, { registry: { confianza: 4 } })
    const el = await card(w)
    write(el, 'aparte')
    await el._save()
    assert.equal((await w.peer()).myRating, undefined)
  })

  test(`${name}: vaciar la nota la borra`, opts, async () => {
    for (const rating of [4, null]) {
      const w = await world(Identity)
      if (rating) await w.identity.setRating(PK, rating, 'borrable')
      else { const el = await card(w); write(el, 'borrable'); await el._save() }
      const el = await card(w)
      assert.equal(el._my.notes, 'borrable')
      write(el, '')
      await el._save()
      assert.equal((await w.peer()).notes, '', `calificación ${rating}`)
      assert.equal(await reopen(w), '')
    }
  })

  test(`${name}: pasar un amigo a su cuenta se lleva la nota y la calificación`, opts, async () => {
    const w = await world(Identity)
    const book = createFriendBook({ identity: w.identity })
    await w.identity.addContact({ publickey: 'APARATO', nickname: 'Ada' })
    await w.identity.setRating('APARATO', 4, 'la nota')
    await book.refresh()
    await book.moveToAccount('APARATO', 'CUENTA')
    const peer = await w.identity.getPeer('CUENTA')
    assert.equal(peer.notes, 'la nota')
    assert.equal(peer.myRating.rating, 4)
  })
}

test('pasar un amigo a su cuenta se lleva una nota sin calificación', { skip: !split.Identity }, async () => {
  const w = await world(split.Identity)
  const book = createFriendBook({ identity: w.identity })
  await w.identity.addContact({ publickey: 'APARATO' })
  await w.identity.setPeerNotes('APARATO', 'solo nota')
  await book.refresh()
  await book.moveToAccount('APARATO', 'CUENTA')
  const peer = await w.identity.getPeer('CUENTA')
  assert.equal(peer.notes, 'solo nota')
  assert.equal(peer.myRating, undefined)
})

/** El cliente nuevo con la bóveda publicada: el método está en el cliente y ella no lo conoce. */
function newClientOldVault (identity, error = 'Unknown method: setPeerNotes') {
  identity.setPeerNotes = async () => { throw new Error(error) }
  return identity
}

test('cliente nuevo y bóveda publicada: la nota se guarda con setRating', { skip: !before.Identity }, async () => {
  const w = await world(before.Identity)
  newClientOldVault(w.identity)
  for (const text of ['primera', '']) {
    const el = await card(w)
    write(el, text)
    await el._save()
    assert.equal(el._error, '')
    assert.equal((await w.peer()).notes, text)
  }
})

test('cualquier otro fallo de setPeerNotes se dice, sin guardar por otro lado', { skip: !before.Identity }, async () => {
  const w = await world(before.Identity)
  newClientOldVault(w.identity, 'Vault did not respond within 5000ms')
  await assert.rejects(createVaultProfileProvider(w).rate(PK, {}, 'nota', { changed: ['notes'] }), /did not respond/)
  assert.equal(await w.peer(), null)
})

// La marca del timbre, lo que sabe la libreta: la tabla del contrato y a quién se le cree.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFriends, createRequestInbox, memoryStorage, friendsRingMark, judgeRing } from '../src/friends/index.js'

process.env.DOTRINO_IDENTITY_SOCKET = '/nonexistent'

const mark = (p, app = 'messenger') => friendsRingMark(p, { app })
const HOUR = 3600e3

test('la tabla: un DM avisa, una solicitud también, y todo lo demás no', () => {
  assert.deepEqual(mark({ type: 'DM', mid: 'm1' }), { k: 'msg', c: '', m: 'm1' })
  assert.deepEqual(mark({ type: 'DM', mid: 'm1', chat: { id: 'wa:1', title: 'Ana' } }), { k: 'msg', c: 'wa:1', m: 'm1' })
  assert.deepEqual(mark({ type: 'CONTACT_REQUEST' }), { k: 'req' })
  for (const type of ['DM_ACK', 'DM_COPY', 'DM_READ', 'HELLO', 'CONTACT_ACCEPT', 'FILE_ASK', 'FILE_GIVE', 'nuevo']) assert.deepEqual(mark({ type }), { k: 'none' }, type)
})

test('un id que no puede viajar: avisa sin marca; y de otra app no se dice nada', () => {
  for (const p of [{}, { mid: 'con espacio' }, { mid: 'x'.repeat(65) }, { mid: 'ñ' }, { mid: 'm', chat: {} }, { mid: 'm', chat: { id: 7 } }]) assert.equal(mark({ type: 'DM', ...p }), null)
  assert.equal(mark({ type: 'DM', mid: 'm1' }, 'vault'), null)
  assert.equal(mark({ type: 'lo-suyo' }, null), null, 'callarlo dejaría a esa app sin avisos')
})

test('a quién se le cree: la regla de RingMark.read', () => {
  const now = 1798000000000
  const own = { pub: 'PK-PC', label: 'PC', encPub: 'E' }
  const ana = { publickey: 'PK-Ana', nickname: 'Ana', isContact: true }
  const judge = (k, who, extra = {}) => { const r = judgeRing({ k, c: '', m: 'm1', t: now, ...extra }, { own: null, peer: null, ...who }, now); return r.why || r.kind }
  assert.deepEqual(judgeRing({ k: 'msg', c: '', m: 'm1', t: now }, { own: null, peer: ana }, now), { kind: 'message', from: 'PK-Ana', chat: null, message: 'm1', name: 'Ana' })
  assert.deepEqual(judgeRing({ k: 'msg', c: 'wa:1', m: 'm1', t: now }, { own, peer: null }, now), { kind: 'message', from: 'PK-PC', chat: 'wa:1', message: 'm1', name: 'PC' })
  assert.equal(judge('msg', {}), 'unknown-sender')
  assert.equal(judge('msg', { peer: ana }, { c: 'wa:1' }), 'not-my-device')
  assert.equal(judge('msg', { peer: { ...ana, blocked: true } }), 'silent')
  assert.equal(judge('none', { peer: ana }), 'silent')
  assert.equal(judge('none', {}), 'unknown-sender')
  assert.equal(judge('req', {}), 'request')
  assert.equal(judge('req', { peer: ana }), 'already-a-contact')
  assert.equal(judge('seen', { own }), 'seen')
  assert.equal(judge('seen', { peer: ana }), 'not-my-device')
  assert.equal(judge('msg', { peer: ana }, { t: now - 49 * HOUR }), 'old')
  assert.equal(judge('msg', { peer: ana }, { t: now + HOUR }), 'old')
})

function friendsWith (client, { peers = [], members = [] } = {}) {
  return createFriends({
    client, nickname: () => 'Yo', inbox: createRequestInbox({ key: 'r', storage: memoryStorage() }),
    identity: {
      me: { publickey: 'PK-Yo' }, listPeers: async () => peers, addContact: async () => {}, updateContact: async () => {},
      profileCard: async () => null, profileActa: async () => ({ acta: { members } }),
    },
  })
}

test('createFriends pone la tabla en su cliente, y respeta la que ya tuviera', () => {
  const plain = {}; friendsWith(plain)
  assert.equal(plain.ringMark, friendsRingMark)
  const mine = () => null; const other = { ringMark: mine }; friendsWith(other)
  assert.equal(other.ringMark, mine)
})

test('readRing: el nombre sale de la libreta o del acta; lo que no se abre es sin marca', async () => {
  let from = 'ENC-Ana'
  const client = { openRing: async () => ({ from, mark: { k: 'msg', c: '', m: 'm1', t: Date.now() } }) }
  const f = friendsWith(client, { peers: [{ publickey: 'PK-Ana', nickname: 'Ana', isContact: true, encryptionPubkey: 'ENC-Ana' }], members: [{ pub: 'PK-PC', encPub: 'ENC-PC', label: 'PC' }] })
  assert.equal((await f.readRing('x')).name, 'Ana')
  from = 'ENC-PC'
  assert.equal((await f.readRing('x')).name, 'PC')
  from = 'ENC-Eva'
  assert.equal((await f.readRing('x')).why, 'unknown-sender')
  client.openRing = async () => { throw new Error('tampered') }
  assert.deepEqual(await f.readRing('x'), { kind: 'unmarked', why: 'not-opened' })
  delete client.openRing
  assert.equal((await f.readRing('x')).why, 'no-ring-support')
})

test('lo callado va callado también por token, y aceptar no timbra pero va a la cola', async () => {
  const sent = []
  const client = {
    app: 'messenger', isConnected: true, helloTo () {},
    sendSealed: async (pk, p, o) => { sent.push(['pubkey', p.type, o]) },
    sendSealedTo: async (t, p, o) => { sent.push(['token', p.type, o]) },
  }
  const f = friendsWith(client, { peers: [{ publickey: 'PK-Ana', nickname: 'Ana', isContact: true, encryptionPubkey: 'ENC-Ana' }] })
  await f.book.refresh()
  f.markOnline('PK-Ana', 'TOK-Ana')
  await f.send('PK-Ana', { type: 'DM_ACK', id: 'x' }, { quiet: true })
  assert.deepEqual(sent[0], ['token', 'DM_ACK', { peerPubkey: 'PK-Ana', peerEncPub: 'ENC-Ana', quiet: true, app: 'messenger' }])
  f.inbox.upsert({ pubkey: 'PK-Ana', dir: 'in', nickname: 'Ana', token: 'TOK-Ana' })
  await f.accept('PK-Ana')
  assert.deepEqual(sent[1], ['pubkey', 'CONTACT_ACCEPT', { peerEncPub: 'ENC-Ana', quiet: true, app: 'messenger' }])
})

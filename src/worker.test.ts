// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
// The worker's network calls are not exercised here; the handler logic and storage are.
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as worker from './worker'

test('reports no session before one is saved', async () => {
  const w = await mountWorker(worker)
  const state = await w.request('connection.get')
  assert.equal(state.hasSession, false)
  assert.equal(state.baseUrl, 'https://atmorouter.dev')
  await w.deactivate()
})

test('saves a bare cookie as atmo_session and forgets it', async () => {
  const w = await mountWorker(worker)
  const saved = await w.request('connection.save', {
    userId: ' 6236cdad-bc24-46c6-839d-7d872d5f8f38 ',
    cookie: 'abc123'
  })
  assert.equal(saved.hasSession, true)
  assert.equal(saved.userId, '6236cdad-bc24-46c6-839d-7d872d5f8f38')
  assert.equal(w.host.data().secrets.atmoSession, 'atmo_session=abc123')

  const forgotten = await w.request('connection.forget')
  assert.equal(forgotten.hasSession, false)
  await w.deactivate()
})

test('keeps a whole Cookie header intact', async () => {
  const w = await mountWorker(worker)
  await w.request('connection.save', { cookie: 'Cookie: _gcl_au=1; atmo_session=zzz' })
  assert.equal(w.host.data().secrets.atmoSession, '_gcl_au=1; atmo_session=zzz')
  await w.deactivate()
})

test('usage and balance ask for a user id before calling out', async () => {
  const w = await mountWorker(worker)
  const usage = await w.request('usage.get', { range: '7d' })
  assert.equal(usage.ok, false)
  assert.equal(usage.ok === false && usage.code, 'no_user')

  const balance = await w.request('balance.get')
  assert.equal(balance.ok === false && balance.code, 'no_user')
  await w.deactivate()
})

test('a missing session is reported, not fetched', async () => {
  const host = mockHost()
  const w = await mountWorker(worker, { host })
  await w.request('connection.save', { userId: 'u-1' })
  const usage = await w.request('usage.get', { range: '24h' })
  assert.equal(usage.ok === false && usage.code, 'no_session')
  await w.deactivate()
})

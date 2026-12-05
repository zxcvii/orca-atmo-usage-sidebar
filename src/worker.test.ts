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

/** Answers every `fetch` with `body` as JSON, counting how often it was called. */
function stubFetch(body: unknown, status = 200): { calls: () => number; restore: () => void } {
  const original = globalThis.fetch
  let count = 0
  globalThis.fetch = (async () => {
    count += 1
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' }
    })
  }) as typeof fetch
  return {
    calls: () => count,
    restore: () => {
      globalThis.fetch = original
    }
  }
}

test('catalog normalizes a full entry', async () => {
  const stub = stubFetch({
    count: 1,
    data: [
      {
        id: 'ali/kimi-k3',
        family: 'Alibaba Cloud',
        input_price: 0.6,
        output_price: 3,
        cached_input_price: 0.06,
        context_length: 1000000,
        max_output: 0,
        modality: 'text,image',
        supports_cache: true,
        enabled: true
      }
    ]
  })
  try {
    const w = await mountWorker(worker)
    await w.request('connection.save', { userId: 'u-1', cookie: 'abc' })
    const result = await w.request('catalog.get', {})
    assert.equal(result.ok, true)
    const models = result.ok === true ? result.models : []
    assert.equal(models.length, 1)
    assert.deepEqual(models[0], {
      id: 'ali/kimi-k3',
      family: 'Alibaba Cloud',
      inputPrice: 0.6,
      outputPrice: 3,
      cachedInputPrice: 0.06,
      contextLength: 1000000,
      maxOutput: 0,
      modality: 'text,image',
      supportsCache: true,
      enabled: true
    })
    await w.deactivate()
  } finally {
    stub.restore()
  }
})

test('catalog falls back to zero for missing or non-numeric fields', async () => {
  const stub = stubFetch({
    data: [{ id: 'x/y', family: 'Y', input_price: 'nope', context_length: null, max_output: 128000 }]
  })
  try {
    const w = await mountWorker(worker)
    await w.request('connection.save', { userId: 'u-1', cookie: 'abc' })
    const result = await w.request('catalog.get', {})
    const model = result.ok === true ? result.models[0] : undefined
    assert.ok(model)
    assert.equal(model.inputPrice, 0)
    assert.equal(model.outputPrice, 0)
    assert.equal(model.contextLength, 0)
    assert.equal(model.maxOutput, 128000)
    assert.equal(model.supportsCache, false)
    assert.equal(model.enabled, false)
    await w.deactivate()
  } finally {
    stub.restore()
  }
})

test('catalog returns an empty list for an empty catalog', async () => {
  const stub = stubFetch({ count: 0, data: [] })
  try {
    const w = await mountWorker(worker)
    await w.request('connection.save', { userId: 'u-1', cookie: 'abc' })
    const result = await w.request('catalog.get', {})
    assert.equal(result.ok, true)
    assert.equal(result.ok === true && result.models.length, 0)
    await w.deactivate()
  } finally {
    stub.restore()
  }
})

test('catalog caches a success but retries a failure', async () => {
  const ok = stubFetch({ data: [{ id: 'x/y', family: 'Y', input_price: 1 }] })
  try {
    const w = await mountWorker(worker)
    await w.request('connection.save', { userId: 'u-1', cookie: 'abc' })
    await w.request('catalog.get', {})
    await w.request('catalog.get', {})
    assert.equal(ok.calls(), 1, 'second success call served from cache')
    await w.deactivate()
  } finally {
    ok.restore()
  }

  const bad = stubFetch({ data: 'not-an-array' })
  try {
    const w = await mountWorker(worker)
    await w.request('connection.save', { userId: 'u-1', cookie: 'abc' })
    const first = await w.request('catalog.get', {})
    assert.equal(first.ok, false)
    const second = await w.request('catalog.get', {})
    assert.equal(second.ok, false)
    assert.equal(bad.calls(), 2, 'a failure is not cached and is retried')
    await w.deactivate()
  } finally {
    bad.restore()
  }
})

test('a forced catalog call bypasses the cache', async () => {
  const ok = stubFetch({ data: [{ id: 'x/y', family: 'Y', input_price: 1 }] })
  try {
    const w = await mountWorker(worker)
    await w.request('connection.save', { userId: 'u-1', cookie: 'abc' })
    await w.request('catalog.get', {})
    await w.request('catalog.get', {})
    assert.equal(ok.calls(), 1, 'cached')
    await w.request('catalog.get', { force: true })
    assert.equal(ok.calls(), 2, 'force refetches')
    await w.deactivate()
  } finally {
    ok.restore()
  }
})

test('catalog asks for a user id and a session before calling out', async () => {  const w = await mountWorker(worker)
  const noUser = await w.request('catalog.get', {})
  assert.equal(noUser.ok === false && noUser.code, 'no_user')

  await w.request('connection.save', { userId: 'u-1' })
  const noSession = await w.request('catalog.get', {})
  assert.equal(noSession.ok === false && noSession.code, 'no_session')
  await w.deactivate()
})

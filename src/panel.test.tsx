// `orca plugin test .` runs this in Node with the same runtime and checks Orca uses.
import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'

const summary = {
  range: '24h' as const,
  requests: 4904,
  inputTokens: 1_064_288_894,
  outputTokens: 2_976_185,
  cachedTokens: 1_054_782_336,
  totalCost: 2.956238,
  officialCost: 29.84462991,
  saved: 26.88839191,
  providers: [{ name: 'MV', cost: 0.375514, requests: 3372, inputTokens: 1, outputTokens: 2 }],
  models: [],
  fetchedAt: Date.now()
}

const connected = {
  baseUrl: 'https://atmorouter.dev',
  userId: '6236cdad-bc24-46c6-839d-7d872d5f8f38',
  hasSession: true,
  protection: 'os-keyring'
}

const catalogModels = [
  {
    id: 'cheap/flash',
    family: 'Flash',
    inputPrice: 0.0055,
    outputPrice: 0.0165,
    cachedInputPrice: 0.00055,
    contextLength: 1_000_000,
    maxOutput: 393_216,
    modality: 'text',
    supportsCache: true,
    enabled: true
  },
  {
    id: 'pricey/opus',
    family: 'Antigravity',
    inputPrice: 3.97,
    outputPrice: 19.85,
    cachedInputPrice: 0.397,
    contextLength: 1_000_000,
    maxOutput: 128_000,
    modality: 'text,image',
    supportsCache: true,
    enabled: true
  },
  {
    id: 'mid/sonnet',
    family: 'Antigravity',
    inputPrice: 1.985,
    outputPrice: 9.925,
    cachedInputPrice: 0.1985,
    contextLength: 128_000,
    maxOutput: 64_000,
    modality: 'text,image',
    supportsCache: true,
    enabled: true
  }
]

const catalogAnswer = { ok: true as const, models: catalogModels, fetchedAt: Date.now() }

test('shows spend, tokens and balance once connected', async () => {
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 0.533414, fetchedAt: Date.now() } },
      'catalog.get': catalogAnswer
    }
  })
  const view = await mount(panel, { host })
  await view.settled()

  assert.ok(view.find({ text: '$2.956' }), 'spend')
  assert.ok(view.find({ text: '1.07B' }), 'total tokens')
  assert.ok(view.find({ text: '$0.5334' }), 'balance')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('switching range asks the worker for that range', async () => {
  const asked: string[] = []
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': (input: { range: string }) => {
        asked.push(input.range)
        return { ok: true, summary: { ...summary, range: input.range as typeof summary.range } }
      },
      'balance.get': { ok: true, balance: { balance: 1, fetchedAt: Date.now() } },
      'catalog.get': catalogAnswer
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  assert.deepEqual(asked, ['24h'])

  await view.select({ role: 'tablist' }, '7d')
  await view.settled()
  assert.deepEqual(asked, ['24h', '7d'])
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('offers the connect form when no session is saved', async () => {
  const host = mockHost({
    requests: {
      'connection.get': { ...connected, hasSession: false },
      'usage.get': {
        ok: false,
        code: 'no_session',
        message: 'No Atmo session saved. Paste your atmo_session cookie to connect.'
      },
      'balance.get': {
        ok: false,
        code: 'no_session',
        message: 'No Atmo session saved. Paste your atmo_session cookie to connect.'
      },
      'catalog.get': {
        ok: false,
        code: 'no_session',
        message: 'No Atmo session saved. Paste your atmo_session cookie to connect.'
      }
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  assert.ok(view.find({ text: 'Connect Atmo Router' }), 'connect box')
  assert.ok(view.find({ label: 'atmo_session cookie' }), 'cookie field')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('lists the catalog cheapest first by default', async () => {
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 1, fetchedAt: Date.now() } },
      'catalog.get': catalogAnswer
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  assert.deepEqual(
    view.findAll({ role: 'listitem' }).map((item) => item.label),
    ['cheap/flash', 'mid/sonnet', 'pricey/opus']
  )
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('most expensive reorders the catalog', async () => {
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 1, fetchedAt: Date.now() } },
      'catalog.get': catalogAnswer
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  await view.select({ label: 'Order models' }, 'mostExpensive')
  await view.settled()
  assert.deepEqual(
    view.findAll({ role: 'listitem' }).map((item) => item.label),
    ['pricey/opus', 'mid/sonnet', 'cheap/flash']
  )
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('largest context reorders the catalog', async () => {
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 1, fetchedAt: Date.now() } },
      'catalog.get': catalogAnswer
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  await view.select({ label: 'Order models' }, 'largestContext')
  await view.settled()
  // cheap/flash and pricey/opus share 1M context, so id breaks the tie; mid/sonnet is 128k.
  assert.deepEqual(
    view.findAll({ role: 'listitem' }).map((item) => item.label),
    ['cheap/flash', 'pricey/opus', 'mid/sonnet']
  )
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('search narrows the catalog and an unmatched query empties it', async () => {
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 1, fetchedAt: Date.now() } },
      'catalog.get': catalogAnswer
    }
  })
  const view = await mount(panel, { host })
  await view.settled()

  await view.type({ label: 'Search models' }, 'antigravity', { replace: true })
  await view.settled()
  assert.deepEqual(
    view.findAll({ role: 'listitem' }).map((item) => item.label),
    ['mid/sonnet', 'pricey/opus']
  )

  await view.type({ label: 'Search models' }, 'zzz', { replace: true })
  await view.settled()
  assert.deepEqual(view.findAll({ role: 'listitem' }), [])
  assert.ok(view.find({ text: /No models match/ }), 'empty state')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

test('the Models refresh reloads only the catalog', async () => {
  const calls = { usage: 0, balance: 0, catalog: 0 }
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': () => {
        calls.usage += 1
        return { ok: true, summary }
      },
      'balance.get': () => {
        calls.balance += 1
        return { ok: true, balance: { balance: 1, fetchedAt: Date.now() } }
      },
      'catalog.get': () => {
        calls.catalog += 1
        return catalogAnswer
      }
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  assert.deepEqual(calls, { usage: 1, balance: 1, catalog: 1 })

  await view.press({ label: 'Refresh models' })
  await view.settled()
  assert.deepEqual(calls, { usage: 1, balance: 1, catalog: 2 }, 'only the catalog refetched')
  assert.deepEqual(view.errors, [])
  await view.unmount()
})

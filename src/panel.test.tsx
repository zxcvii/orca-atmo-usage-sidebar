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

test('shows spend, tokens and balance once connected', async () => {
  const host = mockHost({
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 0.533414, fetchedAt: Date.now() } }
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
      'balance.get': { ok: true, balance: { balance: 1, fetchedAt: Date.now() } }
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

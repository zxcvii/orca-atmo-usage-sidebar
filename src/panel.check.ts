// `orca plugin check` renders the panel once per scenario, each with the worker on a fresh host.
import { defineCheck } from 'orca/testing'

const summary = {
  range: '24h' as const,
  requests: 4904,
  inputTokens: 1_064_288_894,
  outputTokens: 2_976_185,
  cachedTokens: 1_054_782_336,
  totalCost: 2.956238,
  officialCost: 29.84462991,
  saved: 26.88839191,
  providers: [
    {
      name: 'Nebula',
      cost: 2.580724,
      requests: 1532,
      inputTokens: 481_059_771,
      outputTokens: 1_255_490
    },
    {
      name: 'MV',
      cost: 0.375514,
      requests: 3372,
      inputTokens: 583_229_123,
      outputTokens: 1_720_695
    }
  ],
  models: [],
  fetchedAt: Date.now()
}

const connected = {
  baseUrl: 'https://atmorouter.dev',
  userId: '6236cdad-bc24-46c6-839d-7d872d5f8f38',
  hasSession: true,
  protection: 'os-keyring'
}

const catalog = {
  ok: true as const,
  fetchedAt: Date.now(),
  models: [
    {
      id: 'ali/kimi-k3',
      family: 'Alibaba Cloud',
      inputPrice: 0.6,
      outputPrice: 3,
      cachedInputPrice: 0.06,
      contextLength: 1_000_000,
      maxOutput: 0,
      modality: 'text,image',
      supportsCache: true,
      enabled: true
    },
    {
      id: 'ag/gemini-4-carbon',
      family: 'Antigravity',
      inputPrice: 3.97,
      outputPrice: 19.85,
      cachedInputPrice: 0.397,
      contextLength: 1_048_576,
      maxOutput: 262_144,
      modality: 'text,image',
      supportsCache: true,
      enabled: true
    }
  ]
}

const rejected = {
  ok: false as const,
  code: 'unauthorized',
  message: 'Atmo Router rejected the session (HTTP 401). Paste a fresh cookie.'
}

export default defineCheck({
  /** First run: nothing saved yet, so the connect box shows. */
  disconnected: {
    requests: {
      'connection.get': {
        baseUrl: 'https://atmorouter.dev',
        userId: '',
        hasSession: false,
        protection: 'os-keyring'
      },
      'catalog.get': {
        ok: false,
        code: 'no_session',
        message: 'No Atmo session saved. Paste your atmo_session cookie to connect.'
      }
    }
  },
  /** Connected, with a real-looking payload for the 24h range. */
  connected: {
    requests: {
      'connection.get': connected,
      'usage.get': { ok: true, summary },
      'balance.get': { ok: true, balance: { balance: 0.533414, fetchedAt: Date.now() } },
      'catalog.get': catalog
    }
  },
  /** A rejected cookie. */
  unauthorized: {
    requests: {
      'connection.get': connected,
      'usage.get': rejected,
      'balance.get': rejected,
      'catalog.get': rejected
    }
  }
})

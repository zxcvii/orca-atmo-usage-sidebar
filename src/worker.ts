// The plugin's own worker. Orca starts it on the panel's first plugin.request and transpiles this
// file when it loads: no build step. It holds the session cookie (in the encrypted secrets store,
// never in the panel) and makes the two dashboard calls; the panel never touches the network.
import type { OrcaWorkerApi } from 'orca/worker'
import type {
  BalanceResult,
  BalanceSummary,
  CatalogModel,
  CatalogResult,
  ConnectionState,
  Failure,
  ModelRow,
  ProviderRow,
  RangeId,
  UsageResult,
  UsageSummary
} from './protocol'

const SESSION_SECRET = 'atmoSession'
const DEFAULT_BASE_URL = 'https://atmorouter.dev'
const USAGE_TTL_MS = 30_000
const BALANCE_TTL_MS = 20_000
const CATALOG_TTL_MS = 60_000
const REQUEST_TIMEOUT_MS = 15_000

const RANGES: readonly RangeId[] = ['24h', '7d', '30d', 'all']

/** Numbers as Atmo sends them; anything else reads as 0 rather than NaN in the panel. */
function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function bool(value: unknown): boolean {
  return value === true
}

/** `{ a: {...}, b: {...} }` -> rows sorted by cost, ignoring entries with no traffic. */
function byCost<T extends { cost: number; requests: number }>(rows: T[]): T[] {
  return rows.filter((row) => row.requests > 0 || row.cost !== 0).sort((a, b) => b.cost - a.cost)
}

function failure(code: string, message: string): Failure {
  return { ok: false, code, message }
}

/** A whole Cookie header or a bare value both work; a bare value becomes `atmo_session=<value>`. */
function normalizeCookie(raw: string): string {
  const trimmed = raw.trim().replace(/^cookie:\s*/i, '')
  if (trimmed === '') return ''
  return /(^|;\s*)[^=;\s]+=/.test(trimmed) ? trimmed : `atmo_session=${trimmed}`
}

function normalizeBaseUrl(raw: unknown): string {
  const value = str(raw).trim().replace(/\/+$/, '')
  return value === '' ? DEFAULT_BASE_URL : value
}

type Cache<T> = { at: number; range?: RangeId; value: T }

export default function activate(orca: OrcaWorkerApi): void {
  const usageCache = new Map<RangeId, Cache<UsageResult>>()
  let balanceCache: Cache<BalanceResult> | null = null
  let catalogCache: Cache<CatalogResult> | null = null

  async function settingsSnapshot(): Promise<{ baseUrl: string; userId: string }> {
    const all = await orca.settings.get()
    return {
      baseUrl: normalizeBaseUrl(all.baseUrl),
      userId: str(all.userId).trim()
    }
  }

  async function connectionState(): Promise<ConnectionState> {
    const { baseUrl, userId } = await settingsSnapshot()
    const [session, protection] = await Promise.all([
      orca.secrets.get(SESSION_SECRET),
      orca.host.call('secrets.protection')
    ])
    return {
      baseUrl,
      userId,
      hasSession: typeof session === 'string' && session.trim() !== '',
      protection: protection.status
    }
  }

  /** The dashboard calls the browser makes; the cookie is the only credential they need. */
  async function dashboard(path: string, query: Record<string, string>): Promise<unknown> {
    const { baseUrl } = await settingsSnapshot()
    const cookie = await orca.secrets.get(SESSION_SECRET)
    if (!cookie || cookie.trim() === '') {
      throw Object.assign(new Error('No Atmo session saved. Paste your atmo_session cookie to connect.'), {
        atmoCode: 'no_session'
      })
    }

    const url = new URL(path, baseUrl)
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    let response: Response
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { accept: '*/*', cookie: normalizeCookie(cookie), referer: `${baseUrl}/dashboard` },
        signal: controller.signal
      })
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError'
      throw Object.assign(
        new Error(
          aborted
            ? `Atmo Router did not answer within ${REQUEST_TIMEOUT_MS / 1000}s.`
            : `Could not reach ${baseUrl} (${error instanceof Error ? error.message : String(error)}).`
        ),
        { atmoCode: aborted ? 'timeout' : 'network' }
      )
    } finally {
      clearTimeout(timer)
    }

    if (response.status === 401 || response.status === 403) {
      throw Object.assign(
        new Error(`Atmo Router rejected the session (HTTP ${response.status}). Paste a fresh cookie.`),
        { atmoCode: 'unauthorized' }
      )
    }
    if (!response.ok) {
      throw Object.assign(new Error(`Atmo Router answered HTTP ${response.status}.`), {
        atmoCode: 'http'
      })
    }

    try {
      return (await response.json()) as unknown
    } catch {
      throw Object.assign(new Error('Atmo Router answered something that is not JSON.'), {
        atmoCode: 'malformed'
      })
    }
  }

  function toFailure(error: unknown): Failure {
    const code =
      typeof error === 'object' && error !== null && typeof (error as { atmoCode?: unknown }).atmoCode === 'string'
        ? (error as { atmoCode: string }).atmoCode
        : 'action_failed'
    const message = error instanceof Error ? error.message : String(error)
    return failure(code, message)
  }

  async function fetchUsage(range: RangeId): Promise<UsageResult> {
    const cached = usageCache.get(range)
    if (cached && Date.now() - cached.at < USAGE_TTL_MS) return cached.value

    try {
      const { userId } = await settingsSnapshot()
      if (userId === '') {
        const value = failure('no_user', 'Set your Atmo user id in this plugin\'s settings.')
        usageCache.set(range, { at: Date.now(), value })
        return value
      }

      // `range` and `user_id` are what the dashboard itself sends.
      const body = (await dashboard('/api/dashboard/usage-stats', { user_id: userId, range })) as {
        data?: Record<string, unknown>
      }
      const data = body?.data
      if (!data) throw Object.assign(new Error('Atmo Router sent no usage data.'), { atmoCode: 'malformed' })

      const providers: ProviderRow[] = byCost(
        Object.entries((data.by_provider ?? {}) as Record<string, Record<string, unknown>>).map(
          ([name, stats]) => ({
            name,
            cost: num(stats.cost),
            requests: num(stats.requests),
            inputTokens: num(stats.input_tokens),
            outputTokens: num(stats.output_tokens)
          })
        )
      )
      const models: ModelRow[] = byCost(
        Object.entries((data.by_model ?? {}) as Record<string, Record<string, unknown>>).map(
          ([name, stats]) => ({ name, cost: num(stats.cost), requests: num(stats.requests) })
        )
      )

      const summary: UsageSummary = {
        range,
        requests: num(data.total_requests),
        inputTokens: num(data.total_input_tokens),
        outputTokens: num(data.total_output_tokens),
        cachedTokens: num(data.total_cached_tokens),
        totalCost: num(data.total_cost),
        officialCost: num(data.official_cost),
        saved: num(data.total_saved),
        providers,
        models,
        fetchedAt: Date.now()
      }
      const value: UsageResult = { ok: true, summary }
      usageCache.set(range, { at: Date.now(), value })
      return value
    } catch (error) {
      // Failures are not cached: a fixed cookie should show up on the next press.
      return toFailure(error)
    }
  }

  async function fetchBalance(): Promise<BalanceResult> {
    if (balanceCache && Date.now() - balanceCache.at < BALANCE_TTL_MS) return balanceCache.value
    try {
      const { userId } = await settingsSnapshot()
      if (userId === '') {
        const value = failure('no_user', 'Set your Atmo user id in this plugin\'s settings.')
        return value
      }
      const body = (await dashboard('/api/dashboard/balance', { user_id: userId })) as {
        balance?: unknown
      }
      if (typeof body?.balance !== 'number' || !Number.isFinite(body.balance)) {
        throw Object.assign(new Error('Atmo Router sent no balance figure.'), { atmoCode: 'malformed' })
      }
      const balance: BalanceSummary = { balance: body.balance, fetchedAt: Date.now() }
      const value: BalanceResult = { ok: true, balance }
      balanceCache = { at: Date.now(), value }
      return value
    } catch (error) {
      return toFailure(error)
    }
  }

  async function fetchCatalog(force = false): Promise<CatalogResult> {
    if (!force && catalogCache && Date.now() - catalogCache.at < CATALOG_TTL_MS) {
      return catalogCache.value
    }
    try {
      const { userId } = await settingsSnapshot()
      if (userId === '') {
        return failure('no_user', 'Set your Atmo user id in this plugin\'s settings.')
      }
      const body = (await dashboard('/api/dashboard/catalog', { user_id: userId })) as {
        data?: unknown
      }
      if (!Array.isArray(body?.data)) {
        throw Object.assign(new Error('Atmo Router sent no catalog data.'), { atmoCode: 'malformed' })
      }
      const models: CatalogModel[] = (body.data as Record<string, unknown>[]).map((entry) => ({
        id: str(entry.id),
        family: str(entry.family),
        inputPrice: num(entry.input_price),
        outputPrice: num(entry.output_price),
        cachedInputPrice: num(entry.cached_input_price),
        contextLength: num(entry.context_length),
        maxOutput: num(entry.max_output),
        modality: str(entry.modality),
        supportsCache: bool(entry.supports_cache),
        enabled: bool(entry.enabled)
      }))
      const value: CatalogResult = { ok: true, models, fetchedAt: Date.now() }
      catalogCache = { at: Date.now(), value }
      return value
    } catch (error) {
      return toFailure(error)
    }
  }

  orca.panels.handle('connection.get', () => connectionState())

  orca.panels.handle('connection.save', async ({ userId, cookie }) => {
    if (userId !== undefined) await orca.settings.set('userId', userId.trim())
    if (cookie !== undefined) {
      const normalized = normalizeCookie(cookie)
      if (normalized === '') await orca.secrets.delete(SESSION_SECRET)
      else await orca.secrets.set(SESSION_SECRET, normalized)
      // A different account (or a refreshed cookie) changes both numbers.
      usageCache.clear()
      balanceCache = null
      catalogCache = null
    }
    return connectionState()
  })

  orca.panels.handle('connection.forget', async () => {
    await orca.secrets.delete(SESSION_SECRET)
    usageCache.clear()
    balanceCache = null
    catalogCache = null
    return connectionState()
  })

  orca.panels.handle('usage.get', ({ range }) => fetchUsage(RANGES.includes(range) ? range : '24h'))

  orca.panels.handle('balance.get', () => fetchBalance())

  orca.panels.handle('catalog.get', ({ force }) => fetchCatalog(force === true))

  orca.log('atmo-usage worker ready')
}

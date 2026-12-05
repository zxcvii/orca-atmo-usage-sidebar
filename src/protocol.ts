// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
export {}

/** The dashboard ranges Atmo Router accepts. */
export type RangeId = '24h' | '7d' | '30d' | 'all'

export type ProviderRow = {
  name: string
  cost: number
  requests: number
  inputTokens: number
  outputTokens: number
}

export type ModelRow = {
  name: string
  cost: number
  requests: number
}

/** One `usage-stats` answer, normalized for the panel. */
export type UsageSummary = {
  range: RangeId
  requests: number
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  /** What Atmo charged you for the range. */
  totalCost: number
  /** What the same traffic would cost at list prices. */
  officialCost: number
  saved: number
  providers: ProviderRow[]
  models: ModelRow[]
  fetchedAt: number
}

export type BalanceSummary = { balance: number; fetchedAt: number }

/** One catalog entry, normalized for the panel. Prices are US dollars per million tokens. */
export type CatalogModel = {
  id: string
  family: string
  /** Effective (discounted) price per 1M input tokens. */
  inputPrice: number
  /** Effective (discounted) price per 1M output tokens. */
  outputPrice: number
  /** Effective price per 1M cached input tokens. */
  cachedInputPrice: number
  contextLength: number
  maxOutput: number
  modality: string
  supportsCache: boolean
  enabled: boolean
}

/** The model catalog for the account. */
export type CatalogResult = { ok: true; models: CatalogModel[]; fetchedAt: number } | Failure

/** A failed call: the panel renders `message` instead of numbers. */
export type Failure = { ok: false; code: string; message: string }

export type UsageResult = { ok: true; summary: UsageSummary } | Failure
export type BalanceResult = { ok: true; balance: BalanceSummary } | Failure

/** What the worker knows about the saved connection. */
export type ConnectionState = {
  baseUrl: string
  userId: string
  hasSession: boolean
  /** `os-keyring` when the OS can hold the cookie, `unavailable` otherwise. */
  protection: string
}

declare module 'orca' {
  interface PluginRequests {
    /** The saved URL, user id and whether a session cookie is stored. */
    'connection.get': { output: ConnectionState }
    /** Saves the user id and/or a pasted cookie (a bare token or a whole Cookie header). */
    'connection.save': {
      input: { userId?: string; cookie?: string }
      output: ConnectionState
    }
    /** Clears the stored cookie. */
    'connection.forget': { output: ConnectionState }
    /** Spend and tokens for one range. Cached for 30 s. */
    'usage.get': { input: { range: RangeId }; output: UsageResult }
    /** The account's remaining balance. Cached for 20 s. */
    'balance.get': { output: BalanceResult }
    /** The model catalog. Cached for 60 s; `force` bypasses the cache. */
    'catalog.get': { input: { force?: boolean }; output: CatalogResult }
  }
}

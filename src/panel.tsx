// No build step: Orca strips the types and compiles the JSX when the panel loads.
import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  EmptyState,
  Heading,
  Grid,
  IconButton,
  Input,
  List,
  ListItem,
  plugin,
  read,
  Row,
  Select,
  Separator,
  set,
  Skeleton,
  Stack,
  Tab,
  Table,
  Tabs,
  Text,
  type PanelContext,
  type TableRow
} from 'orca'
import type {
  BalanceResult,
  CatalogModel,
  CatalogResult,
  ConnectionState,
  RangeId,
  UsageResult
} from './protocol'

/** The range the panel shows; kept across runs. */
const range = atom<RangeId>('range', '24h', { persist: 'plugin' })
const usage = atom<UsageResult | null>(null)
const balance = atom<BalanceResult | null>(null)
const connection = atom<ConnectionState | null>(null)
const loading = atom(false)
/** What the person typed in the connect form; empty until they paste a cookie. */
const cookieDraft = atom('')
/** The model catalog, and how the person wants it ordered and filtered. */
const catalog = atom<CatalogResult | null>(null)
const catalogSort = atom<CatalogSort>('catalogSort', 'cheapest', { persist: 'plugin' })
const catalogQuery = atom('catalogQuery', '', { persist: 'plugin' })
/** True only while the catalog alone is being fetched, so its own Refresh can spin on its own. */
const catalogLoading = atom(false)

type CatalogSort = 'cheapest' | 'mostExpensive' | 'largestContext'

const SORTS: readonly { value: CatalogSort; label: string }[] = [
  { value: 'cheapest', label: 'Cheapest first' },
  { value: 'mostExpensive', label: 'Most expensive first' },
  { value: 'largestContext', label: 'Largest context first' }
]

const RANGES: readonly { value: RangeId; label: string }[] = [
  { value: '24h', label: '24h' },
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: 'all', label: 'All time' }
]

async function loadUsage(): Promise<void> {
  const answer = await plugin.request('usage.get', { range: read(range) })
  set(usage, answer)
}

async function loadBalance(): Promise<void> {
  set(balance, await plugin.request('balance.get'))
}

async function loadCatalog(force = false): Promise<void> {
  set(catalog, await plugin.request('catalog.get', { force }))
}

/** Refreshes only the Models section, without toggling the whole-panel loading state. */
async function refreshCatalog(): Promise<void> {
  set(catalogLoading, true)
  try {
    await loadCatalog(true)
  } finally {
    set(catalogLoading, false)
  }
}

async function refresh(): Promise<void> {
  set(loading, true)
  set(catalogLoading, true)
  try {
    await Promise.all([loadUsage(), loadBalance(), loadConnection(), loadCatalog()])
  } finally {
    set(catalogLoading, false)
    set(loading, false)
  }
}

async function loadConnection(): Promise<void> {
  set(connection, await plugin.request('connection.get'))
}

async function pickRange(next: string): Promise<void> {
  const value = RANGES.find((entry) => entry.value === next)?.value
  if (!value || value === read(range)) return
  set(range, value)
  set(loading, true)
  try {
    await loadUsage()
  } finally {
    set(loading, false)
  }
}

async function saveCookie(): Promise<void> {
  const cookie = read(cookieDraft).trim()
  if (cookie === '') return
  set(loading, true)
  try {
    set(connection, await plugin.request('connection.save', { cookie }))
    set(cookieDraft, '')
    set(usage, null)
    set(balance, null)
    set(catalog, null)
    await Promise.all([loadUsage(), loadBalance(), loadCatalog()])
  } finally {
    set(loading, false)
  }
}

async function forgetCookie(): Promise<void> {
  set(loading, true)
  try {
    set(connection, await plugin.request('connection.forget'))
    set(usage, null)
    set(balance, null)
    set(catalog, null)
  } finally {
    set(loading, false)
  }
}

/** Runs once before the first render; what it pushes to `subscriptions` ends with the panel. */
export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push({ dispose: () => {} })
  void loadConnection().then(() => Promise.all([loadUsage(), loadBalance(), loadCatalog()]))
}

/* ---------- formatting ---------- */

/** 1_064_288_894 -> "1.06B"; small counts stay exact. */
function compact(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`
  if (abs >= 10_000) return `${(value / 1_000).toFixed(1)}K`
  return value.toLocaleString()
}

function money(value: number): string {
  if (value === 0) return '$0.00'
  if (Math.abs(value) >= 100) return `$${value.toFixed(2)}`
  if (Math.abs(value) >= 1) return `$${value.toFixed(3)}`
  return `$${value.toFixed(4)}`
}

function requests(value: number): string {
  return value.toLocaleString()
}

/* ---------- catalog ---------- */

/** Cheapest/most expensive sort on the combined price; largest context on context length. */
function sortModels(models: readonly CatalogModel[], sort: CatalogSort): CatalogModel[] {
  const rows = [...models]
  rows.sort((a, b) => {
    if (sort === 'largestContext') {
      return b.contextLength - a.contextLength || a.id.localeCompare(b.id)
    }
    const pa = a.inputPrice + a.outputPrice
    const pb = b.inputPrice + b.outputPrice
    const direction = sort === 'mostExpensive' ? -1 : 1
    return direction * (pa - pb) || a.id.localeCompare(b.id)
  })
  return rows
}

/** Case-insensitive match of the query against the model id and family. */
function filterModels(models: readonly CatalogModel[], query: string): CatalogModel[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return [...models]
  return models.filter(
    (model) =>
      model.id.toLowerCase().includes(needle) || model.family.toLowerCase().includes(needle)
  )
}

/* ---------- small pieces ---------- */

function Stat(props: { label: string; value: string; detail?: string; loading: boolean; tone?: 'accent' | 'neutral' }) {
  return (
    <Box padding="sm" background="muted" radius="md" gap="xs">
      <Text muted size="xs">
        {props.label}
      </Text>
      {props.loading ? (
        <Skeleton shape="text" label={props.label} />
      ) : (
        <Text size="md" weight="semibold" tone={props.tone ?? 'neutral'}>
          {props.value}
        </Text>
      )}
      {props.detail && !props.loading ? (
        <Text muted size="xs">
          {props.detail}
        </Text>
      ) : null}
    </Box>
  )
}

function Connect() {
  const draft = read(cookieDraft)
  const state = read(connection)
  return (
    <Box gap="sm" padding="sm" background="muted" radius="md">
      <Text weight="medium">Connect Atmo Router</Text>
      <Text muted size="xs">
        Paste the `atmo_session` cookie from atmorouter.dev, or a whole `Cookie` header. It is stored
        in this plugin&apos;s encrypted secrets, never in the panel. Set the user id in this
        plugin&apos;s settings.
      </Text>
      <Input
        label="atmo_session cookie"
        labelHidden
        type="password"
        placeholder="9d1c007b… or atmo_session=9d1c007b…"
        value={draft}
        onChange={(value) => set(cookieDraft, value)}
        onSubmit={() => void saveCookie()}
      />
      <Row gap="xs">
        <Button icon="check" onPress={() => void saveCookie()} disabled={draft.trim() === ''}>
          Connect
        </Button>
        {state?.hasSession ? (
          <Button variant="ghost" tone="danger" onPress={() => void forgetCookie()}>
            Disconnect
          </Button>
        ) : null}
      </Row>
    </Box>
  )
}

function ProviderTable(props: { rows: { name: string; requests: number; cost: number }[] }) {
  const tableRows: TableRow[] = props.rows.map((row) => ({
    key: row.name,
    cells: { provider: row.name, requests: requests(row.requests), cost: money(row.cost) }
  }))
  return (
    <Table
      label="Spend by provider"
      columns={[
        { key: 'provider', label: 'Provider' },
        { key: 'requests', label: 'Requests', align: 'end', width: 'sm' },
        { key: 'cost', label: 'Spend', align: 'end', width: 'sm' }
      ]}
      rows={tableRows}
      emptyText="No traffic in this range."
      maxHeight="md"
    />
  )
}

function CatalogList(props: { models: readonly CatalogModel[] }) {
  return (
    <Stack gap="xs">
      <Text muted size="xs">
        Prices are USD per 1M tokens.
      </Text>
      <Box maxHeight={360} scroll="y">
        <List label="Model catalog">
          {props.models.map((model) => (
            <ListItem
              key={model.id}
              title={model.id}
              description={[
                model.family || '—',
                `in ${money(model.inputPrice)}`,
                `out ${money(model.outputPrice)}`,
                `ctx ${compact(model.contextLength)}`
              ].join(' · ')}
            />
          ))}
        </List>
      </Box>
    </Stack>
  )
}

export default function Panel() {
  const current = read(range)
  const loadingNow = read(loading)
  const catalogBusy = read(catalogLoading)
  const usageAnswer = read(usage)
  const balanceAnswer = read(balance)
  const catalogAnswer = read(catalog)
  const sort = read(catalogSort)
  const query = read(catalogQuery)
  const state = read(connection)

  const summary = usageAnswer?.ok === true ? usageAnswer.summary : null
  const balanceValue = balanceAnswer?.ok === true ? balanceAnswer.balance : null
  const failureMessage =
    (usageAnswer?.ok === false && usageAnswer.message) ||
    (balanceAnswer?.ok === false && balanceAnswer.message) ||
    null
  const needsConnect = failureMessage !== null || (state !== null && !state.hasSession)

  const tokens = summary ? summary.inputTokens + summary.outputTokens : 0

  const catalogModels: CatalogModel[] =
    catalogAnswer?.ok === true
      ? sortModels(filterModels(catalogAnswer.models, query), sort)
      : []
  const catalogFailed =
    catalogAnswer?.ok === false && catalogAnswer.code !== 'no_session' && catalogAnswer.code !== 'no_user'
      ? catalogAnswer.message
      : null
  const catalogEmpty = catalogAnswer?.ok === true && catalogAnswer.models.length === 0

  return (
    <Stack gap="md">
      <Row justify="between" align="center">
        <Heading level={2}>Atmo Usage</Heading>
        <Row gap="xs" align="center">
          {summary ? <Badge tone="neutral">{compact(summary.requests)} req</Badge> : null}
          <Button
            variant="ghost"
            size="sm"
            icon="refresh"
            tooltip="Refresh both numbers"
            disabled={loadingNow}
            onPress={() => void refresh()}
          >
            Refresh
          </Button>
        </Row>
      </Row>

      <Tabs label="Usage range" value={current} onChange={(value) => void pickRange(value)}>
        {RANGES.map((entry) => (
          <Tab key={entry.value} value={entry.value} label={entry.label} />
        ))}
      </Tabs>

      <Grid minItemWidth="sm" gap="sm">
        <Stat
          label={`Recorded spend (${RANGES.find((r) => r.value === current)?.label})`}
          value={summary ? money(summary.totalCost) : '—'}
          detail={
            summary && summary.saved > 0 ? `${money(summary.saved)} saved vs list` : undefined
          }
          loading={loadingNow && summary === null}
          tone="accent"
        />
        <Stat
          label="Total tokens"
          value={summary ? compact(tokens) : '—'}
          detail={
            summary
              ? `${compact(summary.inputTokens)} in · ${compact(summary.outputTokens)} out`
              : undefined
          }
          loading={loadingNow && summary === null}
        />
        <Stat
          label="Available balance"
          value={balanceValue ? money(balanceValue.balance) : '—'}
          detail={balanceValue ? 'Live from Atmo Router' : undefined}
          loading={loadingNow && balanceValue === null}
          tone={
            balanceValue && balanceValue.balance < 1
              ? 'neutral'
              : 'neutral'
          }
        />
      </Grid>

      {failureMessage ? (
        <Callout tone="danger" title="Atmo Router did not answer" icon="warning">
          <Text size="xs">{failureMessage}</Text>
        </Callout>
      ) : null}

      {needsConnect ? <Connect /> : null}

      {state?.hasSession ? (
        <Row justify="between" align="center">
          <Text muted size="xs">
            {state.userId ? `User ${state.userId.slice(0, 8)}…` : 'No user id set'}
            {` · ${state.protection === 'os-keyring' ? 'cookie in OS keychain' : 'cookie stored unencrypted'}`}
          </Text>
          <Button variant="ghost" size="xs" tone="danger" onPress={() => void forgetCookie()}>
            Disconnect
          </Button>
        </Row>
      ) : null}

      {summary ? (
        <>
          <Separator />
          <Row justify="between" align="center">
            <Text weight="medium" size="sm">
              By provider
            </Text>
            <Text muted size="xs">
              {money(summary.totalCost)} of {money(summary.officialCost)} list
            </Text>
          </Row>
          <ProviderTable rows={summary.providers} />
        </>
      ) : loadingNow ? (
        <Skeleton shape="block" lines={6} label="Loading providers" />
      ) : null}

      <Separator />
      <Row justify="between" align="center">
        <Text weight="medium" size="sm">
          Models
        </Text>
        <Row gap="xs" align="center">
          {catalogAnswer?.ok === true ? (
            <Text muted size="xs">
              {catalogModels.length} of {catalogAnswer.models.length}
            </Text>
          ) : null}
          <IconButton
            icon="refresh"
            label="Refresh models"
            tooltip="Refresh the model catalog"
            size="sm"
            disabled={catalogBusy}
            onPress={() => void refreshCatalog()}
          />
        </Row>
      </Row>

      <Row gap="sm" align="end" wrap>
        <Box grow>
          <Input
            label="Search models"
            labelHidden
            type="search"
            placeholder="Search model or family"
            value={query}
            onChange={(value) => set(catalogQuery, value)}
          />
        </Box>
        <Select
          label="Order models"
          labelHidden
          value={sort}
          options={SORTS.map((entry) => ({ value: entry.value, label: entry.label }))}
          onChange={(value) => set(catalogSort, value as CatalogSort)}
        />
      </Row>

      {catalogFailed ? (
        <Callout tone="danger" title="Catalog unavailable" icon="warning">
          <Text size="xs">{catalogFailed}</Text>
        </Callout>
      ) : catalogAnswer?.ok === true && catalogModels.length === 0 ? (
        <EmptyState
          title={catalogEmpty ? 'No models in the catalog' : 'No models match'}
          description={catalogEmpty ? 'Atmo Router returned no models.' : 'Try a different search.'}
          icon="search"
        />
      ) : catalogAnswer?.ok === true ? (
        <CatalogList models={catalogModels} />
      ) : catalogBusy || loadingNow ? (
        <Skeleton shape="block" lines={6} label="Loading models" />
      ) : null}
    </Stack>
  )
}

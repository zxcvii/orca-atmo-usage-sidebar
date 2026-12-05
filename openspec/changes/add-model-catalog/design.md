# Design

## Context

See `proposal.md`. The plugin already has the pieces this feature needs: an `activate(orca)` worker
with a `dashboard(path, query)` helper that injects the stored `atmo_session` cookie, per-request
`orca.panels.handle` bindings declared in `src/protocol.ts`, an `atom`-based panel with persisted
state, and a caching pattern (`usageCache`, `balanceCache` with TTLs) that treats failures as
uncached. The catalog endpoint returns `{ count, data: [...] }` where each entry looks like:

```json
{
  "id": "ali/kimi-k3",
  "family": "Alibaba Cloud",
  "official_in": 3, "official_out": 15,
  "input_price": 0.6, "output_price": 3, "cached_input_price": 0.06,
  "context_length": 1000000, "max_output": 0,
  "modality": "text,image", "supports_cache": true, "enabled": true,
  "discount_pct": 80,
  "price_tiers": [{ "providers": 1, "input_price": 0.6, "output_price": 3 }]
}
```

Prices are US dollars per million tokens. `input_price`/`output_price` are the effective
(discounted) prices; `official_in`/`official_out` are list prices. `official_out`, `max_output` and
some other fields can be `0`, so "cheapest" cannot rely on list prices and missing numbers must not
become `NaN`.

## Goals / Non-Goals

**Goals:**
- One deterministic price key so "cheapest"/"most expensive" are unambiguous and stable.
- Reuse the existing worker/panel split and failure codes; no new manifest capability or setting.
- Keep catalog state independent of the usage range so switching range does not refetch it.

**Non-Goals:**
- Modeling `price_tiers` (provider-count tiers) or `discount_pct` as selectable dimensions.
- Per-model usage history (the existing usage view already lists used models).
- Any write action, favorites, or deep-linking into the dashboard.

## Decisions

### Ship the raw effective prices, compute price ordering in the panel

The worker normalizes each entry to a `CatalogModel` with `id`, `family`, `inputPrice`,
`outputPrice`, `cachedInputPrice`, `contextLength`, `maxOutput`, `modality`, `supportsCache`, and
`enabled`, all numbers via the existing `num()` guard. Rationale: the panel already owns
presentation and sorting (provider rows are sorted in the worker only because they come from an
object); keeping catalog sorting in the panel lets sort and search change instantly without a worker
round-trip. Alternative considered: pre-sorted variants from the worker — rejected because it needs
three request shapes and refetches on every sort change.

### Define one price key for "cheapest" and "most expensive"

Sort by `inputPrice + outputPrice` (effective, per 1M tokens), ascending for cheapest and descending
for most expensive. Rationale: a single scalar avoids an arbitrary pick between input vs output and
matches how the dashboard's price column is read at a glance. Ties break by `id` for a stable order.
Alternative considered: sort by input price only (ignores output-heavy models) or by a weighted mix
(introduces a weight nobody asked for).

### Cache the catalog in the worker with its own TTL

Add a `catalogCache` (single value, not per-range) with a 60 s TTL, cleared by `connection.save`
and `connection.forget` alongside the existing caches. Rationale: pricing changes rarely and the
list is ~195 entries; a longer TTL than usage (30 s) is fine. Failures stay uncached, matching
existing behavior, so a fixed cookie works on the next press. A `catalog.get` input flag
`force: true` bypasses the cache so the panel's Models refresh always hits Atmo Router.

### Present the catalog as a compact list

The catalog is a list, not a wide table: each row shows the model id as the title and one muted
description line (`family · in $x · out $y · ctx z`), with a "USD per 1M tokens" hint above it. A
six-column table does not fit a narrow sidebar, so the secondary columns (max output) are dropped
and the list scrolls inside a fixed-height `Box`. The Models header carries its own refresh
`IconButton` driven by a separate `catalogLoading` atom, so refreshing the catalog does not toggle
the whole-panel loading state. State (`catalog`, `catalogSort`, `catalogQuery`) uses `atom`, with
the sort and query persisted via `{ persist: 'plugin' }` like `range`.

## Risks / Trade-offs

- [Field drift: Atmo renames or drops a price field] → Normalize defensively with `num()`/`str()`;
  zero-valued rows still render and sort last instead of crashing.
- [Ambiguous "cheapest" from tiered pricing] → Document the `input+output` key in the UI tooltip /
  column header so the ordering is explainable.
- [Large catalog on a narrow sidebar] → Present it as a compact scrolling list (id + one muted detail
  line) instead of a wide table; search is the primary way to narrow it.
- [Cookie/session handling duplicated] → Reuse the existing `dashboard()` helper unchanged so the
  catalog inherits the same auth, timeout, and error codes.

## Migration Plan

No data migration. Existing installs pick up the new request handler and panel section on reload;
the stored cookie and settings are untouched. Rollback is reverting the source files — no persisted
state depends on the feature (catalog sort/search atoms degrade harmlessly if removed).

## Open Questions

None that affect the specs or task breakdown.

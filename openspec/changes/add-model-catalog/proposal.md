# Proposal

## Why

The panel shows spend and tokens per provider and per model, but only for models you have already
used. There is no way to answer the reverse question — "what models can I route to, and which is
cheapest / most expensive / has the largest context?" — without leaving Orca and opening the Atmo
Router dashboard. Atmo Router already exposes this as `/api/dashboard/catalog`, the same
cookie-authenticated endpoint the dashboard's Models page uses.

## What Changes

- Add a **Models** view to the panel that lists the Atmo Router model catalog fetched from
  `/api/dashboard/catalog` through the existing worker (same stored `atmo_session` cookie).
- Each row shows the model id, family, effective input/output price per 1M tokens, context window,
  max output, modality and cache support.
- Add **sorting**: cheapest first, most expensive first, and largest context first.
- Add **text search** across model id and family to narrow the list.
- The catalog is cached in the worker (its own TTL) and is independent of the selected usage range;
  the existing usage/balance behavior is unchanged.

Out of scope: per-model usage (already covered by the existing usage view), routing or purchasing a
model, provider-level pricing tiers beyond the effective price, and any write actions to Atmo Router.

## Capabilities

### New Capabilities
- `model-catalog`: Browsing the Atmo Router model catalog from the panel — fetching the catalog
  through the worker, and letting the person sort by price or context size and search by name.

### Modified Capabilities
<!-- None: no existing spec exists in this project yet. -->

## Impact

- `src/protocol.ts`: new `catalog.get` request, `CatalogModel`/`CatalogResult` types.
- `src/worker.ts`: new handler that calls `/api/dashboard/catalog`, normalizes rows, and caches
  the result.
- `src/panel.tsx`: new Models section with sort controls and a search input.
- `src/panel.check.ts` / tests: new render scenario and worker handler coverage.
- No manifest change required: the existing `storage:own`, `secrets:own` and `settings:own`
  capabilities and the stored cookie cover this feature. No new settings.

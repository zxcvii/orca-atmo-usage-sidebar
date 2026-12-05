# Tasks

## 1. Worker: catalog request

- [x] 1.1 Add `CatalogModel`, `CatalogResult` and the `'catalog.get': { output: CatalogResult }` request to `src/protocol.ts`, and verify `npx -p typescript@5.7 tsc -p . --noEmit` passes
- [x] 1.2 Add a `catalog.get` handler in `src/worker.ts` that calls the existing `dashboard('/api/dashboard/catalog', { user_id })` helper and normalizes `body.data` into `CatalogModel[]` via the existing `num()`/`str()` guards (id, family, inputPrice, outputPrice, cachedInputPrice, contextLength, maxOutput, modality, supportsCache, enabled), returning a failure with the same codes (`no_user`, `no_session`, `unauthorized`, `timeout`, `network`, `http`, `malformed`) otherwise; verify a worker test covers a full entry, a missing/non-numeric field falling back to 0, and an empty `data` list
- [x] 1.3 Add a single-value `catalogCache` with a 60 s TTL in `activate`, clear it in `connection.save` and `connection.forget`, and leave failures uncached; verify with a worker test asserting a second call within TTL does not re-hit `fetch` while a failure is retried

## 2. Panel: catalog view

- [x] 2.1 Add `catalog`, `catalogSort` (`cheapest` | `mostExpensive` | `largestContext`) and `catalogQuery` atoms, load the catalog in `setup`/`refresh`, and persist sort and query with `{ persist: 'plugin' }`; verify by rendering the panel scenario and confirming the catalog request fires on setup
- [x] 2.2 Add the Models section with a sort control, a search `Input`, and a compact scrolling list (id title + one muted `family · in · out · ctx` line) instead of a wide table, plus empty-state text for no match; verify `orca plugin check .` renders the scenario without errors
- [x] 2.3 Implement sorting (cheapest = `inputPrice + outputPrice` ascending, mostExpensive = descending, largestContext = `contextLength` descending, ties broken by id) and case-insensitive search over id and family, composing both; verify panel tests cover each ordering, a matching query, a no-match query, and a cleared query
- [x] 2.4 Add a Models-only refresh `IconButton` backed by a separate `catalogLoading` atom and a `catalog.get` `force` flag that bypasses the worker cache; verify a panel test shows the Models refresh refetches only the catalog, and a worker test shows `force` bypasses the cache

## 3. Docs and integration

- [x] 3.1 Update `README.md` "What it shows" (and the develop notes if the file list changed) to describe the Models view and its sort/search, and verify the documented commands still run as written
- [x] 3.2 Run the full gate — `orca plugin validate .`, `orca plugin test .`, `orca plugin check .`, `npx -p typescript@5.7 tsc -p . --noEmit` — and verify all pass against the new request handler and panel section

## Workflow follow-up

- Archive the change after review is satisfied.
- Verify the archived result.

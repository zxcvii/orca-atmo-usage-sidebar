# Atmo Usage

An Orca sidebar panel for an [Atmo Router](https://atmorouter.dev) account: recorded spend, total
tokens and available balance, switchable between **24h**, **7d**, **30d** and **all time**.

The worker calls the same endpoints the dashboard uses (`/api/dashboard/usage-stats`,
`/api/dashboard/balance` and `/api/dashboard/catalog`) with your `atmo_session` cookie. The panel
itself never touches the network.

## Connect

1. Settings → Plugins → Atmo Usage: set **User ID** (the UUID in your dashboard URL) and
   optionally **Dashboard URL** if you use a different host.
2. Open the panel and paste your `atmo_session` cookie. A bare value, `atmo_session=<value>`, or a
   whole `Cookie:` header all work.

The cookie goes into the plugin's encrypted secrets file (OS keychain where available), never into
the panel, its storage, or the manifest. Disconnect clears it.

## What it shows

- **Recorded spend** for the selected range, with how much you saved against list prices.
- **Total tokens** (input + output, compact) with the split underneath.
- **Available balance**, fetched on its own shorter cache.
- Spend by provider, sorted by cost.
- **Models**: the Atmo Router model catalog with each model's input/output price per 1M tokens,
  context window and max output. Sort by **cheapest**, **most expensive** or **largest context**,
  and search by model id or family.

Usage is cached 30 s per range, balance 20 s and the model catalog 60 s, so pulling a range and
flipping back is instant. Failures are never cached: fix the cookie and press Refresh. The Models
section has its own refresh button, so you can refetch the catalog without reloading spend and
balance.

## Develop

```sh
orca plugin validate .
orca plugin test .            # worker + panel tests, runs in Node
orca plugin check .           # renders each src/panel.check.ts scenario
npx -p typescript@5.7 tsc -p . --noEmit
orca plugin dev watch .       # loads this folder into Orca (Ctrl-C unloads)
```

Files: `src/protocol.ts` (the panel ↔ worker contract), `src/worker.ts` (HTTP + secrets),
`src/panel.tsx` (UI), `src/panel.check.ts` (render scenarios).

Orca names the publisher after where the plugin is installed from, `local` for a folder. See
https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md.

# tidewise

Ocean conditions, coverage, spot picks and best days and months for water activities. tidewise is a local forwarding client for the hosted MCP service at kaicast.com: it answers `tools/list` on your own machine from the captured tool definitions and forwards every call to the service, returning the answers exactly as they come back.

## The tools

- **`get_conditions`** — Facts for ONE covered spot over up to 7 days: 3-hour forecast periods with condition score (0-100) and rating, water visibility (ft), swell height/period/direction, wind, tide state and height, water temperature, plus tide events and data quality.
- **`list_coverage`** — Which regions and spots KaiCast covers, and whether each region supports ranked decisions (spot picks and best-day answers) or facts only.
- **`recommend_spot`** — Ranked top picks (max 5) for an activity in one area on one day — by region id, or lat+lon with a radius. Required: `activity`.
- **`best_day`** — Which day in a window (max 7 days) is best for an activity at a destination — a spot, a region, or lat+lon with a radius — and why, versus the runner-up. Required: `activity`.
- **`get_seasonality`** — What a place is usually like in a given month, for trip planning months ahead: per month, sea-surface temperature (p10/p50/p90 °C), wave height (p50/p90 m), wind (p50/p90 m/s), share of rough days, model water visibility (p25/p50/p75 m, low confidence), tropical-cyclone frequency, wildlife season...
- **`best_months`** — Ranks the calendar months for one thing at one place: an activity (dive, snorkel, freedive, whale_swim), a species (e.g. Required: `for`.

## Install and run

As an MCP server via npm:

```bash
npx -y @reneturcios/tidewise mcp
```

MCP client configuration:

```json
{
  "mcpServers": {
    "tidewise": {
      "command": "npx",
      "args": ["-y", "@reneturcios/tidewise", "mcp"]
    }
  }
}
```

As a container:

```bash
docker run -i ghcr.io/cloudcorprecords/tidewise
docker run --rm ghcr.io/cloudcorprecords/tidewise get_conditions '<json-args>'
```

## CLI

One binary serves both the command line and the MCP server. Each tool is a subcommand taking a single JSON string with that tool's arguments:

```bash
tidewise get_conditions '{}'
tidewise list_coverage '{}'
tidewise --version
```

Exit codes: `0` when the forwarded call succeeds, `1` when the upstream result is an error, and `2` for usage problems such as an unknown subcommand or a malformed JSON argument.

## Configuration

- `TIDEWISE_MCP_URL` — Overrides the upstream endpoint. The default is the pinned hosted endpoint, `https://kaicast.com/mcp?ref=mcp-registry`. (The override variable is a reconstruction added by this rebuild.)

The upstream registry record declares no headers on its remote, so tidewise sends no authentication header of any kind — the calls are keyless.

Upstream failures — a JSON-RPC error from the service, a non-2xx response, an unreadable body, or a request that fails outright — are reported to the caller as an error result whose text starts with `tidewise error:`.

## How forwarding works

The first forwarded call opens a session: an `initialize` request (protocol version `2025-03-26`), followed by a `notifications/initialized` notification, then the `tools/call` itself. If the service answers the initialize request with an `Mcp-Session-Id` header, that value is carried on every later request, and the open session is reused for the rest of the process. Replies are accepted either as plain JSON or as server-sent events. Successful results pass through verbatim, including any `isError` flag and any extra fields the service includes. The full captured surface is 6 tools.

## Development

```bash
npm install
npm run build   # tsc -> dist/ (dist/cli.js is the bin)
npm test        # tsx --test test/*.test.ts — stubbed upstream, no network
npm run dev     # run the CLI from source
```

The test suite checks the served tool list against the captured fixture, exercises the session handshake and its reuse, asserts that no `Authorization` header is sent under any environment, and verifies that arguments go upstream untouched and results come back untouched.

## License

MIT — see `LICENSE`. Copyright (c) 2026 Rene Turcios.

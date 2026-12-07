/**
 * tidewise core: a forwarding client for the hosted
 * MCP server at https://kaicast.com/mcp?ref=mcp-registry.
 *
 * No data of the upstream service lives on this machine.
 * tools/list is answered from the literal definitions
 * below, which reproduce a live capture of the upstream
 * server word for word (name, title where captured,
 * description and inputSchema exactly as captured). A
 * tools/call travels upstream over a streamable-HTTP
 * JSON-RPC session: an initialize POST, a
 * notifications/initialized POST, then the tools/call
 * POST, carrying the Mcp-Session-Id response header on
 * later requests when the upstream issues one. The
 * session opens lazily on the first forwarded call and
 * is reused for the client's lifetime.
 *
 * The endpoint is pinned to https://kaicast.com/mcp?ref=mcp-registry
 * and may be replaced with the TIDEWISE_MCP_URL
 * environment variable (that override is a labelled
 * reconstruction). The registry record declares NO
 * headers on the remote: no auth header is ever sent,
 * under any environment.
 *
 * A successful upstream result is returned exactly as
 * received, isError flag and extra fields included.
 * Failures — an upstream JSON-RPC error, a non-2xx
 * status, a body that cannot be parsed, or a fetch
 * that throws or times out — become an isError result
 * whose text begins with `tidewise error:` (that
 * rendering is a labelled reconstruction). Replies may
 * be plain JSON or SSE (`data:` lines); the JSON-RPC
 * message whose id matches the request wins.
 */
import type {
  FetchFn,
  FetchResponseLike,
  ForwardDeps,
  ToolArgs,
  ToolDef,
  ToolResult,
} from "./types.js";

export const VERSION = "0.1.0";

export const DEFAULT_ENDPOINT_URL = "https://kaicast.com/mcp?ref=mcp-registry";

export const DEFAULT_TIMEOUT_MS = 30000;

export const PROTOCOL_VERSION = "2025-03-26";

/* ------------------------------------------------------------------ */
/* Tool definitions (tools/list literals, verbatim from the live       */
/* capture in harness/fixtures/tidewise-tools.json;        */
/* generated programmatically by parsing and re-serialising the        */
/* fixture JSON, never retyped)                                        */
/* ------------------------------------------------------------------ */

export const TOOL_DEFS: ToolDef[] = [
  {
    "name": "get_conditions",
    "title": "Get ocean conditions",
    "description": "Facts for ONE covered spot over up to 7 days: 3-hour forecast periods with condition score (0-100) and rating, water visibility (ft), swell height/period/direction, wind, tide state and height, water temperature, plus tide events and data quality. Pass a spot id, or lat+lon to use the nearest covered spot within 30 km. Free.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "spot": {
          "description": "Spot id, e.g. \"electric-beach\". Pass this OR lat+lon.",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "lat": {
          "description": "Latitude; snaps to the nearest covered spot within 30 km.",
          "type": "number",
          "minimum": -90,
          "maximum": 90
        },
        "lon": {
          "description": "Longitude; use with lat.",
          "type": "number",
          "minimum": -180,
          "maximum": 180
        },
        "from": {
          "description": "First day, spot-local YYYY-MM-DD. Default: today.",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "to": {
          "description": "Last day, inclusive. At most 7 days after from. Default: from + 6.",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      }
    }
  },
  {
    "name": "list_coverage",
    "title": "List KaiCast coverage",
    "description": "Which regions and spots KaiCast covers, and whether each region supports ranked decisions (spot picks and best-day answers) or facts only. Also lists supported activities and how directly each is modeled. Anywhere not listed is not covered. Free.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "region": {
          "description": "Limit to one region id.",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        }
      }
    }
  },
  {
    "name": "recommend_spot",
    "title": "Recommend spots",
    "description": "Ranked top picks (max 5) for an activity in one area on one day — by region id, or lat+lon with a radius. Each pick has the best daylight window, why (from the published conditions), a confidence score with its factors, caveats, and a KaiCast spot card. Returns status \"not_covered\" / \"conditions_only\" / \"activity_not_modeled\" honestly instead of guessing. Activities: snorkel (native model), dive, freedive, spearfish (proxy model; spots in water closed to spearfishing are excluded), surf (not modeled). Free during early access.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "region": {
          "description": "Region id, e.g. \"us-hi-oahu\".",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "spot": {
          "description": "Spot id, e.g. \"hanauma-bay\".",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "lat": {
          "description": "Latitude, decimal degrees. Use with lon.",
          "type": "number",
          "minimum": -90,
          "maximum": 90
        },
        "lon": {
          "description": "Longitude, decimal degrees. Use with lat.",
          "type": "number",
          "minimum": -180,
          "maximum": 180
        },
        "radius_km": {
          "description": "Search radius around lat/lon in km (default 40, max 100).",
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 100
        },
        "activity": {
          "type": "string",
          "enum": [
            "snorkel",
            "dive",
            "freedive",
            "spearfish",
            "surf"
          ],
          "description": "What the user wants to do."
        },
        "date": {
          "description": "Spot-local day to plan for. Default: today, or tomorrow once today's daylight has passed. Up to 6 days ahead.",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "limit": {
          "description": "How many picks (default 3, max 5).",
          "type": "integer",
          "minimum": 1,
          "maximum": 5
        }
      },
      "required": [
        "activity"
      ]
    }
  },
  {
    "name": "best_day",
    "title": "Find the best day",
    "description": "Which day in a window (max 7 days) is best for an activity at a destination — a spot, a region, or lat+lon with a radius — and why, versus the runner-up. Returns every day's best score, confidence, caveats and a KaiCast spot card for the winner. Free during early access.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "region": {
          "description": "Region id, e.g. \"us-hi-oahu\".",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "spot": {
          "description": "Spot id, e.g. \"hanauma-bay\".",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "lat": {
          "description": "Latitude, decimal degrees. Use with lon.",
          "type": "number",
          "minimum": -90,
          "maximum": 90
        },
        "lon": {
          "description": "Longitude, decimal degrees. Use with lat.",
          "type": "number",
          "minimum": -180,
          "maximum": 180
        },
        "radius_km": {
          "description": "Search radius around lat/lon in km (default 40, max 100).",
          "type": "number",
          "exclusiveMinimum": 0,
          "maximum": 100
        },
        "activity": {
          "type": "string",
          "enum": [
            "snorkel",
            "dive",
            "freedive",
            "spearfish",
            "surf"
          ],
          "description": "What the user wants to do."
        },
        "from": {
          "description": "Window start, spot-local. Default: today.",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        },
        "to": {
          "description": "Window end, inclusive, at most 7 days. Default: from + 6.",
          "type": "string",
          "pattern": "^\\d{4}-\\d{2}-\\d{2}$"
        }
      },
      "required": [
        "activity"
      ]
    }
  },
  {
    "name": "get_seasonality",
    "title": "Get seasonality (trip planning)",
    "description": "What a place is usually like in a given month, for trip planning months ahead: per month, sea-surface temperature (p10/p50/p90 °C), wave height (p50/p90 m), wind (p50/p90 m/s), share of rough days, model water visibility (p25/p50/p75 m, low confidence), tropical-cyclone frequency, wildlife seasons, access rules and best activities. Every field carries its sources; curated seasons are drafts pending local review. Pass an area id, a spot id, or lat+lon, and optionally a month range. Free.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "area": {
          "description": "Trip-planning area id, e.g. \"us-hi-oahu\".",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "spot": {
          "description": "Spot id; resolves to the area containing it.",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "lat": {
          "description": "Latitude; resolves to the nearest covered area within 50 km. Use with lon.",
          "type": "number",
          "minimum": -90,
          "maximum": 90
        },
        "lon": {
          "description": "Longitude; use with lat.",
          "type": "number",
          "minimum": -180,
          "maximum": 180
        },
        "month_from": {
          "description": "First month, 1-12. Default: all 12 months.",
          "type": "integer",
          "minimum": 1,
          "maximum": 12
        },
        "month_to": {
          "description": "Last month, 1-12, inclusive; wraps the year (11 to 2 = Nov-Feb).",
          "type": "integer",
          "minimum": 1,
          "maximum": 12
        }
      }
    }
  },
  {
    "name": "best_months",
    "title": "Best months for an activity or species",
    "description": "Ranks the calendar months for one thing at one place: an activity (dive, snorkel, freedive, whale_swim), a species (e.g. manta, whale shark), or calm seas / warm water / clear water. Says whether the ranking comes from multi-year data or curated research seasons, with confidence and caveats. A decision call: metered, free during early access.",
    "inputSchema": {
      "type": "object",
      "$schema": "https://json-schema.org/draft/2020-12/schema",
      "properties": {
        "area": {
          "description": "Trip-planning area id, e.g. \"us-hi-oahu\".",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "spot": {
          "description": "Spot id; resolves to the area containing it.",
          "type": "string",
          "minLength": 1,
          "maxLength": 64
        },
        "lat": {
          "description": "Latitude; resolves to the nearest covered area within 50 km. Use with lon.",
          "type": "number",
          "minimum": -90,
          "maximum": 90
        },
        "lon": {
          "description": "Longitude; use with lat.",
          "type": "number",
          "minimum": -180,
          "maximum": 180
        },
        "for": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40,
          "description": "What to plan for: an activity (dive, snorkel, freedive, whale_swim), a species word (e.g. \"manta\", \"whale shark\"), or calm / warm / clear."
        },
        "limit": {
          "description": "How many months (default 3).",
          "type": "integer",
          "minimum": 1,
          "maximum": 12
        }
      },
      "required": [
        "for"
      ]
    }
  }
];

export const TOOL_NAMES = TOOL_DEFS.map((t) => t.name);

/** Whether `name` belongs to the captured surface. */
export function isKnownTool(name: string): boolean {
  return TOOL_NAMES.includes(name);
}

/* ------------------------------------------------------------------ */
/* Forwarding client                                                   */
/* ------------------------------------------------------------------ */

function errorResult(detail: string): ToolResult {
  return {
    content: [{ type: "text", text: `tidewise error: ${detail}` }],
    isError: true,
  };
}

function rpcErrorMessage(error: unknown): string {
  if (error !== null && typeof error === "object") {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message !== "") return message;
    return JSON.stringify(error);
  }
  return String(error);
}

/**
 * Read a JSON-RPC response body, tolerating SSE framing.
 * Returns the message whose id matches `expectedId` when
 * present, otherwise the last parseable message, otherwise
 * null when nothing in the body parses.
 */
export function parseRpcBody(
  text: string,
  expectedId?: number,
): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (trimmed === "") return null;
  const candidates: Record<string, unknown>[] = [];
  const tryPush = (payload: string): void => {
    try {
      const parsed: unknown = JSON.parse(payload);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        candidates.push(parsed as Record<string, unknown>);
      }
    } catch {
      // Not a JSON payload; skip this candidate.
    }
  };
  if (trimmed.includes("data:")) {
    for (const line of trimmed.split("\n")) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const payload = t.slice("data:".length).trim();
      if (payload !== "" && payload !== "[DONE]") tryPush(payload);
    }
  } else {
    tryPush(trimmed);
  }
  if (candidates.length === 0) return null;
  if (expectedId !== undefined) {
    const match = candidates.find((c) => c.id === expectedId);
    if (match !== undefined) return match;
  }
  return candidates[candidates.length - 1];
}

async function defaultFetch(
  url: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  },
): Promise<FetchResponseLike> {
  return fetch(url, init) as unknown as FetchResponseLike;
}

/**
 * A forwarding client holding a single upstream session,
 * opened lazily on first use and reused from then on
 * (for the process lifetime in the MCP server, or for a
 * single invocation in the CLI).
 */
export class TidewiseClient {
  private readonly deps: ForwardDeps;
  private sessionId: string | null = null;
  private ready = false;
  private sessionPromise: Promise<void> | null = null;
  private idCounter = 0;

  constructor(deps: ForwardDeps = {}) {
    this.deps = deps;
  }

  private fetchFn(): FetchFn {
    return this.deps.fetchFn ?? defaultFetch;
  }

  private endpointUrl(): string {
    if (this.deps.url && this.deps.url.trim() !== "") return this.deps.url.trim();
    const raw = (this.deps.env ?? process.env).TIDEWISE_MCP_URL;
    if (raw && raw.trim() !== "") return raw.trim();
    return DEFAULT_ENDPOINT_URL;
  }

  private timeoutMs(): number {
    if (typeof this.deps.timeoutMs === "number" && this.deps.timeoutMs > 0) {
      return this.deps.timeoutMs;
    }
    return DEFAULT_TIMEOUT_MS;
  }

  private nextId(): number {
    this.idCounter += 1;
    return this.idCounter;
  }

  private async post(
    body: unknown,
    withSession: boolean,
  ): Promise<FetchResponseLike> {
    // The registry record declares NO headers on the remote:
    // no Authorization (or any other auth) header is ever sent.
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (withSession && this.sessionId !== null) {
      headers["Mcp-Session-Id"] = this.sessionId;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs());
    try {
      return await this.fetchFn()(this.endpointUrl(), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  private async ensureSession(): Promise<void> {
    if (this.ready) return;
    if (this.sessionPromise === null) {
      this.sessionPromise = (async () => {
        const initId = this.nextId();
        const initRes = await this.post(
          {
            jsonrpc: "2.0",
            id: initId,
            method: "initialize",
            params: {
              protocolVersion: PROTOCOL_VERSION,
              capabilities: {},
              clientInfo: { name: "tidewise", version: VERSION },
            },
          },
          false,
        );
        const sessionId = initRes.headers.get("mcp-session-id");
        if (sessionId) this.sessionId = sessionId;
        const initText = await initRes.text();
        const initParsed = parseRpcBody(initText, initId);
        if (initParsed !== null && initParsed.error) {
          throw new Error(rpcErrorMessage(initParsed.error));
        }
        if (initRes.status < 200 || initRes.status >= 300) {
          throw new Error(`HTTP ${initRes.status}`);
        }
        if (initParsed === null && initText.trim() !== "") {
          throw new Error("malformed response");
        }
        const initializedRes = await this.post(
          { jsonrpc: "2.0", method: "notifications/initialized" },
          true,
        );
        try {
          await initializedRes.text();
        } catch {
          // Nothing needed from the notification response body.
        }
        this.ready = true;
      })();
    }
    try {
      await this.sessionPromise;
    } catch (err) {
      this.sessionPromise = null;
      this.sessionId = null;
      throw err;
    }
  }

  /** Forward one tool call; upstream failures come back as isError results. */
  async callTool(name: string, args: ToolArgs): Promise<ToolResult> {
    try {
      await this.ensureSession();
    } catch (err) {
      return errorResult(err instanceof Error ? err.message : String(err));
    }

    const callId = this.nextId();
    let callRes: FetchResponseLike;
    try {
      callRes = await this.post(
        {
          jsonrpc: "2.0",
          id: callId,
          method: "tools/call",
          params: { name, arguments: args ?? {} },
        },
        true,
      );
    } catch (err) {
      return errorResult(
        `request failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const parsed = parseRpcBody(await callRes.text(), callId);
    if (parsed !== null && parsed.error) {
      return errorResult(rpcErrorMessage(parsed.error));
    }
    if (callRes.status < 200 || callRes.status >= 300) {
      return errorResult(`HTTP ${callRes.status}`);
    }
    if (parsed === null) return errorResult("malformed response");
    const result = parsed.result as ToolResult | undefined;
    if (result === undefined || result === null || typeof result !== "object") {
      return errorResult("malformed response");
    }
    // Hand the upstream result back exactly as received.
    return result;
  }
}

/** Build a forwarding client; tests inject a fake fetch and env through deps. */
export function createClient(deps: ForwardDeps = {}): TidewiseClient {
  return new TidewiseClient(deps);
}

/** One-shot helper: a fresh client for a single call (the CLI path). */
export async function callTool(
  name: string,
  args: ToolArgs,
  deps: ForwardDeps = {},
): Promise<ToolResult> {
  return new TidewiseClient(deps).callTool(name, args);
}

/**
 * Cube REST client: the one data source for vw-rca (replaces Power BI DAX).
 *
 * Env (Convex dashboard → Settings → Environment variables):
 *   CUBE_API_URL     e.g. https://cube.example.com  (no trailing /cubejs-api)
 *   CUBE_API_SECRET  CUBEJS_API_SECRET of that Cube deployment (signs an HS256 JWT)
 *
 * Every call goes through `load()`: bounded concurrency, "Continue wait"
 * polling, retries on transport errors, and transparent paging past Cube's
 * per-request row cap. `rows()` re-keys Cube's `cube.member` columns to the
 * legacy DAX keys (`customer_rfm_segmented_orders[order_date]`, `[rev]`) so the
 * downstream aggregation code is unchanged from the Power BI version.
 */
import { singleFlight } from "./singleflight";

declare const process: { env: Record<string, string | undefined> };

export type CubeFilter = {
  member: string;
  operator:
    | "equals"
    | "notEquals"
    | "contains"
    | "notContains"
    | "set"
    | "notSet"
    | "gt"
    | "gte"
    | "lt"
    | "lte"
    | "beforeDate"
    | "afterDate";
  values?: string[];
};

export type CubeQuery = {
  measures?: string[];
  dimensions?: string[];
  timeDimensions?: Array<{
    dimension: string;
    granularity?: "day";
    dateRange?: [string, string];
  }>;
  filters?: Array<CubeFilter | { or: CubeFilter[] } | { and: CubeFilter[] }>;
  order?: Array<[string, "asc" | "desc"]>;
  limit?: number;
  offset?: number;
};

export type Row = Record<string, unknown>;

/** Orders fact (BigQuery customer_rfm_segmented_orders, enriched in the model). */
export const O = "rfm_orders";

const PAGE = 50_000; // Cube's default CUBEJS_DB_QUERY_LIMIT
const MAX_INFLIGHT = 8;
let inflight = 0;
const waiting: Array<() => void> = [];

/**
 * How long a query may wait for a free slot before giving up (0 = wait as long as it takes). The web-facing engine sets this so a
 * stampede fails fast instead of queueing for minutes; batch jobs (the snapshot builder) never set it, because they queue by design.
 */
let queueTimeoutMs = 0;
/** How long one Cube request (headers and body) may take. People waiting on a page get 60 s; the snapshot builder raises it, because
 * one slow query out of ~200 should not fail the whole rebuild. */
let requestTimeoutMs = 60_000;
export const setCubeRequestTimeout = (ms: number) => { requestTimeoutMs = ms; };
export const setCubeQueueTimeout = (ms: number) => { queueTimeoutMs = ms; };
const stats = { queries: 0, slotWaitMs: 0 };
/** Counters for /health and the load test: Cube queries actually sent, slots in use and waiting. */
export const cubeStats = () => ({ ...stats, inflight, waiting: waiting.length });

async function acquire(): Promise<void> {
  if (inflight < MAX_INFLIGHT) {
    inflight += 1;
    return;
  }
  const t0 = Date.now();
  await new Promise<void>((resolve, reject) => {
    const turn = () => {
      if (timer) clearTimeout(timer);
      resolve();
    };
    const timer = queueTimeoutMs <= 0 ? undefined : setTimeout(() => {
      const i = waiting.indexOf(turn);
      if (i >= 0) waiting.splice(i, 1);
      const err = new Error("The data source is busy right now. Try again in a minute.");
      (err as { fatal?: boolean }).fatal = true;
      reject(err);
    }, queueTimeoutMs);
    waiting.push(turn);
  });
  stats.slotWaitMs += Date.now() - t0;
  inflight += 1;
}

function release(): void {
  inflight -= 1;
  waiting.shift()?.();
}

function b64url(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin)
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

let cachedToken: { token: string; exp: number } | null = null;

/** Short-lived HS256 JWT signed with the Cube API secret (cached ~50 min).
 * Web Crypto, so it runs in both the Convex V8 and Node runtimes. */
export async function token(): Promise<string> {
  const secret = process.env.CUBE_API_SECRET;
  if (!secret) throw new Error("CUBE_API_SECRET is not set");
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 600 > now) return cachedToken.token;
  const exp = now + 3600;
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iat: now, exp, app: "vw-rca" }));
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${head}.${body}`));
  const sig = b64url(new Uint8Array(mac));
  cachedToken = { token: `${head}.${body}.${sig}`, exp };
  return cachedToken.token;
}

export function baseUrl(): string {
  const url = process.env.CUBE_API_URL;
  if (!url) throw new Error("CUBE_API_URL is not set");
  return url.replace(/\/+$/, "").replace(/\/cubejs-api(\/v1)?$/, "");
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** One /load request, following Cube's "Continue wait" long-poll protocol. */
/** A Cube query slower than this is logged (members and time, never filter values), to find what makes pages wait. */
const SLOW_CUBE_MS = 5_000;
async function loadOnce(query: CubeQuery): Promise<Row[]> {
  const t0 = Date.now();
  stats.queries += 1;
  const rows = await loadOnceInner(query);
  const ms = Date.now() - t0;
  if (ms >= SLOW_CUBE_MS) {
    const members = [...(query.measures ?? []), ...(query.dimensions ?? [])].join(",");
    console.log(`cube slow: ${ms}ms · ${rows.length} rows · ${members.slice(0, 200)}${query.filters?.length ? ` · ${query.filters.length} filters` : ""}`);
  }
  return rows;
}
async function loadOnceInner(query: CubeQuery): Promise<Row[]> {
  const deadline = Date.now() + Math.max(120_000, 2 * requestTimeoutMs);
  for (;;) {
    // One window (60 s by default) for the request and its body. The body read is raced against our own timer: when the built-in abort fires
    // while the body is still arriving, Node can leave `res.text()` pending forever (the slot is never released and the builder
    // silently stops), so we do not rely on it to settle.
    const ac = new AbortController();
    const timedOut = Object.assign(new Error(`Cube did not answer within ${Math.round(requestTimeoutMs / 1000)} s`), { name: "TimeoutError", timeout: true });
    const expired = new Promise<never>((_, reject) => {
      ac.signal.addEventListener("abort", () => reject(timedOut), { once: true });
    });
    expired.catch(() => undefined);
    const timer = setTimeout(() => ac.abort(), requestTimeoutMs);
    let res: Response;
    let text: string;
    try {
      res = await Promise.race([
        fetch(`${baseUrl()}/cubejs-api/v1/load`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: await token() },
          body: JSON.stringify({ query: { timezone: "UTC", ...query } }),
          signal: ac.signal,
        }),
        expired,
      ]);
      const body = res.text();
      body.catch(() => undefined);
      text = await Promise.race([body, expired]);
    } finally {
      clearTimeout(timer);
    }
    let json: { error?: string; data?: Row[] };
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Cube HTTP ${res.status}: ${text.slice(0, 300)}`);
    }
    if (json.error === "Continue wait") {
      if (Date.now() > deadline) throw Object.assign(new Error("Cube timed out (Continue wait)"), { timeout: true });
      await sleep(500);
      continue;
    }
    if (!res.ok || json.error) {
      // 4xx = bad query / bad member name: surface immediately, never retry.
      const err = new Error(`Cube error ${res.status}: ${String(json.error ?? text).slice(0, 400)}`);
      if (res.status >= 400 && res.status < 500) (err as { fatal?: boolean }).fatal = true;
      throw err;
    }
    return json.data ?? [];
  }
}

async function loadRetry(query: CubeQuery): Promise<Row[]> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await loadOnce(query);
    } catch (e) {
      lastErr = e;
      if ((e as { fatal?: boolean }).fatal) throw e;
      // A query that already ran out its 60-120 s window gets one more try, not two: Cube keeps building it, so the second
      // call usually finds it done, and a third would only keep a slot busy for minutes.
      if ((e as { timeout?: boolean }).timeout && attempt >= 1) throw e;
      await sleep(1000 * (attempt + 1));
    }
  }
  throw lastErr;
}

/**
 * Runs a Cube query and returns every row (pages past the row cap). Identical queries in flight at the same time share one
 * run (single-flight), so a crowd opening the same page asks Cube once.
 */
export async function load(query: CubeQuery): Promise<Row[]> {
  return (await singleFlight(JSON.stringify(query), () => loadAll(query))).slice();
}

async function loadAll(query: CubeQuery): Promise<Row[]> {
  const fetchPage = async (offset: number) => {
    await acquire();
    try {
      return await loadRetry({ ...query, limit: PAGE, offset });
    } finally {
      release();
    }
  };
  if (query.limit !== undefined) {
    await acquire();
    try {
      return await loadRetry(query);
    } finally {
      release();
    }
  }
  // Stable order is required for offset paging.
  if (!query.order) {
    const keys = [
      ...(query.dimensions ?? []),
      ...(query.timeDimensions ?? []).filter(t => t.granularity).map(t => t.dimension),
    ];
    if (keys.length) query = { ...query, order: keys.map(k => [k, "asc"]) };
  }
  const out: Row[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await fetchPage(offset);
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

/**
 * Runs a query and re-keys each row: `map` is { cubeMember: legacyKey }. A
 * day-grain time dimension is read from `member.day` and trimmed to YYYY-MM-DD.
 * Numeric strings from Cube are converted to numbers for measure keys.
 */
export async function rows(query: CubeQuery, map: Record<string, string>): Promise<Row[]> {
  const data = await load(query);
  const measures = new Set(query.measures ?? []);
  const timeDims = new Set(
    (query.timeDimensions ?? []).filter(t => t.granularity).map(t => t.dimension),
  );
  return data.map(r => {
    const o: Row = {};
    for (const [member, key] of Object.entries(map)) {
      if (timeDims.has(member)) {
        const v = r[`${member}.day`] ?? r[member];
        o[key] = v == null ? null : String(v).slice(0, 10);
      } else if (measures.has(member)) {
        const v = r[member];
        const n = typeof v === "number" ? v : v == null ? null : Number(v);
        o[key] = n != null && Number.isFinite(n) ? n : v;
      } else {
        o[key] = r[member] ?? null;
      }
    }
    return o;
  });
}

/** Inclusive day range on the order date (the DAX `dateFilter` equivalent). */
export function orderDays(start: string, end: string, granularity?: "day") {
  return [
    {
      dimension: `${O}.order_date`,
      dateRange: [start, end] as [string, string],
      ...(granularity ? { granularity } : {}),
    },
  ];
}

export const eq = (member: string, ...values: Array<string | number>): CubeFilter => ({
  member,
  operator: "equals",
  values: values.map(String),
});

/** Order-scope filters (bundle / non-bundle / all) for the family drills. */
export function scopeFilters(scope: string): CubeFilter[] {
  if (scope === "bundle") return [eq(`${O}.is_bundle`, "true")];
  if (scope === "nonbundle") return [eq(`${O}.header_bundle_blank`, "true")];
  return [];
}

/** Legacy Power BI column name (customer_rfm_segmented_orders[...]) → rfm_orders dimension. */
const ORDER_DIMS: Record<string, string> = {
  clinic_id: "clinic_id",
  customer_id: "customer_id",
  customer_name: "customer_name",
  customer_type: "customer_type",
  customer_practice_name: "practice_name",
  state: "state",
  country_name: "country",
  team_lead: "team_lead",
  sales_id: "sales_id",
  charge_method: "charge_method",
  hubspot_id: "hubspot_id",
  sample_test_type_v2: "sample_test_type_v2",
  customer_credential: "customer_credential",
  // Pseudonymous patient key (cube/model-vibrant, 2026-11); present only once that model change is deployed.
  patient_id: "patient_key",
};
const LEGACY_TABLE = "customer_rfm_segmented_orders";
const LEGACY_FAMILY = "fact_order_tests_enriched[product_family]";

/**
 * Orders query in legacy row shape.
 *  by      legacy column names to group by (keys come back as `customer_rfm_segmented_orders[col]`)
 *  family  also group by the order's product family (key `fact_order_tests_enriched[product_family]`)
 *  day     also group by order_date at day grain (key `customer_rfm_segmented_orders[order_date]`)
 *  m       { legacyMeasureKey: rfm_orders measure }, e.g. { rev: "revenue" } → row["[rev]"]
 */
export function ordersRows(opts: {
  by?: string[];
  family?: boolean;
  day?: boolean;
  m: Record<string, string>;
  start?: string;
  end?: string;
  filters?: CubeQuery["filters"];
  order?: CubeQuery["order"];
  limit?: number;
}): Promise<Row[]> {
  const map: Record<string, string> = {};
  const dimensions: string[] = [];
  for (const col of opts.by ?? []) {
    const d = ORDER_DIMS[col];
    if (!d) throw new Error(`No Cube dimension mapped for ${col}`);
    dimensions.push(`${O}.${d}`);
    map[`${O}.${d}`] = `${LEGACY_TABLE}[${col}]`;
  }
  if (opts.family) {
    dimensions.push(`${O}.product_family`);
    map[`${O}.product_family`] = LEGACY_FAMILY;
  }
  const measures: string[] = [];
  for (const [key, measure] of Object.entries(opts.m)) {
    measures.push(`${O}.${measure}`);
    map[`${O}.${measure}`] = `[${key}]`;
  }
  const timeDimensions =
    opts.start && opts.end
      ? orderDays(opts.start, opts.end, opts.day ? "day" : undefined)
      : [];
  if (opts.day) map[`${O}.order_date`] = `${LEGACY_TABLE}[order_date]`;
  const order = opts.order?.map(
    ([k, dir]) => [map[k] ? k : `${O}.${opts.m[k] ?? k}`, dir] as [string, "asc" | "desc"],
  );
  return rows(
    {
      measures,
      dimensions,
      timeDimensions,
      filters: opts.filters,
      ...(order ? { order } : {}),
      ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
    },
    map,
  );
}

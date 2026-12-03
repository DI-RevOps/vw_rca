/**
 * Load test for the engine: N simultaneous "users" each open the Overview and one family dialog.
 *
 *   read -s RCA_PASSWORD; export RCA_PASSWORD          # the shared team password; never put it on the command line
 *   ENGINE_URL=http://localhost:8787 CLIENTS=20 node --import tsx scripts/load-test.ts
 *
 * Optional: ADMIN_SECRET (the engine's) to print how many Cube queries were really sent and how many calls shared one.
 * Run it right after restarting the engine with DISABLE_PREWARM=1 to measure a cold start, then again with pre-warm on.
 * Read-only: it only calls the same data functions the pages call.
 */
declare const process: { env: Record<string, string | undefined>; exit(n: number): never };

const BASE = (process.env.ENGINE_URL ?? "http://localhost:8787").replace(/\/+$/, "");
const PASSWORD = process.env.RCA_PASSWORD ?? "";
const CLIENTS = Number(process.env.CLIENTS ?? 20);
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 120_000);
const ADMIN = process.env.ADMIN_SECRET ?? "";
if (!PASSWORD) {
  console.error("Set RCA_PASSWORD first (use `read -s RCA_PASSWORD; export RCA_PASSWORD`).");
  process.exit(1);
}

const today = new Date().toISOString().slice(0, 10);
const q = `${today.slice(0, 4)}-Q${Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1}`;
const PERIOD = `q:${q}`;
// What the Overview and a family dialog ask for. The first three are live Cube reads on a cold cache.
const CALLS: Array<[string, Record<string, unknown>]> = [
  ["familyTrend:familyTrend", {}],
  ["productGrowth:productGrowth", { sales: "team:*", periodId: PERIOD }],
  ["newClinicFunnel:repeatPatients", { periodId: PERIOD }],
  ["geo:geoSummary", { periodId: PERIOD }],
  ["geo:salesReps", { periodId: PERIOD }],
  ["geo:teamLeads", {}],
];

type Result = { name: string; ms: number; ok: boolean; error?: string };

async function call(name: string, args: Record<string, unknown>): Promise<Result> {
  const t0 = Date.now();
  try {
    const res = await fetch(`${BASE}/rpc`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, args: { password: PASSWORD, ...args } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await res.json()) as { error?: string };
    return { name, ms: Date.now() - t0, ok: res.ok && !body.error, error: body.error };
  } catch (e) {
    return { name, ms: Date.now() - t0, ok: false, error: String((e as Error)?.name ?? e) };
  }
}

async function health(): Promise<{ cube?: { queries: number; shared: number; inflight: number; waiting: number } } | null> {
  if (!ADMIN) return null;
  try {
    return (await (await fetch(`${BASE}/health`, { headers: { "x-admin-secret": ADMIN } })).json()) as never;
  } catch {
    return null;
  }
}

const pct = (xs: number[], p: number) => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : 0;
};

const h0 = await health();
const t0 = Date.now();
console.log(`${CLIENTS} clients × ${CALLS.length} calls against ${BASE} (period ${PERIOD}) …`);
const results = (await Promise.all(Array.from({ length: CLIENTS }, () => Promise.all(CALLS.map(([n, a]) => call(n, a)))))).flat();
const wall = Date.now() - t0;
const h1 = await health();

console.log(`\nfinished in ${(wall / 1000).toFixed(1)} s\n`);
console.log("call".padEnd(36), "ok".padStart(4), "p50".padStart(8), "p95".padStart(8), "max".padStart(8));
for (const [name] of CALLS) {
  const r = results.filter(x => x.name === name);
  const ms = r.map(x => x.ms);
  console.log(name.padEnd(36), `${r.filter(x => x.ok).length}/${r.length}`.padStart(4), `${pct(ms, 50)}ms`.padStart(8), `${pct(ms, 95)}ms`.padStart(8), `${Math.max(...ms)}ms`.padStart(8));
}
const errs = new Map<string, number>();
for (const r of results) if (!r.ok) errs.set(r.error ?? "error", (errs.get(r.error ?? "error") ?? 0) + 1);
if (errs.size) console.log("\nerrors:", [...errs].map(([e, n]) => `${n}× ${e}`).join("; "));
if (h0?.cube && h1?.cube) {
  console.log(`\nCube queries sent: ${h1.cube.queries - h0.cube.queries}; calls that shared a run already in flight: ${h1.cube.shared - h0.cube.shared}`);
}
const slow = results.filter(r => r.ms > 10_000).length;
console.log(`\ncalls over 10 s: ${slow} of ${results.length}`);
process.exit(errs.size || slow ? 2 : 0);

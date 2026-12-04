/**
 * The family trend dialog follows the period selected on the page (2026-12): its orders and chart are cut to that period.
 * Pure helpers, no React: scripts/trend-period.test.ts.
 */
export type Grain = "day" | "week" | "month";
export type Bucket = { k: string; start: string; end: string; partial: boolean };

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => iso(ms(d) + n * 864e5);
const monday = (d: string) => iso(ms(d) - ((new Date(ms(d)).getUTCDay() + 6) % 7) * 864e5);
const monthEnd = (d: string) => iso(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0));

/** First and last day of a page period id ("w:2026-11-30", "m:2026-11", "q:2026-Q3", "d:2026-12-01"); null for "all" or anything else. */
export function periodRange(periodId: string | undefined): { start: string; end: string } | null {
  if (!periodId) return null;
  const [kind, key] = periodId.split(":");
  if (!key) return null;
  if (kind === "d" && /^\d{4}-\d{2}-\d{2}$/.test(key)) return { start: key, end: key };
  if (kind === "w" && /^\d{4}-\d{2}-\d{2}$/.test(key)) return { start: key, end: addDays(key, 6) };
  if (kind === "m" && /^\d{4}-\d{2}$/.test(key)) return { start: `${key}-01`, end: monthEnd(`${key}-01`) };
  const q = kind === "q" ? /^(\d{4})-Q([1-4])$/.exec(key) : null;
  if (q) {
    const m0 = (+q[2] - 1) * 3 + 1;
    const start = `${q[1]}-${String(m0).padStart(2, "0")}-01`;
    return { start, end: monthEnd(`${q[1]}-${String(m0 + 2).padStart(2, "0")}-01`) };
  }
  return null;
}

/** The part of a period the data covers: the period cut to [dataStart, dataEnd]; null when they do not meet. */
export function clipRange(period: { start: string; end: string }, dataStart: string, dataEnd: string): { start: string; end: string } | null {
  const start = period.start > dataStart ? period.start : dataStart;
  const end = period.end < dataEnd ? period.end : dataEnd;
  return start <= end ? { start, end } : null;
}

/** Buckets covering start..end. Partial = cut by the range at either edge; a day is partial only when it is the data's last day (still open). */
export function bucketsOf(start: string, end: string, grain: Grain, dataEnd: string = end): Bucket[] {
  const out: Bucket[] = [];
  if (grain === "day") {
    for (let d = start; d <= end; d = addDays(d, 1)) out.push({ k: d, start: d, end: d, partial: d === dataEnd });
    return out;
  }
  let s = grain === "week" ? monday(start) : `${start.slice(0, 7)}-01`;
  while (s <= end) {
    const e = grain === "week" ? addDays(s, 6) : monthEnd(s);
    out.push({ k: s, start: s < start ? start : s, end: e > end ? end : e, partial: s < start || e > end });
    s = addDays(e, 1);
  }
  return out;
}

/** Sums a per-day series into buckets. `days` is the series' date list; days outside the buckets are left out. */
export function sumInto(days: string[], vals: number[], buckets: Bucket[]): number[] {
  const out = buckets.map(() => 0);
  let b = 0;
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    if (d < buckets[0]?.start || d > buckets[buckets.length - 1]?.end) continue;
    while (b < buckets.length && d > buckets[b].end) b++;
    if (b < buckets.length && d >= buckets[b].start) out[b] += vals[i] ?? 0;
  }
  return out;
}

/** The chart grains offered for a period: a short one reads day by day (or week by week), a long one week by week (or month by month). */
export function grainsFor(spanDays: number): { options: Grain[]; first: Grain } {
  return spanDays <= 35 ? { options: ["day", "week"], first: "day" } : { options: ["week", "month"], first: "week" };
}

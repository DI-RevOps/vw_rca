/**
 * Provider onboarding form answers (Cube `provider_survey`, from business_intelligence.hs_contacts_create): the parsing used by
 * the snapshot build and the "Who signed up" mix used by the New business funnel. Pure functions, no Convex imports, so they
 * test without the engine. The form starts 2026-09-09; a signup before that has no answers.
 */

export const SURVEY_FROM = "2026-09-09";

/** The answers kept on a signup lead. Every field is optional: a lead without a form has none. */
export type SurveyFields = {
  ready?: string;
  source?: string;
  ppw?: string;
  cred?: string;
  interests?: string[];
  competitors?: string[];
  kit?: string;
  billing?: string;
  phleb?: string;
};

/** The readiness answer (functional_testing_familiarity) reduced to four short labels. */
export function readinessOf(raw: string | null | undefined): string | undefined {
  const s = String(raw ?? "").toLowerCase().trim();
  if (!s || s === "null") return undefined;
  if (s.includes("patients requesting")) return "Patient-driven";
  if (s.includes("ready to order")) return "Ready to order";
  if (s.includes("new to functional")) return "New to functional";
  if (s.includes("learn more")) return "Wants to learn first";
  return "Other";
}

const clean = (v: unknown): string | undefined => {
  const s = String(v ?? "").trim();
  return s && s !== "null" ? s : undefined;
};
const list = (v: unknown): string[] | undefined => {
  const xs = String(v ?? "").split(";").map(x => x.trim()).filter(x => x && x !== "null");
  return xs.length ? xs : undefined;
};

/** One Cube row (keys = provider_survey members) to the fields stored on a lead; empty answers left out. */
export function surveyFieldsOf(r: Record<string, unknown>): SurveyFields {
  const f: SurveyFields = {
    ready: readinessOf(r.ready as string),
    source: clean(r.source),
    ppw: clean(r.ppw),
    cred: clean(r.cred),
    interests: list(r.interests),
    competitors: list(r.competitors),
    kit: clean(r.kit),
    billing: clean(r.billing),
    phleb: clean(r.phleb),
  };
  for (const k of Object.keys(f) as Array<keyof SurveyFields>) if (f[k] === undefined) delete f[k];
  return f;
}

/** Days from a to b (YYYY-MM-DD). */
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const MIX_DIMS = ["ready", "source", "ppw", "cred"] as const;
export type MixDim = (typeof MIX_DIMS)[number];
export type MixRow = {
  value: string;
  signups: number;
  /** Signups at least `ORDER_WITHIN` days old by the data end: the only ones whose 30-day result is known. */
  eligible: number;
  /** Of `eligible`, those whose first order came within `ORDER_WITHIN` days of signup. */
  ordered: number;
  /** Median days from signup to first order, over the signups that have ordered (null when none). */
  medianDays: number | null;
};
export const ORDER_WITHIN = 30;
export const NO_FORM = "No form";

/**
 * Signups split by one form answer: per answer, how many signed up, how many of the mature ones ordered within 30 days, and the
 * median days to the first order. Largest group first; "No form" last.
 */
export function signupMix(
  leads: Array<SurveyFields & { date: string; firstOrder?: string }>,
  dataEnd: string,
): Record<MixDim, MixRow[]> {
  const out = {} as Record<MixDim, MixRow[]>;
  for (const dim of MIX_DIMS) {
    const by = new Map<string, { signups: number; eligible: number; ordered: number; gaps: number[] }>();
    for (const l of leads) {
      const key = (l[dim] as string | undefined) ?? NO_FORM;
      const g = by.get(key) ?? by.set(key, { signups: 0, eligible: 0, ordered: 0, gaps: [] }).get(key)!;
      g.signups++;
      const gap = l.firstOrder ? days(l.date, l.firstOrder) : null;
      if (gap !== null && gap >= 0) g.gaps.push(gap);
      if (days(l.date, dataEnd) >= ORDER_WITHIN) {
        g.eligible++;
        // A first order before the signup date (a signup time reset on an existing customer) counts as ordered.
        if (gap !== null && gap <= ORDER_WITHIN) g.ordered++;
      }
    }
    out[dim] = [...by]
      .map(([value, g]) => ({ value, signups: g.signups, eligible: g.eligible, ordered: g.ordered, medianDays: median(g.gaps) }))
      .sort((a, b) => (a.value === NO_FORM ? 1 : 0) - (b.value === NO_FORM ? 1 : 0) || b.signups - a.signups || a.value.localeCompare(b.value));
  }
  return out;
}

/** How likely a lead is to order soon, for sorting a rep's call list: patient-driven and ready first, then by practice size. */
export function leadPriority(l: SurveyFields): number {
  const r = l.ready === "Patient-driven" ? 4 : l.ready === "Ready to order" ? 3 : l.ready === "Wants to learn first" ? 2 : l.ready ? 1 : 0;
  const p = l.ppw === "21+" ? 3 : l.ppw === "11-20" ? 2 : l.ppw === "4-10" ? 1 : 0;
  return r * 10 + p;
}

// @ts-nocheck
/**
 * Growth planner core: a verbatim port of the Growth Plan 2027 planner's own script (constants, calendar and base-year maths, plan
 * and engine maths, Solve, Q&A figures). The planner's React class is turned into plain functions that take the state and return the
 * next state; no formula is changed. scripts/growth-planner.test.ts pins every output to the planner's own numbers
 * (scripts/fixtures/growth-planner-ref.json, produced by scripts/extract-growth-planner.mjs). Typed API: ./growthPlanner.ts.
 * Left untyped on purpose so the port stays diffable against the source; change formulas only together with the fixture.
 */

export const TINTS = ['#0142E2', '#3D6BEA', '#7F9DF1'];
export const PRODUCTS = [
  { key: 'gut', name: 'Gut Zoomer', base: 178.4, value: 550.00 },
  { key: 'ttox', name: 'Total Tox', base: 135.5, value: 550.00 },
  { key: 'toxin', name: 'Toxin Zoomer', base: 42.0, value: 700.00 },
  { key: 'nutrient', name: 'Nutrient Zoomer', base: 38.7, value: 600.00 },
  { key: 'hz', name: 'Hormone Zoomer', base: 26.0, value: 500.00 },
  { key: 'fz', name: 'Foundation Zoomer', base: 18.4, value: 600.00 },
  { key: 'neural', name: 'Neural Zoomer', base: 14.9, value: 450.00 },
  { key: 'neuraldbs', name: 'Neural Zoomer (DBS)', base: 11.6, value: 450.00 },
  { key: 'food', name: 'Food Zoomer', base: 9.2, value: 700.00 },
  { key: 'cardio', name: 'Cardio Zoomer', base: 7.4, value: 600.00 },
  { key: 'immune', name: 'Immune Zoomer', base: 6.6, value: 400.00 },
  { key: 'cellular', name: 'Cellular Zoomer', base: 4.8, value: 600.00 },
  { key: 'fooddbs', name: 'Food Zoomer DBS', base: 3.2, value: 700.00 },
  { key: 'foodbundle', name: 'Food Bundle', base: 0.6, value: 600.00 },
  { key: 'foodbundledbs', name: 'Food Bundle DBS', base: 0.2, value: 600.00 }
];
export const famBaseKey = (k) => 'fb_' + k, famValKey = (k) => 'fv_' + k, famShareKey = (k) => 'fs_' + k;
export const famShare = (inp, x) => { const v = inp[famShareKey(x.key)]; return (v == null ? bundlePctOf(x.key) : v) / 100; };
export const famBase = (inp, x) => inp[famBaseKey(x.key)] != null ? inp[famBaseKey(x.key)] : x.base;
export const famVal = (inp, x) => inp[famValKey(x.key)] != null ? inp[famValKey(x.key)] : x.value;
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const DEFAULTS = {
  baseYear: 2025, planYear: 2026, baseRev: 108.690e6, growth: 20,
  annualise: false, baseThrough: '2025-12-31', slowDaysFullYear: 6,
  asOf: '2026-08-11', achieved: 75.532e6, wdShare: 96.2, slowDays: 6, slowFactor: 50,
  compQ: 15.810e6, compRest: 27.367e6,
  bundleOrders: 26983, bundleDays: 181, aov: 833.99,
  signups: 2943, o1: 872, o2: 276, o3: 144, funnelDays: 181, m1: 535.41, m2: 550, m3: 550
};
DEFAULTS.tier1 = 50; DEFAULTS.tier2 = 25; DEFAULTS.tier3 = 25;
DEFAULTS.price1 = 800; DEFAULTS.price2 = 1000; DEFAULTS.price3 = 1200;
export const SPLITS = {
  gut:           { t1: 11.6, t2: 12.7, t3: 5.5,  ot: 10.5, single: 59.7 },
  ttox:          { t1: 9.4,  t2: 0.0,  t3: 0.0,  ot: 90.6, single: 0 },
  toxin:         { t1: 6.2,  t2: 26.4, t3: 21.2, ot: 3.5,  single: 42.7 },
  nutrient:      { t1: 3.9,  t2: 9.4,  t3: 12.8, ot: 8.3,  single: 65.6 },
  hz:            { t1: 4.1,  t2: 34.9, t3: 12.7, ot: 17.0, single: 31.3 },
  fz:            { t1: 5.7,  t2: 16.4, t3: 22.0, ot: 4.7,  single: 51.2 },
  neural:        { t1: 5.2,  t2: 13.9, t3: 10.6, ot: 11.2, single: 59.1 },
  food:          { t1: 5.8,  t2: 25.0, t3: 26.4, ot: 5.0,  single: 37.9 },
  neuraldbs:     { t1: 9.6,  t2: 16.3, t3: 5.8,  ot: 16.1, single: 52.2 },
  cardio:        { t1: 3.8,  t2: 11.8, t3: 13.9, ot: 13.3, single: 57.3 },
  immune:        { t1: 3.9,  t2: 8.4,  t3: 15.6, ot: 12.6, single: 59.5 },
  cellular:      { t1: 3.9,  t2: 18.0, t3: 49.9, ot: 14.9, single: 13.3 },
  fooddbs:       { t1: 5.6,  t2: 25.6, t3: 23.7, ot: 1.2,  single: 43.9 },
  foodbundle:    { t1: 0,    t2: 1.2,  t3: 0,    ot: 98.8, single: 0 },
  foodbundledbs: { t1: 0,    t2: 5.0,  t3: 0,    ot: 95.0, single: 0 }
};
export const SELF_BUNDLE = { ttox: true, foodbundle: true, foodbundledbs: true };
export const isSelfBundle = (k) => !!SELF_BUNDLE[k];
export const splitOf = (k) => SPLITS[k] || { t1: 0, t2: 0, t3: 0, ot: 0, single: 100 };
export const bundlePctOf = (k) => { const p = splitOf(k); return p.t1 + p.t2 + p.t3 + p.ot; };
PRODUCTS.forEach(x => { DEFAULTS[famBaseKey(x.key)] = x.base; DEFAULTS[famValKey(x.key)] = x.value; DEFAULTS[famShareKey(x.key)] = Math.round(bundlePctOf(x.key) * 10) / 10; });
DEFAULTS.priceOther = 1000; DEFAULTS.zoomersOther = 2.4;
export const COMBOS = [
  { key: 'c1', name: 'Gut + Total Tox', fams: ['gut', 'ttox'], wd: 16.94, aov: 961 },
  { key: 'c2', name: 'Gut + Hormone', fams: ['gut', 'hz'], wd: 11.02, aov: 994 },
  { key: 'c3', name: 'Gut + Toxin', fams: ['gut', 'toxin'], wd: 8.49, aov: 1143 },
  { key: 'c4', name: 'Gut + Neural (DBS)', fams: ['gut', 'neuraldbs'], wd: 2.61, aov: 1074 },
  { key: 'c5', name: 'Nutrient + Total Tox', fams: ['nutrient', 'ttox'], wd: 2.29, aov: 1398 },
  { key: 'c6', name: 'Gut + Nutrient', fams: ['gut', 'nutrient'], wd: 2.09, aov: 1138 },
  { key: 'c7', name: 'Gut + Hormone + Toxin', fams: ['gut', 'hz', 'toxin'], wd: 1.50, aov: 1274 },
  { key: 'c8', name: 'Foundation + Gut', fams: ['fz', 'gut'], wd: 1.40, aov: 1165 }
];
export const COMBO_FAMS = COMBOS.reduce((a, cb) => { cb.fams.forEach(k => { a[k] = true; }); return a; }, {});
export const inCombos = (k) => bundlePctOf(k) > 0;
export const comboWdKey = (k) => 'cw_' + k;
export const comboWd = (inp, cb) => { const v = inp[comboWdKey(cb.key)]; return v == null ? cb.wd : v; };
export const tierPrice = (inp, n) => n >= 3 ? inp.price3 : (n === 2 ? inp.price2 : inp.price1);
COMBOS.forEach(cb => { DEFAULTS[comboWdKey(cb.key)] = cb.wd; });
export function tierMix(inp) {
  const w = [Math.max(0, inp.tier1), Math.max(0, inp.tier2), Math.max(0, inp.tier3)];
  const tot = w[0] + w[1] + w[2];
  const n = tot > 0 ? w.map(x => x / tot) : [1, 0, 0];
  return { w: n, price: n[0] * inp.price1 + n[1] * inp.price2 + n[2] * inp.price3 };
}

export const money = (v) => !isFinite(v) ? '—' : (v <= 0 ? '$0' : (v >= 1e6 ? '$' + (v / 1e6).toFixed(3) + 'M' : (v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'K' : '$' + Math.round(v).toLocaleString('en-US'))));
export const per = (total, days) => days > 0 ? money(total / days) : '—';
export const share = (v, total) => total > 0 ? ((v / total) * 100).toFixed(1) + '%' : '—';
export const num = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 });
export const parseISO = (s) => { const b = String(s).split('-').map(Number); return new Date(b[0], (b[1] || 1) - 1, b[2] || 1); };
export const fmtDate = (d) => MON[d.getMonth()] + '. ' + d.getDate();
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function countDays(from, to) {
  let days = 0, weekdays = 0;
  for (let d = new Date(from); d <= to; d = addDays(d, 1)) {
    days++;
    const w = d.getDay();
    if (w !== 0 && w !== 6) weekdays++;
  }
  return { days: days, weekdays: weekdays, wknd: days - weekdays };
}

export function frame(inp) {
  const py = inp.planYear, ahead = !!inp.annualise;
  const rateYear = ahead ? inp.baseYear : py;
  let asOf = parseISO(inp.asOf);
  if (asOf.getFullYear() !== rateYear) asOf = new Date(rateYear, asOf.getMonth(), asOf.getDate());
  const yEnd = new Date(py, 11, 31);
  const elapsed = countDays(new Date(rateYear, 0, 1), asOf);
  const start = ahead ? new Date(py, 0, 1) : addDays(asOf, 1);
  const q = ahead ? 0 : Math.floor(asOf.getMonth() / 3);
  const qEnd = new Date(py, q * 3 + 3, 0);
  const qRem = countDays(start, qEnd);
  const rest = qEnd < yEnd ? countDays(addDays(qEnd, 1), yEnd) : { days: 0, weekdays: 0, wknd: 0 };
  const both = countDays(start, yEnd);
  const wdShare = inp.wdShare / 100;
  const wdRate = elapsed.weekdays > 0 ? inp.achieved * wdShare / elapsed.weekdays : NaN;
  const weRate = elapsed.wknd > 0 ? inp.achieved * (1 - wdShare) / elapsed.wknd : NaN;
  const slowRate = wdRate * inp.slowFactor / 100;
  const mk = (key, label, long, comp, c, slow, s, e) => ({
    key: key, label: label, long: long, comp: comp, startDate: s, endDate: e,
    days: c.days, weekdays: c.weekdays, wknd: c.wknd, slow: Math.min(slow, c.weekdays)
  });
  return {
    asOf: asOf, elapsed: elapsed, wdRate: wdRate, weRate: weRate, slowRate: slowRate, wdShare: wdShare,
    ahead: ahead, rateYear: rateYear, achievedInPlan: ahead ? 0 : inp.achieved,
    periods: (function () {
      const ps = {
        q: mk('q', 'Q' + (q + 1) + (ahead ? '' : ' remaining'), 'Q' + (q + 1) + (ahead ? '' : ' remaining') + ' (' + fmtDate(start) + ' – ' + fmtDate(qEnd) + ')', inp.compQ, qRem, 0, start, qEnd),
        rest: mk('rest', 'Rest of year', fmtDate(addDays(qEnd, 1)) + ' – Dec. 31', inp.compRest, rest, inp.slowDays, addDays(qEnd, 1), yEnd),
        both: mk('both', ahead ? 'Full year' : 'Both', ahead ? 'Full year ' + py : fmtDate(start) + ' – Dec. 31', inp.compQ + inp.compRest, both, inp.slowDays, start, yEnd)
      };
      if (ahead) {
        for (let i = 1; i < 4; i++) {
          const s = new Date(py, i * 3, 1), e = new Date(py, i * 3 + 3, 0);
          ps['q' + (i + 1)] = mk('q' + (i + 1), 'Q' + (i + 1), 'Q' + (i + 1) + ' (' + fmtDate(s) + ' – ' + fmtDate(e) + ')', 0, countDays(s, e), i === 3 ? inp.slowDays : 0, s, e);
        }
      }
      return ps;
    })()
  };
}

export function units(from, to, k) {
  const c = countDays(from, to);
  return c.weekdays + k * c.wknd;
}

export function baseFrame(inp, fr) {
  fr = fr || { weRate: NaN, wdRate: NaN, asOf: parseISO(inp.asOf) };
  const by = inp.baseYear;
  const k = isFinite(fr.weRate) && isFinite(fr.wdRate) && fr.wdRate > 0 ? fr.weRate / fr.wdRate : 0.1;
  const yr = units(new Date(by, 0, 1), new Date(by, 11, 31), k);
  const partial = inp.annualise ? inp.achieved : inp.baseRev;
  let through = inp.annualise ? fr.asOf : parseISO(inp.baseThrough);
  if (through.getFullYear() !== by) through = new Date(by, through.getMonth(), through.getDate());
  const done = units(new Date(by, 0, 1), through, k);
  const full = inp.annualise && done > 0 ? partial * yr / done : inp.baseRev;
  const partialRev = partial;
  const win = (p) => {
    const s = p.startDate, e = p.endDate;
    return yr > 0 ? full * units(new Date(by, s.getMonth(), s.getDate()), new Date(by, e.getMonth(), e.getDate()), k) / yr : 0;
  };
  return { k: k, through: through, done: done, yr: yr, full: full, win: win, partial: partialRev };
}

export const runProjOf = (fr, p) => {
  const wd = isFinite(fr.wdRate) ? fr.wdRate : 0, we = isFinite(fr.weRate) ? fr.weRate : 0;
  const slowR = isFinite(fr.slowRate) ? fr.slowRate : 0;
  return Math.max(0, p.weekdays - p.slow) * wd + p.slow * slowR + p.wknd * we;
};

export function availKeys(fr) {
  return (fr.ahead ? ['q', 'q2', 'q3', 'q4', 'both'] : ['q', 'rest', 'both'])
    .filter(k => fr.periods[k] && fr.periods[k].days > 0 && (k !== 'both' || fr.ahead || fr.periods.rest.days > 0));
}
export const resolveKey = (fr, key) => availKeys(fr).indexOf(key) >= 0 ? key : availKeys(fr)[0];
export const QS = ['q', 'q2', 'q3', 'q4'];

export function mergePeriods(fr, keys) {
  const ps = keys.map(k => fr.periods[k]).filter(Boolean).sort((a, b) => a.startDate - b.startDate);
  if (ps.length === 1) return ps[0];
  const sum = (f) => ps.reduce((t, p) => t + p[f], 0);
  const contiguous = ps.every((p, i) => i === 0 || Math.round((p.startDate - ps[i - 1].endDate) / 86400000) === 1);
  const names = ps.map(p => p.label);
  return {
    key: keys.join('+'), parts: ps,
    label: ps.length === 4 ? 'Full year' : names.join(' + '),
    long: (ps.length === 4 ? 'Full year' : (contiguous ? names[0] + ' – ' + names[names.length - 1] : names.join(' + '))) + ' (' + fmtDate(ps[0].startDate) + ' – ' + fmtDate(ps[ps.length - 1].endDate) + ')',
    comp: sum('comp'), days: sum('days'), weekdays: sum('weekdays'), wknd: sum('wknd'), slow: sum('slow'),
    startDate: ps[0].startDate, endDate: ps[ps.length - 1].endDate
  };
}

export function activePeriod(fr, st) {
  if (!fr.ahead) return fr.periods[resolveKey(fr, st.period)];
  let sel = (st.qsel && st.qsel.length ? st.qsel : QS).filter(k => fr.periods[k]);
  if (!sel.length) sel = QS;
  return mergePeriods(fr, sel);
}

export function qnaFor(inp) {
  const fr = frame(inp);
  const st = { period: 'both', qsel: QS };
  const pl = planOf(inp, fr, 'runrate', st);
  const p = activePeriod(fr, st);
  const wd = Math.max(0, p.weekdays - p.slow);
  const gap = Math.max(0, pl.pTarget - pl.base);
  const mix = tierMix(inp);
  const bps = mix.w[0] / 1 + mix.w[1] / 2 + mix.w[2] / 3;
  const rps = mix.w[0] * inp.price1 / 1 + mix.w[1] * inp.price2 / 2 + mix.w[2] * inp.price3 / 3;
  let zoomOrd = 0, ownBundles = 0, ownRev = 0;
  PRODUCTS.forEach(x => {
    const sh = famShare(inp, x), bo = famBase(inp, x) * sh;
    if (isSelfBundle(x.key)) { ownBundles += bo; ownRev += bo * famVal(inp, x); } else { zoomOrd += bo; }
  });
  // the solved shape puts 40% of bundle growth in own bundles and 30/15/15 across zoomer sizes,
  // so price per bundle is blended on those weights — the same basis the bundle card reports
  const ownVal = ownBundles > 0 ? ownRev / ownBundles : 0;
  const zoomAvg = bps > 0 ? rps / bps : 0;
  const avgBundle = 0.60 * zoomAvg + 0.40 * ownVal;
  let sw = 0, swv = 0, totalWd = 0;
  PRODUCTS.forEach(x => {
    const sh = famShare(inp, x), b = famBase(inp, x);
    totalWd += b;
    if (sh >= 1) return;
    const sb = b * (1 - sh);
    sw += sb; swv += sb * famVal(inp, x);
  });
  const avgStand = sw > 0 ? swv / sw : 0;
  const premium = avgBundle - avgStand;
  const perWd = wd > 0 ? gap / wd : 0;
  const lose = (n) => wd - n > 0 ? gap / (wd - n) : 0;
  return {
    year: inp.planYear, target: pl.baseFull * (1 + inp.growth / 100), growth: inp.growth,
    gap: gap, weekdays: wd, ahead: fr.ahead, perWd: perWd,
    avgBundle: avgBundle, avgStand: avgStand, premium: premium,
    ordersStand: avgStand > 0 ? 1e6 / avgStand : 0,
    ordersBundle: avgBundle > 0 ? 1e6 / avgBundle : 0,
    savedOnGap: avgStand > 0 && avgBundle > 0 ? gap / avgStand - gap / avgBundle : 0,
    pointValue: totalWd * wd * 0.01 * premium,
    backHalf: wd > 0 ? gap * 0.4 / Math.max(1, Math.round(wd / 2)) : 0,
    lose1: lose(1), lose5: lose(5),
    paceRev: pl.base, shortfall: gap, ahead10: wd > 0 ? gap / wd * 0.9 : 0,
    backEnd: wd > 0 ? gap / Math.max(1, Math.round(wd * 0.35)) : 0,
    backEndDays: Math.max(1, Math.round(wd * 0.35)),
    frontHalf: wd > 0 ? gap * 0.6 / Math.max(1, Math.round(wd * 0.5)) : 0,
    halfDays: Math.max(1, Math.round(wd * 0.5)),
    perDayLift: pl.base > 0 && wd > 0 ? (gap / wd) / (pl.base / wd) * 100 : 0,
    lose1Pct: perWd > 0 ? (lose(1) / perWd - 1) * 100 : 0,
    lose5Pct: perWd > 0 ? (lose(5) / perWd - 1) * 100 : 0,
    quarterEase: wd > 0 ? gap * 0.25 : 0
  };
}

export function planOf(inp, fr, baseline, st) {
  const p = activePeriod(fr, st);
  const bf = baseFrame(inp, fr);
  const remainingTarget = bf.full * (1 + inp.growth / 100) - fr.achievedInPlan;
  const bothComp = (inp.annualise || fr.ahead) ? bf.win(fr.periods.both) : fr.periods.both.comp;
  const req = bothComp > 0 ? Math.max(0, (remainingTarget - bothComp) / bothComp) : 0;
  const comp = (inp.annualise || fr.ahead) ? (p.parts ? p.parts.reduce((t, x) => t + bf.win(x), 0) : bf.win(p)) : p.comp;
  const pTarget = comp * (1 + req);
  const base = baseline === 'runrate' ? runProjOf(fr, p) : comp;
  const ratio = base > 0 ? Math.max(0, (pTarget - base) / base) : 0;
  return { remainingTarget: remainingTarget, req: req, pTarget: pTarget, base: base, ratio: ratio, comp: comp, baseFull: bf.full, bf: bf, p: p };
}


export function solveTo(state, pct) {
    const inp = state.inp;
    const fr = frame(inp);
    const p = activePeriod(fr, state);
    const eff = { days: p.days, weekdays: Math.max(0, p.weekdays - p.slow) };
    const pl = planOf(inp, fr, state.baseline, state);
    const gapAll = Math.max(0, pl.pTarget - pl.base);
    const need = gapAll * pct;
    // shares are of the WHOLE gap, so they read straight off the engine cards
    const SHARE = { bundle: 0.45, products: 0.47, funnel: 0.07 };
    const W = { own: 0.40, t1: 0.30, t2: 0.15, t3: 0.15 };
    const MED = { o1: 550, o2: 800, o3: 800 };
    // Gut and Toxin get a heavier standalone increase; Total Tox reaches the top three on volume alone
    const LEAD = { gut: 1.6, toxin: 1.6 };
    const leadOf = (k) => LEAD[k] || 1;

    // tier weights so zoomer bundles split 30 / 15 / 15 — a two-zoomer bundle consumes two orders
    const raw = [W.t1, W.t2, W.t3].map((w, k) => w * (k + 1));
    const rawSum = raw.reduce((a, b) => a + b, 0);
    const tiers = raw.map(r => r / rawSum * 100);
    const wNew = tiers.map(t => t / 100);
    const nextInp = Object.assign({}, inp, {
      tier1: Math.round(tiers[0] * 10) / 10, tier2: Math.round(tiers[1] * 10) / 10, tier3: Math.round(tiers[2] * 10) / 10
    });

    // bundle bases in BUNDLES, using the weights this solve writes
    let ownB = 0, zoomOrders = 0;
    PRODUCTS.forEach(x => {
      const b = famBase(inp, x) * eff.weekdays, sh = famShare(inp, x);
      if (isSelfBundle(x.key)) ownB += b * sh; else zoomOrders += b * sh;
    });
    const zoomB = wNew.reduce((t, w, k) => t + zoomOrders * w / (k + 1), 0);
    const totalB = ownB + zoomB;
    // unit shape: one bundle of growth, distributed 40 / 60 across own and zoomer
    const shOwn = ownB > 0 ? totalB * W.own / ownB : 0;
    const shZoom = zoomB > 0 ? totalB * (W.t1 + W.t2 + W.t3) / zoomB : 0;

    const su = {}, bu = {};
    let leadRates = null;
    const evalAt = (m, sv, fv) => {
      PRODUCTS.forEach(x => {
        bu[x.key] = (isSelfBundle(x.key) ? shOwn : shZoom) * m * 100;
        su[x.key] = sv * leadOf(x.key);
      });
      return compute(state, nextInp, eff, false, { su: su, bu: bu, u: { bundle: 0, products: sv }, f: { o1: fv, o2: fv, o3: fv }, med: MED });
    };
    const solve = (target, get, lo0, hi0) => {
      let lo = lo0, hi = hi0;
      if (get(hi) < target) return hi;
      for (let n = 0; n < 60; n++) { const mid = (lo + hi) / 2; if (get(mid) < target) lo = mid; else hi = mid; }
      return hi;
    };
    const on = state.on;
    const mB = on.bundle ? solve(gapAll * SHARE.bundle, (m) => evalAt(m, 0, 0).bundle.rev, 0, 8) : 0;
    const rF = on.funnel ? solve(gapAll * SHARE.funnel, (v) => evalAt(mB, 0, v).funnel.rev, 0, 400) : 0;
    const remaining = need - (on.bundle ? evalAt(mB, 0, 0).bundle.rev : 0) - (on.funnel ? evalAt(mB, 0, rF).funnel.rev : 0);
    let rS = on.products ? solve(Math.max(0, remaining), (v) => evalAt(mB, v, 0).products.rev, 0, 600) : 0;

    // Toxin should sit 2 points of gap below Total Tox; give it its own rate and rescale the rest
    if (on.products) {
      const famAt = (v, tv) => {
        PRODUCTS.forEach(x => {
          bu[x.key] = (isSelfBundle(x.key) ? shOwn : shZoom) * mB * 100;
          su[x.key] = x.key === 'toxin' ? tv : v * leadOf(x.key);
        });
        return compute(state, nextInp, eff, false, { su: su, bu: bu, u: { bundle: 0, products: v }, f: { o1: rF, o2: rF, o3: rF }, med: MED });
      };
      const cur = famAt(rS, rS * leadOf('toxin'));
      const ttoxRev = (cur.products.fam.find(x => x.key === 'ttox') || {}).contribRev || 0;
      const wantToxin = Math.max(0, ttoxRev - gapAll * 0.02);
      const rT = solve(wantToxin, (tv) => {
        const f = famAt(rS, tv).products.fam.find(x => x.key === 'toxin');
        return f ? f.contribRev : 0;
      }, 0, 900);
      // hold engine 02's total: rescale every non-Toxin family
      const rest = solve(gapAll * SHARE.products, (v) => famAt(v, rT).products.rev, 0, 900);
      leadRates = { base: rest, toxin: rT };
      rS = rest;
    }

    const finalSu = PRODUCTS.reduce((a2, x) => {
      a2[x.key] = leadRates && x.key === 'toxin' ? leadRates.toxin : rS * leadOf(x.key);
      return a2;
    }, {});
    PRODUCTS.forEach(x => { su[x.key] = finalSu[x.key]; bu[x.key] = (isSelfBundle(x.key) ? shOwn : shZoom) * mB * 100; });
    const c = compute(state, nextInp, eff, false, { su: su, bu: bu, u: { bundle: 0, products: rS }, f: { o1: rF, o2: rF, o3: rF }, med: MED });
    return {
      ...state,
      inp: nextInp, med: MED,
      su: PRODUCTS.reduce((a, x) => { a[x.key] = Math.round(finalSu[x.key] * 100) / 100; return a; }, {}),
      bu: PRODUCTS.reduce((a, x) => { a[x.key] = Math.round((isSelfBundle(x.key) ? shOwn : shZoom) * mB * 10000) / 100; return a; }, {}),
      u: { bundle: c.bundle.derivedUp, products: c.products.blended },
      f: { o1: Math.round(rF * 100) / 100, o2: Math.round(rF * 100) / 100, o3: Math.round(rF * 100) / 100 }
    };
}

export function compute(state, inp, eff, perDay, ov) {
    const pd = (v) => perDay && eff.weekdays > 0 ? v / eff.weekdays : v;
    const nfmt = (v) => num(perDay ? pd(v) : v);
    const sgn = (v, t) => (v >= 0 ? '+' : '\u2212') + String(t).replace(/^[-\u2212]/, '');
    const snum = (v, d) => sgn(v, num(Math.abs(v), d));
    const snfmt = (v) => sgn(v, nfmt(Math.abs(v)));
    const spct = (v, d) => sgn(v, (Math.round(Math.abs(v) * Math.pow(10, d || 2)) / Math.pow(10, d || 2)).toFixed(d || 2)) + '%';
    const nfmt2 = (v) => perDay ? num(pd(v), 2) : num(v);
    const rfmt = (v) => perDay && eff.weekdays > 0 ? money(v / eff.weekdays) + ' / wkdy' : money(v);
    const u = (ov && ov.u) || state.u, f = (ov && ov.f) || state.f, med = (ov && ov.med) || state.med, aov = state.aov;
    const m1 = med.o1, m2 = med.o2, m3 = med.o3;
    const bU = u.bundle / 100;
    const su = (ov && ov.su) || state.su || {}, bu = (ov && ov.bu) || state.bu || {}, pon = state.pon;
    const n1 = f.o1 / 100, n2 = f.o2 / 100, n3 = f.o3 / 100;
    const R1 = inp.signups > 0 ? inp.o1 / inp.signups : 0;
    const R2 = inp.o1 > 0 ? inp.o2 / inp.o1 : 0;
    const R3 = inp.o2 > 0 ? inp.o3 / inp.o2 : 0;
    const bundleBase = (inp.bundleDays > 0 ? inp.bundleOrders / inp.bundleDays : 0) * eff.days;
    const signups = (inp.funnelDays > 0 ? inp.signups / inp.funnelDays : 0) * eff.days;
    const bExtra = bundleBase * bU;
    const dir = 'families';
    const comboUp = (cb) => {
      const ups = cb.fams.map(k => (bu[k] != null ? bu[k] : 0) / 100);
      return ups.reduce((t, v) => t + v, 0) / (ups.length || 1);
    };
    const combos = COMBOS.map(cb => {
      const wd = comboWd(inp, cb), n = cb.fams.length, av = tierPrice(inp, n);
      const live = cb.fams.every(k => pon[k] !== false);
      const orders = eff.weekdays * wd;
      const extra = live ? orders * comboUp(cb) : 0;
      return { key: cb.key, name: cb.name, fams: cb.fams, zoomers: n, wd: wd, aov: av, live: live, orders: orders, extra: extra, rev: extra * av,
        slots: orders * n, slotsExtra: extra * n };
    });
    const comboRev = combos.reduce((t, x) => t + x.rev, 0);
    const comboExtra = combos.reduce((t, x) => t + x.extra, 0);
    const comboWdTotal = combos.reduce((t, x) => t + x.wd, 0);
    const comboOrders = combos.reduce((t, x) => t + x.orders, 0);
    const comboSlots = combos.reduce((t, x) => t + x.slots, 0);
    const comboSlotsExtra = combos.reduce((t, x) => t + x.slotsExtra, 0);
    const comboZoomers = comboWdTotal > 0 ? combos.reduce((t, x) => t + x.wd * x.zoomers, 0) / comboWdTotal : 0;
    const comboAovAvg = comboWdTotal > 0 ? combos.reduce((t, x) => t + x.wd * x.aov, 0) / comboWdTotal : 0;
    const fam = PRODUCTS.map(x => {
      const active = pon[x.key] !== false, member = famShare(inp, x) > 0;
      const bs = famBase(inp, x), vl = famVal(inp, x), sh0 = famShare(inp, x);
      const sUp = (su[x.key] != null ? su[x.key] : 0) / 100;
      const bUp = (bu[x.key] != null ? bu[x.key] : 0) / 100;
      const sBase = eff.weekdays * bs * (1 - sh0), bBase = eff.weekdays * bs * sh0;
      const sExtra = active ? sBase * sUp : 0, bExtra = active ? bBase * bUp : 0;
      const mixable = sBase > 0 && bBase > 0;
      const totalBase = sBase + bBase, totalNow = totalBase + sExtra + bExtra;
      return { key: x.key, name: x.name, base: bs, value: vl, share0: sh0, member: member, active: active, mixable: mixable, hasStandalone: sBase > 0, hasBundled: bBase > 0,
        sUp: sUp, bUp: bUp, sBase: sBase, bBase: bBase, sExtra: sExtra, bExtra: bExtra,
        orders: sBase, extra: sExtra, rev: sExtra * vl,
        totalBase: totalBase, totalExtra: sExtra + bExtra,
        shareNow: totalNow > 0 ? (bBase + bExtra) / totalNow : 0,
        up: totalBase > 0 ? (sExtra + bExtra) / totalBase : 0,
        perDay: eff.weekdays > 0 ? (sExtra + bExtra) / eff.weekdays : 0,
        sPerDay: eff.weekdays > 0 ? sExtra / eff.weekdays : 0,
        bPerDay: eff.weekdays > 0 ? bExtra / eff.weekdays : 0 };
    });
    const mix = tierMix(inp);
    // each family's bundled volume splits by its own observed 1Z / 2Z / 3Z / other mix
    const TIERDEF = [
      { key: 't1', n: 1, label: '1-zoomer', price: (i) => i.price1, z: () => 1 },
      { key: 't2', n: 2, label: '2-zoomer', price: (i) => i.price2, z: () => 2 },
      { key: 't3', n: 3, label: '3-zoomer', price: (i) => i.price3, z: () => 3 }
    ];
    fam.forEach(x => {
      if (isSelfBundle(x.key)) {
        x.self = true;
        x.tiers = [{ n: 0, label: 'Own bundle', w: 1, z: 1, price: x.value,
          slotsBase: x.bBase, slotsExtra: x.bExtra, bundlesBase: x.bBase, bundlesExtra: x.bExtra }];
        return;
      }
      x.self = false;
      x.tiers = TIERDEF.map((t, ti) => {
        const w = mix.w[ti];
        const z = t.z(inp), price = t.price(inp);
        const slotsBase = x.bBase * w, slotsExtra2 = x.bExtra * w;
        return { n: t.n, label: t.label, w: w, z: z, price: price,
          slotsBase: slotsBase, slotsExtra: slotsExtra2,
          bundlesBase: slotsBase / z, bundlesExtra: slotsExtra2 / z };
      });
    });
    const slots = fam.reduce((t, x) => t + (x.active ? x.bBase : 0), 0);
    const slotsExtra = fam.reduce((t, x) => t + x.bExtra, 0);
    const bundlesBase = fam.reduce((t, x) => t + (x.active ? x.tiers.reduce((a, r) => a + r.bundlesBase, 0) : 0), 0);
    const bundlesExtra = fam.reduce((t, x) => t + x.tiers.reduce((a, r) => a + r.bundlesExtra, 0), 0);
    const bundleUp = slots > 0 ? slotsExtra / slots * 100 : 0;
    const bundleRev = fam.reduce((t, x) => t + x.tiers.reduce((a, r) => a + r.bundlesExtra * r.price, 0), 0);
    const slotsPerBundle = bundlesBase > 0 ? slots / bundlesBase : 0;
    const avgBundlePrice = bundlesExtra > 0 ? bundleRev / bundlesExtra : 0;
    const revPerSlot = slotsExtra > 0 ? bundleRev / slotsExtra : 0;
    const perBundle = revPerSlot;
    fam.forEach(x => {
      x.bundlesBaseFam = x.tiers.reduce((a, r) => a + r.bundlesBase, 0);
      x.bundlesExtraFam = x.tiers.reduce((a, r) => a + r.bundlesExtra, 0);
      x.orders = x.sBase;
      x.rev = x.sExtra * x.value;
      x.totalBase = x.sBase + x.bBase;
      x.totalExtra = x.sExtra + x.bExtra;
      x.up = x.totalBase > 0 ? x.totalExtra / x.totalBase : 0;
      x.perDay = eff.weekdays > 0 ? x.totalExtra / eff.weekdays : 0;
      x.paceBase = eff.weekdays > 0 ? x.totalBase / eff.weekdays : 0;
      x.sPerDay = eff.weekdays > 0 ? x.sExtra / eff.weekdays : 0;
      x.bPerDay = eff.weekdays > 0 ? x.bundlesExtraFam / eff.weekdays : 0;
      x.contribRev = x.share0 >= 1 ? x.bExtra * x.value : x.rev;
      x.shareTarget = x.totalBase + x.totalExtra > 0 ? (x.bBase + x.bExtra) / (x.totalBase + x.totalExtra) : 0;
    });
    const zoomFam = fam.filter(x => !x.self);
    const selfFam = fam.filter(x => x.self);
    const selfSlots = selfFam.reduce((t, x) => t + (x.active ? x.bBase : 0), 0);
    const selfSlotsExtra = selfFam.reduce((t, x) => t + x.bExtra, 0);
    const selfRev = selfFam.reduce((t, x) => t + x.bExtra * x.value, 0);
    const tierTotals = [0, 1, 2].map(i => zoomFam.reduce((acc, x) => {
      const r = x.tiers[i];
      return { n: r.n, label: r.label, price: r.price, w: r.w,
        bundlesBase: acc.bundlesBase + (x.active ? r.bundlesBase : 0),
        bundlesExtra: acc.bundlesExtra + r.bundlesExtra,
        slotsExtra: (acc.slotsExtra || 0) + r.slotsExtra,
        rev: acc.rev + r.bundlesExtra * r.price };
    }, { bundlesBase: 0, bundlesExtra: 0, slotsExtra: 0, rev: 0 }))
      .concat([{ n: 0, label: 'Own bundles', price: 0, w: 0, bundlesBase: selfSlots, bundlesExtra: selfSlotsExtra, slotsExtra: selfSlotsExtra, rev: selfRev, self: true }]);
    tierTotals.forEach(t => { const tb = tierTotals.reduce((a, r) => a + r.bundlesExtra, 0); t.pct = tb > 0 ? t.bundlesExtra / tb : 0; t.pctLabel = (t.pct * 100).toFixed(1) + '% of bundles' + (t.self ? ' · Total Tox, Food Bundle, Food Bundle DBS' : ''); });
    const famRev = fam.reduce((t, x) => t + x.rev, 0);
    const famExtra = fam.reduce((t, x) => t + x.extra, 0);
    const famPricedExtra = fam.reduce((t, x) => t + x.sExtra, 0);
    const famOwnWd = eff.weekdays > 0 ? fam.reduce((t, x) => t + x.sBase, 0) / eff.weekdays : 0;
    const famBundledWd = eff.weekdays > 0 ? fam.reduce((t, x) => t + x.bundlesBaseFam, 0) / eff.weekdays : 0;
    const famBaseTotal = fam.reduce((t, x) => t + x.paceBase, 0);
    const famOwnTotal = fam.reduce((t, x) => t + x.sBase, 0);
    const famW = fam.reduce((t, x) => t + (x.active ? x.sBase * x.value : 0), 0);
    const famBlend = famW > 0 ? fam.reduce((t, x) => t + (x.active && x.sBase > 0 ? (x.sExtra / x.sBase) * x.sBase * x.value : 0), 0) / famW * 100 : 0;
    const cap = (r, n) => Math.min(1, r * (1 + n));
    const T1 = cap(R1, n1), T2 = cap(R2, n2), T3 = cap(R3, n3);
    const o1b = signups * R1, o2b = o1b * R2, o3b = o2b * R3;
    const o1t = signups * T1, o2t = o1t * T2, o3t = o2t * T3;
    const w1 = o1b * m1, w2 = o2b * m2, w3 = o3b * m3;
    const wsum = w1 + w2 + w3;
    const blended = wsum > 0 ? (f.o1 * w1 + f.o2 * w2 + f.o3 * w3) / wsum : 0;
    return {
      bundle: { rev: bundleRev, derivedUp: bundleUp, bundlesExtra: bundlesExtra, bundlesBase: bundlesBase, mix: mix, mixLabel: mix.w.map(w => (w * 100).toFixed(0) + '%').join(' / '), bundleMixLabel: (() => { const b2 = mix.w.map((w, k) => w / (k + 1)); const t = b2.reduce((x, y) => x + y, 0); return t > 0 ? b2.map(v => (v / t * 100).toFixed(0) + '%').join(' / ') : '—'; })(), slots: slots, slotsExtra: slotsExtra, perBundle: perBundle, avgPrice: avgBundlePrice, slotsPerBundle: slotsPerBundle, dir: dir, combos: combos,
        tierTotals: tierTotals,
rows: [
        { label: perDay ? 'Bundles at current pace / weekday' : 'Bundles at current pace', value: nfmt(bundlesBase), sub: 'from ' + nfmt(slots) + ' bundled orders at ' + slotsPerBundle.toFixed(2) + ' each' },
        { label: perDay ? 'Target bundles / weekday' : 'Target bundles', value: nfmt(bundlesBase + bundlesExtra), sub: 'from ' + nfmt(slots + slotsExtra) + ' bundled orders' },
        { label: perDay ? 'Incremental bundles / weekday' : 'Incremental bundles', value: snfmt(bundlesExtra), sub: 'from ' + snfmt(slotsExtra) + ' bundled orders across the families — ' + slotsPerBundle.toFixed(2) + ' share one bundle' },
        { label: 'Average bundle price', value: '$' + num(avgBundlePrice), sub: '$' + num(revPerSlot) + ' per bundled order' }
      ]},
      products: { rev: famRev, blended: famBlend, fam: fam, extraOrders: famPricedExtra, ownTotal: famOwnTotal, baseTotal: famBaseTotal, dir: dir, comboWdTotal: comboWdTotal, slotsWd: eff.weekdays > 0 ? comboSlots / eff.weekdays : 0, rows: [
        { label: perDay ? 'Standalone orders at current pace / weekday' : 'Standalone orders at current pace', value: nfmt(famOwnTotal), sub: num(famOwnWd, 1) + ' per weekday, ' + (famBaseTotal > 0 ? (famOwnWd / famBaseTotal * 100).toFixed(1) : '0') + '% of all family orders' },
        { label: perDay ? 'Target standalone / weekday' : 'Target standalone orders', value: nfmt(famOwnTotal + famPricedExtra), sub: num(famOwnWd * (1 + famBlend / 100), 1) + ' per weekday at ' + spct(famBlend) + ' weighted' },
        { label: perDay ? 'Standalone extra / weekday' : 'Standalone extra orders', value: snum(perDay && eff.weekdays > 0 ? famPricedExtra / eff.weekdays : famPricedExtra), sub: 'across ' + PRODUCTS.filter(x => famShare(inp, x) < 1).length + ' families that sell standalone' },
        { label: 'Average standalone order value', value: '$' + num(famOwnTotal > 0 ? fam.reduce((t, x) => t + x.sBase * x.value, 0) / famOwnTotal : 0), sub: 'weighted by current standalone volume' }
      ]},
      funnel: { rev: (o1t - o1b) * m1 + (o2t - o2b) * m2 + (o3t - o3b) * m3, blended: blended, extraOrders: (o1t - o1b) + (o2t - o2b) + (o3t - o3b), baseOrders: o1b + o2b + o3b, rows: [
        { label: perDay ? 'Signups / weekday at current pace' : 'Signups, ' + eff.days + ' calendar days at current pace', value: nfmt(signups), sub: '' },
        { label: '1st order', sub: (R1 * 100).toFixed(1) + '% → ' + (T1 * 100).toFixed(1) + '%', value: nfmt(o1b) + ' → ' + nfmt(o1t) + '  (+' + nfmt(o1t - o1b) + ')' },
        { label: '2nd order', sub: (R2 * 100).toFixed(1) + '% → ' + (T2 * 100).toFixed(1) + '%', value: nfmt(o2b) + ' → ' + nfmt(o2t) + '  (+' + nfmt(o2t - o2b) + ')' },
        { label: '3rd order', sub: (R3 * 100).toFixed(1) + '% → ' + (T3 * 100).toFixed(1) + '%', value: nfmt(o3b) + ' → ' + nfmt(o3t) + '  (+' + nfmt(o3t - o3b) + ')' }
      ], stages: [
        { key: 'o1', label: 'Signup → 1st order', value: f.o1, med: m1 },
        { key: 'o2', label: '1st → 2nd order', value: f.o2, med: m2 },
        { key: 'o3', label: '2nd → 3rd order', value: f.o3, med: m3 }
      ]}
    };
  }

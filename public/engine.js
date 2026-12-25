// Black-Scholes-Merton pricing, position Greeks and the "misbehaviour" detector.
// Leg: { q: signed quantity, t: 'C' | 'P' | 'S' (shares), k: strike, d: days to expiry at entry }
// Optional leg.v is that leg's own implied volatility at entry; it moves in step with the market level.
// Market m: { iv, r, q, base: iv at entry, mult: units per contract (100), fut: true for options on
// futures, S0: entry price }. Futures use Black-76, which is this formula with q = r.
// Position Greeks are in dollars for whole contracts.
(function (root) {
  const YEAR = 365, size = m => m.mult || 100;
  const pdf = x => Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);

  // Cumulative normal, Hart/West algorithm (double precision)
  function cdf(x) {
    const a = Math.abs(x);
    let p;
    if (a > 37) p = 0;
    else {
      const e = Math.exp(-(a * a) / 2);
      if (a < 7.07106781186547) {
        const n = ((((((0.0352624965998911 * a + 0.700383064443688) * a + 6.37396220353165) * a + 33.912866078383) * a + 112.079291497871) * a + 221.213596169931) * a + 220.206867912376);
        const m = (((((((0.0883883476483184 * a + 1.75566716318264) * a + 16.064177579207) * a + 86.7807322029461) * a + 296.564248779674) * a + 637.333633378831) * a + 793.826512519948) * a + 440.413735824752);
        p = e * n / m;
      } else p = e / (a + 1 / (a + 2 / (a + 3 / (a + 4 / (a + 0.65))))) / 2.506628274631;
    }
    return x > 0 ? 1 - p : p;
  }

  // One option, per share. theta and charm per calendar day; vega, rho, vanna, vomma per 1 point.
  function option(type, S, K, T, r, q, v) {
    const c = type === 'C';
    if (T <= 0) {
      const itm = c ? S > K : S < K;
      return { price: Math.max(0, c ? S - K : K - S), delta: itm ? (c ? 1 : -1) : 0, gamma: 0, theta: 0, vega: 0, rho: 0, vanna: 0, charm: 0, vomma: 0 };
    }
    const sT = Math.sqrt(T), d1 = (Math.log(S / K) + (r - q + v * v / 2) * T) / (v * sT), d2 = d1 - v * sT;
    const eq = Math.exp(-q * T), er = Math.exp(-r * T), n = pdf(d1), s = c ? 1 : -1;
    const N1 = cdf(s * d1), N2 = cdf(s * d2);
    const vega = S * eq * n * sT;
    const dd1 = (2 * (r - q) * T - d2 * v * sT) / (2 * T * v * sT);
    return {
      price: s * (S * eq * N1 - K * er * N2),
      delta: s * eq * N1,
      gamma: eq * n / (S * v * sT),
      theta: (-S * eq * n * v / (2 * sT) - s * r * K * er * N2 + s * q * S * eq * N1) / YEAR,
      vega: vega / 100,
      rho: s * K * T * er * N2 / 100,
      vanna: -eq * n * d2 / v / 100,
      charm: -(-s * q * eq * N1 + eq * n * dd1) / YEAR,
      vomma: vega * d1 * d2 / v / 1e4
    };
  }
  const STOCK = { delta: 1, gamma: 0, theta: 0, vega: 0, rho: 0, vanna: 0, charm: 0, vomma: 0 };

  function legAt(leg, S, day, m) {
    if (leg.t === 'S') return Object.assign({ price: m.fut ? S - m.S0 : S }, STOCK);   // a future costs nothing to open
    const v = leg.v == null ? m.iv : leg.v + m.iv - (m.base == null ? m.iv : m.base), T = (leg.d - day) / YEAR;
    const o = option(leg.t, S, leg.k, T, m.r, m.fut ? m.r : m.q, Math.max(0.03, v));
    if (m.fut) o.rho = -Math.max(0, T) * o.price / 100;   // the futures price already holds the carry, so rates only discount
    return o;
  }
  function position(legs, S, day, m) {
    const o = { price: 0, delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0, vanna: 0, charm: 0, vomma: 0 };
    for (const l of legs) { const g = legAt(l, S, day, m); for (const k in o) o[k] += g[k] * l.q * size(m); }
    return o;
  }
  const front = legs => { const d = legs.filter(l => l.t !== 'S').map(l => l.d); return d.length ? Math.min(...d) : 30; };
  const multi = legs => new Set(legs.filter(l => l.t !== 'S').map(l => l.d)).size > 1;

  function range(legs, S, iv) {
    const w = Math.max(2.6 * iv * Math.sqrt(front(legs) / YEAR), 0.1), ks = legs.filter(l => l.t !== 'S').map(l => l.k);
    return [Math.min(S * Math.exp(-w), ...ks.map(k => k * 0.97)), Math.max(S * Math.exp(w), ...ks.map(k => k * 1.03))];
  }
  const grid = (a, b, n) => Array.from({ length: n }, (_, i) => a + (b - a) * i / (n - 1));

  // Entry cost, extremes, breakevens and model chance of profit at the first expiry
  function summary(legs, S, m) {
    const F = front(legs), cost = position(legs, S, 0, m).price;
    const pl = x => position(legs, x, F, m).price - cost;
    const xs = grid(S / 1e4, S * 4, 1601).concat(legs.filter(l => l.t !== 'S').map(l => l.k)).sort((a, b) => a - b);
    const ys = xs.map(pl), slope = legs.reduce((a, l) => a + (l.t === 'P' ? 0 : l.q), 0);
    const be = [];
    for (let i = 1; i < xs.length; i++) if ((ys[i - 1] < 0) !== (ys[i] < 0)) {
      let a = xs[i - 1], b = xs[i]; const up = ys[i] >= 0;
      for (let j = 0; j < 40; j++) { const c = (a + b) / 2; (pl(c) >= 0) === up ? b = c : a = c; }
      be.push((a + b) / 2);
    }
    const T = F / YEAR, P = x => x === Infinity ? 1 : x <= 0 ? 0 : cdf((Math.log(x / S) - (m.r - (m.fut ? m.r : m.q) - m.iv * m.iv / 2) * T) / (m.iv * Math.sqrt(T)));
    const cuts = [0, ...be, Infinity]; let pop = 0;
    for (let i = 1; i < cuts.length; i++) {
      const mid = cuts[i] === Infinity ? (cuts[i - 1] || S) * 1.5 : (cuts[i] + cuts[i - 1]) / 2;
      if (pl(mid) > 0) pop += P(cuts[i]) - P(cuts[i - 1]);
    }
    return { cost, be, pop, max: slope > 0 ? Infinity : Math.max(...ys), min: slope < 0 ? -Infinity : Math.min(...ys) };
  }

  // Exposure smaller than this is treated as none (float noise on synthetics)
  const floor = (g, S, m) => size(m) / 100 * ({ delta: 0.5, gamma: 0.02 * 100 / S, theta: 0.02 * S / 100, vega: 0.05 * S / 100, rho: 0.05 * S / 100 })[g];

  // What the Greek promised at entry: its value at the entry price, and its largest size over the range
  function baseline(g, legs, S, m, xs) {
    const ref = position(legs, S, 0, m)[g];
    const peak = Math.max(...xs.map(x => Math.abs(position(legs, x, 0, m)[g])));
    return { ref, peak, none: peak < floor(g, S, m), neutral: Math.abs(ref) < 0.12 * peak };
  }
  // '' steady | spike: over 2x entry-day peak | flip: opposite sign to entry | drift: began near zero, now large
  function judge(v, b) {
    if (b.none) return '';
    if (Math.abs(v) > 2 * b.peak) return 'spike';
    if (b.neutral) return Math.abs(v) > 0.5 * b.peak ? 'drift' : '';
    return v * b.ref < 0 && Math.abs(v) > 0.08 * b.peak ? 'flip' : '';
  }
  function zones(xs, ys, b) {
    const out = [];
    xs.forEach((x, i) => {
      const k = judge(ys[i], b), z = out[out.length - 1];
      if (!k) return;
      if (z && z.kind === k && z.j === i - 1 && ys[i] * z.v > 0) { z.b = x; z.j = i; if (Math.abs(ys[i]) > Math.abs(z.v)) { z.v = ys[i]; z.x = x; } }
      else out.push({ kind: k, a: x, b: x, i, j: i, v: ys[i], x });
    });
    return out;
  }
  // Leg contributing most in the direction of the position's Greek at price x
  function driver(g, legs, x, day, m, sign) {
    let best = null;
    for (const l of legs) { const o = legAt(l, x, day, m), c = o[g] * l.q * size(m) * sign; if (!best || c > best.c) best = { leg: l, c, o }; }
    return best;
  }
  // Implied volatility from a price, by bisection. null when no volatility gives that price.
  function implied(type, price, S, K, T, r, q) {
    const f = v => option(type, S, K, T, r, q, v).price - price;
    let a = 0.01, b = 5;
    if (!(price > 0) || !(T > 0) || f(a) > 0 || f(b) < 0) return null;
    for (let i = 0; i < 60; i++) { const c = (a + b) / 2; f(c) > 0 ? b = c : a = c; }
    return (a + b) / 2;
  }
  const api = { cdf, option, implied, position, legAt, front, multi, range, grid, summary, baseline, judge, zones, driver };
  if (typeof module !== 'undefined') module.exports = api; else root.Engine = api;
})(this);

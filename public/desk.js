// Trading desk model: a desk takes one side of a strategy and hedges it until the first expiry.
// Accounting is self-financing: total = cash + shares + client trade + option hedges, all marked to model.
(function (root) {
  const E = typeof module !== 'undefined' ? require('./engine.js') : root.Engine;
  const OPT_SPREAD = 0.25;   // cost of trading a hedge option, in volatility points
  const SHOCKS = {
    none: { s: 0, v: 0 }, crash: { s: -0.12, v: 12 }, rally: { s: 0.1, v: -3 }, vol: { s: 0, v: 10 }
  };
  function rng(seed) {
    let a = seed >>> 0;
    const u = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  }
  // Days on which the desk looks at the book; long trades use wider steps to stay fast
  function schedule(F) { const step = Math.max(1, Math.ceil(F / 90)), d = []; for (let t = 0; t < F; t += step) d.push(t); d.push(F); return d; }

  function path(days, S0, m, o, z) {
    const S = [S0], iv = [m.iv], hit = o.shock === 'none' ? -1 : Math.max(1, Math.floor(days.length / 2)), k = SHOCKS[o.shock];
    for (let i = 1; i < days.length; i++) {
      const dt = (days[i] - days[i - 1]) / 365;
      S[i] = S[i - 1] * Math.exp((m.r - (m.fut ? m.r : m.q) - o.rv * o.rv / 2) * dt + o.rv * Math.sqrt(dt) * z()) * (i === hit ? 1 + k.s : 1);
      iv[i] = i === hit ? Math.max(0.03, iv[i - 1] + k.v / 100) : iv[i - 1];
    }
    return { S, iv, hit };
  }
  // The desk's side of the client trade. Client shares stay with the client.
  const book = (legs, o) => legs.filter(l => l.t !== 'S').map(l => ({ ...l, q: -l.q * o.side * o.size }));
  const margin = (desk, S, m, o) => desk.reduce((a, l) => a + Math.abs(E.position([l], S, 0, m).vega), 0) * o.edge;

  // Two at-the-money calls, about 30 and 90 days out, sized to cancel gamma and vega
  function cover(desk, S, day, m) {
    const g = E.position(desk, S, day, m), a = { q: 1, t: 'C', k: S, d: day + 30 }, b = { q: 1, t: 'C', k: S, d: day + 90 };
    const A = E.position([a], S, day, m), B = E.position([b], S, day, m), det = A.gamma * B.vega - B.gamma * A.vega;
    a.q = (-g.gamma * B.vega + B.gamma * g.vega) / det; b.q = (-A.gamma * g.vega + A.vega * g.gamma) / det;
    return [a, b];
  }

  function run(legs, S0, m, o, days, p, log) {
    const desk = book(legs, o), n = days.length - 1, at = i => ({ ...m, iv: p.iv[i] });
    const v0 = E.position(desk, S0, 0, m).price, fee = margin(desk, S0, m, o);
    let cash = fee - v0, un = cash, sh = 0, opts = [], costs = 0, lastRoll = 0, lastTrim = 0;
    const why = { margin: fee, delta: 0, gamma: 0, time: 0, vega: 0, costs: 0, other: 0 }, rows = [];
    let prev = null, prevTotal = fee;
    for (let i = 0; i <= n; i++) {
      const S = p.S[i], M = at(i), day = days[i], C = E.position(desk, S, day, M);
      let O = E.position(opts, S, day, M);
      if (i) {
        const dt = (day - days[i - 1]) / 365, grow = Math.exp(m.r * dt) - 1, divs = sh * p.S[i - 1] * (Math.exp((m.fut ? m.r : m.q) * dt) - 1), carry = cash * grow + divs;
        cash += carry; un += un * grow;
        const total = cash + sh * S + C.price + O.price, dS = S - p.S[i - 1], dv = (p.iv[i] - p.iv[i - 1]) * 100;
        const e = { delta: prev.delta * dS, gamma: 0.5 * prev.gamma * dS * dS, time: prev.theta * (day - days[i - 1]) + carry, vega: prev.vega * dv };
        let known = 0; for (const k in e) { why[k] += e[k]; known += e[k]; }
        why.other += total - prevTotal - known;
      }
      const before = C.delta + O.delta + sh; let cost = 0, trade = 0, rolled = false;
      if (i === n) { cost = Math.abs(sh) * S * o.bps / 1e4 + opts.reduce((a, l) => a + Math.abs(E.position([l], S, day, M).vega), 0) * OPT_SPREAD; }
      else if (o.hedge !== 'none') {
        if (o.opt && (i === 0 || (o.hedge !== 'once' && day - lastRoll >= 7))) {
          const next = cover(desk, S, day, M), N = E.position(next, S, day, M);
          cost += [...opts, ...next].reduce((a, l) => a + Math.abs(E.position([l], S, day, M).vega), 0) * OPT_SPREAD;
          cash += O.price - N.price; opts = next; O = N; lastRoll = day; rolled = true;
        }
        const net = C.delta + O.delta + sh, due = i === 0 || o.hedge === 'daily' || (o.hedge === 'weekly' && day - lastTrim >= 7) || (o.hedge === 'band' && Math.abs(net) > 0.05 * (m.mult || 100) * o.size) || (rolled && o.hedge !== 'once');
        if (due) { trade = -net; cash -= trade * S; sh += trade; cost += Math.abs(trade) * S * o.bps / 1e4; lastTrim = day; }
      }
      cash -= cost; costs += cost; why.costs -= cost;
      const total = cash + sh * S + C.price + O.price;
      prev = {}; for (const k of ['delta', 'gamma', 'theta', 'vega', 'rho']) prev[k] = C[k] + O[k] + (k === 'delta' ? sh : 0);
      prevTotal = total;
      if (log) rows.push({ day, S, iv: p.iv[i], C, O, sh, opts, before, trade, rolled, cost, total, bare: un + C.price, net: { ...prev } });
    }
    return { total: prevTotal, bare: un + E.position(desk, p.S[n], days[n], at(n)).price, costs, why, rows, desk, fee, v0 };
  }

  function stats(a) {
    const s = a.slice().sort((x, y) => x - y), mean = a.reduce((x, y) => x + y, 0) / a.length;
    return { mean, sd: Math.sqrt(a.reduce((x, y) => x + (y - mean) ** 2, 0) / a.length), low: s[Math.floor(a.length * 0.05)], all: s };
  }
  function many(legs, S0, m, o, count) {
    const days = schedule(E.front(legs)), z = rng(o.seed * 7919 + 1), H = [], U = [];
    for (let i = 0; i < count; i++) { const r = run(legs, S0, m, o, days, path(days, S0, m, o, z), false); H.push(r.total); U.push(r.bare); }
    return { hedged: stats(H), bare: stats(U) };
  }
  function one(legs, S0, m, o) {
    const days = schedule(E.front(legs)), p = path(days, S0, m, o, rng(o.seed));
    return { ...run(legs, S0, m, o, days, p, true), days, path: p };
  }
  // Instant move in price (fraction) and volatility (points) on one day of the simulated trade
  function stress(sim, i, m, ds, dv) {
    const r = sim.rows[i], M = { ...m, iv: r.iv }, all = sim.desk.concat(r.opts), S = r.S * (1 + ds);
    return E.position(all, S, r.day, { ...M, iv: Math.max(0.03, r.iv + dv / 100) }).price - E.position(all, r.S, r.day, M).price + r.sh * (S - r.S);
  }
  const api = { one, many, run, stress, schedule, SHOCKS };
  if (typeof module !== 'undefined') module.exports = api; else root.Desk = api;
})(this);

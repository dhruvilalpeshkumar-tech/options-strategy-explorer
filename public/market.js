// Reading option chains and price histories, choosing listed strikes, and testing hedges on real prices.
(function (root) {
  const node = typeof module !== 'undefined', E = node ? require('./engine.js') : root.Engine, D = node ? require('./desk.js') : root.Desk;
  const DAY = 864e5, MON = 'janfebmaraprmayjunjulaugsepoctnovdec';

  function dayNo(s) {            // calendar day number, no time zones involved
    s = String(s || '').trim(); let m, y, mo, d;
    if ((m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else if ((m = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/))) [y, mo, d] = [+m[3], +m[1], +m[2]];
    else if ((m = s.match(/([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/)) && MON.includes(m[1].toLowerCase())) [y, mo, d] = [+m[3], MON.indexOf(m[1].toLowerCase()) / 3 + 1, +m[2]];
    else if ((m = s.match(/(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -](\d{2,4})/)) && MON.includes(m[2].toLowerCase())) [y, mo, d] = [+m[3], MON.indexOf(m[2].toLowerCase()) / 3 + 1, +m[1]];
    else if ((m = s.match(/^(20\d{2})(\d{2})(\d{2})$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
    else return null;
    if (y < 100) y += 2000;
    const t = Date.UTC(y, mo - 1, d); return mo % 1 || isNaN(t) ? null : t / DAY;
  }
  const iso = n => new Date(n * DAY).toISOString().slice(0, 10);
  const today = () => { const t = new Date(); return Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / DAY; };
  const num = s => { const m = String(s == null ? '' : s).replace(/[$,\s]/g, '').replace('−', '-').match(/^\(?([+-]?\d*\.?\d+(e[+-]?\d+)?)%?\)?$/i); return m ? +m[1] : null; };
  const vol = s => { const v = num(s); return v == null || v <= 0 ? null : /%/.test(s) || v > 5 ? v / 100 : v; };

  function split(line, sep) {
    const out = []; let cur = '', q = false;
    for (const ch of line) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cur.trim()); cur = ''; } else cur += ch; }
    out.push(cur.trim()); return out;
  }
  const HEAD = {
    strike: /^strike/, exp: /^(expiration|expiry|expire|exp\b|maturity)/, type: /^(type|option.?type|call.?put|put.?call|side|cp.?flag|right)/, bid: /^bid$|^bid.?price/, ask: /^(ask|offer)$|^ask.?price/,
    last: /^(last|last.?sale|last.?price|settle|settlement|mid|mark|premium|price)$/, iv: /^(iv|implied.?vol|imp.?vol|volatility)/, sym: /^(contract|contract.?(name|symbol|id)|option.?symbol|symbol|calls|puts)$/,
    under: /^(underlying|stock|spot|futures?).?(price|last)?$/, quote: /^(quote|trade|data)?.?date$/, close: /^(adj.?close|close|close\/last|price|settle|last)\*{0,2}$/
  };
  const find = (h, k, from = 0, to = h.length) => { for (let i = from; i < to; i++) if (HEAD[k].test(h[i])) return i; return -1; };
  const OCC = /([A-Z.]{1,6})\s*(\d{2})(\d{2})(\d{2})([CP])(\d{8})/;

  // opt: { days, price } typed by the person, used only when the text does not say
  function parse(text, opt = {}) {
    const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
    if (lines.length < 3) throw new Error('That does not look like a table. Include the heading row and the rows under it.');
    let at = -1, sep, h;
    for (let i = 0; i < Math.min(lines.length, 40) && at < 0; i++) for (const s of ['\t', ',', ';']) {
      const c = split(lines[i], s).map(x => x.toLowerCase().replace(/_/g, ' '));
      if (c.length >= 2 && (find(c, 'strike') >= 0 || (find(c, 'quote') >= 0 && find(c, 'close') >= 0))) { at = i; sep = s; h = c; break; }
    }
    if (at < 0) throw new Error('No heading row found. A chain needs a Strike column, and a price history needs Date and Close columns.');
    const rows = lines.slice(at + 1).map(l => split(l, sep)), pre = lines.slice(0, at).join('\n');
    return find(h, 'strike') < 0 ? history(h, rows) : chain(h, rows, pre, opt);
  }
  function history(h, rows) {
    const d = find(h, 'quote'), adj = h.findIndex(x => /^adj/.test(x)), p = adj >= 0 ? adj : find(h, 'close'), v = find(h, 'iv');
    const pts = rows.map(r => [dayNo(r[d]), num(r[p]), v < 0 ? null : vol(r[v])]).filter(r => r[0] != null && r[1] != null).sort((a, b) => a[0] - b[0]).filter((r, i, a) => !i || r[0] !== a[i - 1][0]);
    if (pts.length < 60) throw new Error(`Only ${pts.length} usable days found. The history needs at least 60 daily prices.`);
    const s = { kind: 'history', d: pts.map(r => r[0]), S: pts.map(r => r[1]), iv: pts.map(r => r[2]), observed: v >= 0 };
    if (!s.observed) s.iv = s.S.map((_, i) => realised(s, i - 21, i));
    s.last = s.S[s.S.length - 1]; s.vol = realised(s, s.S.length - 31, s.S.length - 1);
    return s;
  }
  function realised(s, a, b) {
    if (a < 0) return null; let q = 0;
    for (let i = a + 1; i <= b; i++) { if (!(s.S[i] > 0 && s.S[i - 1] > 0)) return null; q += Math.log(s.S[i] / s.S[i - 1]) ** 2; }
    return Math.sqrt(q / Math.max(1, s.d[b] - s.d[a]) * 365);
  }
  function chain(h, rows, pre, opt) {
    const k = find(h, 'strike'), x = find(h, 'exp'), ty = find(h, 'type'), sy = find(h, 'sym'), quotes = [];
    const two = ty < 0 && find(h, 'bid', 0, k) >= 0 && find(h, 'bid', k) >= 0, u = find(h, 'under'), qd = find(h, 'quote');
    const block = (a, b) => ({ bid: find(h, 'bid', a, b), ask: find(h, 'ask', a, b), last: find(h, 'last', a, b), iv: find(h, 'iv', a, b) });
    const sides = two ? [['C', block(0, k)], ['P', block(k + 1, h.length)]] : [[null, block(0, h.length)]];
    const stamp = pre.match(/Date:\s*([A-Za-z]+ \d{1,2},? \d{4}|\d{4}-\d\d-\d\d|\d+\/\d+\/\d+)/i), date = (stamp && dayNo(stamp[1])) || (qd >= 0 && rows.map(r => dayNo(r[qd])).find(v => v != null)) || opt.date || today();
    for (const r of rows) for (const [t0, b] of sides) {
      const occ = sy >= 0 && String(r[sy]).match(OCC), K = num(r[k]) || (occ ? +occ[6] / 1000 : null);
      const t = t0 || (ty >= 0 ? { c: 'C', p: 'P' }[String(r[ty]).trim().toLowerCase()[0]] : occ && occ[5]);
      const e = (x >= 0 && dayNo(r[x])) || (occ && dayNo(`20${occ[2]}-${occ[3]}-${occ[4]}`)) || (opt.days > 0 ? date + Math.round(opt.days) : null);
      const bid = num(r[b.bid]), ask = num(r[b.ask]), last = num(r[b.last]), mid = bid > 0 && ask >= bid ? (bid + ask) / 2 : last;
      if (K > 0 && t && e > date && (mid > 0 || vol(r[b.iv]))) quotes.push({ t, k: K, e, mid: mid > 0 ? mid : null, iv: vol(r[b.iv]) });
      else if (K > 0 && t && e == null) quotes.noExpiry = true;
    }
    if (!quotes.length) throw new Error(quotes.noExpiry ? 'The table has no expiry dates. Fill in "Days to expiry" and load it again.' : ty < 0 && !two && sy < 0 ? 'The table does not say which rows are calls and which are puts. Add a Type column.' : 'No usable option prices found. Each row needs a strike, a future expiry and a price or volatility.');
    const last = pre.match(/Last:\s*\$?([\d,.]+)/i), S = (last && num(last[1])) || (u >= 0 && rows.map(r => num(r[u])).find(v => v > 0)) || opt.price || null;
    const name = (pre.match(/^\W*([\^A-Z][A-Z.\/]{0,6})\b/m) || [])[1] || (sy >= 0 && rows.map(r => String(r[sy]).match(OCC)).filter(Boolean).map(o => o[1])[0]) || '';
    return assemble(quotes, S, date, name);
  }
  function assemble(quotes, S, date, name) {
    const exps = [...new Set(quotes.map(q => q.e))].sort((a, b) => a - b).map(e => {
      const side = t => quotes.filter(q => q.e === e && q.t === t).sort((a, b) => a.k - b.k).map(q => [q.k, q.mid, q.iv]);
      return { d: e - date, date: iso(e), C: side('C'), P: side('P') };
    }).filter(e => e.C.length + e.P.length > 2);
    if (!exps.length) throw new Error('Each expiry needs at least three strikes.');
    return { kind: 'chain', name, S, date: iso(date), exps, count: quotes.length };
  }
  // Reply from the live data server: quotes are [expiry, type, strike, bid, ask, volatility]
  function live(r) {
    const date = dayNo(r.date), quotes = r.quotes.map(([e, t, k, bid, ask, iv]) => ({ t, k, e: dayNo(e), mid: bid > 0 && ask >= bid ? (bid + ask) / 2 : null, iv: iv > 0 ? iv : null })).filter(q => q.e > date && (q.mid || q.iv));
    return {
      chain: quotes.length ? assemble(quotes, r.price, date, r.symbol) : null,
      history: r.history.length >= 60 ? history(['date', 'close'], r.history) : null
    };
  }
  /* ---------- volatility that varies by strike ---------- */
  // One SVI curve per expiry (Gatheral): total variance w = a + d(y - m) + c sqrt((y - m)^2 + s^2), y = log(strike / forward).
  // For a given m and s it is linear in a, d and c, so search over m and s and solve for the rest.
  const sviW = (p, y) => p.a + p.d * (y - p.m) + p.c * Math.hypot(y - p.m, p.s);
  function solve(A, b) {   // small linear system, by elimination
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let i = 0; i < n; i++) {
      let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; if (Math.abs(M[p][i]) < 1e-14) return null; [M[i], M[p]] = [M[p], M[i]];
      for (let j = 0; j < n; j++) if (j !== i) { const f = M[j][i] / M[i][i]; for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  // Density implied by the curve must not go negative, or a butterfly spread would pay for nothing
  function sound(p, lo, hi) {
    for (let i = 0; i <= 40; i++) {
      const y = lo + (hi - lo) * i / 40, h = Math.hypot(y - p.m, p.s), w = sviW(p, y), w1 = p.d + p.c * (y - p.m) / h, w2 = p.c * p.s * p.s / h ** 3;
      if (!(w > 0) || (1 - y * w1 / (2 * w)) ** 2 - w1 * w1 / 4 * (1 / w + 0.25) + w2 / 2 < 0) return false;
    }
    return true;
  }
  function svi(pts) {   // pts: { y, w, g } with weight g
    const ys = pts.map(p => p.y), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.25; let best = null;
    const attempt = (m, s) => {
      const forms = [[() => 1, x => x, (x, z) => z], [() => 1, (x, z) => x + z], [() => 1, (x, z) => z - x], [() => 1]];   // free, then the edges of what is allowed
      for (let f = 0; f < forms.length; f++) {
        const F = forms[f], n = F.length, A = F.map(() => Array(n).fill(0)), b = Array(n).fill(0);
        for (const p of pts) { const x = p.y - m, z = Math.hypot(x, s), v = F.map(u => u(x, z)); for (let i = 0; i < n; i++) { b[i] += p.g * v[i] * p.w; for (let j = 0; j < n; j++) A[i][j] += p.g * v[i] * v[j]; } }
        const q = solve(A, b); if (!q) continue;
        const [a, d, c] = f === 0 ? q : f === 1 ? [q[0], q[1], q[1]] : f === 2 ? [q[0], -q[1], q[1]] : [q[0], 0, 0], P = { a, d, c, m, s };
        if (c < 0 || Math.abs(d) > c + 1e-12 || c + Math.abs(d) > 2) continue;
        const e = pts.reduce((t, p) => t + p.g * (sviW(P, p.y) - p.w) ** 2, 0);
        if ((!best || e < best.e) && sound(P, lo - pad, hi + pad)) best = { ...P, e };
        if (f === 0) break;   // the free fit is allowed, so its edges cannot beat it
      }
    };
    let ms = [lo, hi], ss = [Math.log(0.005), Math.log(1)], n = 12;
    for (let round = 0; round < 6; round++) {
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) attempt(ms[0] + (ms[1] - ms[0]) * i / n, Math.exp(ss[0] + (ss[1] - ss[0]) * j / n));
      if (!best) return null;
      const dm = (ms[1] - ms[0]) / n * 1.5, ds = (ss[1] - ss[0]) / n * 1.5; ms = [best.m - dm, best.m + dm]; ss = [Math.log(best.s) - ds, Math.log(best.s) + ds]; n = 6;
    }
    return best;
  }
  // Fit every expiry of a chain, using the out-of-the-money option at each strike. null if no expiry has enough quotes.
  function smile(ch, m) {
    const fits = [];
    for (const e of ch.exps) {
      const T = e.d / 365, F = m.S * Math.exp((m.r - m.q) * T), pts = [];
      for (const t of ['C', 'P']) for (const [k, mid] of e[t]) {
        if (!mid || (t === 'C') !== (k >= m.S)) continue;
        const v = E.implied(t, mid, m.S, k, T, m.r, m.q); if (!(v > 0.01 && v < 4)) continue;
        pts.push({ k, v, y: Math.log(k / F), w: v * v * T, g: E.option(t, m.S, k, T, m.r, m.q, v).vega / (2 * v * T) ** 2 });
      }
      if (pts.length < 6 || !pts.some(p => p.k < m.S) || !pts.some(p => p.k >= m.S)) continue;
      const p = svi(pts); if (!p) continue;
      const near = pts.filter(x => Math.abs(x.y) < 2 * Math.sqrt(sviW(p, 0))), miss = near.map(x => Math.abs(Math.sqrt(sviW(p, x.y) / T) - x.v));
      fits.push({ d: e.d, p, n: pts.length, miss: miss.length ? miss.reduce((a, b) => a + b) / miss.length : 0, pts });
    }
    return fits.length ? { fits } : null;
  }
  // Volatility for any strike and number of days. Between expiries, total variance is joined by a straight line.
  function curveVol(sm, k, d, m) {
    const T = d / 365, y = Math.log(k / m.S) - (m.r - m.q) * T, fs = sm.fits, i = fs.findIndex(f => f.d >= d), b = fs[i < 0 ? fs.length - 1 : i], a = i > 0 ? fs[i - 1] : b;
    let w;
    if (b.d === d) w = sviW(b.p, y);
    else if (a === b) w = sviW(b.p, y * Math.sqrt(b.d / d)) * d / b.d;   // before the first or after the last expiry
    else { const u = (d - a.d) / (b.d - a.d); w = sviW(a.p, y) * (1 - u) + sviW(b.p, y) * u; }
    return Math.min(4, Math.max(0.03, Math.sqrt(Math.max(1e-8, w) / T)));
  }
  // Market quotes shown beside the model, looked up by days, type and strike
  function quotes(r, price) {
    const date = dayNo(r.date), at = {}; for (const [e, t, k, bid, ask] of r.quotes) if (ask > 0 && ask >= bid) at[dayNo(e) - date + t + k] = [bid, ask];
    return { chain: live({ ...r, price, symbol: '', history: [] }).chain, get: (t, k, d) => at[d + t + k] || null, source: r.source, time: r.time, why: r.why };
  }
  // Forward price at an expiry from put-call parity, using the strike where call and put are closest
  function forward(e, r) {
    let best = null;
    for (const [k, c] of e.C) { const p = c && e.P.find(x => x[0] === k && x[1]); if (p && (!best || Math.abs(c - p[1]) < best.gap)) best = { gap: Math.abs(c - p[1]), F: k + Math.exp(r * e.d / 365) * (c - p[1]) }; }
    return best && best.F;
  }
  // Price, dividend yield and at-the-money volatility that fit the chain
  function level(ch, r, fut) {
    const e = near(ch.exps, 45), F = forward(e, r), T = e.d / 365; let S = ch.S || (F && (fut ? F : F * Math.exp(-r * T))), q = 0;
    if (!S) throw new Error('The table does not give the current price. Fill in "Current price" and load it again.');
    if (!fut && F && ch.S) { q = r - Math.log(F / S) / T; if (!(Math.abs(q) < 0.12)) q = 0; }
    const v = ['C', 'P'].map(t => legVol(ch, { t, k: S, d: e.d }, { S, r, q: fut ? r : q })).filter(Boolean);
    if (!v.length) throw new Error('No volatility could be worked out near the current price. Check the current price.');
    return { S, q, iv: v.reduce((a, b) => a + b) / v.length };
  }
  const near = (list, d, f = x => x.d) => list.reduce((a, b) => Math.abs(f(b) - d) < Math.abs(f(a) - d) ? b : a);
  function legVol(ch, leg, m) {
    const e = near(ch.exps, leg.d), side = e[leg.t].length ? e[leg.t] : e[leg.t === 'C' ? 'P' : 'C'], t = side === e.C ? 'C' : 'P'; if (!side.length) return null;
    const list = side.slice().sort((a, b) => Math.abs(a[0] - leg.k) - Math.abs(b[0] - leg.k)).slice(0, 4);
    for (const [k, mid, iv] of list) { const v = (mid && E.implied(t, mid, m.S, k, e.d / 365, m.r, m.q)) || iv; if (v) return v; }
    return null;
  }
  // Put a strategy's strikes and expiries onto what is really listed. legs hold target strikes and days.
  function fit(ch, legs, m) {
    const opts = legs.filter(l => l.t !== 'S'), ds = [...new Set(opts.map(l => l.d))].sort((a, b) => a - b), used = {}; let from = 0;
    ds.forEach((d, i) => { const pool = ch.exps.slice(from, ch.exps.length - (ds.length - 1 - i)); if (!pool.length) throw new Error(`This strategy needs ${ds.length} different expiries, and the chain has ${ch.exps.length}.`); const e = near(pool, d); used[d] = e; from = ch.exps.indexOf(e) + 1; });
    const lists = Object.values(used).map(e => [...new Set([...e.C, ...e.P].map(x => x[0]))]); let ks = lists[0].filter(k => lists.every(l => l.includes(k))).sort((a, b) => a - b);
    const want = [...new Set(opts.map(l => l.k))].sort((a, b) => a - b); if (ks.length < want.length) throw new Error(`This strategy needs ${want.length} strikes, and the chain has ${ks.length}.`);
    const map = {}; let lo = 0; want.forEach((k, i) => { const pool = ks.slice(lo, ks.length - (want.length - 1 - i)), s = near(pool, k, x => x); map[k] = s; lo = ks.indexOf(s) + 1; });
    return legs.map(l => { if (l.t === 'S') return { ...l }; const n = { ...l, k: map[l.k], d: used[l.d].d }; n.v = legVol(ch, n, m); return n; });
  }

  /* ---------- hedging on real prices ---------- */
  const NOTIONAL = 1e6;
  // One trade opened on row i: strikes keep their distance from the price, volatility is the day's own
  function trade(s, i, legs, S0, o, m, log) {
    const F = E.front(legs), end = s.d[i] + F, days = [], S = [], iv = []; let j = i;
    for (; j < s.d.length && s.d[j] <= end; j++) { days.push(s.d[j] - s.d[i]); S.push(s.S[j]); iv.push(s.iv[j] == null ? NaN : Math.max(0.03, s.iv[j] * o.level)); }
    if (j >= s.d.length && s.d[s.d.length - 1] < end) return null;
    if (days.length < 3) return null;
    if (S.some(x => !(x > 0))) return { skip: true };
    if (iv.some(isNaN)) return null;
    if (days.some((d, k) => k && d - days[k - 1] > 7)) return null;   // hole in the data
    days[days.length - 1] = F;
    const scale = S[0] / S0, mk = { ...m, iv: iv[0], base: iv[0], mult: 100, S0: S[0] };
    const r = D.run(legs.map(l => ({ ...l, k: l.k * scale, v: null })), S[0], mk, { ...o, size: NOTIONAL / (100 * S[0]) }, days, { S, iv, hit: -1 }, log);
    return { i, date: iso(s.d[i]), end: iso(end), S0: S[0], iv0: iv[0], real: realised(s, i, j - 1), low: Math.min(...S), total: r.total, bare: r.bare, why: r.why, ...(log ? { rows: r.rows, days, path: { S, iv } } : {}) };
  }
  function test(s, legs, S0, o, m, step = 5) {
    const out = []; let skipped = 0;
    for (let i = 0; i < s.d.length; i += step) { const t = trade(s, i, legs, S0, o, m, false); if (t && t.skip) skipped++; else if (t) out.push(t); }
    return { trades: out, skipped };
  }
  const api = { parse, live, quotes, smile, curveVol, fit, level, legVol, near, trade, test, realised, dayNo, iso, today, NOTIONAL };
  if (node) module.exports = api; else root.Market = api;
})(this);

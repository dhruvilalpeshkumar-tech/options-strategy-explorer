{
const E = Engine, M = Market, LIB = STRATEGIES, $ = id => document.getElementById(id), KEY = 'options-explorer-v1', NS = 'http://www.w3.org/2000/svg';
const G5 = ['delta', 'gamma', 'theta', 'vega', 'rho'], cap = s => s[0].toUpperCase() + s.slice(1);
const MEAN = {
  delta: 'Gain or loss for a $1 rise in the stock. Also the number of shares this position acts like.',
  gamma: 'How much delta changes for a $1 rise in the stock.',
  theta: 'Gain or loss from one day passing with nothing else changing.',
  vega: 'Gain or loss if implied volatility rises one point.',
  rho: 'Gain or loss if interest rates rise one point.',
  vanna: 'Change in delta when volatility rises one point. It is why a volatility jump can undo a hedge.',
  charm: 'Change in delta from one day passing. It is why a hedge drifts over a weekend.',
  vomma: 'Change in vega when volatility rises one point. It is why vega losses can speed up.'
};
const OUTS = [['all', 'All'], ['up', 'Price up'], ['down', 'Price down'], ['quiet', 'Quiet market'], ['move', 'Big move']];
const NAMES = { spike: 'Spikes', flip: 'Flips sign', drift: 'Leaves neutral' };

const num = (v, d) => { const s = Math.abs(v).toFixed(d); return (v < 0 && +s ? '−' : '') + s; };
const money = v => v === Infinity || v === -Infinity ? 'No limit' : (v <= -0.5 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
const signed = (v, f = money) => `<span class="${v >= 0.5 ? 'plus' : v <= -0.5 ? 'minus' : ''}">${f(v)}</span>`;
const px = v => '$' + (v >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)).replace(/\.00$/, '');
const gfmt = (g, v) => { const a = Math.abs(v), usd = g === 'theta' || g === 'vega' || g === 'rho', t = num(v, a >= 100 ? 0 : a >= 1 && !usd ? 1 : 2); return usd ? (t[0] === '−' ? '−$' + t.slice(1) : '$' + t) : t; };
// Set only by tools/build_site.mjs: the public website, whose prices stop on this day
const PRICES = document.documentElement.dataset.prices || '', dayText = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { dateStyle: 'medium' });
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

// Markets with their contract size. Prices are quoted in dollars per unit.
const KINDS = [['stock', 'Stock, ETF or index', 100, 'share', ''], ['CL', 'WTI crude oil futures', 1000, 'barrel', 40], ['BZ', 'Brent crude oil futures', 1000, 'barrel', 40], ['NG', 'Natural gas futures', 10000, 'MMBtu', 60], ['GC', 'Gold futures', 100, 'ounce', 20], ['SI', 'Silver futures', 5000, 'ounce', 35], ['HG', 'Copper futures', 25000, 'pound', 28], ['ZC', 'Corn futures', 5000, 'bushel', 28], ['ZS', 'Soybean futures', 5000, 'bushel', 20], ['ZW', 'Wheat futures', 5000, 'bushel', 32], ['other', 'Another futures contract', 1000, 'unit', 30]];
const kind = k => KINDS.find(x => x[0] === k), isFut = () => st.mk.kind !== 'stock';
let chain = null, userHist = null, mkt = null;   // mkt: market quotes shown beside the model
// Volatility the model uses at a strike: on the fitted curve, moved up or down with the page's own volatility
const curved = () => !!(mkt && mkt.smile && mkt.mode === 'curve');
const onCurve = (k, d) => Math.max(0.01, M.curveVol(mkt.smile, k, d, mkt.m) + (mkt.iv == null ? 0 : st.iv / 100 - mkt.iv));
const legV = l => l.t !== 'S' && curved() ? onCurve(l.k, l.d) : null;
const snap = k => { const s = k < 2 ? 0.01 : k < 10 ? 0.05 : k < 20 ? 0.25 : k < 60 ? 0.5 : k < 250 ? 1 : k < 1000 ? 5 : k < 10000 ? 10 : 50; return Math.max(s, +(Math.round(k / s) * s).toFixed(4)); };
// Strikes are written for a $100 stock at 25% volatility, so spread them with the market's own volatility
const target = (k, S, wide) => S * Math.exp(Math.log(k / 100) * wide);
function preset(id, S, wide = st ? st.wide : 1) {
  const legs = LIB.find(s => s.id === id).legs.map(l => ({ ...l, k: l.t === 'S' ? 0 : target(l.k, S, wide) }));
  if (chain) return M.fit(chain, legs, { S, r: st.r / 100, q: (isFut() ? st.r : st.q) / 100 });
  if (mkt) try { return M.fit(mkt.chain, legs, { S, r: st.r / 100, q: st.q / 100 }).map(l => ({ ...l, v: legV(l) })); } catch {}   // contracts that are really listed
  const ks = [...new Set(legs.filter(l => l.t !== 'S').map(l => l.k))].sort((a, b) => a - b), map = {}; let last = 0;
  for (const k of ks) { let v = snap(k); while (v <= last) v = snap(v + (last < 2 ? 0.01 : last < 10 ? 0.05 : last < 20 ? 0.25 : last < 60 ? 0.5 : last < 250 ? 1 : last < 1000 ? 5 : last < 10000 ? 10 : 50)); map[k] = last = v; }
  return legs.map(l => l.t === 'S' ? l : { ...l, k: map[l.k] });
}
let st = null;
st = { id: 'iron-condor', custom: false, legs: preset('iron-condor', 100, 1), S: 100, iv: 25, r: 4, q: 0, price: 108, day: 36, dv: 0, greek: 'gamma', out: 'all', wide: 1, mk: { kind: 'stock', name: '', mult: 100, how: '' }, dk: { side: 1, method: 'daily', shock: 'none', rv: 25, edge: 1, bps: 1, seed: 7, i: 0 }, hs: { set: 'sp500', level: 100, start: '' } };
// Futures wording for text written about shares
const adapt = (t, fut = isFut()) => !fut ? t : t.replace(/100 shares/g, 'one futures contract').replace(/\bSell a put and set aside the cash to buy the shares/g, 'Sell a put and set aside cash to take the futures').replace(/\bShares\b/g, 'Futures').replace(/\bshares\b/g, 'futures').replace(/\bshareholder\b/g, 'futures holder').replace(/\bThe stock\b/g, 'The market').replace(/\bthe stock\b/g, 'the market').replace(/\bstock\b/g, 'futures').replace(/\bStock\b/g, 'Futures');
const unit = () => isFut() ? kind(st.mk.kind)[3] : 'share';
let c = {};   // everything computed for the current position
let timer = 0;

const maxDay = () => Math.max(0, E.front(st.legs) - 1);
const legName = l => l.t === 'S' ? (isFut() ? (l.q > 0 ? 'futures you hold' : 'shorted futures') : l.q > 0 ? 'stock you own' : 'shorted stock') : `${l.q > 0 ? 'long' : 'short'} ${px(l.k).slice(1)} ${l.t === 'C' ? 'call' : 'put'}${Math.abs(l.q) > 1 ? 's' : ''}${c.multi ? ` (${l.d} days)` : ''}`;
const isPlural = l => l.t !== 'S' && Math.abs(l.q) > 1;

/* ---------- charts ---------- */
const charts = {};
function ticks(a, b, n) {
  const raw = (b - a) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].find(x => x * p >= raw) * p, o = [];
  for (let v = Math.ceil(a / s) * s; v <= b + s * 1e-6; v += s) o.push(Math.abs(v) < s * 1e-6 ? 0 : v);
  return o;
}
// series: [{ys, color, w, dash}]; first series is the "now" line
function draw(svg, o) {
  const W = svg.clientWidth || 300, H = o.h, L = o.left || 54, R = 10, T = 24, B = 24, xs = c.xs, a = xs[0], b = xs[xs.length - 1];
  let lo = Math.min(0, ...o.series.flatMap(s => s.ys)), hi = Math.max(0, ...o.series.flatMap(s => s.ys));
  if (hi - lo < o.min) { hi += o.min / 2; lo -= o.min / 2; }
  const pad = (hi - lo) * 0.06; hi += pad; lo -= pad;
  const X = v => L + (v - a) / (b - a) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const path = ys => 'M' + ys.map((y, i) => X(xs[i]).toFixed(1) + ' ' + Y(y).toFixed(1)).join('L');
  let h = '';
  const bands = (o.zones || []).reduce((m, z) => { const p = m[m.length - 1]; if (p && z.i === p.j + 1) { p.b = z.b; p.j = z.j; } else m.push({ ...z }); return m; }, []);
  for (const z of bands) { const x = X(z.a) - 1, w = Math.max(3, X(z.b) - X(z.a) + 2); h += `<rect x="${x}" y="${T}" width="${w}" height="${H - T - B}" fill="var(--zone)"/><rect x="${x}" y="${T - 3}" width="${w}" height="3" fill="var(--warn)"/>`; }
  for (const t of ticks(lo, hi, o.h > 250 ? 5 : 3)) h += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t ? 'var(--rule)' : 'var(--soft)'}"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" fill="var(--soft)">${o.fmt(t)}</text>`;
  for (const t of ticks(a, b, Math.max(2, Math.floor(W / 70)))) { const x = X(t); if (x > L + 8 && x < W - 18) h += `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="var(--soft)">${px(t)}</text>`; }
  if (o.fill) {
    const area = `${path(o.series[1].ys)}L${X(b)} ${Y(0)}L${X(a)} ${Y(0)}Z`;
    h += `<clipPath id="up"><rect width="${W}" height="${Y(0)}"/></clipPath><clipPath id="dn"><rect y="${Y(0)}" width="${W}" height="${H}"/></clipPath><path clip-path="url(#up)" d="${area}" fill="var(--pos)" opacity=".2"/><path clip-path="url(#dn)" d="${area}" fill="var(--neg)" opacity=".13"/>`;
  }
  for (const s of o.series.slice().reverse()) h += `<path d="${path(s.ys)}" fill="none" stroke="${s.color}" stroke-width="${s.w}" stroke-linejoin="round"${s.dash ? ' stroke-dasharray="5 4"' : ''}/>`;
  if (o.fill) for (const v of c.sum.be) if (v > a && v < b) {
    // label sits on the losing side of the breakeven, clear of the curve
    const up = c.exp[Math.min(240, xs.findIndex(x => x > v) + 1)] > 0, x = X(v);
    h += `<circle cx="${x}" cy="${Y(0)}" r="5" fill="var(--bg)" stroke="var(--ink)" stroke-width="2"/><text x="${x + (up ? -9 : 9)}" y="${Y(0) - 9}" text-anchor="${up ? 'end' : 'start'}" fill="var(--ink)" stroke="var(--bg)" stroke-width="4" paint-order="stroke">${px(v)}</text>`;
  }
  const pv = o.at(st.price);
  h += `<line x1="${X(st.price)}" x2="${X(st.price)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" opacity=".55"/><circle cx="${X(st.price)}" cy="${Y(pv)}" r="5.5" fill="var(--line)" stroke="var(--bg)" stroke-width="2"/>`;
  h += `<g class="hov" visibility="hidden"><line y1="${T}" y2="${H - B}" stroke="var(--ink)" stroke-dasharray="2 3"/><circle r="4.5" fill="var(--ink)"/><text y="13" fill="var(--ink)" font-weight="600"></text></g>`;
  svg.setAttribute('height', H); svg.style.height = H + 'px'; svg.innerHTML = h;
  charts[svg.id] = { svg, X, Y, W, L, R, a, b, at: o.at, fmt: o.fmt, inv: x => Math.min(b, Math.max(a, a + (x - L) / (W - L - R) * (b - a))) };
}
function hover(p) {
  for (const k in charts) {
    const ch = charts[k], g = ch.svg.querySelector('.hov'); if (!g) continue;
    g.setAttribute('visibility', p == null ? 'hidden' : 'visible'); if (p == null) continue;
    const x = ch.X(p), v = ch.at(p), [ln, dot, tx] = g.children;
    ln.setAttribute('x1', x); ln.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', Math.max(20, Math.min(ch.Y(v), +ch.svg.getAttribute('height') - 24)));
    tx.setAttribute('x', Math.max(ch.L + 55, Math.min(x, ch.W - 62))); tx.setAttribute('text-anchor', 'middle'); tx.textContent = `${px(p)}: ${ch.fmt(v)}`;
  }
}
function bind(svg) {
  const at = e => charts[svg.id].inv(e.clientX - svg.getBoundingClientRect().left);
  svg.addEventListener('pointermove', e => { const p = at(e); if (e.buttons && e.pointerType === 'mouse') set({ price: p }); hover(p); });
  svg.addEventListener('pointerleave', () => hover(null));
  svg.addEventListener('click', e => set({ price: at(e) }));
}

/* ---------- why a Greek misbehaves ---------- */
function where(z) {
  const n = c.xs.length - 1, near = v => px(st.S >= 50 ? Math.round(v) : v), a = near(z.a), b = near(z.b);
  if (!z.i && z.j === n) return 'Across this whole range';
  if (!z.i) return 'Below ' + b;
  if (z.j === n) return 'Above ' + a;
  return a === b ? 'Around ' + a : `Between ${a} and ${b}`;
}
function why(g, z, b) {
  const s = Math.sign(z.v), { leg, o } = E.driver(g, st.legs, z.x, st.day, c.now, s), nm = legName(leg), many = isPlural(leg), left = leg.d - st.day;
  const does = (one, more) => many ? more : one, change = z.kind === 'spike' ? (z.v * b.ref < 0 ? 'swings to' : 'grows to') : z.kind === 'flip' ? 'turns' : 'moves to';
  const val = z.kind === 'flip' ? `${s > 0 ? 'positive' : 'negative'} (${gfmt(g, z.v)})` : gfmt(g, z.v);
  const head = `<strong>${where(z)}, ${g} ${change} <span class="nb">${val}</span></strong>, against ${gfmt(g, b.ref)} at entry.`;
  let t;
  if (g === 'delta') {
    if (leg.t === 'S') t = 'Your shares are now the biggest exposure, because the options meant to offset them have lost most of their delta.';
    else if (Math.abs(o.delta) > 0.5) t = `The ${nm} ${does('is', 'are')} in the money there and ${does('acts', 'act')} more and more like ${s > 0 ? 'owned' : 'shorted'} stock, faster than the other legs can offset.`;
    else t = `The ${nm} ${does('picks', 'pick')} up delta as price nears the strike, and the other legs have not caught up.`;
  } else if (g === 'gamma') {
    if (z.kind === 'spike') t = `With ${plural(left, 'day')} left, the ${nm} must soon end up worth either stock or nothing. That whole switch is squeezed into a few dollars around the strike.`;
    else t = `Gamma is strongest near each leg's own strike. The ${nm} ${does('has', 'have')} the largest pull here, so you are now ${s > 0 ? 'long gamma: moves help you' : 'short gamma: moves hurt you'}.`;
  } else if (g === 'theta') {
    if (o.theta > 0 && leg.t !== 'S') t = isFut()
      ? `The ${nm} ${does('is', 'are')} deep in the money. Its payoff is only paid at expiry here, so each day closer makes ${does('it', 'them')} worth more to the holder.` : leg.t === 'P'
      ? `The ${nm} ${does('is', 'are')} so deep in the money that interest matters more than time value. The strike is only paid at expiry, so each day closer makes ${does('it', 'them')} worth more to the holder.`
      : `The ${nm} ${does('is', 'are')} deep in the money, and the dividends the holder misses shrink each day, which outweighs time decay.`;
    else if (z.kind === 'spike') t = `The ${nm} ${does('has', 'have')} ${plural(left, 'day')} to lose all remaining time value, and most of that value sits right at the strike.`;
    else t = `The ${nm} now ${does('holds', 'hold')} the most time value, so you have switched to ${s > 0 ? 'collecting' : 'paying'} decay.`;
  } else if (g === 'vega') {
    t = z.kind === 'spike' ? `The other legs are losing vega as they near expiry or move away from price, so the ${nm} ${does('is', 'are')} no longer offset.`
      : `Vega is largest near a strike and with more time left. The ${nm} ${does('dominates', 'dominate')} here, so higher volatility now ${s > 0 ? 'helps' : 'hurts'} you.`;
  } else if (isFut()) t = `Rates only discount the option's value here, because the futures price already includes the cost of carry. The ${nm} now ${does('is', 'are')} worth the most.`;
  else t = `Rho grows with the chance of exercise. The ${nm} ${does('is', 'are')} the most likely to end in the money here, so ${does('its', 'their')} financing effect takes over.`;
  return head + ' ' + adapt(t);
}

/* ---------- compute and render ---------- */
function compute() {
  const iv = st.iv / 100, m = { iv, base: iv, r: st.r / 100, q: (isFut() ? st.r : st.q) / 100, mult: st.mk.mult, fut: isFut(), S0: st.S }, now = { ...m, iv: Math.max(0.03, (st.iv + st.dv) / 100) };
  const key = JSON.stringify([st.legs, st.S, m]);
  if (c.key !== key) {
    const xs = E.grid(...E.range(st.legs, st.S, m.iv), 241), F = E.front(st.legs);
    c = { key, m, xs, F, multi: E.multi(st.legs), sum: E.summary(st.legs, st.S, m), entry: xs.map(x => E.position(st.legs, x, 0, m)), base: {} };
    for (const g of G5) c.base[g] = E.baseline(g, st.legs, st.S, m, xs);
    c.exp = xs.map(x => E.position(st.legs, x, F, m).price - c.sum.cost);
  }
  st.day = Math.min(st.day, maxDay());
  st.price = Math.min(c.xs[240], Math.max(c.xs[0], st.price));
  c.now = now; c.cur = c.xs.map(x => E.position(st.legs, x, st.day, now)); c.here = E.position(st.legs, st.price, st.day, now);
}
function firstTrouble(g) {
  const F = maxDay(), step = Math.max(1, Math.ceil(F / 30));
  for (let d = st.day + 1; d <= F; d = d === F ? F + 1 : Math.min(F, d + step)) {
    const z = E.zones(c.xs, c.xs.map(x => E.position(st.legs, x, d, c.now)[g]), c.base[g]);
    if (z.length) return { d, z: z.sort((p, q) => Math.abs(q.v) - Math.abs(p.v))[0] };
  }
}
function render(slow = true) {
  compute();
  const s = LIB.find(x => x.id === st.id), left = c.F - st.day, when = st.day ? `Day ${st.day}, ${plural(left, 'day')} left` : `Entry day, ${plural(left, 'day')} left`;
  $('name').textContent = s.name + (st.custom ? ', customised' : ''); $('def').textContent = adapt(s.def); $('use').textContent = 'Use it when: ' + adapt(s.use[0].toLowerCase() + s.use.slice(1));
  $('trapText').textContent = adapt(s.trap); marketLine(); theory(); $('pick').value = st.id;
  $('kNow').textContent = $('kNow2').textContent = when + (st.dv ? `, volatility ${st.dv > 0 ? '+' : '−'}${Math.abs(st.dv)}` : ''); $('kExp').textContent = c.multi ? 'At first expiry' : 'At expiry';
  const sp = $('sPrice'); sp.min = c.xs[0]; sp.max = c.xs[240]; sp.step = 'any'; sp.value = st.price; $('oPrice').textContent = px(st.price);
  $('sDay').max = maxDay(); $('sDay').value = st.day; $('oDay').textContent = `${st.day} of ${c.F}`;
  $('sVol').value = st.dv; $('oVol').textContent = (st.dv > 0 ? '+' : '') + num(st.dv, 0) + ' pts';
  const ab = c.multi ? 'About ' : '', cost = c.sum.cost, big = v => isFinite(v) ? ab + money(Math.abs(v)) : 'No limit';
  $('facts').innerHTML = [[cost >= 0 ? 'You pay' : 'You receive', money(Math.abs(cost))], ['Profit or loss here', signed(c.here.price - cost)], ['Most you can make', c.sum.max < 0.5 ? '$0' : big(c.sum.max)], ['Most you can lose', c.sum.min > -0.5 ? '$0' : big(c.sum.min)], ['Breakeven', c.sum.be.length ? c.sum.be.map(px).join(', ') : 'None'], ['Chance of profit', Math.round(c.sum.pop * 100) + '%']].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
  const plAt = x => E.position(st.legs, x, st.day, c.now).price - cost;
  draw($('pay'), { h: innerWidth < 620 ? 270 : 350, left: 62, fill: true, min: 1, fmt: money, at: plAt, series: [{ ys: c.cur.map(p => p.price - cost), color: 'var(--line)', w: 3 }, { ys: c.exp, color: 'var(--past)', w: 2 }] });

  let bad = 0;
  for (const g of G5) {
    const b = c.base[g], ys = c.cur.map(p => p[g]), zs = E.zones(c.xs, ys, b), at = x => E.position(st.legs, x, st.day, c.now)[g];
    const hereKind = E.judge(c.here[g], b), inZ = z => st.price >= z.a && st.price <= z.b;
    const show = zs.slice().sort((p, q) => inZ(q) - inZ(p) || Math.abs(q.v) - Math.abs(p.v));
    // say each kind once, worst first, so two short reasons cover the picture
    const pick = show.filter((z, i) => show.findIndex(y => y.kind === z.kind) === i).slice(0, 2);
    if (zs.length) bad++;
    draw($('c-' + g), { h: 190, min: b.none ? 1 : 0, fmt: v => gfmt(g, v), at, zones: zs, series: [{ ys, color: 'var(--line)', w: 2.5 }, { ys: c.entry.map(p => p[g]), color: 'var(--past)', w: 1.75, dash: true }] });
    $('v-' + g).textContent = gfmt(g, c.here[g]);
    const chip = $('s-' + g); chip.className = 'chip' + (zs.length ? ' bad' : '');
    chip.textContent = b.none ? 'No exposure' : hereKind ? `${NAMES[hereKind]} at this price` : zs.length ? `${pick.map(z => NAMES[z.kind]).join(', ').replace(/, (.)/, (m, x) => ', ' + x.toLowerCase())} nearby` : 'Behaving';
    let t = pick.map(z => why(g, z, b)).join('<br><br>');
    if (!zs.length) {
      if (b.none) t = st.legs.every(l => l.t === 'S') ? adapt('Shares alone have none of this Greek.') : 'The legs cancel each other here, so there is nothing to go wrong.';
      else if (slow) {
        const f = firstTrouble(g);
        t = 'It keeps the character it had on day one across this price range.' + (f ? ` That changes around day ${f.d}, when it ${{ spike: 'spikes', flip: 'flips sign', drift: 'leaves neutral' }[f.z.kind]} near ${px(st.S >= 50 ? Math.round(f.z.x) : f.z.x)}.` : ' It stays that way until expiry.');
      } else t = 'It keeps the character it had on day one across this price range.';
    }
    $('w-' + g).innerHTML = t;
  }
  $('gHead').textContent = bad ? `${['', 'One Greek is', 'Two Greeks are', 'Three Greeks are', 'Four Greeks are', 'All five Greeks are'][bad]} misbehaving with ${plural(left, 'day')} left` : `All five Greeks are behaving with ${plural(left, 'day')} left`;
  for (const g of ['vanna', 'charm', 'vomma']) {
    draw($('c-' + g), { h: 160, min: 0.02, fmt: v => num(v, Math.abs(v) < 10 ? 2 : 0), at: x => E.position(st.legs, x, st.day, c.now)[g], series: [{ ys: c.cur.map(p => p[g]), color: 'var(--line)', w: 2.5 }] });
    $('v-' + g).textContent = num(c.here[g], 2);
  }
  const rows = E.grid(c.xs[0], c.xs[240], 11).concat(st.price).sort((a, b) => a - b);
  $('table').innerHTML = `<table><thead><tr><th>Price</th><th>Profit or loss</th>${G5.map(g => `<th>${cap(g)}</th>`).join('')}</tr></thead><tbody>${rows.map(x => { const p = E.position(st.legs, x, st.day, c.now); return `<tr${x === st.price ? ' class="here"' : ''}><td>${px(x)}</td><td>${money(p.price - cost)}</td>${G5.map(g => `<td>${gfmt(g, p[g])}</td>`).join('')}</tr>`; }).join('')}</tbody></table>`;
  heat();
  if (slow) { desk(); real(); }
  if (slow) try { localStorage.setItem(KEY, JSON.stringify(st)); } catch {}
  window.claude?.hot?.snapshot(() => st);
}

/* ---------- price by time map ---------- */
let mapKey = '';
const rgb = v => { const d = document.createElement('i'); d.style.color = `var(${v})`; document.body.append(d); const r = getComputedStyle(d).color.match(/[\d.]+/g).slice(0, 3).map(Number); d.remove(); return r; };
function heat() {
  const g = st.greek, cv = $('map'), days = maxDay() + 1, NX = 121, NY = Math.min(days, 46), b = c.base[g], xs = E.grid(c.xs[0], c.xs[240], NX);
  const pos = rgb('--pos'), neg = rgb('--neg'), mid = rgb('--mid'), key = [c.key, g, st.dv, cv.clientWidth, pos, mid].join('|');
  if (key !== mapKey) {
    mapKey = key;
    const dy = i => NY === 1 ? 0 : i * (days - 1) / (NY - 1), val = Array.from({ length: NY }, (_, i) => xs.map(x => E.position(st.legs, x, dy(i), c.now)[g]));
    const abs = val.flat().map(Math.abs).sort((p, q) => p - q), top = b.none ? 1 : Math.max(abs[Math.floor(abs.length * 0.985)], 1e-9);
    const r = Math.min(2, devicePixelRatio || 1), W = cv.width = Math.round(cv.clientWidth * r), H = cv.height = Math.round(cv.clientHeight * r), x2 = cv.getContext('2d'), w = W / NX, h = H / NY;
    val.forEach((row, i) => row.forEach((v, j) => {
      const t = b.none ? 0 : Math.sqrt(Math.min(1, Math.abs(v) / top)), e = v < 0 ? neg : pos;
      x2.fillStyle = `rgb(${mid.map((m, k) => Math.round(m + (e[k] - m) * t))})`; x2.fillRect(Math.floor(j * w), Math.floor(i * h), Math.ceil(w) + 1, Math.ceil(h) + 1);
    }));
    x2.beginPath();
    const f = val.map(row => row.map(v => !!E.judge(v, b)));
    f.forEach((row, i) => row.forEach((v, j) => {
      if (j && row[j - 1] !== v) { x2.moveTo(j * w, i * h); x2.lineTo(j * w, (i + 1) * h); }
      if (i && f[i - 1][j] !== v) { x2.moveTo(j * w, i * h); x2.lineTo((j + 1) * w, i * h); }
    }));
    // pale edge under the amber line keeps it visible on strong colours
    for (const [v, w] of [['--bg', 5], ['--warn', 2.5]]) { x2.strokeStyle = `rgb(${rgb(v)})`; x2.lineWidth = w * r; x2.stroke(); }
    $('mLo').textContent = `${gfmt(g, -top)} or less`; $('mHi').textContent = `${gfmt(g, top)} or more`;
  }
  const W = cv.clientWidth, H = cv.clientHeight, L = 56, X = v => L + (v - c.xs[0]) / (c.xs[240] - c.xs[0]) * W, Y = d => (d + 0.5) / days * H; let h = '';
  for (const d of new Set([0, Math.round((days - 1) / 3), Math.round((days - 1) * 2 / 3), days - 1])) h += `<text x="${L - 8}" y="${Math.min(H - 2, Math.max(12, Y(d) + 4))}" text-anchor="end" fill="var(--soft)">Day ${d}</text>`;
  for (const t of ticks(c.xs[0], c.xs[240], Math.max(2, Math.floor(W / 70)))) if (X(t) < L + W - 14 && X(t) > L + 10) h += `<text x="${X(t)}" y="${H + 20}" text-anchor="middle" fill="var(--soft)">${px(t)}</text>`;
  h += `<circle cx="${X(st.price)}" cy="${Y(st.day)}" r="8" fill="none" stroke="var(--bg)" stroke-width="6"/><circle cx="${X(st.price)}" cy="${Y(st.day)}" r="8" fill="none" stroke="var(--ink)" stroke-width="3"/>`;
  $('mapax').innerHTML = h;
  for (const x of $('tabs').children) x.setAttribute('aria-pressed', x.dataset.g === g);
}

/* ---------- trading desk ---------- */
const SIZE = 100, METHODS = [['none', 'No hedge'], ['once', 'Hedge once with shares'], ['weekly', 'Shares, every week'], ['band', 'Shares, at a delta limit'], ['daily', 'Shares, every day'], ['full', 'Shares daily, options weekly']];
const WHY = [['margin', 'Margin charged'], ['time', 'Time and interest'], ['gamma', 'Gamma, price moves'], ['delta', 'Delta left open'], ['vega', 'Volatility changes'], ['costs', 'Trading costs'], ['other', 'Beyond the Greeks']];
let sim = null, deskKey = '', job = 0, lastMany = null;
const opts = method => ({ side: st.dk.side, size: SIZE, hedge: method === 'full' ? 'daily' : method, opt: method === 'full', edge: st.dk.edge, bps: st.dk.bps, rv: st.dk.rv / 100, shock: st.dk.shock, seed: st.dk.seed });
const kfmt = v => { const a = Math.abs(v), n = a >= 1e6 ? (a / 1e6).toFixed(1) + 'M' : a >= 9950 ? (a / 1e3).toFixed(0) + 'k' : a >= 950 ? (a / 1e3).toFixed(1) + 'k' : a.toFixed(0); return (v <= -0.5 ? '−$' : '$') + n; };
const mult = () => isFut() ? st.mk.mult : 1, lots = v => isFut() ? num(v / st.mk.mult, Math.abs(v / st.mk.mult) < 10 ? 1 : 0) : many(v);
const many = v => (v <= -0.5 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
const shares = v => isFut() ? lots(Math.abs(v)) + ' futures' : Math.round(Math.abs(v)).toLocaleString('en-US') + ' share' + (Math.round(Math.abs(v)) === 1 ? '' : 's');
const openLots = v => lots(v) + (isFut() ? ' futures' : ' shares');

function desk() {
  const d = st.dk, options = st.legs.some(l => l.t !== 'S');
  for (const o of $('kHedge').options) o.textContent = adapt(METHODS[o.index][1]);
  $('kSide').value = d.side; $('kHedge').value = d.method; $('kShock').value = d.shock; $('kRv').value = d.rv; $('kEdge').value = d.edge; $('kBps').value = d.bps;
  for (const el of $('desk').querySelectorAll('.lead,.lead+p,.cols,.methods,.slide,.story,.three,.between,.small,#kStress')) el.hidden = !options;
  if (!options) { deskKey = ''; $('kHead').hidden = false; $('kHead').textContent = 'There are no options here for a desk to hedge. Add a call or a put.'; return; }
  const key = JSON.stringify([c.key, d.side, d.shock, d.rv, d.edge, d.bps]), one = key + d.method + d.seed;
  if (!sim || sim.key !== one) { sim = Desk.one(st.legs, st.S, c.m, opts(d.method)); sim.key = one; }
  d.i = Math.min(d.i, sim.rows.length - 1); $('kDay').max = sim.rows.length - 1;
  walk();
  if (key !== deskKey) {
    deskKey = key; const my = ++job, out = {}; $('kRows').style.opacity = 0.5;
    // one method per task, on the same futures, so the page stays responsive
    const next = i => { if (my !== job) return; if (i === METHODS.length) { lastMany = out; return methods(); } out[METHODS[i][0]] = Desk.many(st.legs, st.S, c.m, { ...opts(METHODS[i][0]), seed: 7 }, 250).hedged; setTimeout(next, 0, i + 1); };
    setTimeout(next, 0, 0);
  } else methods();
}
const tiny = () => 0.02 * st.mk.mult / st.S * SIZE;
function methods() {
  if (!lastMany) return;
  const d = st.dk, all = METHODS.map(([k]) => lastMany[k]), hi = s => s.all[Math.floor(s.all.length * 0.95)], a = Math.min(0, ...all.map(s => s.low)), b = Math.max(0, ...all.map(hi)), X = v => (v - a) / (b - a || 1) * 100;
  $('kRows').style.opacity = 1;
  $('kRows').innerHTML = METHODS.map(([k, t]) => { const s = lastMany[k], w = Math.max(0.6, X(hi(s)) - X(s.low)); return `<button data-m="${k}" aria-pressed="${k === d.method}"><span>${adapt(t)}</span><i><s style="left:${X(0)}%"></s><u style="left:${Math.min(99.4, X(s.low))}%;width:${w}%"></u><b style="left:calc(${X(s.mean)}% - 1px)"></b></i><em>${kfmt(s.low)} to ${kfmt(hi(s))}</em></button>`; }).join('');
  const no = lastMany.none, me = lastMany[d.method], g = sim.rows[0].C.gamma, gap = d.rv - st.iv;
  $('kHead').textContent = d.method === 'none' ? `With no hedge, one bad outcome in 20 costs the desk ${me.low < 0 ? kfmt(-me.low) + ' or more' : 'nothing'}`
    : me.low > no.low ? `This hedge moves the desk's bad case from ${kfmt(no.low)} to ${kfmt(me.low)}` : `This hedge does not improve the desk's bad case: ${kfmt(me.low)}, against ${kfmt(no.low)} with none`;
  const long = g > 0, avg = `On average the desk ${me.mean >= 0 ? 'makes' : 'loses'} ${kfmt(Math.abs(me.mean))}.`;
  $('kLesson').textContent = adapt(Math.abs(g) < tiny() ? `${avg} This strategy has almost no gamma, so one share trade hedges nearly all of it.`
    : `${avg} It starts ${long ? 'long' : 'short'} gamma, so stock moves ${long ? 'earn it money and time costs it' : 'cost it money and time pays it'}. ` + (d.shock !== 'none' ? (d.shock === 'vol' ? 'Shares cannot hedge the volatility jump halfway. Only other options can.' : 'Shares cannot hedge the gap halfway, because the price skips every level where the desk would have traded. Only other options help with that.') : Math.abs(gap) < 1.5 ? 'The stock moves about as much as the option price assumed, so those two roughly cancel and the margin is what is left.'
      : `The stock moves ${gap > 0 ? 'more' : 'less'} than the ${num(st.iv, 0)}% the option price assumed, which works ${(gap > 0) === long ? 'for' : 'against'} that starting position.`));
}
function story(i) {
  const r = sim.rows[i], n = sim.rows.length - 1, d = st.dk, cost = sim.v0, name = LIB.find(x => x.id === st.id).name.toLowerCase(), t = Math.abs(r.trade) < 0.05 * mult() || Math.abs(r.trade) < 0.5 ? 0 : r.trade;
  if (!i) {
    const got = sim.fee - cost, out = [`The desk ${d.side > 0 ? 'takes the other side of' : 'opens'} 100 ${st.custom ? 'custom' : name.replace('zebra', 'ZEBRA').replace(/ \(.*/, '')} trades and ${got >= 0 ? 'receives' : 'pays'} ${money(Math.abs(got))}, with ${money(sim.fee)} of margin built into the price.`];
    if (d.method === 'none') out.push(`It leaves a delta of ${openLots(r.net.delta)} open.`);
    else { if (r.opts.length) out.push(`It ${r.opts.map(l => `${l.q > 0 ? 'buys' : 'sells'} ${many(Math.abs(l.q))} calls about ${l.d} days out`).join(' and ')} to flatten gamma and vega.`); out.push(t ? `Then it ${t > 0 ? 'buys' : 'sells short'} ${shares(t)} to bring delta to zero.` : 'Delta is already close to zero, so it trades no shares.'); }
    return out.join(' ');
  }
  const p = sim.rows[i - 1], dS = r.S - p.S, out = [];
  if (i === sim.path.hit) out.push(d.shock === 'vol' ? `Implied volatility jumps to ${num(r.iv * 100, 0)}%.` : `The shock hits. The stock gaps to ${px(r.S)} before the desk can trade.`);
  else out.push(Math.abs(dS) < 0.005 * r.S / 10 ? `The stock barely moves, at ${px(r.S)}.` : `The stock ${dS > 0 ? 'rises' : 'falls'} ${px(Math.abs(dS))} to ${px(r.S)}.`);
  if (i === n) { out.push(`The ${c.multi ? 'first options expire' : 'options expire'}. The desk settles up, closes its hedge and finishes with ${money(r.total)}.${d.method === 'none' ? '' : ` With no hedge it would have finished with ${money(r.bare)}.`}`); return out.join(' '); }
  if (r.rolled) out.push('It replaces its hedge options with fresh ones to flatten gamma and vega again.');
  if (t) {
    out.push(`The book's delta was ${lots(r.before)}, so the desk ${t > 0 ? 'buys' : 'sells'} ${shares(t)}.`);
    const plain = !r.rolled && !(i === sim.path.hit && d.shock === 'vol');
    if (plain && p.net.gamma < 0 && t * dS > 0) out.push(`${t > 0 ? 'Buying after a rise' : 'Selling after a fall'} is the price of being short gamma.`);
    if (plain && p.net.gamma > 0 && t * dS < 0) out.push(`${t > 0 ? 'Buying after a fall' : 'Selling after a rise'} is the benefit of being long gamma.`);
  } else out.push({ none: `Nothing is hedged, so the book carries a delta of ${openLots(r.net.delta)}.`, once: `The desk does not adjust, so delta has drifted to ${openLots(r.net.delta)}.`, weekly: `The next rebalance is not due, so delta has drifted to ${openLots(r.net.delta)}.`, band: `Delta is ${openLots(r.net.delta)}, inside the limit of ${shares(0.05 * st.mk.mult * SIZE)}, so the desk waits.` }[d.method] || 'Delta is still close to zero, so there is nothing to trade.');
  const g0 = Math.abs(sim.rows[0].C.gamma), g1 = Math.abs(r.net.gamma);
  if (g0 > tiny() && g1 > 2 * g0) out.push(`Gamma is now ${num(g1 / g0, 1)} times the client trade's gamma on day one, so small moves force large trades.`);
  return out.join(' ');
}
function breakdown(why, total) {
  const top = Math.max(1, ...WHY.map(([k]) => Math.abs(why[k])));
  return WHY.map(([k, t]) => { const v = why[k], w = Math.abs(v) / top * 50; return `<div><span>${adapt(t)}</span><i><u class="${v < 0 ? 'lo' : ''}" style="width:${w}%;left:${v < 0 ? 50 - w : 50}%"></u></i><em>${signed(v, kfmt)}</em></div>`; }).join('') + `<div class="sum"><span>Final result</span><i style="visibility:hidden"></i><em>${signed(total, kfmt)}</em></div>`;
}
// Day-by-day chart. at: { days, i, pick(i) } says which trade it shows and what a click does
function track(id, o, at = { days: sim.days, i: st.dk.i, pick: b => { st.dk.i = b; walk(); } }) {
  const svg = $(id), W = svg.clientWidth || 300, H = 190, L = 56, R = 10, T = 24, B = 24, xs = at.days, end = xs[xs.length - 1], v = o.series.flatMap(s => s.ys);
  let lo = Math.min(...v, o.zero ? 0 : Infinity), hi = Math.max(...v, o.zero ? 0 : -Infinity); if (hi - lo < 1e-6) { hi++; lo--; } const pad = (hi - lo) * 0.07; hi += pad; lo -= pad;
  const X = d => L + d / end * (W - L - R), Y = y => T + (hi - y) / (hi - lo) * (H - T - B), day = xs[at.i]; let h = '';
  for (const t of ticks(lo, hi, 3)) h += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t || !o.zero ? 'var(--rule)' : 'var(--soft)'}"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" fill="var(--soft)">${o.fmt(t)}</text>`;
  h += `<text x="${L}" y="${H - 6}" fill="var(--soft)">Day 0</text><text x="${W - R}" y="${H - 6}" text-anchor="end" fill="var(--soft)">Day ${end}</text>`;
  for (const s of o.series.slice().reverse()) h += `<path d="M${s.ys.map((y, i) => (o.step && i ? X(xs[i]).toFixed(1) + ' ' + Y(s.ys[i - 1]).toFixed(1) + 'L' : '') + X(xs[i]).toFixed(1) + ' ' + Y(y).toFixed(1)).join('L')}" fill="none" stroke="${s.color}" stroke-width="${s.w}" stroke-linejoin="round"/>`;
  const y = o.series[0].ys[at.i];
  h += `<line x1="${X(day)}" x2="${X(day)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" opacity=".55"/><circle cx="${X(day)}" cy="${Y(y)}" r="5.5" fill="var(--line)" stroke="var(--bg)" stroke-width="2"/><text x="${Math.max(L + 45, Math.min(W - 50, X(day)))}" y="13" text-anchor="middle" font-weight="600" fill="var(--ink)">${o.fmt(y)}</text>`;
  svg.style.height = H + 'px'; svg.innerHTML = h;
  svg.onpointermove = e => { if (e.pointerType === 'mouse') pickDay(e); }; svg.onclick = pickDay;
  function pickDay(e) { const f = (e.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * end; let b = 0; xs.forEach((d, i) => { if (Math.abs(d - f) < Math.abs(xs[b] - f)) b = i; }); if (b !== at.i) at.pick(b); }
}
function walk() {
  const i = st.dk.i, r = sim.rows[i], n = sim.rows.length - 1, last = i === n;
  $('kDay').value = i; $('oKDay').textContent = `${r.day} of ${sim.days[n]}`; $('kStory').textContent = adapt(story(i));
  track('kS', { fmt: px, series: [{ ys: sim.path.S, color: 'var(--line)', w: 2.5 }] });
  track('kH', { fmt: lots, zero: true, step: true, series: [{ ys: sim.rows.map(x => x.sh), color: 'var(--line)', w: 2.5 }] });
  track('kP', { fmt: kfmt, zero: true, series: [{ ys: sim.rows.map(x => x.total), color: 'var(--line)', w: 2.5 }, { ys: sim.rows.map(x => x.bare), color: 'var(--past)', w: 1.75 }] });
  const cell = (g, v) => `<td>${(g === 'theta' || g === 'vega' || g === 'rho') ? kfmt(v) : g === 'gamma' && isFut() ? num(v / st.mk.mult, 2) : lots(v)}</td>`, zero = { delta: 0, gamma: 0, theta: 0, vega: 0, rho: 0 };
  const rows = [['Client trade', r.C], ['Shares', { ...zero, delta: r.sh }], ['Hedge options', r.O], ['Whole book', r.net]];
  $('kBook').innerHTML = `<table><thead><tr><th></th>${G5.map(g => `<th>${cap(g)}</th>`).join('')}</tr></thead><tbody>${rows.map(([t, o], k) => `<tr${k === 3 ? ' class="here"' : ''}><th scope="row">${t}</th>${G5.map(g => cell(g, o[g])).join('')}</tr>`).join('')}</tbody></table>`;
  $('kOpen').textContent = adapt(last ? 'The front options have expired. The table shows the book just before the hedge is closed.' : st.dk.method === 'none' ? 'Every Greek is open. The desk is making the same bet as anyone else holding this trade.' : r.opts.length ? 'Shares fix delta. The two hedge options were sized to cancel gamma and vega on the day they were bought, and drift until the next weekly change.' : 'Shares can only fix delta. The gamma and vega of the client trade stay in the book.');
  $('kWhy').innerHTML = breakdown(sim.why, sim.total);
  const ds = [-0.2, -0.1, -0.05, 0, 0.05, 0.1, 0.2], dv = [-5, 0, 10, 20], j = Math.min(i, n - 1), g = dv.map(v => ds.map(s => Desk.stress(sim, j, c.m, s, v))), flat = g.flat(), worst = Math.min(...flat), big = Math.max(1, ...flat.map(Math.abs));
  $('kStress').innerHTML = `<table><thead><tr><th>Volatility</th>${ds.map(s => `<th>${s ? (s > 0 ? '+' : '−') + Math.abs(s * 100).toFixed(0) + '%' : 'No move'}</th>`).join('')}</tr></thead><tbody>${g.map((row, a) => `<tr><th scope="row">${dv[a] ? (dv[a] > 0 ? '+' : '−') + Math.abs(dv[a]) + ' pts' : 'Same'}</th>${row.map(v => `<td${v === worst && v < -0.5 ? ' class="worst"' : ''} style="background:color-mix(in srgb,${v < 0 ? 'var(--neg)' : 'var(--pos)'} ${Math.round(Math.sqrt(Math.abs(v) / big) * 45)}%,var(--panel))">${kfmt(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

/* ---------- theoretical prices ---------- */
const opx = v => '$' + v.toFixed(st.S < 20 ? 3 : 2);
function theory() {
  const r = st.r / 100, m = { S: st.S, r, q: isFut() ? r : st.q / 100 }, front = E.front(st.legs), ask = Math.min(1500, Math.max(1, Math.round(+$('tDays').value) || front));
  const exp = mkt && M.near(mkt.chain.exps, ask), d = exp ? exp.d : ask, at = (t, k, days, v) => E.option(t, st.S, k, days / 365, r, m.q, v), unit = isFut() ? kind(st.mk.kind)[3] : 'share';
  let sum = 0, real = 0, gap = false; const two = q => q ? `${opx(q[0])} to ${opx(q[1])}` : 'No quote';
  const rowsL = st.legs.map(l => {
    const S = l.t === 'S', p = S ? st.S : at(l.t, l.k, l.d, l.v ?? st.iv / 100).price, cost = x => S && isFut() ? 0 : -l.q * x * st.mk.mult, q = mkt && !S ? mkt.get(l.t, l.k, l.d) : null, rp = S ? p : q && q[l.q > 0 ? 1 : 0];
    sum += cost(p); if (rp == null) gap = true; else real += cost(rp);
    return `<tr><th scope="row">${l.q > 0 ? 'Buy' : 'Sell'} ${Math.abs(l.q)} ${S ? (isFut() ? 'futures' : `× ${st.mk.mult} shares`) : `${px(l.k)} ${l.t === 'C' ? 'call' : 'put'}, ${plural(l.d, 'day')}`}</th><td>${S ? px(p) : opx(p)}</td>${mkt ? `<td>${S ? px(p) : two(q)}</td>` : ''}<td>${signed(cost(p))}</td>${mkt ? `<td>${rp == null ? '' : signed(cost(rp))}</td>` : ''}</tr>`; }).join('');
  $('tLegs').innerHTML = `<table><thead><tr><th>Leg</th>${mkt ? `<th>Model per ${unit}</th><th>Market bid to ask</th><th>Model cost or credit</th><th>Market cost or credit</th>` : `<th>Per ${unit}</th><th>Cost or credit</th>`}</tr></thead><tbody>${rowsL}<tr class="here"><th scope="row">Whole strategy</th><td></td>${mkt ? '<td></td>' : ''}<td>${signed(sum)}</td>${mkt ? `<td>${gap ? 'Not all quoted' : signed(real)}</td>` : ''}</tr></tbody></table>`;
  const raw = st.S * st.iv / 100 * Math.sqrt(d / 365) / 3, p10 = 10 ** Math.floor(Math.log10(raw)), step = [1, 2.5, 5, 10].map(x => x * p10).find(x => x >= raw), mid = Math.round(st.S / step); let ks = [];
  for (let i = mid + 6; i >= mid - 6; i--) { const k = +(i * step).toPrecision(8); if (k > 0) ks.push(k); }
  if (exp) { const all = [...new Set([...exp.C, ...exp.P].map(x => x[0]))]; ks = [...new Set(ks.map(k => M.near(all, k, x => x)))].sort((a, b) => b - a); }
  const atm = M.near(ks, st.S, x => x);
  $('tChain').innerHTML = `<table><thead><tr><th>Strike</th>${mkt ? '<th>Call model</th><th>Call market</th><th>Call delta</th><th>Put model</th><th>Put market</th><th>Put delta</th><th>Model volatility</th><th>Market volatility</th>' : '<th>Call</th><th>Call delta</th><th>Put</th><th>Put delta</th><th>Volatility</th>'}</tr></thead><tbody>${ks.map(k => {
    const v = t => (chain && M.legVol(chain, { t, k, d }, m)) || (curved() ? onCurve(k, d) : st.iv / 100), vc = v('C'), vp = v('P'), a = at('C', k, d, vc), b = at('P', k, d, vp), out = k >= st.S ? 'C' : 'P', q = mkt && mkt.get(out, k, d), iv = q && E.implied(out, (q[0] + q[1]) / 2, st.S, k, d / 365, r, m.q);
    return `<tr${k === atm ? ' class="here"' : ''}><th scope="row">$${+k.toFixed(4)}</th><td>${opx(a.price)}</td>${mkt ? `<td>${two(mkt.get('C', k, d))}</td>` : ''}<td>${num(a.delta, 2)}</td><td>${opx(b.price)}</td>${mkt ? `<td>${two(mkt.get('P', k, d))}</td>` : ''}<td>${num(b.delta, 2)}</td><td>${mkt ? num(vc * 100, 1) + '%</td><td>' + (iv ? num(iv * 100, 1) + '%' : '') : num((vc + vp) * 50, 1) + '%'}</td></tr>`; }).join('')}</tbody></table>`;
  $('tDays').placeholder = front; $('theory').classList.toggle('both', !!mkt); $('tHead').textContent = mkt ? 'Theoretical prices beside the market' : 'Theoretical prices'; $('tExp').textContent = exp ? `Strikes expiring ${exp.date}, in ${plural(d, 'day')}` : 'Every strike near the price';
  let gapText = ''; const f = curved() && mkt.smile.fits.find(x => x.d === d);
  $('tCurve').hidden = !(mkt && mkt.smile); if (mkt && mkt.smile) { $('tMode').value = mkt.mode; skew(ks, d, exp, m); }
  if (curved()) {
    const at0 = onCurve(st.S, d) * 100, low = onCurve(st.S * 0.9, d) * 100, gap = low - at0;
    gapText = `For this expiry, volatility is about ${num(at0, 0)}% at the price and ${num(low, 0)}% for a strike 10% below it. ${gap > 0.75 ? 'Traders pay extra for protection against a fall, which is called skew.' : gap < -0.75 ? 'Here lower strikes are cheaper, which is unusual for stocks.' : 'The two are close, so there is little skew here.'}${f ? ` Near the price, the curve is within ${num(Math.max(0.1, f.miss * 100), 1)} points of the quotes on average.` : ' This expiry had too few quotes for its own curve, so the nearest expiries are used.'}`;
  } else if (mkt) try {
    const lv = M.legVol(mkt.chain, { t: 'C', k: st.S, d }, m), lp = M.legVol(mkt.chain, { t: 'P', k: st.S, d }, m), iv = (lv + lp) * 50, diff = iv - st.iv;
    if (lv && lp) gapText = `For this expiry the market is pricing about ${num(iv, 0)}% volatility and the model uses ${num(st.iv, 0)}%, ${Math.round(iv) === Math.round(st.iv) ? 'so the two are close.' : diff > 0 ? 'so options near the price cost more than the model says.' : 'so options near the price cost less than the model says.'}`;
  } catch {}
  $('tGap').textContent = gapText; $('tGap').hidden = !gapText;
  $('tSrc').textContent = !mkt ? '' : (mkt.source === 'alpaca' ? `Market quotes come from Alpaca's free feed${mkt.time ? `, the newest from ${new Date(mkt.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}. They are close to the real quotes but not exact.` : `Market quotes come from Yahoo Finance and are about 15 minutes old while the market is open.${mkt.why ? ` ${mkt.why}, so Yahoo is used instead.` : ''}`) + ' The market cost or credit assumes you buy at the ask and sell at the bid. Market volatility is worked out from the out-of-the-money option at each strike.';
  $('tSrc').hidden = !mkt;
  $('tNote').textContent = `Priced with ${isFut() ? 'Black-76' : 'Black-Scholes-Merton'} at ${px(st.S)}, a ${num(st.r, 1)}% interest rate${isFut() ? '' : ` and a ${num(st.q, 1)}% dividend yield`}. ` + (chain ? 'Volatility comes from the option chain you loaded.' : curved() ? 'Volatility comes from an SVI curve, a standard shape for volatility by strike, fitted to the market quotes for each expiry.' : st.mk.how === 'curve' && !mkt ? 'Volatility comes from quotes loaded earlier. Load the ticker again to refresh them.' : mkt || st.mk.how === 'history' ? 'Volatility is how much the price moved over the last 30 trading days.' + (mkt ? '' : ' Market prices usually differ, because traders price in what they expect next.') : 'Volatility is the figure you typed, or the example.') + (mkt ? '' : ' These are model values, not quotes.');
}

// The model's volatility at each strike as a line, with the market's as dots
function skew(ks, d, exp, m) {
  const svg = $('tSkew'), W = svg.clientWidth || 300, H = 240, L = 48, R = 12, T = 14, B = 26, a = Math.min(...ks), b = Math.max(...ks), dots = [];
  for (const t of ['P', 'C']) for (const [k, mid] of exp[t]) if (mid && k >= a && k <= b && (t === 'C') === (k >= m.S)) { const v = E.implied(t, mid, m.S, k, d / 365, m.r, m.q); if (v) dots.push([k, v * 100]); }
  const line = Array.from({ length: 81 }, (_, i) => { const k = a + (b - a) * i / 80; return [k, curved() ? onCurve(k, d) * 100 : st.iv]; }), all = [...dots, ...line].map(p => p[1]); let lo = Math.min(...all), hi = Math.max(...all); const pad = Math.max(1, (hi - lo) * 0.12); lo = Math.max(0, lo - pad); hi += pad;
  const X = k => L + (k - a) / (b - a || 1) * (W - L - R), Y = v => T + (hi - v) / (hi - lo) * (H - T - B); let h = '';
  for (const t of ticks(lo, hi, 4)) if (t >= lo) h += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--rule)"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" fill="var(--soft)">${num(t, t % 1 ? 1 : 0)}%</text>`;
  for (const t of ticks(a, b, Math.max(2, Math.floor(W / 90)))) { const x = X(t); if (x > L + 8 && x < W - 20) h += `<text x="${x}" y="${H - 6}" text-anchor="middle" fill="var(--soft)">${px(t)}</text>`; }
  h += `<line x1="${X(m.S)}" x2="${X(m.S)}" y1="${T}" y2="${H - B}" stroke="var(--ink)" opacity=".35"/><path d="M${line.map(([k, v]) => X(k).toFixed(1) + ' ' + Y(v).toFixed(1)).join('L')}" fill="none" stroke="var(--line)" stroke-width="2.5"/>`;
  dots.sort((p, q) => p[0] - q[0]); const every = Math.ceil(dots.length / Math.max(8, W / 30));   // thin out crowded strikes so the line stays visible
  for (const [k, v] of dots.filter((_, i) => i % every === 0)) h += `<circle cx="${X(k)}" cy="${Y(v)}" r="3.5" fill="var(--ink)" stroke="var(--bg)" stroke-width="1.5"><title>${px(k)}: market ${num(v, 1)}%</title></circle>`;
  svg.setAttribute('height', H); svg.style.height = H + 'px'; svg.innerHTML = h;
}

/* ---------- choosing a market ---------- */
const CKEY = KEY + '-chain', say = (t, bad) => { $('uMsg').textContent = t; $('uMsg').className = bad ? 'minus' : ''; if (t && bad) panel(true); };
function saveChain() { try { chain ? localStorage.setItem(CKEY, JSON.stringify(chain)) : localStorage.removeItem(CKEY); } catch {} }
const panel = on => { $('market').hidden = !on; $('mkOpen').setAttribute('aria-expanded', on); };
function marketLine() {
  const k = kind(st.mk.kind), nm = st.mk.name || (isFut() ? k[1].replace(' futures', '') : 'Example stock');
  $('mkNow').textContent = `${nm} ${px(st.S)}, ${num(st.iv, st.iv % 1 ? 1 : 0)}% volatility. Change ${PRICES ? 'ticker' : 'market'}`;
  for (const el of document.querySelectorAll('[data-a]')) { el.dataset.o ??= el.textContent; el.textContent = adapt(el.dataset.o); }
}
function marketForm(kd = st.mk.kind, fresh) {
  if (PRICES) kd = 'stock';
  const k = kind(kd), fut = kd !== 'stock';
  $('uKind').value = kd; $('uUnit').textContent = fut ? `${cap(k[3] === 'MMBtu' ? 'MMBtu' : k[3] + 's')} per contract` : 'Shares per contract';
  $('uMult').value = fresh ? k[2] : st.mk.mult; $('uPrice').value = fresh ? '' : st.S; $('uVol').value = fresh ? k[4] : +st.iv.toFixed(1); $('uName').value = fresh ? '' : st.mk.name;
  $('uTip').textContent = PRICES ? `Type a US stock or ETF, such as AAPL or SPY. Options are priced by the model from its closing price on ${dayText(PRICES)}, which is the latest this site has. Prices are not updated.` : fut ? `Type the futures price in dollars per ${k[3]}. ${'ZC ZS ZW'.includes(kd) ? 'Grain prices are quoted in cents, so enter 450 cents as 4.50. ' : ''}The volatility shown is only a starting guess, so replace it with a quoted one.${yahoo && kd !== 'other' ? ' Or load the front-month contract with the button.' : ''}` : yahoo ? 'Type any ticker priced in US dollars, such as AAPL or SPY, and load it. Prices can be about 15 minutes old. Options are priced by the model, with real quotes beside them for stocks, ETFs and indexes.' : isLive ? 'Type a US ticker and load it. For other markets, type the price and volatility yourself, or load a chain below.' : 'This page cannot fetch live prices, so type the price and volatility, or load a chain below. Any listed stock works, in any country.';
}
function useMarket(mk, S, iv, q = 0, quotes = null, moved = iv) {
  mkt = quotes; $('tDays').value = '';
  st.mk = mk; st.S = +S.toPrecision(8); st.iv = +(iv * 100).toFixed(2); st.q = +(q * 100).toFixed(2); st.wide = Math.min(4, Math.max(0.2, iv / 0.25)); st.dk.rv = Math.max(1, Math.round(moved * 100));
  mapKey = ''; saveChain(); marketForm(); choose(st.id);
}
function loadText(text, fallbackName) {
  const kd = $('uKind').value, fut = kd !== 'stock', was = chain, typed = +$('uPrice').value || null, name = $('uName').value.trim();
  try {
    const x = M.parse(text, { days: +$('uDays').value, price: kd !== st.mk.kind || typed !== st.S || !st.mk.name ? typed : null });
    if (x.kind === 'history') {
      if (!x.vol) throw new Error('The last 30 prices include a zero or negative value, so no volatility can be worked out.');
      chain = null; userHist = { ...x, name: name || fallbackName || 'Your price history', fut }; st.hs = { ...st.hs, set: 'user', start: '' }; realKey = '';
      useMarket({ kind: kd, name: name || fallbackName || '', mult: +$('uMult').value || kind(kd)[2], how: 'history' }, x.last, x.vol);
      say(`Loaded ${x.d.length.toLocaleString('en-US')} daily prices up to ${M.iso(x.d[x.d.length - 1])}. Volatility is set to ${num(x.vol * 100, 1)}%, how much the price really moved over the last 30 trading days. That is not an option quote.`);
    } else {
      const lv = M.level(x, st.r / 100, fut); chain = x;
      // check the current strategy fits before changing anything
      try { M.fit(x, LIB.find(s => s.id === st.id).legs.map(l => ({ ...l, k: l.t === 'S' ? 0 : target(l.k, lv.S, lv.iv / 0.25) })), { S: lv.S, r: st.r / 100, q: fut ? st.r / 100 : lv.q }); } catch { st.id = 'long-call'; }
      useMarket({ kind: kd, name: name || x.name, mult: +$('uMult').value || kind(kd)[2], how: 'chain' }, lv.S, lv.iv, lv.q);
      say(`Loaded ${x.count.toLocaleString('en-US')} option prices across ${plural(x.exps.length, x.exps.length === 1 ? 'expiry' : 'expirie')}, dated ${x.date}. Every leg now uses its own listed strike, expiry and volatility.`);
    }
  } catch (e) { chain = was; say(e.message, true); }
}
/* Live prices exist only where the page runs with its own server. */
let isLive = false, yahoo = false;
async function checkLive() {
  if (PRICES) {
    isLive = true; $('liveBox').hidden = false; $('uCodeL').hidden = true; $('uNameL').textContent = 'Ticker'; $('uLive').textContent = LOAD(); marketForm(); panel(true);
    for (const e of document.querySelectorAll('.pdate')) e.textContent = dayText(PRICES);
    return;
  }
  try { const r = await fetch('api/market'), j = r.ok && (r.headers.get('content-type') || '').includes('json') ? await r.json() : null; isLive = !!(j && j.live); yahoo = isLive && j.source === 'yahoo'; } catch {}
  if (!isLive) return;
  $('liveBox').hidden = false; $('uNameL').textContent = 'Ticker'; try { $('uCode').value = sessionStorage.getItem('access-code') || ''; } catch {}
  for (const e of document.querySelectorAll('.online')) e.hidden = false; for (const e of document.querySelectorAll('.offline')) e.hidden = true;
  for (const e of document.querySelectorAll('.alpaca')) e.hidden = yahoo; for (const e of document.querySelectorAll('.yahoo')) e.hidden = !yahoo; $('uCodeL').hidden = yahoo; $('uLive').textContent = LOAD();
  if (!$('market').hidden) marketForm();
}
const SOURCE = { alpaca: 'Alpaca', yahoo: 'Yahoo Finance' };
const LOAD = () => PRICES ? 'Load this ticker' : yahoo ? 'Load delayed prices' : 'Load live prices for this ticker';
// Closing prices saved with the public website, in one file per first two letters
async function saved(t) {
  if (!/^[A-Z]{1,5}(\.[A-Z])?$/.test(t)) throw new Error('Type a US ticker of up to five letters, such as AAPL or BRK.B.');
  const r = await fetch(`data/${t.slice(0, 2)}.json`), none = `${t} is not in the list. This site has about 5,500 US stocks and ETFs that trade often and cost at least $1. It leaves out indexes, futures and most tickers that split recently.`;
  if (r.status === 404) throw new Error(none); if (!r.ok) throw new Error('The prices could not be loaded. Try again in a moment.');
  const f = await r.json(), p = Object.hasOwn(f.closes, t) && f.closes[t]; if (!p) throw new Error(none);
  const history = f.days.map((d, i) => [d, p[i]]).filter(x => x[1] > 0), [date, price] = history[history.length - 1];
  return { symbol: t, price, date, quotes: [], history };
}
async function loadLive() {
  const kd = yahoo ? $('uKind').value : 'stock', fut = kd !== 'stock'; if (kd === 'other') return say('Pick one of the named commodities, or type the price yourself.', true);
  const t = fut ? kind(kd)[1] : $('uName').value.trim().toUpperCase(), b = $('uLive'), was = chain; if (!t) return say('Type a ticker first, such as AAPL.', true);
  b.disabled = true; b.textContent = `Loading ${t}...`; say('');
  try {
    const r = PRICES ? { ok: true, json: () => saved(t) } : await fetch('api/market?symbol=' + encodeURIComponent(fut ? kd : t) + (fut ? '&kind=' + kd : ''), { headers: { 'x-access-code': $('uCode').value } }), j = PRICES ? await r.json() : await r.json().catch(() => ({ error: 'The server gave no usable answer.' }));
    if (!r.ok) throw new Error(j.error || 'The server could not load that ticker.');
    if (!PRICES) try { sessionStorage.setItem('access-code', $('uCode').value); } catch {}
    const x = M.live(j), at = j.time ? new Date(j.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : j.date, mk = { kind: kd, name: t, mult: kind(kd)[2], how: x.chain ? 'chain' : 'history' };
    if (!x.chain && !(x.history && x.history.vol)) throw new Error(`${t} last traded at ${px(j.price)}, but there are no options or price history to take a volatility from.`);
    const lv = x.chain && M.level(x.chain, st.r / 100, false);
    if (x.history) { userHist = { ...x.history, name: `${t}, ${M.iso(x.history.d[0]).slice(0, 4)} to ${PRICES ? dayText(PRICES) : 'today'}`, fut, live: PRICES ? 'IEX' : yahoo ? 'Yahoo Finance' : 'Alpaca' }; st.hs = { ...st.hs, set: 'user', start: '' }; realKey = ''; }
    chain = x.chain;
    if (chain) { try { M.fit(chain, LIB.find(s => s.id === st.id).legs.map(l => ({ ...l, k: l.t === 'S' ? 0 : target(l.k, lv.S, lv.iv / 0.25) })), { S: lv.S, r: st.r / 100, q: lv.q }); } catch { st.id = 'long-call'; } }
    let quotes = null, none = '';
    if (yahoo && !fut) try {
      b.textContent = 'Loading option quotes...';
      const o = await fetch(`api/options?symbol=${encodeURIComponent(t)}&price=${j.price}`), k = await o.json(); if (!o.ok) throw new Error(k.error); quotes = M.quotes(k, j.price); if (!quotes.chain) throw new Error('No option quotes were found for this ticker.');
    } catch (e) { quotes = null; none = ' ' + (e instanceof TypeError || e instanceof SyntaxError ? 'The option quotes could not be loaded.' : e.message); }
    const moved = x.history ? x.history.vol : lv.iv; let iv = lv ? lv.iv : moved;
    if (quotes) {   // fit the curve with the same rounded figures the page will price with
      const m = { S: +j.price.toPrecision(8), r: st.r / 100, q: +((j.yield || 0) * 100).toFixed(2) / 100 }; quotes.smile = M.smile(quotes.chain, m); quotes.m = m; quotes.moved = moved; quotes.mode = quotes.smile ? 'curve' : 'flat';
      if (quotes.smile) { iv = +M.curveVol(quotes.smile, m.S, M.near(quotes.smile.fits, 45).d, m).toFixed(4); quotes.iv = quotes.atm = iv; mk.how = 'curve'; }
    }
    useMarket(mk, j.price, iv, lv ? lv.q : j.yield || 0, quotes, moved);
    say((PRICES ? `${t} closed at ${px(j.price)} on ${dayText(j.date)}. ` : `${t} at ${px(j.price)}, last traded ${at}. `) + (chain ? `Loaded ${chain.count.toLocaleString('en-US')} option prices across ${plural(chain.exps.length, chain.exps.length === 1 ? 'expiry' : 'expirie')}.` : quotes && quotes.smile ? `Options are priced by the model, with a volatility for each strike fitted to option quotes from ${SOURCE[quotes.source]}. It is ${num(iv * 100, 1)}% near the price.` : `${yahoo || PRICES ? 'Options are priced by the model' : 'No options were found, so options are priced by the model'}, using ${num(x.history.vol * 100, 1)}% volatility, which is how much the price moved over the last 30 trading days.`) + (quotes ? quotes.smile ? '' : ` Option quotes from ${SOURCE[quotes.source]} are shown beside them.` : none) + (x.history ? ' The hedging test below now uses its real price history.' : ''));
  } catch (e) { chain = was; say(e instanceof TypeError ? 'The server could not be reached. Check your connection.' : e.message, true); }
  b.disabled = false; b.textContent = LOAD();
}
function demoChain() {
  const S = 180, t = M.today(), out = ['underlying_price,expiration,strike,type,bid,ask'];
  for (const d of [17, 45, 80, 171, 360]) for (let k = 100; k <= 270; k += 5) for (const ty of ['C', 'P']) { const v = 0.32 - 0.22 * Math.log(k / S) + 0.25 * Math.log(k / S) ** 2 + 0.6 / (d + 20) , p = E.option(ty, S, k, d / 365, 0.04, 0, v).price; if (p > 0.02) out.push([S, M.iso(t + d), k, ty, (p * 0.99).toFixed(3), (p * 1.01).toFixed(3)].join()); }
  $('uKind').value = 'stock'; $('uName').value = 'Made-up example'; $('uMult').value = 100; loadText(out.join('\n'));
}

/* ---------- hedging on real prices ---------- */
const SETS = {
  sp500: { name: 'S&P 500, 2019 to 2020', file: 'history-sp500.csv', fut: false, index: 'VIX', marks: [['Covid crash', '2020-02-19'], ['Calm of 2019', '2019-07-01']], src: 'S&P 500 daily closes from Yahoo Finance, as saved in the public repository for the book Hands-On Data Analysis with Pandas. VIX daily closes from Cboe, through the public datasets/finance-vix repository.' },
  wti: { name: 'WTI crude oil, 2009 to 2026', file: 'history-wti.csv', fut: true, index: 'OVX', marks: [['Covid crash', '2020-02-19'], ['2014 price collapse', '2014-10-15'], ['Ukraine invasion', '2022-02-16']], src: 'Cushing WTI daily spot prices from the US Energy Information Administration, through the public datasets/oil-prices repository. OVX daily closes from Cboe, as saved in the public phykit/payoff-diagram repository. Spot is used in place of the futures contract a desk would really trade.' }
};
// Yahoo and Cboe figures are not on the public website, so it has crude oil only, priced from past moves
if (PRICES) { delete SETS.sp500; Object.assign(SETS.wti, { index: 'past price moves', src: 'Cushing WTI daily spot prices from the US Energy Information Administration, through the public datasets/oil-prices repository. Spot is used in place of the futures contract a desk would really trade. Each option is priced from how much oil moved over the 21 trading days before, which is a model, not a quote.' }); st.hs.set = 'wti'; }
const hist = {}; let realKey = '', tests = null, ep = null, rjob = 0;
const hset = () => st.hs.set === 'user' && userHist ? { name: userHist.name, fut: userHist.fut, index: userHist.observed ? 'your volatility column' : 'past price moves', marks: [], src: userHist.observed ? 'Prices and volatility come from the file you loaded.' : (userHist.live ? `Daily closes come from ${userHist.live}${userHist.fut ? ', joining each front-month contract to the next' : PRICES ? ', the last trade there each day, adjusted for known splits but not for dividends' : ', adjusted for splits and dividends'}.` : 'Prices come from the file you loaded.') + ' The history has no option volatility, so each option is priced from how much the market moved over the 21 trading days before. That is a model, not a quote.' } : SETS[st.hs.set] || SETS.wti;
const hm = () => ({ iv: 0.2, r: st.r / 100, q: hset().fut ? st.r / 100 : st.q / 100, fut: hset().fut });
const hopts = k => ({ ...opts(k), level: st.hs.level / 100 });
async function real() {
  const hs = st.hs; if (hs.set === 'user' ? !userHist : !SETS[hs.set]) hs.set = Object.keys(SETS)[0];
  const list = [...Object.entries(SETS).map(([k, v]) => [k, v.name]), ...(userHist ? [['user', userHist.name]] : [])];
  $('rSet').replaceChildren(...list.map(([k, t]) => new Option(t, k, false, k === hs.set)));
  $('rHedge').value = st.dk.method; for (const o of $('rHedge').options) o.textContent = adapt(METHODS[o.index][1], hset().fut); $('rLevel').value = hs.level;
  const set = hset(), user = hs.set === 'user', d = st.dk, legsNow = st.legs.map(l => ({ ...l, k: l.k, v: null }));
  if (!st.legs.some(l => l.t !== 'S')) { $('rHead').textContent = 'Tested on real prices: add a call or a put first'; return; }
  const key = JSON.stringify([legsNow, st.S, hs.set, hs.level, d.side, d.edge, d.bps, st.r, set.fut, user && userHist.d.length, set.name]);
  if (key === realKey) return tests && showReal();
  realKey = key; const my = ++rjob, S0 = st.S, id = hs.set; $('real').style.opacity = 0.6;
  try { if (!user && !hist[id]) { const q = await fetch(set.file); if (!q.ok) throw 0; hist[id] = M.parse(await q.text()); } }
  catch { if (my === rjob) { realKey = ''; $('real').style.opacity = 1; $('rHead').textContent = 'The price history could not be loaded. Reload the page to try again.'; } return; }
  if (my !== rjob) return;
  const h = user ? userHist : hist[id], res = {}, m = hm(), step = Math.max(5, Math.ceil(h.d.length / 850));
  const next = i => { if (my !== rjob) return; if (i === METHODS.length) { tests = { res, h, legs: legsNow, S0, m, set, step }; $('real').style.opacity = 1; return showReal(); } res[METHODS[i][0]] = M.test(h, legsNow, S0, hopts(METHODS[i][0]), m, step); setTimeout(next, 0, i + 1); };
  setTimeout(next, 0, 0);
}
const avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
function pickTrade(date) {   // open the stored trade that starts on or just before a date
  st.hs.start = date; showReal();
}
function showReal() {
  const { res, h, legs: L, S0, m, set, step } = tests, d = st.dk, R = res[d.method], T = R.trades;
  $('rNote').textContent = `Prices are real daily closes. Option prices are modelled, not recorded: every strike uses ${set.index === 'past price moves' ? 'a volatility estimated from past price moves' : `the ${set.index} level of that day`}${st.hs.level === 100 ? '' : `, times ${st.hs.level}%`}. The page's ${num(st.r, st.r % 1 ? 2 : 0)}% interest rate is used throughout.`;
  if (T.length < 3) { $('rHead').textContent = 'This history is too short for the expiries in this strategy'; for (const i of ['rLesson', 'rStory', 'rEp']) $(i).textContent = ''; for (const i of ['rAll', 'rTable', 'rWhy', 'rPick', 'rS', 'rV', 'rP']) $(i).innerHTML = ''; $('rSrc').textContent = set.src; return; }
  const win = avg(T, t => +(t.total > 0)), mean = avg(T, t => t.total), worst = T.reduce((a, b) => b.total < a.total ? b : a), best = T.reduce((a, b) => b.total > a.total ? b : a), iv = avg(T, t => t.iv0), rl = avg(T, t => t.real), bareWorst = Math.min(...T.map(t => t.bare));
  $('rHead').textContent = `On real prices, the desk ${mean >= 0 ? 'made' : 'lost'} ${kfmt(Math.abs(mean))} a trade on average, and its worst trade ${worst.total < 0 ? 'lost' : 'made'} ${kfmt(Math.abs(worst.total))}`;
  $('rLesson').textContent = `${Math.round(win * 100)}% of ${T.length} trades made money. ${d.method === 'none' ? '' : `With no hedge, the worst trade would have ${bareWorst < 0 ? 'lost' : 'made'} ${kfmt(Math.abs(bareWorst))}. `}Options were priced for ${num(iv * 100, 0)}% volatility on average and the market then moved ${num(rl * 100, 0)}%${Math.round(iv * 100) === Math.round(rl * 100) ? ', about the same' : iv > rl ? ', so option sellers were paid for risk that usually did not arrive' : ', so option buyers got more movement than they paid for'}.${R.skipped ? ` ${plural(R.skipped, 'trade')} covering 20 April 2020, when oil closed below zero, ${R.skipped === 1 ? 'is' : 'are'} left out because this model cannot price a negative price.` : ''}`;
  const day = M.dayNo(st.hs.start || (set.marks[0] || [])[1]), i = day == null ? worst.i : h.d.reduce((b, x, j) => x <= day ? j : b, 0);
  ep = M.trade(h, i, L, S0, hopts(d.method), m, true); if (!ep || ep.skip) ep = M.trade(h, worst.i, L, S0, hopts(d.method), m, true);
  $('rPick').innerHTML = [['Worst for the desk', worst.date], ['Best for the desk', best.date], ...set.marks].map(([t, x]) => `<button data-d="${x}" aria-pressed="${x === ep.date}">${t}</button>`).join('');
  scatter(T, h); episode(0, ep.days.length - 1);
  $('rTable').innerHTML = `<table><thead><tr><th>Method</th><th>Average</th><th>Worst</th><th>Made money</th></tr></thead><tbody>${METHODS.map(([k, t]) => { const a = res[k].trades, f = x => x.total; return `<tr${k === d.method ? ' class="here"' : ''}><td>${adapt(t, set.fut)}</td><td>${signed(avg(a, f), kfmt)}</td><td>${signed(Math.min(...a.map(f)), kfmt)}</td><td>${Math.round(avg(a, x => +(x.total > 0)) * 100)}%</td></tr>`; }).join('')}</tbody></table>`;
  $('rSrc').textContent = `Sources: ${set.src} What to doubt: ${set.index === 'VIX' || set.index === 'OVX' ? `${set.index} usually sits above the volatility of a typical at-the-money option, which flatters anyone selling options, so try 90% in the box above. ` : ''}Trades overlap, so ${T.length} trades are far fewer independent tests. Results use closing prices only${step > 5 ? `, with a trade every ${step} trading days` : ''}. Strikes sit at the same distance from the price as in the strategy above.`;
}
function episode(_, i) {
  const n = ep.days.length - 1, a = ep.rows[i], at = { days: ep.days, i, pick: b => episode(0, b) }, w = ep.why, hedged = st.dk.method !== 'none';
  const main = WHY.filter(([k]) => k !== 'margin').map(([k, t]) => [t, w[k]]).sort((x, y) => ep.total < 0 ? x[1] - y[1] : y[1] - x[1])[0];
  $('rEp').textContent = `${ep.date} to ${ep.end}`;
  $('rStory').textContent = `The price went from ${px(ep.S0)} to ${px(ep.path.S[n])}, with a low of ${px(ep.low)}. Options were priced at ${num(ep.iv0 * 100, 0)}% volatility and the market moved ${num(ep.real * 100, 0)}%. The desk ${ep.total < 0 ? 'lost' : 'made'} ${money(Math.abs(ep.total))} per $1 million${hedged ? `, against ${ep.bare < 0 ? 'a loss' : 'a gain'} of ${money(Math.abs(ep.bare))} with no hedge` : ''}. The biggest ${ep.total < 0 ? 'cost' : 'gain'} was "${main[0].toLowerCase()}", at ${money(main[1])}.`;
  track('rS', { fmt: px, series: [{ ys: ep.path.S, color: 'var(--line)', w: 2.5 }] }, at);
  track('rV', { fmt: v => num(v, 0) + '%', series: [{ ys: ep.path.iv.map(v => v * 100), color: 'var(--line)', w: 2.5 }] }, at);
  track('rP', { fmt: kfmt, zero: true, series: [{ ys: ep.rows.map(x => x.total), color: 'var(--line)', w: 2.5 }, { ys: ep.rows.map(x => x.bare), color: 'var(--past)', w: 1.75 }] }, at);
  $('rWhy').innerHTML = breakdown(w, ep.total);
}
function scatter(T, h) {
  const svg = $('rAll'), W = svg.clientWidth || 300, H = 260, L = 62, R = 10, B = 26, t0 = h.d[T[0].i], t1 = h.d[T[T.length - 1].i], hi = Math.max(0, ...T.map(t => Math.max(t.total, t.bare))) * 1.05, lo = Math.min(0, ...T.map(t => Math.min(t.total, t.bare))) * 1.05;
  const X = d => L + (d - t0) / (t1 - t0 || 1) * (W - L - R), Y = v => 12 + (hi - v) / (hi - lo) * (H - 12 - B); let g = '';
  for (const t of ticks(lo, hi, 4)) g += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t ? 'var(--rule)' : 'var(--soft)'}"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" fill="var(--soft)">${kfmt(t)}</text>`;
  const y0 = +M.iso(t0).slice(0, 4), y1 = +M.iso(t1).slice(0, 4), st2 = Math.max(1, Math.ceil((y1 - y0) / Math.max(1, Math.floor(W / 90))));
  for (let y = y0; y <= y1; y += st2) { const x = Math.max(L, X(M.dayNo(`${y}-01-01`))); g += `<text x="${x}" y="${H - 6}" text-anchor="${x < L + 20 ? 'start' : 'middle'}" fill="var(--soft)">${y}</text>`; }
  // break the line where trades are missing
  const line = f => T.map((t, i) => (i && h.d[t.i] - h.d[T[i - 1].i] < 16 * tests.step / 5 ? 'L' : 'M') + X(h.d[t.i]).toFixed(1) + ' ' + Y(f(t)).toFixed(1)).join('');
  g += `<path d="${line(t => t.bare)}" fill="none" stroke="var(--past)" stroke-width="1.25" opacity=".75"/><path d="${line(t => t.total)}" fill="none" stroke="var(--line)" stroke-width="2.25" stroke-linejoin="round"/>`;
  const x = X(h.d[ep.i]); g += `<line x1="${x}" x2="${x}" y1="12" y2="${H - B}" stroke="var(--ink)" opacity=".5"/><circle cx="${x}" cy="${Y(ep.total)}" r="6" fill="var(--line)" stroke="var(--bg)" stroke-width="2"/>`;
  svg.style.height = H + 'px'; svg.innerHTML = g;
  svg.onclick = e => { const v = (e.clientX - svg.getBoundingClientRect().left - L) / (W - L - R) * (t1 - t0) + t0; pickTrade(T.reduce((a, b) => Math.abs(h.d[b.i] - v) < Math.abs(h.d[a.i] - v) ? b : a).date); };
}

/* ---------- controls ---------- */
let raf = 0, settle = 0;
function set(o) {
  Object.assign(st, o);
  if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(false); clearTimeout(settle); settle = setTimeout(() => render(true), 160); });
}
function stop() { clearInterval(timer); timer = 0; $('play').textContent = 'Play time forward'; }
function choose(id, top) {
  stop(); let next;
  try { next = preset(id, st.S); } catch (e) { say(`${LIB.find(s => s.id === id).name}: ${e.message}`, true); $('pick').value = st.id; return; }
  say(''); st.id = id; st.custom = false; st.legs = next;
  st.price = st.S; st.day = Math.round(E.front(st.legs) * 0.8); st.dv = 0;
  if (location.hash !== '#guide') try { history.replaceState(null, '', '#' + id); } catch {}
  legs(); library(); render();
  if (top) $('hero').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
}
function legs() {
  const opt = (v, t, s) => `<option value="${v}"${v === s ? ' selected' : ''}>${t}</option>`;
  $('legs').innerHTML = st.legs.map((l, i) => `<div class="leg" data-i="${i}"><label>Side<select id="l${i}s">${opt('1', 'Buy', l.q > 0 ? '1' : '-1')}${opt('-1', 'Sell', l.q > 0 ? '1' : '-1')}</select></label><label>Type<select id="l${i}t">${opt('C', 'Call', l.t)}${opt('P', 'Put', l.t)}${opt('S', isFut() ? '1 future' : st.mk.mult + ' shares', l.t)}</select></label><label>Quantity<input type="number" id="l${i}q" min="1" max="100" step="1" value="${Math.abs(l.q)}"></label>${l.t === 'S' ? '<span></span><span></span><span></span>' : `<label>Strike ($)<input type="number" id="l${i}k" min="0.01" step="any" value="${l.k}"></label><label>Days<input type="number" id="l${i}d" min="1" max="1500" step="1" value="${l.d}"></label><label>Vol (%)<input type="number" id="l${i}v" min="1" max="400" step="any" value="${+((l.v == null ? st.iv / 100 : l.v) * 100).toFixed(1)}"></label>`}<button data-del="${i}" aria-label="Remove leg ${i + 1}"${st.legs.length < 2 ? ' disabled' : ''}>×</button></div>`).join('');
  $('add').disabled = st.legs.length >= 8;
  $('mS').value = st.S; $('mV').value = st.iv; $('mR').value = st.r; $('mQ').value = st.q; $('mQl').hidden = isFut();
}
function library() {
  const q = $('find').value.trim().toLowerCase(), hit = LIB.filter(s => (st.out === 'all' || s.out.includes(st.out)) && (!q || (s.name + ' ' + s.def).toLowerCase().includes(q)));
  $('outs').innerHTML = OUTS.map(([k, t]) => `<button data-o="${k}" aria-pressed="${k === st.out}">${t}</button>`).join('');
  $('lib').innerHTML = hit.map(s => {
    const [a, b] = E.range(s.legs, 100, 0.25), m = { iv: 0.25, r: 0.04, q: 0 }, F = E.front(s.legs), k = E.position(s.legs, 100, 0, m).price, ys = E.grid(a, b, 61).map(x => E.position(s.legs, x, F, m).price - k);
    const hi = Math.max(0, ...ys), lo = Math.min(0, ...ys), Y = v => 4 + (hi - v) / (hi - lo) * 56;
    return `<button data-id="${s.id}" aria-current="${s.id === st.id}">${s.name}<svg viewBox="0 0 180 64" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="180" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--soft)" opacity=".5" vector-effect="non-scaling-stroke"/><path d="M${ys.map((y, i) => (i * 3) + ' ' + Y(y).toFixed(1)).join('L')}" fill="none" stroke="var(--pos)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg><span>${s.out.map(o => OUTS.find(x => x[0] === o)[1]).join(', ')}</span></button>`;
  }).join('') || '<p>No strategy matches. Try a shorter word or choose All.</p>';
}

const card = (g, w) => `<article><div class="top"><h3>${cap(g)}</h3><b id="v-${g}"></b></div>${w ? `<span id="s-${g}"></span>` : ''}<svg id="c-${g}" role="img" aria-label="${cap(g)} by stock price"></svg>${w ? `<p class="why" id="w-${g}"></p>` : ''}<p class="mean">${MEAN[g]}</p></article>`;
$('greeks').innerHTML = G5.map(g => card(g, true)).join(''); $('second').innerHTML = ['vanna', 'charm', 'vomma'].map(g => card(g)).join('');
$('pick').innerHTML = [[1, 'Building blocks'], [2, 'Two-part strategies'], [3, 'Complex strategies']].map(([n, t]) => `<optgroup label="${t}">${LIB.filter(s => s.lvl === n).map(s => `<option value="${s.id}">${s.name}</option>`).join('')}</optgroup>`).join('');
$('tabs').innerHTML = G5.map(g => `<button data-g="${g}">${cap(g)}</button>`).join('');
document.querySelectorAll('#pay,.greeks svg,.three svg').forEach(bind);

const ORDER = [1, 2, 3].flatMap(n => LIB.filter(s => s.lvl === n).map(s => s.id)), go = n => choose(ORDER[(ORDER.indexOf(st.id) + n + ORDER.length) % ORDER.length]);
$('kHedge').innerHTML = METHODS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
$('kCharts').innerHTML = [['kS', 'Stock price'], ['kH', 'Shares held as the hedge'], ['kP', 'Desk profit or loss']].map(([id, t]) => `<article><h3>${t}</h3><svg id="${id}" role="img" aria-label="${t} by day"></svg>${id === 'kP' ? '<div class="key"><span><i></i>With this hedge</span><span class="past"><i></i>No hedge</span></div>' : ''}</article>`).join('');
$('rHedge').innerHTML = $('kHedge').innerHTML;
$('rCharts').innerHTML = [['rS', 'Real price'], ['rV', 'Volatility used'], ['rP', 'Desk profit or loss']].map(([id, t]) => `<article><h3>${t}</h3><svg id="${id}" role="img" aria-label="${t} by day"></svg></article>`).join('');
$('rSet').onchange = e => { st.hs.set = e.target.value; st.hs.start = ''; render(); }; $('rHedge').onchange = e => { dset({ method: e.target.value }); };
$('rLevel').onchange = e => { const v = +e.target.value; if (e.target.value !== '') st.hs.level = Math.min(150, Math.max(50, v)); render(); };
$('rPick').onclick = e => { if (e.target.dataset.d) pickTrade(e.target.dataset.d); };
$('uKind').innerHTML = KINDS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('');
$('mkOpen').onclick = () => { const on = $('market').hidden; if (on) marketForm(); panel(on); };
$('uKind').onchange = e => { marketForm(e.target.value, true); $('uPrice').focus(); };
$('uName').oninput = e => { const t = e.target.value.trim().toUpperCase(), ok = /^[A-Z.]{1,6}$/.test(t); $('uCboe').href = 'https://www.cboe.com/delayed_quotes/' + (ok ? t.toLowerCase() + '/quote_table' : ''); $('uCboe').textContent = ok ? `Cboe's delayed quote page for ${t}` : "Cboe's delayed quote page"; };
$('uUse').onclick = () => {
  const S = +$('uPrice').value, v = +$('uVol').value, k = $('uKind').value;
  if (!(S > 0)) return say('Fill in the current price first.', true); if (!(v >= 1 && v <= 400)) return say('Fill in a volatility between 1% and 400%.', true);
  chain = null; const nm = $('uName').value.trim(); useMarket({ kind: k, name: nm, mult: Math.max(1, Math.round(+$('uMult').value) || kind(k)[2]), how: '' }, S, v / 100);
  say(`Now using ${nm || kind(k)[1]} at ${px(S)}. Every leg has the same ${num(v, 0)}% volatility until you load a chain or change a leg.`);
};
$('tDays').oninput = theory;
$('tMode').onchange = e => {   // same contracts, different volatility
  mkt.mode = e.target.value; const on = curved(); st.mk.how = on ? 'curve' : 'history'; mkt.iv = mkt.atm; st.iv = +((on ? mkt.atm : mkt.moved) * 100).toFixed(2);
  for (const l of st.legs) l.v = legV(l); stop(); legs(); render();
}; $('liveBox').onsubmit = e => { e.preventDefault(); loadLive(); }; $('uName').onkeydown = e => { if (e.key === 'Enter' && isLive) loadLive(); };
$('uLoad').onclick = () => loadText($('uText').value); $('uDemo').onclick = demoChain;
$('uFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; if (f.size > 2e7) say('That file is larger than 20 MB. Export one ticker at a time.', true); else loadText(await f.text(), f.name.replace(/\.[^.]*$/, '').slice(0, 24)); e.target.value = ''; };
const dset = o => { Object.assign(st.dk, o); render(); };
$('kSide').onchange = e => dset({ side: +e.target.value }); $('kHedge').onchange = e => dset({ method: e.target.value }); $('kShock').onchange = e => dset({ shock: e.target.value });
for (const [id, k] of [['kRv', 'rv'], ['kEdge', 'edge'], ['kBps', 'bps']]) $(id).onchange = e => { const el = e.target; dset(el.value === '' ? {} : { [k]: Math.min(+el.max, Math.max(+el.min, +el.value)) }); };
$('kRows').onclick = e => { const b = e.target.closest('[data-m]'); if (b) dset({ method: b.dataset.m }); };
$('kNew').onclick = () => dset({ seed: st.dk.seed % 9999 + 1 }); $('kDay').oninput = e => { st.dk.i = +e.target.value; walk(); };
$('toDesk').onclick = () => $('desk').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });

$('prev').onclick = () => go(-1); $('next').onclick = () => go(1); $('pick').onchange = e => choose(e.target.value);
$('sPrice').oninput = e => set({ price: +e.target.value }); $('sDay').oninput = e => { stop(); set({ day: +e.target.value }); }; $('sVol').oninput = e => set({ dv: +e.target.value });
$('play').onclick = () => {
  if (timer) return stop();
  if (st.day >= maxDay()) st.day = 0;
  const step = Math.max(1, Math.round(maxDay() / 45));
  $('play').textContent = 'Pause'; timer = setInterval(() => { if (st.day >= maxDay()) return stop(); set({ day: Math.min(maxDay(), st.day + step) }); }, 160);
};
$('tabs').onclick = e => e.target.dataset.g && set({ greek: e.target.dataset.g });
$('mapbox').onclick = e => { const r = $('map').getBoundingClientRect(), f = v => Math.min(1, Math.max(0, v)); stop(); set({ price: c.xs[0] + f((e.clientX - r.left) / r.width) * (c.xs[240] - c.xs[0]), day: Math.min(maxDay(), Math.floor(f((e.clientY - r.top) / r.height) * (maxDay() + 1))) }); };
$('legs').onchange = e => {
  const i = +e.target.closest('.leg').dataset.i, l = st.legs[i], f = e.target.id.replace(/^l\d+/, ''), v = +e.target.value;
  if (f === 's') l.q = Math.abs(l.q) * v;
  else if (f === 't') { l.t = e.target.value; if (l.t !== 'S' && !l.k) l.k = snap(st.S); if (l.t !== 'S' && !l.d) l.d = 45; }
  else if (f === 'q' && v >= 1) l.q = Math.sign(l.q) * Math.min(100, Math.round(v));
  else if (f === 'k' && v > 0) l.k = v;
  else if (f === 'd' && v >= 1) l.d = Math.min(1500, Math.round(v));
  else if (f === 'v' && v >= 1) l.v = Math.min(4, v / 100);
  if (curved() && 'tkd'.includes(f)) l.v = legV(l);
  if (chain && 'tkd'.includes(f) && l.t !== 'S') l.v = M.legVol(chain, l, { S: st.S, r: st.r / 100, q: (isFut() ? st.r : st.q) / 100 });
  stop(); st.custom = true; legs(); render(); $(e.target.id)?.focus();
};
$('legs').onclick = e => { const i = e.target.dataset.del; if (i == null) return; stop(); st.legs.splice(+i, 1); st.custom = true; legs(); render(); };
$('add').onclick = () => { stop(); const l = { q: 1, t: 'C', k: snap(st.S), d: E.front(st.legs) }; st.legs.push({ ...l, v: legV(l) }); st.custom = true; legs(); render(); };
$('reset').onclick = () => choose(st.id);
for (const [id, k] of [['mS', 'S'], ['mV', 'iv'], ['mR', 'r'], ['mQ', 'q']]) $(id).onchange = e => {
  const el = e.target, v = Math.min(+el.max, Math.max(+el.min, +el.value));
  if (el.value === '' || !isFinite(v)) { el.value = st[k]; return; }
  // a new entry price moves the preset's strikes with it; strikes you typed stay put
  if (k === 'S') { st.price *= v / st.S; st.S = v; if (chain) { chain = null; saveChain(); say('The loaded option chain no longer matches this price, so it was removed.'); } if (mkt) { mkt = null; st.mk.how = ''; for (const l of st.legs) l.v = null; say('The loaded option quotes no longer match this price, so they were removed.'); } if (!st.custom) st.legs = preset(st.id, v); }
  else { if (k === 'iv') for (const l of st.legs) if (l.v != null) l.v = Math.max(0.01, l.v + (v - st.iv) / 100); st[k] = v; }
  stop(); legs(); render();
};
$('find').oninput = library; $('outs').onclick = e => { if (e.target.dataset.o) { st.out = e.target.dataset.o; library(); } };
$('lib').onclick = e => { const b = e.target.closest('[data-id]'); if (b) choose(b.dataset.id, true); };
const CAN = [['hero', 'Compare 26 strategies', 'Read what each one is for, and see profit and loss change with price, time and volatility.'], ['greekTop', 'See when a Greek misbehaves', 'Amber marks where delta, gamma, theta, vega or rho changes character, with a short reason. A map shows the days and prices where it starts.'], ['desk', 'Hedge it like a trading desk', 'Compare hedging methods over 250 simulated futures and follow the desk day by day.'], ['real', 'Test the hedge on real prices', 'Replay it through March 2020 and 17 years of crude oil.'], PRICES ? ['market', 'Load a US stock or ETF', `See every strategy at its closing price from ${dayText(PRICES)}.`] : ['market', 'Use any stock or commodity', 'Type a price and volatility, or load a real option chain or price history.'], PRICES ? ['theory', 'See option values', 'Theoretical prices for each leg and for every strike near the price.'] : ['theory', 'Compare the model with the market', 'See theoretical prices for each leg and strike. With quotes loaded, a curve gives every strike its own volatility.'], ['build', 'Build your own', 'Change strikes, expiries, quantities and volatility for up to eight legs.']];
$('gCan').innerHTML = CAN.map(([id, t, d]) => `<button data-go="${id}"><b>${t}</b>${d}</button>`).join('');
// #guide shows the guide; anything else shows the explorer
function view() {
  const g = location.hash === '#guide'; if ($('guide').hidden === !g) return;
  $('guide').hidden = !g; $('explorer').hidden = g;
  for (const [id, on] of [['nG', g], ['nE', !g]]) on ? $(id).setAttribute('aria-current', 'page') : $(id).removeAttribute('aria-current');
  if (!g && c.key) { mapKey = ''; render(); } scrollTo(0, 0);
}
$('gCan').onclick = e => { const b = e.target.closest('[data-go]'); if (!b) return; location.hash = 'explorer'; view(); if (b.dataset.go === 'market') { marketForm(); panel(true); } $(b.dataset.go).scrollIntoView(); };
$('nE').setAttribute('aria-current', 'page');
addEventListener('hashchange', () => { view(); const h = location.hash.slice(1); if (h !== st.id && LIB.some(s => s.id === h)) choose(h); });

// The page opens light. The choice of look is remembered on this computer.
function look(dark) { document.documentElement.dataset.look = dark ? 'dark' : 'light'; $('look').textContent = dark ? 'Light look' : 'Dark look'; try { localStorage.setItem(KEY + '-look', dark ? 'dark' : 'light'); } catch {} }
try { look(localStorage.getItem(KEY + '-look') === 'dark'); } catch { look(false); }

const valid = s => s && LIB.some(x => x.id === s.id) && Array.isArray(s.legs) && s.legs.length && s.legs.every(l => 'CPS'.includes(l.t) && Number.isFinite(l.q) && l.q && (l.t === 'S' || (l.k > 0 && l.d >= 1))) && ['S', 'iv', 'r', 'q', 'price', 'day', 'dv'].every(k => Number.isFinite(s[k])) && G5.includes(s.greek);
// Saved settings are read back field by field, as numbers or known choices, so nothing else can reach the page
function clean(s) {
  const n = (v, lo, hi, d) => typeof v === 'number' && v >= lo && v <= hi ? v : d, one = (v, list, d) => list.includes(v) ? v : d, mk = s.mk || {}, dk = s.dk || {}, hs = s.hs || {}, o = st;
  return { id: s.id, custom: !!s.custom, legs: s.legs.slice(0, 8).map(l => ({ q: n(l.q, -100, 100, 1), t: one(l.t, ['C', 'P', 'S'], 'C'), k: n(l.k, 0, 1e9, 0), d: n(l.d, 1, 1500, 45), v: n(l.v, 0.01, 4, null) })), S: s.S, iv: n(s.iv, 1, 400, 25), r: s.r, q: s.q, price: s.price, day: s.day, dv: s.dv, greek: s.greek, out: one(s.out, OUTS.map(x => x[0]), 'all'), wide: n(s.wide, 0.2, 4, 1),
    mk: { kind: kind(mk.kind) ? mk.kind : 'stock', name: String(mk.name || '').slice(0, 24), mult: n(mk.mult, 1, 1e6, 100), how: one(mk.how, ['', 'chain', 'history', 'curve'], '') },
    dk: { side: one(dk.side, [1, -1], 1), method: one(dk.method, METHODS.map(x => x[0]), o.dk.method), shock: one(dk.shock, ['none', 'crash', 'rally', 'vol'], 'none'), rv: n(dk.rv, 1, 400, 25), edge: n(dk.edge, 0, 10, 1), bps: n(dk.bps, 0, 100, 1), seed: n(dk.seed, 1, 9999, 7), i: 0 },
    hs: { set: one(hs.set, ['sp500', 'wti'], 'sp500'), level: n(hs.level, 50, 150, 100), start: /^\d{4}-\d\d-\d\d$/.test(hs.start) ? hs.start : '' } };
}
function cleanChain(c) {
  const nul = v => v == null ? null : +v, side = a => a.map(([k, mid, iv]) => { if (!(+k > 0)) throw 0; return [+k, nul(mid), nul(iv)]; });
  return { kind: 'chain', name: String(c.name || ''), S: nul(c.S), date: String(c.date), count: +c.count, exps: c.exps.map(e => { if (!(+e.d > 0)) throw 0; return { d: +e.d, date: String(e.date), C: side(e.C), P: side(e.P) }; }) };
}
function start(saved) {
  if (!valid(saved)) try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (valid(saved)) st = clean(saved);
  if (st.mk.how === 'chain') try { const c0 = JSON.parse(localStorage.getItem(CKEY)); chain = c0 && cleanChain(c0); } catch {}
  $('uName').value = st.mk.name; 
  view(); legs(); library(); render(); checkLive();
  const h = location.hash.slice(1); if (h && h !== st.id && LIB.some(s => s.id === h)) choose(h);
  let w = 0; const ro = new ResizeObserver(() => { if (innerWidth !== w) { w = innerWidth; render(); } }); ro.observe(document.body);
  const again = () => { mapKey = ''; render(); };
  $('look').onclick = () => { look(document.documentElement.dataset.look !== 'dark'); again(); };
}
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
}

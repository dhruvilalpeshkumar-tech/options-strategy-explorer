const assert = require('node:assert/strict'), E = require('../public/engine.js'), M = require('../public/market.js');
const m = { S: 200, r: 0.04, q: 0.01 };
// a chain priced from a known curve must give that curve back
const truth = (k, d) => { const T = d / 365, y = Math.log(k / m.S) - (m.r - m.q) * T, s = 0.12 * Math.sqrt(T * 6), x = y - 0.02; return Math.sqrt((0.045 * T) + 0.09 * Math.sqrt(T) * (-0.6 * x + Math.hypot(x, s))) / Math.sqrt(T); };
const make = (days, vol, noise = 0) => ({ exps: days.map(d => { const side = t => { const o = []; for (let k = 120; k <= 300; k += 5) { const p = E.option(t, m.S, k, d / 365, m.r, m.q, vol(k, d)).price; if (p > 0.02) o.push([k, p * (1 + noise * Math.sin(k * 7 + d)), null]); } return o; }; return { d, C: side('C'), P: side('P') }; }) });
const sm = M.smile(make([20, 45, 90, 200], truth), m); assert.equal(sm.fits.length, 4);
let worst = 0; for (const d of [20, 45, 90, 200]) for (let k = 160; k <= 250; k += 3) worst = Math.max(worst, Math.abs(M.curveVol(sm, k, d, m) - truth(k, d)));
assert.ok(worst < 0.002, 'recovers the curve: ' + worst);
for (const v of [0.12, 0.6]) { const f = M.smile(make([30, 60], () => v), m); for (const k of [150, 200, 260]) assert.ok(Math.abs(M.curveVol(f, k, 45, m) - v) < 0.003, 'flat market stays flat'); }
// between and beyond expiries stays between sensible bounds and joins up
for (const [d, e] of [[45, 45.001], [20, 19.999], [200, 200.001]]) assert.ok(Math.abs(M.curveVol(sm, 180, d, m) - M.curveVol(sm, 180, e, m)) < 1e-3, 'joins at ' + d);
// noisy quotes: call prices must still fall with strike and be convex, so no free money inside one expiry
const noisy = M.smile(make([20, 45, 90], truth, 0.06), m);
for (const d of [20, 45, 90]) { const c = []; for (let k = 130; k <= 280; k += 1) c.push(E.option('C', m.S, k, d / 365, m.r, m.q, M.curveVol(noisy, k, d, m)).price); for (let i = 1; i < c.length - 1; i++) { assert.ok(c[i] <= c[i - 1] + 1e-9, 'falls'); assert.ok(c[i - 1] - 2 * c[i] + c[i + 1] > -1e-6, `convex ${d} ${130 + i}`); } }
assert.equal(M.smile({ exps: [{ d: 30, C: [[200, 5, null]], P: [[195, 4, null]] }] }, m), null, 'too few quotes');
console.log('volatility curve checks passed, worst error', (worst * 100).toFixed(3), 'points');

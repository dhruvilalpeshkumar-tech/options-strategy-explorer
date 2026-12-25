// Stand-in for Alpaca with made-up prices, in the shape its documentation describes.
const E = require('../public/engine.js');
const DAY = 864e5, NOW = new Date('2026-12-28T18:00:00Z'), S = 200, KEY = { ALPACA_KEY_ID: 'key-id-123', ALPACA_SECRET_KEY: 'very-secret-456', ACCESS_CODE: 'correct-horse-1' };
const day = n => new Date(Date.UTC(2026, 11, 28) + n * DAY).toISOString().slice(0, 10), vol = (k, d) => 0.3 - 0.2 * Math.log(k / S) + 0.4 / (d + 20);
const EXP = [4, 11, 18, 25, 32, 39, 53, 81, 109, 172, 263, 354];
function fake({ options = true, history = true } = {}) {
  const calls = [];
  const f = async (url, init) => {
    url = new URL(url); calls.push(url); const p = url.searchParams, ok = b => new Response(JSON.stringify(b), { status: 200 });
    if (init.headers['APCA-API-KEY-ID'] !== KEY.ALPACA_KEY_ID || init.headers['APCA-API-SECRET-KEY'] !== KEY.ALPACA_SECRET_KEY) return new Response('{}', { status: 403 });
    if (!/\/(TEST|BRK\.B)(\/|$)/.test(url.pathname)) return new Response('{"message":"invalid symbol"}', { status: 400 });
    if (url.pathname.endsWith('/snapshot')) return ok({ latestTrade: { p: S, t: '2026-12-28T17:59:00Z' }, latestQuote: { bp: 199.9, ap: 200.1, t: '2026-12-28T17:59:01Z' } });
    if (url.pathname.endsWith('/bars')) {
      if (!history) return ok({ bars: null, next_page_token: null });
      const bars = []; let x = 100; for (let i = 0; i < 900; i++) { x *= 1 + 0.013 * Math.sin(i * 1.7) + 0.0004; bars.push({ t: new Date(NOW - (900 - i) * 1.45 * DAY).toISOString(), c: +x.toFixed(2) }); }
      return ok({ bars, next_page_token: null });
    }
    const all = []; if (options) for (const d of EXP) for (let k = 60; k <= 400; k += 2.5) for (const t of 'CP') {
      const e = day(d); if (p.get('expiration_date') ? e !== p.get('expiration_date') : e < p.get('expiration_date_gte') || e > p.get('expiration_date_lte')) continue;
      if (k < +p.get('strike_price_gte') || k > +p.get('strike_price_lte')) continue;
      const v = E.option(t, S, k, d / 365, 0.04, 0, vol(k, d)).price;
      all.push([`TEST${e.slice(2).replace(/-/g, '')}${t}${String(Math.round(k * 1000)).padStart(8, '0')}`, v < 0.02 ? { latestQuote: { bp: 0, ap: 0.05 } } : { latestQuote: { bp: v * 0.99, ap: v * 1.01 }, impliedVolatility: vol(k, d) }]);
    }
    const from = +(p.get('page_token') || 0), n = Math.min(100, +p.get('limit'));   // small pages, so paging is exercised
    return ok({ snapshots: Object.fromEntries(all.slice(from, from + n)), next_page_token: from + n < all.length ? String(from + n) : null });
  };
  f.calls = calls; return f;
}
module.exports = { fake, KEY, NOW, S, vol };

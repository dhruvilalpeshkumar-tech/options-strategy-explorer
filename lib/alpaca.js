// Turns a ticker into a price, an option chain and a daily price history, using Alpaca's market data API.
const BASE = 'https://data.alpaca.markets';
const TARGET_DAYS = [15, 30, 45, 60, 80, 120, 200, 300];   // expiries the strategies ask for
const DAY = 864e5;

class DataError extends Error { constructor(status, message) { super(message); this.status = status; } }

function client(env, fetchFn) {
  const headers = { 'APCA-API-KEY-ID': env.ALPACA_KEY_ID, 'APCA-API-SECRET-KEY': env.ALPACA_SECRET_KEY, accept: 'application/json' };
  return async (path, params) => {
    const url = new URL(path, BASE);
    for (const [k, v] of Object.entries(params)) if (v != null) url.searchParams.set(k, v);
    let r;
    try { r = await fetchFn(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15000) }); } catch { throw new DataError(504, 'Alpaca did not answer. Try again in a minute.'); }
    if (r.status === 401 || r.status === 403) throw new DataError(502, 'Alpaca refused the request. Check the API key and secret saved on the server, and what your plan covers.');
    if (r.status === 429) throw new DataError(429, 'Too many requests to Alpaca. Wait a minute and try again.');
    if (r.status === 400 || r.status === 404 || r.status === 422) throw new DataError(404, 'Alpaca has no data for that ticker.');
    if (!r.ok) throw new DataError(502, 'Alpaca had a problem. Try again in a minute.');
    return r.json();
  };
}

const iso = t => new Date(t).toISOString().slice(0, 10);
const newYorkDate = now => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now);
const OCC = /^([A-Z0-9.]+?)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/;

function priceOf(s) {
  const q = s.latestQuote || {}, t = s.latestTrade || {}, d = s.dailyBar || s.prevDailyBar || {};
  if (t.p > 0) return { price: t.p, time: t.t };
  if (q.bp > 0 && q.ap >= q.bp) return { price: (q.bp + q.ap) / 2, time: q.t };
  if (d.c > 0) return { price: d.c, time: d.t };
  throw new DataError(404, 'Alpaca has no recent price for that ticker.');
}

async function snapshots(get, symbol, params, maxPages) {
  const out = []; let page_token;
  for (let i = 0; i < maxPages; i++) {
    const r = await get(`/v1beta1/options/snapshots/${encodeURIComponent(symbol)}`, { feed: 'indicative', limit: 1000, ...params, page_token });
    for (const [id, s] of Object.entries(r.snapshots || {})) {
      const m = id.match(OCC); if (!m) continue;
      const q = s.latestQuote || {};
      out.push({ e: `20${m[2]}-${m[3]}-${m[4]}`, t: m[5], k: +m[6] / 1000, bid: q.bp || 0, ask: q.ap || 0, iv: s.impliedVolatility > 0 ? s.impliedVolatility : null });
    }
    if (!(page_token = r.next_page_token)) break;
  }
  return out;
}

// Listed expiries closest to the ones the strategies use, each taken once
function chooseExpiries(dates, today) {
  const left = [...new Set(dates)].sort(), days = d => (Date.parse(d) - Date.parse(today)) / DAY, picked = [];
  for (const t of TARGET_DAYS) {
    if (!left.length) break;
    const best = left.reduce((a, b) => Math.abs(days(b) - t) < Math.abs(days(a) - t) ? b : a);
    picked.push(best); left.splice(left.indexOf(best), 1);
  }
  return picked.sort();
}

async function load(symbol, env, fetchFn = fetch, now = new Date()) {
  const get = client(env, fetchFn), today = newYorkDate(now), t0 = Date.parse(today);
  const { price, time } = priceOf(await get(`/v2/stocks/${encodeURIComponent(symbol)}/snapshot`, { feed: 'iex' }));
  const band = price < 30 ? 0.12 : 0.03;
  const history = async () => {   // the free plan allows full-market history that is at least 15 minutes old
    const r = await get(`/v2/stocks/${encodeURIComponent(symbol)}/bars`, { timeframe: '1Day', adjustment: 'all', feed: 'sip', start: '2016-01-01', end: new Date(now - 20 * 60e3).toISOString(), limit: 10000 });
    return (r.bars || []).map(b => [b.t.slice(0, 10), b.c]);
  };
  const chain = async () => {
    const near = await snapshots(get, symbol, { expiration_date_gte: iso(t0 + 7 * DAY), expiration_date_lte: iso(t0 + 420 * DAY), strike_price_gte: (price * (1 - band)).toFixed(2), strike_price_lte: (price * (1 + band)).toFixed(2) }, 6);
    const dates = chooseExpiries(near.map(q => q.e), today);
    const parts = await Promise.all(dates.map(d => snapshots(get, symbol, { expiration_date: d, strike_price_gte: (price * 0.5).toFixed(2), strike_price_lte: (price * 1.7).toFixed(2) }, 3)));
    return parts.flat();
  };
  // a stock can lack options or history; report which part is missing and keep the rest
  const missing = [], safe = (name, p) => p.catch(e => { if (e.status === 429) throw e; missing.push(name); return []; });
  const [quotes, bars] = await Promise.all([safe('options', chain()), safe('history', history())]);
  return { symbol, price, time, date: today, quotes: quotes.map(q => [q.e, q.t, q.k, q.bid, q.ask, q.iv]), history: bars, missing };
}
module.exports = { load, chooseExpiries, DataError };

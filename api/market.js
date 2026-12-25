// GET /api/market                 -> is live data set up on this server?
// GET /api/market?symbol=AAPL     -> price, option chain and history. Needs the x-access-code header.
// Alpaca does not allow its data to be passed on to others, so nothing is sent without the access code.
const { timingSafeEqual, createHash } = require('node:crypto');
const { load, DataError } = require('../lib/alpaca.js');

const hash = s => createHash('sha256').update(String(s)).digest();
const ready = env => !!(env.ALPACA_KEY_ID && env.ALPACA_SECRET_KEY && (env.ACCESS_CODE || '').length >= 12);
const fails = new Map();   // visitor -> times of recent wrong codes, to slow down guessing
// The host sets x-real-ip on Vercel. Anywhere else a visitor could forge it, so use the connection.
const visitor = (req, env) => (env.VERCEL && req.headers['x-real-ip']) || (req.socket && req.socket.remoteAddress) || '';
function recent(who, now) {
  for (const [k, t] of fails) if (now - t[t.length - 1] > 60e3) fails.delete(k);
  return (fails.get(who) || []).filter(t => now - t <= 60e3);
}

function handler(env = process.env, fetchFn) {
  return async (req, res) => {
    const send = (status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'private, no-store'); res.setHeader('x-content-type-options', 'nosniff'); res.end(JSON.stringify(body)); };
    try {
      if (!['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) return send(403, { error: 'Only this app\'s own page can ask for prices.' });
      if (req.method !== 'GET') return send(405, { error: 'Only GET is supported.' });
      const symbol = (new URL(req.url, 'http://localhost').searchParams.get('symbol') || '').trim().toUpperCase();
      if (!symbol) return send(200, { live: true, ready: ready(env) });
      if (!ready(env)) return send(503, { error: 'Live data is not set up on this server yet. It needs an Alpaca key, its secret and an access code of at least 12 characters.' });
      const now = Date.now(), who = visitor(req, env), past = recent(who, now);
      if (past.length >= 10 || fails.size > 5000) return send(429, { error: 'Too many wrong access codes. Wait a minute.' });
      if (!timingSafeEqual(hash(req.headers['x-access-code'] || ''), hash(env.ACCESS_CODE))) { fails.set(who, [...past, now]); return send(401, { error: 'That access code is not right.' }); }
      if (!/^[A-Z]{1,6}(\.[A-Z]{1,2})?$/.test(symbol)) return send(400, { error: 'Type a US ticker, such as AAPL.' });
      send(200, await load(symbol, env, fetchFn));
    } catch (e) {
      if (e instanceof DataError) return send(e.status, { error: e.message });
      console.error(e); send(500, { error: 'Something went wrong on the server.' });
    }
  };
}
module.exports = handler();
module.exports.handler = handler;

// GET /api/market                 -> is live data set up on this server?
// GET /api/market?symbol=AAPL     -> price, option chain and history. Needs the x-access-code header.
// Alpaca does not allow its data to be passed on to others, so nothing is sent without the access code.
const { timingSafeEqual, createHash } = require('node:crypto');
const { load, DataError } = require('../lib/alpaca.js');

const hash = s => createHash('sha256').update(String(s)).digest();
const ready = env => !!(env.ALPACA_KEY_ID && env.ALPACA_SECRET_KEY && (env.ACCESS_CODE || '').length >= 12);
const fails = [];   // times of recent wrong codes, to slow down guessing

function handler(env = process.env, fetchFn) {
  return async (req, res) => {
    const send = (status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'private, no-store'); res.end(JSON.stringify(body)); };
    try {
      if (req.method !== 'GET') return send(405, { error: 'Only GET is supported.' });
      const symbol = (new URL(req.url, 'http://localhost').searchParams.get('symbol') || '').trim().toUpperCase();
      if (!symbol) return send(200, { live: true, ready: ready(env) });
      if (!ready(env)) return send(503, { error: 'Live data is not set up on this server yet. It needs an Alpaca key, its secret and an access code of at least 12 characters.' });
      const now = Date.now(); while (fails.length && now - fails[0] > 60e3) fails.shift();
      if (fails.length >= 10) return send(429, { error: 'Too many wrong access codes. Wait a minute.' });
      if (!timingSafeEqual(hash(req.headers['x-access-code'] || ''), hash(env.ACCESS_CODE))) { fails.push(now); return send(401, { error: 'That access code is not right.' }); }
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

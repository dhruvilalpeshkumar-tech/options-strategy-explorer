const assert = require('node:assert/strict'), { handler } = require('../api/market.js'), { load, chooseExpiries } = require('../lib/alpaca.js'), { app } = require('../server.js'), M = require('../public/market.js'), L = require('../public/strategies.js');
const { fake, KEY, NOW, S, vol } = require('./fake-alpaca.js');
(async () => {
  const f = fake(), r = await load('TEST', KEY, f, NOW), x = M.live(r);
  assert.equal(r.price, S); assert.equal(r.date, '2026-12-28'); assert.deepEqual(r.missing, []); assert.equal(x.chain.exps.length, 8); assert.equal(r.history.length, 900);
  assert.ok(f.calls.some(u => u.searchParams.get('page_token')), 'follows pages'); assert.ok(f.calls.filter(u => u.pathname.includes('/options/')).every(u => u.searchParams.get('feed') === 'indicative'));
  for (const e of x.chain.exps) assert.ok(e.C.length > 20 && e.P.length > 20, `few strikes at ${e.d} days`);
  const lv = M.level(x.chain, 0.04, false); assert.ok(Math.abs(lv.iv - vol(S, 39)) < 0.01, 'at-the-money volatility');
  for (const s of L) for (const l of M.fit(x.chain, s.legs.map(l => ({ ...l, k: l.k * S / 100 })), { S, r: 0.04, q: lv.q })) if (l.t !== 'S') assert.ok(Math.abs(l.v - vol(l.k, l.d)) < 0.015, `${s.id} ${l.k} ${l.v}`);
  assert.deepEqual(chooseExpiries([], '2026-01-01'), []);
  assert.equal(M.live(await load('TEST', KEY, fake({ options: false }), NOW)).chain, null); assert.equal(M.live(await load('TEST', KEY, fake({ history: false }), NOW)).history, null);
  await assert.rejects(load('NOPE', KEY, fake(), NOW), /no data for that ticker/); await assert.rejects(load('TEST', { ...KEY, ALPACA_SECRET_KEY: 'x' }, fake(), NOW), /refused/);
  await assert.rejects(load('TEST', KEY, async () => new Response('', { status: 429 }), NOW), /Too many/); await assert.rejects(load('TEST', KEY, async () => { throw new Error('net'); }, NOW), /did not answer/);

  const start = env => new Promise(ok => { const s = app(handler(env, fake())).listen(0, '127.0.0.1', () => ok([s, 'http://127.0.0.1:' + s.address().port])); });
  const [s, base] = await start(KEY), get = (p, code) => fetch(base + p, { headers: code ? { 'x-access-code': code } : {} });
  assert.deepEqual(await (await get('/api/market')).json(), { live: true, ready: true });
  assert.equal((await get('/api/market?symbol=TEST')).status, 401); assert.equal((await get('/api/market?symbol=TEST', 'wrong')).status, 401);
  const good = await get('/api/market?symbol=test', KEY.ACCESS_CODE), text = await good.text(); assert.equal(good.status, 200); assert.match(good.headers.get('cache-control'), /no-store/);
  for (const k of Object.values(KEY)) assert.ok(!text.includes(k), 'secret leaked');
  for (const bad of ['../x', 'A%2FB', 'TOOLONGX', '123']) assert.equal((await get('/api/market?symbol=' + bad, KEY.ACCESS_CODE)).status, 400);
  assert.equal((await get('/api/market?symbol=NOPE', KEY.ACCESS_CODE)).status, 404);
  assert.equal((await get('/')).status, 200); for (const p of ['/.env', '/%2e%2e/package.json', '/%2e%2e/api/market.js', '/../server.js', '/%']) assert.ok((await get(p)).status >= 400, p);
  for (let i = 0; i < 10; i++) await get('/api/market?symbol=TEST', 'guess' + i); assert.equal((await get('/api/market?symbol=TEST', KEY.ACCESS_CODE)).status, 429, 'slows guessing'); s.close();
  const [s2, b2] = await start({ ...KEY, ACCESS_CODE: 'short' }); assert.equal((await fetch(b2 + '/api/market?symbol=TEST', { headers: { 'x-access-code': 'short' } })).status, 503, 'weak code is refused'); s2.close();
  console.log('live data checks passed');
})().catch(e => { console.error(e); process.exit(1); });

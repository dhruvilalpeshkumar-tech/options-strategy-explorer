// Checks the public website after building it: node tests/site.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), read = f => readFileSync(root + 'site/' + f, 'utf8');
execFileSync(process.execPath, [root + 'tools/build_site.mjs']);
const M = createRequire(import.meta.url)(root + 'public/market.js');

let n = 0; const last = {}, seen = {};
for (const f of readdirSync(root + 'site/data')) {
  const { days, closes } = JSON.parse(read('data/' + f));
  for (const [s, p] of Object.entries(closes)) {
    n++; assert.equal(f, s.slice(0, 2) + '.json'); assert.equal(p.length, days.length); assert.match(s, /^[A-Z]{1,5}(\.[A-Z])?$/);
    const history = days.map((d, i) => [d, p[i]]).filter(x => x[1] != null); last[s] = history.at(-1)[1]; seen[s] = history;
    assert.ok(history.length >= 60 && history.every(x => x[1] > 0) && last[s] >= 1, s); assert.equal(history.at(-1)[0], days.at(-1), s);
    for (let i = 1; i < history.length; i++) { const x = history[i - 1][1] / history[i][1]; assert.ok(x < 1.76 && x > 0.54, `${s} jumps on ${history[i][0]}`); }
    const v = M.live({ symbol: s, date: days.at(-1), price: last[s], quotes: [], history }).history.vol; assert.ok(v >= 0 && v < 10, `${s} volatility ${v}`);
  }
}
assert.ok(n > 5000); for (const s of ['AAPL', 'SPY', 'BRK.B', 'APH', 'SOXX']) assert.ok(last[s], s);
assert.equal(seen.APH.length, 279);   // a confirmed split keeps its whole history

const files = readdirSync(root + 'site', { recursive: true }).filter(f => statSync(root + 'site/' + f).isFile());
assert.ok(files.length < 1000); assert.ok(!files.some(f => /env|sp500|app\.py|server/.test(f)));
assert.equal(read('history-wti.csv').split('\n')[0], 'date,price');
assert.ok(read('index.html').includes('data-prices="2026-11-12"') && read('index.html').includes('Data provided for free by IEX'));
assert.match(read('_headers'), /^\/\*\n  Content-Security-Policy: default-src 'none'/);
// the page may not contact any other site
for (const f of files.filter(f => /\.(html|css|js)$/.test(f))) assert.ok(!/(src|href)=["']?https?:[^>]*(stylesheet|script)|<script[^>]*https?:|url\(["']?https?:|fetch\(['"`]https?:/i.test(read(f)), f);
assert.ok(!/https?:/.test(read('_headers').split('\n')[1]));
console.log(`site: ${n} tickers, ${files.length} files, all passed`);

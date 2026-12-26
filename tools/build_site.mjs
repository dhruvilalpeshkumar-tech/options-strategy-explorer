// Builds the public website in site/: plain files that any static host can serve.
//   node tools/build_site.mjs
// It holds no keys and no data from Yahoo, Alpaca or Cboe, because they do not allow it to be passed on.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url)), out = join(root, 'site');
rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, 'data'), { recursive: true });
for (const f of ['style.css', 'app.js', 'engine.js', 'desk.js', 'market.js', 'strategies.js', 'inter.woff2', 'inter-tight.woff2', 'fonts-license.txt']) cpSync(join(root, 'public', f), join(out, f));

// Prices, one small file per first two letters of the ticker: { days, closes: { AAPL: [...] } }
const [head, ...rows] = gunzipSync(readFileSync(join(root, 'data', 'iex-closes.csv.gz'))).toString().trim().split('\n').map(l => l.split(','));
const days = head.slice(1), files = {};
for (const [symbol, ...p] of rows) (files[symbol.slice(0, 2)] ??= { days, closes: {} }).closes[symbol] = p.map(x => x === '' ? null : +x);
for (const [k, v] of Object.entries(files)) writeFileSync(join(out, 'data', k + '.json'), JSON.stringify(v));

// Oil prices are public domain. The OVX column is Cboe's, so it stays out.
writeFileSync(join(out, 'history-wti.csv'), readFileSync(join(root, 'public', 'history-wti.csv'), 'utf8').trim().split(/\r?\n/).map(l => l.split(',').slice(0, 2).join()).join('\n') + '\n');

const page = readFileSync(join(root, 'public', 'index.html'), 'utf8'), mark = '<html lang="en">';
if (!page.includes(mark)) throw new Error('index.html changed: the html tag was not found');
writeFileSync(join(out, 'index.html'), page.replace(mark, `<html lang="en" data-prices="${days.at(-1)}">`));
writeFileSync(join(out, '404.html'), '<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Page not found</title><p>This page does not exist. <a href="/">Open the options strategy explorer</a></p></html>\n');
const headers = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).headers[0].headers;
writeFileSync(join(out, '_headers'), '/*\n' + [...headers, { key: 'Strict-Transport-Security', value: 'max-age=31536000' }].map(h => `  ${h.key}: ${h.value}\n`).join(''));
console.log(`site/ is ready: ${rows.length} tickers in ${Object.keys(files).length} files, prices to ${days.at(-1)}`);

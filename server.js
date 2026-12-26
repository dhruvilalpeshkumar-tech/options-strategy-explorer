// Runs the whole app on your own computer: node --env-file=.env server.js
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const api = require('./api/market.js');
const HEADERS = require('./vercel.json').headers[0].headers;   // the same protections as the hosted copy
const ROOT = path.join(__dirname, 'public'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.csv': 'text/csv', '.woff2': 'font/woff2', '.txt': 'text/plain' };

function app(handle = api) {
  return http.createServer((req, res) => {
    for (const h of HEADERS) res.setHeader(h.key, h.value);
    const port = req.socket.localPort; if (![`localhost:${port}`, `127.0.0.1:${port}`].includes((req.headers.host || '').toLowerCase())) { res.statusCode = 403; return res.end('Open this app at http://localhost'); }
    let p; try { p = decodeURIComponent(req.url.split('?')[0]); } catch { res.statusCode = 400; return res.end('Bad address'); }
    if (p === '/api/market') return handle(req, res);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT + path.sep) || !TYPES[path.extname(file)]) { res.statusCode = 404; return res.end('Not found'); }
    fs.readFile(file, (e, data) => { if (e) { res.statusCode = 404; return res.end('Not found'); } res.setHeader('content-type', TYPES[path.extname(file)] + (file.endsWith('.woff2') ? '' : '; charset=utf-8')); res.end(data); });
  });
}
module.exports = { app };
if (require.main === module) { const port = process.env.PORT || 3000; app().listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}`)); }

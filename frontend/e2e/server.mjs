// Serves dist/ the way Vercel will, by following vercel.json: its API proxy with the secret header, its headers and its
// fallback to index.html. Only for tests.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const vercel = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));
const env = { BACKEND_URL: 'http://127.0.0.1:4100', ORIGIN_SECRET: '', ...process.env };
const fill = (text, names) => names.reduce((t, name) => t.replaceAll(`$${name}`, env[name]), text);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};
const [proxy] = vercel.routes;

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const api = new RegExp(proxy.src).exec(url.pathname);
    if (api) {
      const target = new URL(fill(proxy.dest, proxy.env).replace('$1', api[1]) + url.search);
      const headers = { ...req.headers, host: target.host, 'x-forwarded-for': '198.51.100.23' };
      for (const t of proxy.transforms) headers[t.target.key] = fill(t.args, t.env);
      const upstream = http.request(target, { method: req.method, headers }, (answer) => {
        res.writeHead(answer.statusCode, answer.headers);
        answer.pipe(res);
      });
      upstream.on('error', () => res.writeHead(502).end());
      return req.pipe(upstream);
    }
    for (const { source, headers } of vercel.headers) {
      if (!new RegExp(`^${source}$`).test(url.pathname)) continue;
      // Plain http on localhost: the two https-only instructions would break it.
      for (const { key, value } of headers)
        if (key !== 'Strict-Transport-Security') res.setHeader(key, value.replace('; upgrade-insecure-requests', ''));
    }
    let file = path.join(root, 'dist', path.normalize(url.pathname));
    if (!existsSync(file) || statSync(file).isDirectory()) {
      if (!new RegExp(`^${vercel.rewrites[0].source}$`).test(url.pathname)) return res.writeHead(404).end();
      file = path.join(root, 'dist', vercel.rewrites[0].destination);
    }
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    createReadStream(file).pipe(res);
  })
  .listen(Number(process.env.E2E_PORT ?? 5273), '127.0.0.1');

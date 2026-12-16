import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.map': 'application/json',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** esbuild `[hash]` suffix: 8 base32 characters before the extension */
const HASHED = /-[A-Z2-7]{8}\.(?:js|css|wasm|map)$/;

async function file(path) {
  try {
    const info = await stat(path);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
}

/**
 * Static dev server for `root`, reading what watch mode writes to disk.
 *
 * - Serves files directly: esbuild's own serve mode waits on a rebuild check
 *   for the first request after any pause, which costs a page load each time
 * - Hashed chunks are cached for good; everything else revalidates
 * - A missing asset is a 404; a missing route falls back to the overview
 *
 * @param root - directory to serve
 * @param port - port to listen on
 */
export function createDevServer(root, port = 3001) {
  const base = resolve(root);
  http
    .createServer(async (req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const path = normalize(join(base, decodeURIComponent(url.pathname)));
      if (path !== base && !path.startsWith(base + sep)) {
        res.writeHead(403).end();
        return;
      }

      let target = path;
      let info = await file(target);
      if (!info) {
        const index = await file(join(path, 'index.html'));
        if (index && !url.pathname.endsWith('/')) {
          res.writeHead(302, { location: url.pathname + '/' + url.search });
          res.end();
          return;
        }
        target = join(path, 'index.html');
        info = index;
      }
      if (!info && !extname(url.pathname)) {
        target = join(base, 'index.html');
        info = await file(target);
      }
      if (!info) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
        return;
      }

      res.writeHead(200, {
        'content-type': TYPES[extname(target)] ?? 'application/octet-stream',
        'content-length': info.size,
        'cache-control': HASHED.test(target)
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      });
      createReadStream(target).pipe(res);
    })
    .listen(port);
  console.log(
    '\x1b[1m\x1b[92m',
    `> Open this 🦙  \x1b[4mhttp://127.0.0.1:${port}/\x1b[0m\n`
  );
}

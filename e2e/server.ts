import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const ROOT = path.join(import.meta.dirname, 'site');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.webm': 'video/webm',
};

export interface FixtureServer {
  port: number;
  close(): Promise<void>;
}

/**
 * Serve e2e/site on a free port. Handles Range requests, which Chromium needs
 * before it will seek in a video.
 */
export async function startServer(): Promise<FixtureServer> {
  const server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    const file = path.join(ROOT, path.normalize(pathname));
    const type = TYPES[path.extname(file)];
    const info = type ? await stat(file).catch(() => null) : null;
    if (!info) {
      res.writeHead(404).end();
      return;
    }

    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!range) {
      res.writeHead(200, { ...headers, 'Content-Length': info.size });
      createReadStream(file).pipe(res);
      return;
    }

    const start = Number(range[1]);
    const end = Math.min(Number(range[2] || Infinity), info.size - 1);
    if (start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${info.size}` }).end();
      return;
    }
    res.writeHead(206, {
      ...headers,
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${info.size}`,
    });
    createReadStream(file, { start, end }).pipe(res);
  });

  // No host: listens on both localhost and 127.0.0.1, which the tests use as
  // two different sites.
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return {
    port: (server.address() as AddressInfo).port,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

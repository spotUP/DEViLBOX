/** SHARE-SAVE-BACK: a localhost tab sent shares to the live server but was not allowed to read any answer. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { applyCors } from './cors';

const SITE = 'https://site.example';
const LOCAL = 'http://localhost:5174';

describe('cross-origin rules', () => {
  let server: Server;
  let base = '';
  beforeAll(async () => {
    const app = express();
    applyCors(app, SITE);
    app.use((_req, res) => { res.json({ ok: true }); });
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => { server.close(); });
  const allowed = async (path: string, origin: string, method = 'GET') =>
    (await fetch(base + path, { method, headers: { origin, 'access-control-request-method': 'DELETE' } })).headers.get('access-control-allow-origin');

  it('lets a localhost tab read share answers, not only pass the preflight', async () => {
    expect(await allowed('/api/share/AAAAAAAA/replies', LOCAL, 'OPTIONS')).toBe(LOCAL);
    expect(await allowed('/api/share/AAAAAAAA/replies', LOCAL)).toBe(LOCAL);
    expect(await allowed('/api/share', LOCAL, 'POST')).toBe(LOCAL);
  });

  it('keeps the site working and every other origin and route closed', async () => {
    expect(await allowed('/api/share/AAAAAAAA', SITE)).toBe(SITE);
    expect(await allowed('/api/share/AAAAAAAA', 'https://evil.example')).toBeNull();
    expect(await allowed('/api/files', LOCAL)).toBe(SITE);
    expect(await allowed('/api/shared-else', LOCAL)).toBe(SITE);
  });
});

import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

vi.hoisted(() => {
  // database.ts opens its file at import: keep it out of the real data directory.
  const fs = require('fs') as typeof import('fs');
  const os = require('os') as typeof import('os');
  const path = require('path') as typeof import('path');
  process.env.DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'playlists-route-'));
});

import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import db from '../db/database';
import { generateToken } from '../middleware/auth';
import playlistsRouter from './playlists';

describe('/api/playlists', () => {
  let server: Server;
  let base = '';
  const auth = { 'content-type': 'application/json', authorization: `Bearer ${generateToken('u1')}` };
  const save = (playlistId: string, visibility: string) => fetch(base, {
    method: 'POST', headers: auth,
    body: JSON.stringify({ playlistId, name: `List ${playlistId}`, visibility, tracks: [{ id: 't' }] }),
  });

  beforeAll(async () => {
    db.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)').run('u1', 'dj', 'x', 1);
    const app = express();
    app.use(express.json());
    app.use('/api/playlists', playlistsRouter);
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/playlists`;
  });
  afterAll(() => { server.close(); });

  it('lists a public playlist a user saved, and not a private one', async () => {
    expect((await save('pub', 'public')).status).toBe(200);
    expect((await save('priv', 'private')).status).toBe(200);
    const list = await (await fetch(base)).json() as { playlists: { playlistId: string; authorName: string }[]; total: number };
    expect(list.total).toBe(1);
    expect(list.playlists.map((p) => [p.playlistId, p.authorName])).toEqual([['pub', 'dj']]);
  }, 60_000);
});

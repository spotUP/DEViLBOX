import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

// A stand-in narrator.device (the real one is Commodore's and stays out of git): 0x80 fill makes
// every rule table an immediate terminator, plus the 33.2 version string the parser looks for.
const fakeDevice = vi.hoisted(() => {
  const fs = require('fs') as typeof import('fs');
  const os = require('os') as typeof import('os');
  const path = require('path') as typeof import('path');
  const crypto = require('crypto') as typeof import('crypto');
  process.env.DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'narrator-route-'));
  const dev = Buffer.alloc(0x8000, 0x80);
  dev.write('narrator.device 33.2 (5 Mar 1986)', 0x7f00, 'latin1');
  process.env.NARRATOR_DEVICE_SHA256 = crypto.createHash('sha256').update(dev).digest('hex');
  return dev;
});

import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import db from '../db/database';
import { generateToken } from '../middleware/auth';
import narratorRouter from './narrator';

describe('/api/narrator', () => {
  let server: Server;
  let base = '';
  const auth = (user: string) => ({ authorization: `Bearer ${generateToken(user)}` });
  const unlock = (user: string, body: Buffer) => fetch(`${base}/unlock`, {
    method: 'POST', headers: { ...auth(user), 'content-type': 'application/octet-stream' }, body: new Uint8Array(body),
  });
  const voice = (user: string) => fetch(`${base}/voice`, { headers: auth(user) });

  beforeAll(async () => {
    const add = db.prepare('INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, ?, ?)');
    add.run('owner', 'owner', 'x', 1);
    add.run('other', 'other', 'x', 1);
    const app = express();
    app.use(express.json());
    app.use('/api/narrator', narratorRouter);
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/narrator`;
  });
  afterAll(() => { server.close(); });

  it('refuses the voice to an account that has not unlocked it', async () => {
    expect((await voice('other')).status).toBe(403);
  });

  it('rejects a device whose bytes are not a known 33.2 build', async () => {
    const wrong = Buffer.from(fakeDevice);
    wrong[0] = 0;
    const res = await unlock('owner', wrong);
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/33\.2/);
    expect((await voice('owner')).status).toBe(403);
  }, 30_000);

  it('unlocks the account for a matching device and then serves the voice', async () => {
    const res = await unlock('owner', fakeDevice);
    expect(res.status).toBe(200);
    expect((await res.json()).version).toBe('33.2');
    const got = await voice('owner');
    expect(got.status).toBe(200);
    expect((await got.json()).version).toBe('33.2');
    expect((await voice('other')).status).toBe(403);
  });
});

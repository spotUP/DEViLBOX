/**
 * POST /api/sc/presets/cache stores only a compiled SynthDef whose first def
 * name matches result.synthDefName; anything else is refused with 400.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import express from 'express';
import type { Server } from 'http';
import scRoutes, { MAX_SYNTHDEF_BYTES } from './sc';

let server: Server;
let base: string;

/** Minimal SCgf v2 file: header, one def named `name`, then `bodyLen` zero bytes. */
function scgf(name: string, bodyLen = 32): Buffer {
  const n = Buffer.from(name, 'latin1');
  return Buffer.concat([
    Buffer.from([0x53, 0x43, 0x67, 0x66, 0, 0, 0, 2, 0, 1, n.length]), n, Buffer.alloc(bodyLen),
  ]);
}

async function cache(name: string, synthDefName: string, binary: Buffer | string): Promise<number> {
  const r = await fetch(`${base}/api/sc/presets/cache`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      result: {
        success: true, synthDefName, params: [],
        binary: typeof binary === 'string' ? binary : binary.toString('base64'),
      },
    }),
  });
  return r.status;
}

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use('/api/sc', scRoutes);
  await new Promise<void>((resolve) => { server = app.listen(0, resolve); });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('POST /api/sc/presets/cache', () => {
  it('accepts a compiled SynthDef and serves it back', async () => {
    expect(await cache('valid', 'pad', scgf('pad'))).toBe(200);
    const got = await (await fetch(`${base}/api/sc/presets/valid`)).json() as { synthDefName: string };
    expect(got.synthDefName).toBe('pad');
  });

  it('refuses junk bytes, a wrong version, a name mismatch and non-base64', async () => {
    expect(await cache('junk', 'pad', Buffer.from('not a synthdef at all'))).toBe(400);
    const v3 = scgf('pad'); v3[7] = 3;
    expect(await cache('v3', 'pad', v3)).toBe(400);
    expect(await cache('mismatch', 'other', scgf('pad'))).toBe(400);
    expect(await cache('b64', 'pad', '!!!not base64!!!')).toBe(400);
    expect((await fetch(`${base}/api/sc/presets/junk`)).status).toBe(404);
  });

  it('refuses a SynthDef over the size cap', async () => {
    expect(await cache('big', 'pad', scgf('pad', MAX_SYNTHDEF_BYTES))).toBe(400);
    expect((await fetch(`${base}/api/sc/presets/big`)).status).toBe(404);
  });
});

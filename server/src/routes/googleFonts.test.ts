import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { createGoogleFontsRouter, GOOGLE_FONTS_LIST_URL, parseGoogleFontList } from './googleFonts';

const DAY = 24 * 60 * 60 * 1000;
const LIST = JSON.stringify({
  axisRegistry: [],
  familyMetadataList: [
    { family: 'Bungee', category: 'Display', popularity: 96, fonts: { 400: {} }, designers: ['x'] },
    { family: 'Roboto', category: 'Sans Serif', popularity: 2, fonts: { 700: {}, '700i': {}, 100: {} } },
    { family: 'Molle', category: 'Handwriting', popularity: 5, fonts: { '400i': {} } },
    { family: 7, category: 'Display', popularity: 1, fonts: { 400: {} } },
    null,
  ],
});
const TRIMMED = [
  { family: 'Roboto', category: 'Sans Serif', popularity: 2, weights: [100, 700] },
  { family: 'Bungee', category: 'Display', popularity: 96, weights: [400] },
];

const realFetch = globalThis.fetch;
let dir: string;
let file: string;
let clock: number;
let upstream: ReturnType<typeof vi.fn<() => Promise<Response>>>;
const servers: Server[] = [];

async function start(): Promise<() => Promise<Response>> {
  const app = express();
  app.use('/api/google-fonts', createGoogleFontsRouter(file, () => clock));
  const server = app.listen(0);
  servers.push(server);
  await new Promise((r) => server.once('listening', r));
  return () => realFetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/google-fonts`);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'google-fonts-'));
  file = path.join(dir, 'google-fonts.json');
  clock = 1_000_000;
  upstream = vi.fn(async () => new Response(LIST));
  vi.stubGlobal('fetch', upstream);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  servers.splice(0).forEach((s) => s.close());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('/api/google-fonts', () => {
  it('answers the trimmed list by popularity and reads Google once a day, also after a restart', async () => {
    const get = await start();
    const [first, second] = await Promise.all([get(), get()]);
    expect(await first.json()).toEqual({ families: TRIMMED });
    expect(await second.json()).toEqual({ families: TRIMMED });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(upstream).toHaveBeenCalledWith(GOOGLE_FONTS_LIST_URL, expect.anything());
    const restarted = await start();
    expect(await (await restarted()).json()).toEqual({ families: TRIMMED });
    expect(upstream).toHaveBeenCalledTimes(1);
    clock += DAY;
    await restarted();
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('serves the last good list when Google fails later', async () => {
    const get = await start();
    await get();
    clock += DAY;
    upstream.mockRejectedValue(new Error('offline'));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ families: TRIMMED });
  });

  it.each([
    ['an error status', () => new Response('no', { status: 503 })],
    ['a web page', () => new Response('<html></html>')],
    ['another shape', () => new Response('{"familyMetadataList":[{"name":"Bungee"}]}')],
  ])('answers 502 with a message for %s, leaves Google alone for a minute, then recovers', async (_name, answer) => {
    upstream.mockImplementation(async () => answer());
    const get = await start();
    const res = await get();
    expect(res.status).toBe(502);
    expect((await res.json() as { error: string }).error).toContain('Google Fonts list');
    await get();
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(file)).toBe(false);
    clock += 60_000;
    upstream.mockImplementation(async () => new Response(LIST));
    expect((await get()).status).toBe(200);
  });

  it('reads an answer behind the JSON guard line', () => {
    expect(parseGoogleFontList(`)]}'\n${LIST}`)).toEqual(TRIMMED);
  });
});

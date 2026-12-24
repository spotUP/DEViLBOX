/**
 * The DJ view's end and the phone's end against the real relay. The relay is loaded by path:
 * a static import would pull the server into the frontend type-check.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { WebSocket as NodeSocket } from 'ws';
import type { PhoneRemoteStatus } from '@/lib/dj/phoneRemote';
import { openPhoneRemote, type PhoneRemoteHost } from '@/bridge/phoneRemoteHost';
import { call, connect, start } from '../ControllerWebSocket';

let relay: Server;
let dir: string;
let door: number;
let host: PhoneRemoteHost | null = null;
let stop: (() => void) | null = null;
let desk: PhoneRemoteStatus | null;
let ended: string;
let lastSocket: NodeSocket;
let phone: { status: string; problem: string };
const run = vi.fn(async (method: string, params: Record<string, unknown>) =>
  method === 'dj_duck' ? { ok: false as const, error: 'No deck plays.' } : { ok: true as const, data: { method, params } });

const freePort = (): Promise<number> => new Promise((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as AddressInfo;
    s.close(() => done(port));
  });
});
/** The browser's socket: it adds the page's origin, and the relay's port is the private one here. */
class PageSocket extends NodeSocket {
  constructor(url: string) {
    const toRelay = url.endsWith('/controller');
    super(toRelay ? `ws://127.0.0.1:${(relay.address() as AddressInfo).port}/controller` : `ws://127.0.0.1:${door}`,
      { origin: toRelay ? 'http://localhost:5174' : 'http://127.0.0.1:5174' });
    this.on('error', () => { /* close follows */ });
    lastSocket = this;
  }
}
const until = (check: () => void): Promise<void> => vi.waitFor(check, { timeout: 8000 });
const switchOn = async (): Promise<void> => {
  desk = null;
  host = openPhoneRemote(run, (s) => { desk = s; }, (text) => { ended = text; });
  await until(() => expect(desk).not.toBeNull());
};
const openPage = (hash: string): void => {
  location.hash = hash;
  stop = start((status, problem) => { phone = { status, problem }; }, door);
};
const phoneIs = (status: string): Promise<void> => until(() => expect(phone.status).toBe(status));

beforeEach(async () => {
  vi.stubEnv('MCP_BRIDGE_PORT', '0');
  vi.stubGlobal('WebSocket', PageSocket);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.clear();
  run.mockClear();
  ended = '';
  phone = { status: '', problem: '' };
  door = await freePort();
  dir = mkdtempSync(join(tmpdir(), 'phone-remote-'));
  const path = resolve(__dirname, '../../../server/src/mcp/wsRelay.ts');
  const { startRelay } = await import(/* @vite-ignore */ path) as { startRelay: (o: object) => Server };
  relay = startRelay({ address: '127.0.0.1', port: door, dir });
  await new Promise((done) => relay.once('listening', done));
});
afterEach(async () => {
  stop?.();
  host?.close();
  relay.closeAllConnections();
  await new Promise((done) => relay.close(done));
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true });
});

it('pairs from the scanned address on a plain http page, controls the decks, and is dropped when removed', async () => {
  await switchOn();
  // Such a page has no crypto.subtle; the server in this process then goes without it too.
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto), randomUUID: crypto.randomUUID.bind(crypto) });
  openPage(new URL(desk!.url!).hash);
  expect(location.hash, 'the code leaves the address bar').toBe('');
  await phoneIs('connected');
  await until(() => expect(desk).toMatchObject({ phones: 1, connected: true, url: null }));

  expect(await call('dj_toggle_play', { deckId: 'A' })).toEqual({ method: 'dj_toggle_play', params: { deckId: 'A' } });
  await expect(call('dj_duck')).rejects.toThrow('No deck plays.');
  run.mockClear();
  await expect(call('evaluate_script', { code: '1' })).rejects.toThrow('cannot do this');
  expect(run).not.toHaveBeenCalled();

  host!.send({ t: 'forget' });
  await phoneIs('unpaired');
  expect(desk).toMatchObject({ phones: 0, connected: false });
  expect(localStorage.length, 'the phone forgets a refused pairing').toBe(0);
}, 20_000);

it('comes back by itself after off and on, without a new code', async () => {
  await switchOn();
  openPage(new URL(desk!.url!).hash);
  await phoneIs('connected');
  host!.close();
  await phoneIs('waiting');
  await expect(call('dj_get_state')).rejects.toThrow('Not connected');
  await switchOn();
  await phoneIs('connected');
  expect(ended, 'a switch-off by hand is no problem to report').toBe('');
}, 20_000);

it('says why a code does not work, and what to do without one', async () => {
  await switchOn();
  openPage('#ABCDEFGH');
  await until(() => expect(phone).toEqual({ status: 'unpaired', problem: 'That code is not right.' }));
  location.hash = new URL(desk!.url!).hash;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await phoneIs('connected');
}, 20_000);

it('stays away after another tab took over, until asked', async () => {
  await switchOn();
  openPage(new URL(desk!.url!).hash);
  await phoneIs('connected');
  const { start: startOther } = await vi.importActual<typeof import('../ControllerWebSocket')>('../ControllerWebSocket?other');
  let other = '';
  const stopOther = startOther((s) => { other = s; }, door);
  await phoneIs('replaced');
  expect(other).toBe('connected');
  connect();
  await phoneIs('connected');
  stopOther();
}, 20_000);

it('tells the DJ view when the server stops', async () => {
  await switchOn();
  lastSocket.terminate();
  await until(() => expect(ended).toMatch(/server stopped/));
});

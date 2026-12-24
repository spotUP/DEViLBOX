import type http from 'http';
import { mkdtempSync, rmSync } from 'fs';
import { createServer, type AddressInfo } from 'net';
import { networkInterfaces, tmpdir } from 'os';
import { join } from 'path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { CODE_LIFETIME_MS } from './agentHelper';
import { lanAddress, type PhoneRemoteOptions } from './phoneRemote';
import type { BridgeRequest } from './protocol';
import { codeKey, fromHex, maskHex, prove, randomHex, sha256, type HelperMessage } from '../../../src/lib/agentControl/agentLink';
import { PHONE_CALLS, type PhoneRemoteStatus } from '../../../src/lib/dj/phoneRemote';

// The real relay on a private port, with the phone's door on loopback instead of the network address.
const DESK = 'http://localhost:5174';
const PHONE = 'http://127.0.0.1:5174';
const options: PhoneRemoteOptions = { address: '127.0.0.1', now: () => now };
let server: http.Server;
let relayPort: number;
let door: number;
let now: number;
const open: WebSocket[] = [];

const freePort = (): Promise<number> => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as AddressInfo;
    s.close(() => resolve(port));
  });
});

/** A socket by hand, so each step can be made wrong. */
class Peer {
  readonly inbox: unknown[] = [];
  readonly ws: WebSocket;
  readonly opened: Promise<boolean>;
  readonly closed: Promise<number>;
  constructor(url: string, headers: Record<string, string> = {}) {
    this.ws = new WebSocket(url, { headers, handshakeTimeout: 2000 });
    open.push(this.ws);
    this.ws.on('message', (d) => this.inbox.push(JSON.parse(String(d))));
    this.ws.on('error', () => { /* a refused handshake ends in close */ });
    this.closed = new Promise((resolve) => this.ws.on('close', resolve));
    this.opened = new Promise((resolve) => { this.ws.on('open', () => resolve(true)); this.ws.on('close', () => resolve(false)); });
  }
  send(m: unknown): void { this.ws.send(JSON.stringify(m)); }
  async next<T>(match: (m: T) => boolean = () => true): Promise<T> {
    return vi.waitFor(() => {
      const i = this.inbox.findIndex((m) => match(m as T));
      if (i < 0) throw new Error(`no such message, only ${JSON.stringify(this.inbox)}`);
      return this.inbox.splice(i, 1)[0] as T;
    }, { timeout: 3000, interval: 5 });
  }
}

/** The DJ view with the remote switched on; it answers every call with the call itself. */
class Desk extends Peer {
  readonly calls: BridgeRequest[] = [];
  constructor(origin: string | null = DESK) {
    super(`ws://127.0.0.1:${relayPort}/controller`, origin ? { origin } : {});
    this.ws.on('message', (d) => {
      const m = JSON.parse(String(d)) as BridgeRequest;
      if (m.type !== 'call') return;
      this.calls.push(m);
      this.send({ id: m.id, type: 'result', data: { did: m.method, params: m.params } });
    });
  }
  status(match: (s: PhoneRemoteStatus) => boolean = () => true): Promise<PhoneRemoteStatus> {
    return this.next<PhoneRemoteStatus>((m) => m.t === 'status' && match(m));
  }
}
const codeOf = (s: PhoneRemoteStatus): string => new URL(s.url!).hash.slice(1);
const dialPhone = (headers: Record<string, string> = { origin: PHONE }): Peer => new Peer(`ws://127.0.0.1:${door}`, headers);

async function pairWith(code: string): Promise<{ phone: Peer; reply: HelperMessage; secret: Uint8Array<ArrayBuffer> | null }> {
  const phone = dialPhone();
  await phone.opened;
  const nonce = randomHex(16);
  phone.send({ t: 'hello', mode: 'pair', nonce });
  const first = await phone.next<HelperMessage>();
  if (first.t !== 'challenge') return { phone, reply: first, secret: null };
  const nonces = `${nonce}|${first.nonce}`;
  const key = await codeKey(code, nonces);
  phone.send({ t: 'proof', proof: await prove(key, 'page', nonces) });
  const reply = await phone.next<HelperMessage>();
  const secret = reply.t === 'paired' ? fromHex(maskHex(fromHex(reply.secret)!, await prove(key, 'secret', nonces))) : null;
  return { phone, reply, secret };
}
async function returnWith(id: string, secret: Uint8Array<ArrayBuffer>): Promise<{ phone: Peer; reply: HelperMessage }> {
  const phone = dialPhone();
  await phone.opened;
  const nonce = randomHex(16);
  phone.send({ t: 'hello', mode: 'auth', nonce, ids: [id] });
  const first = await phone.next<HelperMessage>();
  if (first.t !== 'challenge') return { phone, reply: first };
  phone.send({ t: 'proof', proof: maskHex(secret, await prove(await sha256(secret), 'page', `${nonce}|${first.nonce}`)) });
  return { phone, reply: await phone.next<HelperMessage>() };
}
async function paired(): Promise<{ desk: Desk; phone: Peer; id: string; secret: Uint8Array<ArrayBuffer>; code: string }> {
  const desk = new Desk();
  const code = codeOf(await desk.status());
  const { phone, reply, secret } = await pairWith(code);
  if (reply.t !== 'paired') throw new Error(`not paired: ${JSON.stringify(reply)}`);
  return { desk, phone, id: reply.id, secret: secret!, code };
}

beforeAll(async () => {
  vi.stubEnv('MCP_BRIDGE_PORT', '0'); // a private port; 4003 belongs to the running dev stack
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { startRelay } = await import('./wsRelay');
  server = startRelay(options);
  await new Promise((resolve) => server.once('listening', resolve));
  relayPort = (server.address() as AddressInfo).port;
});
afterAll(() => { server.closeAllConnections(); server.close(); vi.unstubAllEnvs(); });

beforeEach(async () => {
  now = 1_000_000;
  options.port = door = await freePort();
  options.dir = mkdtempSync(join(tmpdir(), 'phone-remote-'));
});
afterEach(async () => {
  for (const ws of open) ws.terminate();
  // The relay lets go of the desk before the next test takes its place.
  await vi.waitFor(async () => { const p = dialPhone(); expect(await p.opened).toBe(false); });
  open.length = 0;
  rmSync(options.dir!, { recursive: true });
});

describe('off', () => {
  it('has no open port, before it is switched on and after it is switched off', async () => {
    expect(await dialPhone().opened).toBe(false);
    const desk = new Desk();
    await desk.status();
    expect(await dialPhone().opened, 'on').toBe(true);
    desk.ws.close();
    await vi.waitFor(async () => expect(await dialPhone().opened).toBe(false));
  });

  it('drops the phone when it is switched off, and lets the same phone back in when it is on again', async () => {
    const { desk, phone, id, secret } = await paired();
    desk.ws.close();
    await phone.closed;
    await vi.waitFor(async () => expect(await dialPhone().opened).toBe(false));
    const again = new Desk();
    expect(await again.status()).toMatchObject({ phones: 1, connected: false, url: null });
    expect((await returnWith(id, secret)).reply.t).toBe('ready');
  });

  it('leaves the relay itself on loopback while the remote is on', async () => {
    await new Desk().status();
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
    const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
    if (lan) expect(await new Peer(`ws://${lan.address}:${relayPort}/controller`).opened).toBe(false);
  });
});

describe('who gets in', () => {
  it('pairs once with the code in the address and shows the phone', async () => {
    const desk = new Desk();
    const first = await desk.status();
    expect(first.url).toMatch(/^http:\/\/127\.0\.0\.1:5174\/controller\.html#[A-Z0-9]+$/);
    expect(first).toMatchObject({ phones: 0, connected: false, expires: now + CODE_LIFETIME_MS });
    expect((await pairWith(codeOf(first))).reply.t).toBe('paired');
    expect(await desk.status((s) => s.connected)).toMatchObject({ phones: 1, url: null });
  });

  it('refuses a device that never paired', async () => {
    const desk = new Desk();
    await desk.status();
    const stranger = dialPhone();
    await stranger.opened;
    stranger.send({ id: '1', type: 'call', method: 'dj_toggle_play', params: { deckId: 'A' } });
    await stranger.closed;
    expect((await returnWith('made-up', fromHex('ab'.repeat(32))!)).reply.t).toBe('refused');
    expect(desk.calls).toEqual([]);
  });

  it('refuses a wrong, a used and an expired code', async () => {
    const { desk, code } = await paired();
    expect((await pairWith(code)).reply, 'used').toMatchObject({ t: 'refused' });
    desk.send({ t: 'pair' });
    const fresh = codeOf(await desk.status((s) => s.url !== null));
    expect((await pairWith((fresh[0] === 'A' ? 'B' : 'A') + fresh.slice(1))).reply, 'wrong').toMatchObject({ t: 'refused' });
    now += CODE_LIFETIME_MS + 1;
    expect((await pairWith(fresh)).reply, 'expired').toMatchObject({ t: 'refused' });
  });

  it('refuses a foreign web page, a program without an origin, and a renamed host', async () => {
    await new Desk().status();
    for (const origin of ['https://evil.example', 'https://devilbox.uprough.net', DESK, 'http://127.0.0.1:8080', 'null']) {
      expect(await dialPhone({ origin }).opened, origin).toBe(false);
    }
    expect(await dialPhone({}).opened, 'no origin').toBe(false);
    expect(await dialPhone({ origin: PHONE, host: `evil.example:${door}` }).opened, 'host').toBe(false);
  });

  it('switches on only for a page on this computer, and for one tab', async () => {
    const program = new Desk(null);
    expect(await program.next()).toMatchObject({ t: 'problem' });
    await program.closed;
    expect(await dialPhone().opened).toBe(false);
    const foreign = new Desk('https://evil.example');
    expect(await foreign.opened).toBe(false);
    await new Desk().status();
    const second = new Desk();
    expect(await second.next()).toMatchObject({ t: 'problem', text: expect.stringMatching(/another/) });
    await second.closed;
    expect(await dialPhone().opened, 'the first tab keeps its remote').toBe(true);
  });
});

describe('what a paired phone may do', () => {
  const GOOD: Record<string, Record<string, unknown>> = {
    dj_get_state: {}, dj_toggle_play: { deckId: 'A' }, dj_stop: { deckId: 'B' }, dj_sync: { deckId: 'A' },
    dj_eq_kill: { deckId: 'A', band: 'low', kill: true }, dj_crossfader: { position: 0.25 }, dj_filter: { deckId: 'B', position: -0.8 },
    dj_duck: {}, dj_unduck: {}, dj_auto_dj_enable: {}, dj_auto_dj_disable: {}, dj_auto_dj_skip: {},
  };

  it('runs exactly the 12 deck actions', async () => {
    const { desk, phone } = await paired();
    expect([...PHONE_CALLS.keys()].sort()).toEqual(Object.keys(GOOD).sort());
    expect(PHONE_CALLS.size).toBe(12);
    for (const [method, params] of Object.entries(GOOD)) {
      phone.send({ id: method, type: 'call', method, params });
      expect(await phone.next()).toEqual({ id: method, type: 'result', data: { did: method, params } });
    }
    expect(desk.calls).toHaveLength(12);
  });

  it('refuses every other call and wrong values before the DJ view or the tracker page sees them', async () => {
    const { desk, phone } = await paired();
    const tracker = new Peer(`ws://127.0.0.1:${relayPort}/`, { origin: DESK });
    await tracker.opened;
    const bad: Array<[unknown, unknown]> = [
      ['evaluate_script', { code: '1' }], ['get_song_info', {}], ['get_pattern', {}], ['load_file', { path: '/etc/hosts' }],
      ['dj_load_file', { deckId: 'A' }], ['dj_volume', { deckId: 'A', volume: 1 }], ['constructor', {}], ['__proto__', {}], [7, {}],
      ['dj_toggle_play', { deckId: 'Z' }], ['dj_toggle_play', {}], ['dj_toggle_play', { deckId: 'A', more: 1 }], ['dj_toggle_play', ['A']],
      ['dj_crossfader', { position: 2 }], ['dj_crossfader', { position: '0.5' }], ['dj_filter', { deckId: 'A', position: null }], ['dj_stop', null],
    ];
    for (const [i, [method, params]] of bad.entries()) {
      phone.send({ id: `bad${i}`, type: 'call', method, params });
      expect(await phone.next(), String(method)).toMatchObject({ id: `bad${i}`, type: 'error', error: expect.stringMatching(/cannot do this|Wrong parameters/) });
    }
    expect(desk.calls).toEqual([]);
    expect(tracker.inbox).toEqual([]);
  });
});

it('removing the phone drops it and refuses its return', async () => {
  const { desk, phone, id, secret } = await paired();
  await desk.status((s) => s.connected);
  desk.send({ t: 'forget' });
  await phone.closed;
  await desk.status((s) => s.phones === 0 && !s.connected);
  expect((await returnWith(id, secret)).reply.t).toBe('refused');
});

it('gives the address on the home network, not that of a tunnel or a virtual machine', () => {
  const at = (address: string, internal = false) => [{ address, internal, family: 'IPv4' as const, netmask: '', mac: '', cidr: null }];
  expect(lanAddress({ lo0: at('127.0.0.1', true), utun3: at('10.8.0.2'), bridge100: at('192.168.64.1'), en0: at('192.168.1.20') })).toBe('192.168.1.20');
  expect(lanAddress({ lo0: at('127.0.0.1', true), en5: at('169.254.3.3'), en1: at('8.8.8.8') })).toBeNull();
});

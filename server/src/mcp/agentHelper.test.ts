import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'fs';
import { createServer } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import { WebSocket } from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AgentHelper, createHelperServer, CODE_LIFETIME_MS, CODE_TRIES, extraOrigins } from './agentHelper';
import { createMcpServer } from './mcpServer';
import { AGENT_TOOLS, agentCallRefusal } from '../../../src/lib/agentControl/agentTools';
import { codeKey, fromHex, maskHex, prove, randomHex, sha256, type HelperMessage } from '../../../src/lib/agentControl/agentLink';

const HOSTED = 'https://devilbox.uprough.net';
let dir: string;
let port: number;
let now: number;
let helper: AgentHelper;

const freePort = (): Promise<number> => new Promise((resolve) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port: p } = s.address() as { port: number };
    s.close(() => resolve(p));
  });
});

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'agent-helper-'));
  port = await freePort();
  now = 1_000_000;
  helper = new AgentHelper({ dir, port, now: () => now, agentName: () => 'Claude' });
  await helper.listen();
});
afterEach(() => { helper.close(); rmSync(dir, { recursive: true }); });

/** A page by hand, so each step can be made wrong. */
class Page {
  private inbox: unknown[] = [];
  private wake: (() => void) | null = null;
  readonly closed: Promise<number>;
  readonly ws: WebSocket;
  constructor(headers: Record<string, string> = { origin: HOSTED }) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}`, { headers });
    this.ws.on('message', (d) => { this.inbox.push(JSON.parse(String(d))); this.wake?.(); });
    this.ws.on('error', () => { /* a refused handshake ends in close */ });
    this.closed = new Promise((resolve) => this.ws.on('close', (code) => { resolve(code); this.wake?.(); }));
  }
  async opened(): Promise<boolean> {
    return new Promise((resolve) => { this.ws.on('open', () => resolve(true)); this.ws.on('close', () => resolve(false)); });
  }
  send(m: unknown): void { this.ws.send(JSON.stringify(m)); }
  async next<T = HelperMessage>(): Promise<T> {
    while (!this.inbox.length) {
      if (this.ws.readyState === WebSocket.CLOSED) throw new Error('closed');
      await new Promise<void>((r) => { this.wake = r; });
    }
    return this.inbox.shift() as T;
  }
}

async function pairWith(code: string): Promise<{ page: Page; reply: HelperMessage; secret: Uint8Array<ArrayBuffer> | null }> {
  const page = new Page();
  await page.opened();
  const nonce = randomHex(16);
  page.send({ t: 'hello', mode: 'pair', nonce });
  const challenge = await page.next() as Extract<HelperMessage, { t: 'challenge' }>;
  const nonces = `${nonce}|${challenge.nonce}`;
  const key = await codeKey(code, nonces);
  page.send({ t: 'proof', proof: await prove(key, 'page', nonces) });
  const reply = await page.next();
  const secret = reply.t === 'paired' ? fromHex(maskHex(fromHex(reply.secret)!, await prove(key, 'secret', nonces))) : null;
  return { page, reply, secret };
}

async function connectWith(id: string, secret: Uint8Array<ArrayBuffer>): Promise<{ page: Page; reply: HelperMessage; sent?: string }> {
  const page = new Page();
  await page.opened();
  const nonce = randomHex(16);
  page.send({ t: 'hello', mode: 'auth', nonce, ids: [id] });
  const challenge = await page.next();
  if (challenge.t !== 'challenge') return { page, reply: challenge };
  const sent = maskHex(secret, await prove(await sha256(secret), 'page', `${nonce}|${challenge.nonce}`));
  page.send({ t: 'proof', proof: sent });
  return { page, reply: await page.next(), sent };
}

const wrong = (code: string): string => (code[0] === 'A' ? 'B' : 'A') + code.slice(1);
const pairings = (): Array<{ id: string; hash: string }> => JSON.parse(readFileSync(join(dir, 'agent-pairings.json'), 'utf8'));

describe('who may open the socket', () => {
  it('takes the hosted page and the desktop app, and nobody else', async () => {
    for (const origin of [HOSTED, 'file://']) expect(await new Page({ origin }).opened(), origin).toBe(true);
    for (const origin of ['https://evil.example', 'http://devilbox.uprough.net', `${HOSTED}.evil.example`, 'http://localhost:5174', 'null']) {
      expect(await new Page({ origin }).opened(), origin).toBe(false);
    }
    expect(await new Page({}).opened(), 'no origin').toBe(false);
  });

  it('refuses another host name on the right address (DNS rebinding)', async () => {
    expect(await new Page({ origin: HOSTED, host: `evil.example:${port}` }).opened()).toBe(false);
  });

  it('adds only a page on this computer for local tests', () => {
    expect(extraOrigins('http://localhost:5174')).toEqual(['http://localhost:5174']);
    for (const v of [undefined, '', '*', 'https://evil.example', 'http://localhost:5174.evil.example', 'http://localhost']) expect(extraOrigins(v)).toEqual([]);
  });

  it('limits the pages that wait', async () => {
    const pages = await Promise.all(Array.from({ length: 12 }, () => new Page().opened()));
    expect(pages.filter(Boolean)).toHaveLength(8);
  });

  it('says so when another helper has the port', async () => {
    await expect(new AgentHelper({ dir, port }).listen()).rejects.toThrow(/Another DEViLBOX helper/);
  });
});

describe('pairing', () => {
  it('pairs once with the code, and stores only the hash, for the user only', async () => {
    const code = helper.startPairing();
    const { reply, secret } = await pairWith(code);
    expect(reply).toMatchObject({ t: 'paired', agent: 'Claude' });
    const text = readFileSync(join(dir, 'agent-pairings.json'), 'utf8');
    expect(text).not.toContain(Buffer.from(secret!).toString('hex'));
    expect(pairings()[0].hash).toBe(Buffer.from(await sha256(secret!)).toString('hex'));
    expect(statSync(join(dir, 'agent-pairings.json')).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect((await pairWith(code)).reply).toEqual({ t: 'refused', reason: 'no-code' });
  });

  it('refuses when no code was made, a wrong code, and an expired code', async () => {
    expect((await pairWith('AAAAAAAA')).reply).toEqual({ t: 'refused', reason: 'no-code' });
    const code = helper.startPairing();
    expect((await pairWith(wrong(code))).reply).toEqual({ t: 'refused', reason: 'wrong-code' });
    now += CODE_LIFETIME_MS;
    expect((await pairWith(code)).reply).toEqual({ t: 'refused', reason: 'no-code' });
  });

  it('refuses the right code after too many tries, also when they come side by side', async () => {
    const code = helper.startPairing();
    const tries = await Promise.all(Array.from({ length: CODE_TRIES + 2 }, () => pairWith(wrong(code))));
    expect(tries.filter((t) => t.reply.t === 'refused' && t.reply.reason === 'wrong-code')).toHaveLength(CODE_TRIES);
    expect((await pairWith(code)).reply).toEqual({ t: 'refused', reason: 'no-code' });
  });

  it('gives one pairing when the right code is used twice at once', async () => {
    const code = helper.startPairing();
    const both = await Promise.all([pairWith(code), pairWith(code)]);
    expect(both.filter((b) => b.reply.t === 'paired')).toHaveLength(1);
    expect(pairings()).toHaveLength(1);
  });
});

describe('a remembered pairing', () => {
  const paired = async (): Promise<{ id: string; secret: Uint8Array<ArrayBuffer>; page: Page }> => {
    const { reply, secret, page } = await pairWith(helper.startPairing());
    return { id: (reply as { id: string }).id, secret: secret!, page };
  };

  it('connects again, and the newest page replaces the old one', async () => {
    const { id, secret, page } = await paired();
    expect((await connectWith(id, secret)).reply).toEqual({ t: 'ready', agent: 'Claude' });
    expect(await page.closed).toBe(4001);
  });

  it('refuses another secret and a replayed proof', async () => {
    const { id, secret } = await paired();
    expect((await connectWith(id, fromHex(randomHex(32))!)).reply).toEqual({ t: 'refused', reason: 'unknown-pairing' });
    const { sent } = await connectWith(id, secret);
    const page = new Page();
    await page.opened();
    page.send({ t: 'hello', mode: 'auth', nonce: randomHex(16), ids: [id] });
    await page.next();
    page.send({ t: 'proof', proof: sent });
    expect(await page.next()).toEqual({ t: 'refused', reason: 'unknown-pairing' });
  });

  it('is forgotten when the page asks, which cuts the link, and after 90 unused days', async () => {
    const first = await paired();
    first.page.send({ t: 'forget' });
    await first.page.closed;
    expect(pairings()).toEqual([]);
    expect((await connectWith(first.id, first.secret)).reply).toEqual({ t: 'refused', reason: 'unknown-pairing' });
    const second = await paired();
    now += 91 * 24 * 3600_000;
    expect((await connectWith(second.id, second.secret)).reply).toEqual({ t: 'refused', reason: 'unknown-pairing' });
  });

  it('runs nothing for a page that skips the proof', async () => {
    const page = new Page();
    await page.opened();
    page.send({ id: '1', type: 'result', data: 1 });
    expect(await page.next()).toEqual({ t: 'refused', reason: 'bad-message' });
    await expect(helper.callPage('get_song_info', {})).rejects.toThrow(/not connected/);
  });

  it('sends allowed calls, returns the answer, and fails open calls when the page goes', async () => {
    const { page } = await paired();
    const answer = helper.callPage('get_song_info', {});
    const call = await page.next<{ id: string; method: string }>();
    expect(call.method).toBe('get_song_info');
    page.send({ id: call.id, type: 'result', data: { bpm: 125 } });
    expect(await answer).toEqual({ bpm: 125 });
    const open = helper.callPage('get_song_info', {});
    page.ws.close();
    await expect(open).rejects.toThrow(/disconnected/);
    await expect(helper.callPage('evaluate_script', { code: '1' })).rejects.toThrow(/Blocked/);
  });
});

describe('the tools an agent gets', () => {
  const toolNames = async (allowTool?: (name: string) => boolean): Promise<string[]> => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createMcpServer({ callBrowser: async () => ({}), allowTool }).connect(b);
    const client = new Client({ name: 't', version: '1' });
    await client.connect(a);
    return (await client.listTools()).tools.map((t) => t.name);
  };

  it('registers exactly the allow list; every other tool of the registry is refused', async () => {
    const all = await toolNames();
    expect(all.length).toBeGreaterThan(200);
    expect((await toolNames((n) => AGENT_TOOLS.has(n))).sort()).toEqual([...AGENT_TOOLS].sort());
    for (const name of all.filter((n) => !AGENT_TOOLS.has(n) && n !== 'load_file')) expect(agentCallRefusal(name, {}), name).toMatch(/Blocked/);
  });

  it('gives the agent the allow list and start_pairing, whose code pairs', async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await (await createHelperServer(helper)).connect(b);
    const client = new Client({ name: 't', version: '1' });
    await client.connect(a);
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([...AGENT_TOOLS, 'start_pairing'].sort());
    const { content } = await client.callTool({ name: 'start_pairing', arguments: {} }) as { content: Array<{ text: string }> };
    const code = /code: (\w{4}) (\w{4})\./.exec(content[0].text)!;
    expect((await pairWith(code[1] + code[2])).reply.t).toBe('paired');
    expect((await client.callTool({ name: 'evaluate_script', arguments: { code: '1' } }).catch(() => ({ isError: true }))).isError).toBe(true);
  });

  it('keeps the script tool for developers', async () => {
    expect(await toolNames()).toEqual(expect.arrayContaining(['evaluate_script', 'load_file', 'batch', 'execute_command']));
  });
});

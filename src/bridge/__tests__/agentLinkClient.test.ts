/**
 * The page's end of agent control against the real helper (GF-9). The helper is loaded by path:
 * a static import would pull the server into the frontend type-check.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { WebSocket as NodeSocket } from 'ws';
import { useAgentControlStore as store } from '@stores/useAgentControlStore';
import { connectAgent, disconnectAgent, pairAgent, removePairing, startAgentLink } from '../agentLinkClient';

interface Helper {
  listen(): Promise<void>;
  close(): void;
  startPairing(): string;
  callPage(method: string, params: Record<string, unknown>): Promise<unknown>;
}

const made: NodeSocket[] = [];
let port = 0;
let dir: string;
let helper: Helper;
const dispatch = vi.fn(async (method: string, _params: Record<string, unknown>, _signal: AbortSignal) => ({ ok: true as const, data: method }));

class PageSocket extends NodeSocket {
  constructor() {
    super(`ws://127.0.0.1:${port}`, { origin: 'https://devilbox.uprough.net' });
    this.on('error', () => { /* close follows */ });
    made.push(this);
  }
}

beforeAll(() => {
  vi.stubGlobal('WebSocket', PageSocket);
  startAgentLink(dispatch);
});
afterAll(() => { vi.unstubAllGlobals(); });

beforeEach(async () => {
  port = await new Promise<number>((done) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => done(p));
    });
  });
  dir = mkdtempSync(join(tmpdir(), 'agent-link-'));
  const path = resolve(__dirname, '../../../server/src/mcp/agentHelper.ts');
  const { AgentHelper } = await import(/* @vite-ignore */ path) as { AgentHelper: new (o: object) => Helper };
  helper = new AgentHelper({ dir, port, agentName: () => 'Claude' });
  await helper.listen();
  made.length = 0;
  dispatch.mockClear();
});
afterEach(() => {
  store.setState({ enabled: false, paused: false, pairings: [] });
  helper.close();
  rmSync(dir, { recursive: true });
});

const status = (want: string): Promise<void> => vi.waitFor(() => expect(store.getState().status).toBe(want), { timeout: 5000 });
const pair = async (): Promise<string> => {
  store.getState().setEnabled(true);
  expect(await pairAgent(helper.startPairing())).toBeNull();
  await status('connected');
  return store.getState().connectedId!;
};

describe('agent control in the page', () => {
  it('is off by default and then opens no socket, not even to pair', async () => {
    expect(store.getInitialState().enabled).toBe(false);
    connectAgent();
    expect(await pairAgent(helper.startPairing())).toMatch(/off/);
    store.setState({ pairings: [{ id: 'x', secret: 'ab'.repeat(32), name: 'Claude', pairedAt: 1, lastUsedAt: 1 }] });
    connectAgent();
    expect(made).toHaveLength(0);
  });

  it('pairs with the typed code, runs a call, and keeps the pairing for the next start', async () => {
    store.getState().setEnabled(true);
    expect(made, 'nothing paired, nothing to dial').toHaveLength(0);
    const code = helper.startPairing();
    expect(await pairAgent(`${code.slice(0, 4).toLowerCase()} ${code.slice(4)}`)).toBeNull();
    expect(store.getState().pairings).toMatchObject([{ name: 'Claude' }]);
    expect(await helper.callPage('get_song_info', {})).toBe('get_song_info');
    store.getState().setEnabled(false);
    await vi.waitFor(() => expect(made[0].readyState).toBe(NodeSocket.CLOSED));
    store.getState().setEnabled(true);
    await status('connected');
  });

  it('says why a wrong code failed and saves nothing', async () => {
    store.getState().setEnabled(true);
    const code = helper.startPairing();
    expect(await pairAgent((code[0] === 'A' ? 'B' : 'A') + code.slice(1))).toMatch(/not right/);
    expect(store.getState().pairings).toEqual([]);
  });

  it('refuses a blocked call itself, even when the helper sends it', async () => {
    await pair();
    const inner = helper as unknown as { live: { ws: NodeSocket } };
    const reply = new Promise<string>((done) => inner.live.ws.on('message', (d) => done(String(d))));
    inner.live.ws.send(JSON.stringify({ id: '1', type: 'call', method: 'evaluate_script', params: { code: '1' } }));
    expect(JSON.parse(await reply)).toMatchObject({ id: '1', type: 'error', error: expect.stringMatching(/Blocked/) });
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('Disconnect cuts the live link and holds until Connect', async () => {
    await pair();
    disconnectAgent();
    expect(store.getState().status).toBe('idle');
    await vi.waitFor(() => expect(helper.callPage('stop', {})).rejects.toThrow(/not connected/));
    expect(dispatch).not.toHaveBeenCalled();
    expect(made).toHaveLength(1);
    connectAgent();
    await status('connected');
  });

  it('Disconnect ends the signal the calls ran with, a lost helper does not', async () => {
    await pair();
    await helper.callPage('get_song_info', {});
    const signal = dispatch.mock.calls[0][2];
    helper.close();
    await status('no-helper');
    expect(signal.aborted).toBe(false);
    disconnectAgent();
    expect(signal.aborted).toBe(true);
  });

  it('removing the pairing cuts the live link on both sides for good', async () => {
    const id = await pair();
    const kept = store.getState().pairings;
    removePairing(id);
    expect(store.getState()).toMatchObject({ status: 'idle', pairings: [], connectedId: null });
    await vi.waitFor(() => expect(helper.callPage('stop', {})).rejects.toThrow(/not connected/));
    store.setState({ pairings: kept });
    await status('refused');
  });

  it('gives its secret to no other program on the port', async () => {
    await pair();
    const { secret } = store.getState().pairings[0];
    const heard: string[] = [];
    const real = PageSocket.prototype.send;
    const spy = vi.spyOn(PageSocket.prototype, 'send').mockImplementation(function (this: NodeSocket, d: unknown) {
      heard.push(String(d));
      (real as (data: string) => void).call(this, String(d));
    });
    // The stored record has another secret now, as on a helper that is not ours.
    store.setState({ pairings: [{ ...store.getState().pairings[0], secret: 'cd'.repeat(32) }] });
    connectAgent();
    await status('refused');
    spy.mockRestore();
    expect(heard).toHaveLength(1);
    expect(heard[0]).toContain('"hello"');
    expect(heard[0]).not.toContain(secret);
  });
});

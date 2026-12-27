/**
 * A second DEViLBOX tab took the MCP relay; when it closed, the first tab stayed off until it was
 * reloaded and every tool said "No browser connected" (row RELAY-REPLACED-TAB, 2026-12-27).
 * Runs the real relay on a private port; 4003 belongs to the running dev stack.
 */
import type http from 'http';
import type { AddressInfo } from 'net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket as NodeSocket } from 'ws';
import './engineFreeMcpBridge';

const relay = vi.hoisted(() => ({ url: '' }));
vi.mock('../relayEndpoint', () => ({ get RELAY_WS_URL() { return relay.url; }, isLocalPage: () => true }));

/** The browser's lock manager, for one lock: steal rejects the holder, others queue, a closed tab frees it. */
class Locks {
  private held: ((e: Error) => void) | null = null;
  private queue: Array<() => void> = [];
  request(_name: string, { steal }: { steal: boolean }, run: () => unknown): Promise<never> {
    return new Promise((_, reject) => {
      const grant = (): void => { this.held = reject; run(); };
      if (steal) { this.held?.(new Error('AbortError')); grant(); }
      else if (this.held) this.queue.push(grant);
      else grant();
    });
  }
  holderCloses(): void { this.held = null; this.queue.shift()?.(); }
}

const made: NodeSocket[] = [];
class PageSocket extends NodeSocket { constructor(url: string) { super(url); made.push(this); } }
const open = (s?: NodeSocket): boolean => s?.readyState === NodeSocket.OPEN;
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
/** Lets real socket traffic through while setTimeout stands still. */
async function until(done: () => boolean, what: string): Promise<void> {
  for (const end = Date.now() + 5000; !done(); await turn()) if (Date.now() > end) throw new Error(`never: ${what}`);
}
async function settle(): Promise<void> { for (const end = Date.now() + 100; Date.now() < end;) await turn(); }

async function openTab(): Promise<NodeSocket> {
  vi.resetModules();
  const { initMCPBridge } = await import('../MCPBridge');
  const n = made.length;
  initMCPBridge();
  await until(() => open(made[n]), 'the tab connects');
  return made[n];
}

describe('a tab another tab took the MCP relay from', () => {
  let server: http.Server;
  let locks: Locks;
  beforeAll(async () => {
    vi.stubEnv('MCP_BRIDGE_PORT', '0');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // By a variable: the app's type-check must not follow into server/, which has its own, looser rules.
    const relayModule = '../../../server/src/mcp/wsRelay';
    server = ((await import(/* @vite-ignore */ relayModule)) as { startRelay(): http.Server }).startRelay();
    await new Promise((resolve) => server.once('listening', resolve));
    relay.url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    vi.stubGlobal('WebSocket', PageSocket);
  });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    locks = new Locks();
    Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
  });
  afterEach(async () => {
    for (const s of made) s.terminate();
    await settle();
    vi.clearAllTimers();
    vi.useRealTimers();
    made.length = 0;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
    Reflect.deleteProperty(navigator, 'locks');
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('stays off while the newer tab lives, and takes the relay back once it is gone', async () => {
    const first = await openTab();
    const { useNotificationStore } = await import('@stores/useNotificationStore'); // the first tab's own store
    const second = await openTab();
    await until(() => first.readyState === NodeSocket.CLOSED, 'the relay drops the first tab');
    await vi.advanceTimersByTimeAsync(120_000);
    await settle();
    expect(made, 'the first tab fought for the relay').toHaveLength(2);
    expect(open(second)).toBe(true);
    expect(useNotificationStore.getState().notifications).toHaveLength(1);

    second.onclose = null; // a closed tab runs no more code
    second.terminate();
    locks.holderCloses();
    await vi.advanceTimersByTimeAsync(20_000);
    await until(() => made.slice(2).some(open), 'the first tab takes the relay back');
    expect(useNotificationStore.getState().notifications).toHaveLength(0);
  });

  it('lets the newer tab reload without taking the relay in between', async () => {
    const first = await openTab();
    const second = await openTab();
    await until(() => first.readyState === NodeSocket.CLOSED, 'the relay drops the first tab');
    second.onclose = null;
    second.terminate();
    locks.holderCloses();
    await vi.advanceTimersByTimeAsync(3_000);
    const reloaded = await openTab();
    await vi.advanceTimersByTimeAsync(120_000);
    await settle();
    expect(made).toHaveLength(3);
    expect(open(reloaded)).toBe(true);
  });

  it('stays off when the newer page shares no lock with it (another browser)', async () => {
    const first = await openTab();
    const other = new NodeSocket(relay.url);
    await until(() => open(other) && first.readyState === NodeSocket.CLOSED, 'the other browser takes over');
    await vi.advanceTimersByTimeAsync(120_000);
    await settle();
    expect(made).toHaveLength(1);
    expect(open(other)).toBe(true);
    other.terminate();
  });
});

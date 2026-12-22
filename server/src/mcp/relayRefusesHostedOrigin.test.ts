import type http from 'http';
import type { AddressInfo } from 'net';
import { networkInterfaces } from 'os';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

// The relay forwards evaluate_script to the open page (row RELAY-4003-OPEN): no foreign page, no other machine.
describe('the developer relay is for this computer only', () => {
  let server: http.Server;
  let port: number;
  beforeAll(async () => {
    vi.stubEnv('MCP_BRIDGE_PORT', '0'); // a private port; 4003 belongs to the running dev stack
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { startRelay } = await import('./wsRelay');
    server = startRelay();
    await new Promise((resolve) => server.once('listening', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => { server.closeAllConnections(); server.close(); vi.unstubAllEnvs(); });

  const connects = (path: string, origin?: string, host = '127.0.0.1') => new Promise<boolean>((resolve) => {
    const ws = new WebSocket(`ws://${host}:${port}${path}`, { origin, handshakeTimeout: 2000 });
    ws.on('open', () => { ws.terminate(); resolve(true); });
    ws.on('error', () => resolve(false));
  });

  it.each(['/', '/mcp', '/controller', '/probe'])('%s takes localhost pages and programs, refuses foreign pages', async (path) => {
    for (const origin of [undefined, 'http://localhost:5174', 'http://127.0.0.1:5173', 'http://[::1]:5174']) {
      expect(await connects(path, origin), String(origin)).toBe(true);
    }
    for (const origin of ['https://devilbox.uprough.net', 'https://localhost.evil.example', 'http://192.168.1.42:5174', 'null']) {
      expect(await connects(path, origin), origin).toBe(false);
    }
  });

  it('listens on loopback only, and the name localhost still reaches it', async () => {
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
    expect(await connects('/', 'http://localhost:5174', 'localhost')).toBe(true);
    const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal);
    if (lan) expect(await connects('/mcp', undefined, lan.address)).toBe(false);
  });
});

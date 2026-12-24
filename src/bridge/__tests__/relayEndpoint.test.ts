/**
 * The status badges probe the relay where the bridge connects to it, and only
 * on a local page: the relay refuses the hosted page on purpose, which the
 * badges showed as the error "MCP relay unreachable" (owner, 2026-12-24).
 *
 * On the HTTPS live page the badges opened `ws://devilbox.uprough.net:4003/probe`
 * every 15 s and the browser refused each one as Mixed Content (40+ console
 * lines per session, ledger F17). The bridge itself connects to
 * `ws://localhost:4003`, which an HTTPS page may open: localhost is a
 * potentially trustworthy origin. One spelling, in relayEndpoint.ts.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { RELAY_PROBE_URL, RELAY_WS_URL } from '../relayEndpoint';

// The badges read one field of the audio store; the real store drags the
// engine graph into the test for nothing.
vi.mock('@stores/useAudioStore', () => {
  const state = { contextState: 'running' };
  const useAudioStore = Object.assign((sel: (s: typeof state) => unknown) => sel(state), { getState: () => state });
  return { useAudioStore };
});

describe('the relay address', () => {
  it('is localhost, which an HTTPS page may reach over ws://', () => {
    expect(new URL(RELAY_WS_URL).hostname).toBe('localhost');
    expect(RELAY_PROBE_URL).toBe(`${RELAY_WS_URL}/probe`);
  });
});

describe('the status badges', () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  const renderAt = async (url: string) => {
    const opened: string[] = [];
    class FakeSocket { onopen: (() => void) | null = null; onerror: (() => void) | null = null; constructor(u: string) { opened.push(u); queueMicrotask(() => this.onopen?.()); } close() {} }
    const health = vi.fn(async () => new Response('ok', { status: 200 }));
    vi.stubGlobal('WebSocket', FakeSocket);
    vi.stubGlobal('fetch', health);
    (window as unknown as { happyDOM?: { setURL(u: string): void } }).happyDOM?.setURL(url);
    const { ServerStatusBadges } = await import('@/components/layout/ServerStatusBadges');
    const view = render(React.createElement(ServerStatusBadges));
    await view.findByTitle('All services OK');
    return { opened, view };
  };

  it('probe the bridge address on a local page', { timeout: 30000 }, async () => {
    const { opened, view } = await renderAt('http://localhost:5174/');
    expect(opened).toEqual([RELAY_PROBE_URL]);
    expect(view.queryByTitle('WS: MCP relay connected')).not.toBeNull();
  });

  it('leave the relay out on the hosted page, which it refuses on purpose', { timeout: 30000 }, async () => {
    const { opened, view } = await renderAt('https://devilbox.uprough.net/');
    expect(opened).toEqual([]);
    expect(view.queryByTitle(/^WS:/)).toBeNull();
    expect(view.queryByTitle(/^API:/)).not.toBeNull();
  });
});

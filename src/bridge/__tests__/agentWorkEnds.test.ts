/** After Disconnect nothing the agent started goes on, and nothing the user started stops (security review 2026-12-22, F1 and F3). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import './engineFreeMcpBridge';

const h = vi.hoisted(() => ({
  cancelAutoEffect: vi.fn(), releaseDubMove: vi.fn(), releaseNote: vi.fn(), setAutoDubConfig: vi.fn(),
  djUnduck: vi.fn(), djAutoDJDisable: vi.fn(),
}));
const { withSpies } = vi.hoisted(() => ({
  withSpies: (spies: object) => new Proxy(spies, {
    has: () => true,
    get: (t, key) => (key === 'then' ? undefined : (t as Record<PropertyKey, unknown>)[key] ?? (() => ({}))),
  }),
}));
// doMock: these replace the mocks that engineFreeMcpBridge has just registered.
vi.doMock('../handlers/writeHandlers', () => withSpies(h));
vi.doMock('../handlers/djHandlers', () => withSpies(h));
vi.doMock('@stores/useDJStore', async () => {
  const { create } = await import('zustand');
  return { useDJStore: create(() => ({ autoDJEnabled: false, decks: {} })) };
});

const { runForAgent } = await import('../agentStartedWork');
const { useDubStore } = await import('@stores/useDubStore');
const { useDJStore } = await import('@stores/useDJStore');

const dub = (on: boolean): void => useDubStore.setState({ autoDubEnabled: on });
const dj = (on: boolean): void => useDJStore.setState({ autoDJEnabled: on });
let link: AbortController;
beforeEach(() => { vi.clearAllMocks(); dub(false); dj(false); link = new AbortController(); });

const call = (method: string, params: Record<string, unknown>, result: unknown = { ok: true }, act?: () => void): Promise<unknown> =>
  runForAgent(method, params, () => { act?.(); return result; }, link.signal);

describe('when the agent is disconnected', () => {
  it('ends auto effects, held dub moves, held notes and ducking', async () => {
    await call('set_auto_effect', {}, { ok: true, cancelKey: 'fx:wet' });
    await call('fire_dub_move', {}, { ok: true, heldHandle: 'dh1' });
    await call('fire_dub_move', {}, { ok: true, heldHandle: null });
    await call('trigger_note', { id: 3, note: 'C4' });
    await call('trigger_note', { id: 3, note: 'E4', duration: 1 });
    await call('dj_duck', {});
    expect(h.cancelAutoEffect).not.toHaveBeenCalled();
    link.abort();
    expect(h.cancelAutoEffect.mock.calls).toEqual([[{ key: 'fx:wet' }]]);
    expect(h.releaseDubMove.mock.calls).toEqual([[{ heldHandle: 'dh1' }]]);
    expect(h.releaseNote.mock.calls).toEqual([[{ id: 3, note: 'C4' }]]);
    expect(h.djUnduck).toHaveBeenCalledTimes(1);
  });

  it('leaves alone what the agent released itself', async () => {
    await call('dj_duck', {});
    await call('dj_unduck', {});
    link.abort();
    expect(h.djUnduck).not.toHaveBeenCalled();
  });

  it.each([
    ['Auto Dub', 'set_auto_dub_config', { enabled: true }, dub, h.setAutoDubConfig],
    ['Auto DJ', 'dj_auto_dj_enable', {}, dj, h.djAutoDJDisable],
  ] as const)('stops %s only when the agent turned it on', async (_name, method, params, set, off) => {
    await call(method, params, { ok: true }, () => set(true));
    link.abort();
    expect(off).toHaveBeenCalledTimes(1);

    // Already on by the user: the agent's call does not make it the agent's.
    off.mockClear();
    link = new AbortController();
    set(true);
    await call(method, params, { ok: true }, () => set(true));
    link.abort();
    expect(off).not.toHaveBeenCalled();

    // The user turned the agent's off, and later on again.
    link = new AbortController();
    set(false);
    await call(method, params, { ok: true }, () => set(true));
    set(false);
    set(true);
    link.abort();
    expect(off).not.toHaveBeenCalled();
  });

  it('ends work whose call was still running at Disconnect', async () => {
    let finish = (_: unknown): void => { /* set below */ };
    const running = runForAgent('set_auto_effect', {}, () => new Promise((r) => { finish = r; }), link.signal);
    link.abort();
    finish({ ok: true, cancelKey: 'late' });
    await running;
    expect(h.cancelAutoEffect).toHaveBeenCalledWith({ key: 'late' });
  });

  it('hands a library load the signal that cancels it', async () => {
    const handler = vi.fn((_params: Record<string, unknown>) => ({}));
    await runForAgent('load_file', { filename: 'a.mod' }, handler, link.signal);
    expect(handler).toHaveBeenCalledWith({ filename: 'a.mod', signal: link.signal });
  });
});

describe('a call that waits for the boot restore', () => {
  it('is dropped when the agent is disconnected during the wait; a developer call still runs', async () => {
    const { dispatchBridgeCall } = await import('../MCPBridge');
    const { beginBootRestore, endBootRestore } = await import('@/lib/startup/bootRestore');
    beginBootRestore();
    const agent = dispatchBridgeCall('release_note', { id: 1 }, link.signal);
    const developer = dispatchBridgeCall('release_note', { id: 2 });
    link.abort();
    endBootRestore();
    expect(await agent).toEqual({ ok: false, error: expect.stringMatching(/disconnected/) });
    expect((await developer).ok).toBe(true);
    expect(h.releaseNote.mock.calls).toEqual([[{ id: 2 }]]);
  });
});

describe('the page start', () => {
  it('opens the developer relay only, never the agent link', async () => {
    const made: string[] = [];
    vi.stubGlobal('WebSocket', class { constructor(url: string) { made.push(url); } close(): void { /* unused */ } });
    const { useAgentControlStore } = await import('@stores/useAgentControlStore');
    useAgentControlStore.setState({ enabled: true, pairings: [{ id: 'x', secret: 'ab'.repeat(32), name: 'C', pairedAt: 1, lastUsedAt: 1 }] });
    const { initMCPBridge, disposeMCPBridge } = await import('../MCPBridge');
    initMCPBridge();
    expect(made).toHaveLength(1);
    expect(made[0]).not.toContain('4013');
    disposeMCPBridge();
    useAgentControlStore.setState({ enabled: false, pairings: [] });
    vi.unstubAllGlobals();
  });
});

/**
 * export_wav said "uade-raw" for a raw render the engine made, and fire_dub_move said fired: true for a channel the
 * song does not have (2026-12-27). Both answers must come from what really runs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const raw = vi.hoisted(() => ({ method: 'engine-raw' as string | null }));
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({}) }));
vi.mock('@/lib/export/audioExportService', () => ({
  NO_RAW_RENDER: 'no raw sound',
  rawRenderMethod: async () => raw.method,
  exportAudio: vi.fn(() => new Promise(() => { /* still capturing */ })),
}));

import { exportWav, fireDubMove, releaseDubMove } from '../handlers/writeHandlers';
import { exportAudio } from '@/lib/export/audioExportService';
import { setDubBusForRouter } from '@/engine/dub/DubRouter';
import type { DubBus } from '@/engine/dub/DubBus';
import { useTrackerStore } from '@/stores/useTrackerStore';

describe('export_wav names the route that makes the file', () => {
  it.each(['engine-raw', 'uade-raw'])('raw render by %s', async (method) => {
    raw.method = method;
    expect(await exportWav({ raw: true })).toMatchObject({ status: 'capturing', method });
  });

  it('a song export is offline or a live capture, a pattern export is a live capture', async () => {
    expect(await exportWav({})).toMatchObject({ method: 'offline-or-live-capture' });
    expect(await exportWav({ scope: 'pattern' })).toMatchObject({ method: 'live-capture' });
  });

  it('a song with no raw sound starts nothing and says so', async () => {
    raw.method = null;
    vi.mocked(exportAudio).mockClear();
    expect(await exportWav({ raw: true })).toEqual({ error: 'no raw sound' });
    expect(exportAudio).not.toHaveBeenCalled();
  });
});

describe('fire_dub_move says whether the move started', () => {
  let throwQuantize = 'off';
  // Any method or node the move asks for exists and does nothing.
  const anything: unknown = new Proxy(function () { /* no-op */ }, {
    get: (_t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : anything),
    apply: () => anything,
  });
  const bus = new Proxy({}, {
    get: (_t, k) => (k === 'getSettings' ? () => ({ throwQuantize }) : anything),
  }) as unknown as DubBus;

  beforeEach(() => {
    throwQuantize = 'off';
    useTrackerStore.setState({
      patterns: [{ channels: Array.from({ length: 4 }, () => ({ rows: [] })) }] as never, currentPatternIndex: 0,
    });
    setDubBusForRouter(bus);
  });
  afterEach(() => setDubBusForRouter(null));

  it.each(['off', '1/8'])('channel 5 of a 4 channel song does not fire, channel 4 does (quantize %s)', async (q) => {
    throwQuantize = q;
    const missing = await fireDubMove({ moveId: 'echoThrow', channelId: 4 });
    expect(missing).toMatchObject({ ok: false, fired: false, heldHandle: null });
    expect(missing.reason).toContain('4 channels');
    const there = await fireDubMove({ moveId: 'echoThrow', channelId: 3 });
    expect(there).toMatchObject({ ok: true, fired: true });
    expect(releaseDubMove({ heldHandle: there.heldHandle })).toMatchObject({ released: true });
  });

  it.each(['backwardReverb', 'delayTimeThrow', 'radioRiser', 'reverseEcho', 'snareCrack', 'sonarPing', 'springKick', 'springSlam', 'subSwell'])(
    'the one-shot %s started, though it has no handle', async (moveId) => {
      expect(await fireDubMove({ moveId })).toEqual({ ok: true, fired: true, heldHandle: null });
    });

  it('an unknown move, a channel move without a channel and a stopped bus each give a reason', async () => {
    expect((await fireDubMove({ moveId: 'nope' })).reason).toContain('unknown move');
    expect((await fireDubMove({ moveId: 'echoThrow' })).reason).toContain('channelId');
    setDubBusForRouter(null);
    expect(await fireDubMove({ moveId: 'springSlam' })).toMatchObject({ fired: false, reason: 'the dub bus is not running' });
  });
});

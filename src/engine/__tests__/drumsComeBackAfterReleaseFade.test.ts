/**
 * Regression (2026-12-28, Duty Cycle.dbx): kick, snare and hats went silent and never came back.
 * releaseAll fades the volume and restores it 100 ms later. Tone only schedules the restore, and
 * Chrome applies a schedule only while the node is rendered. A TR808 whose last voice ended inside
 * the fade was found at a native gain of 0.0006 to 0.001 while Tone reported the full level.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('tone', async (orig) => {
  const actual = await orig<typeof import('tone')>();
  return { ...actual, now: () => 0 };
});

import { ToneEngine } from '../ToneEngine';

/** Tone volume over the native gain of a node that is not rendered: schedules are kept, never applied. */
function unrenderedVolume(db: number, heldGain: number) {
  const native = { value: heldGain, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn() };
  let level = db;
  return {
    _param: native,
    get value() { return level; },
    set value(v: number) { level = v; native.setValueAtTime(10 ** (v / 20), 0); },
    cancelScheduledValues: vi.fn(),
    rampTo: vi.fn(),
  };
}

afterEach(() => vi.useRealTimers());

function engineWith(volume: unknown): ToneEngine {
  const engine = Object.create(ToneEngine.prototype) as ToneEngine;
  const internals = engine as unknown as Record<string, unknown>;
  internals['instruments'] = new Map<number, unknown>([[(2 << 16) | 1, { volume, releaseAll: vi.fn() }]]);
  for (const m of ['releaseRestoreTimeouts', 'releaseRestoreVolumeDb', 'releaseRestores', 'activeVoices',
    'channelActivePlayer', 'channelPitchState', 'slicePlayersMap', 'nativeEngineRouting']) {
    internals[m] = new Map();
  }
  return engine;
}

describe('a drum whose last hit ends inside the release fade', () => {
  it('is back at its level after the restore timer', () => {
    vi.useFakeTimers();
    const volume = unrenderedVolume(-7.2, 0.00097);
    engineWith(volume).releaseAll();
    vi.advanceTimersByTime(200);
    expect(volume._param.value).toBeCloseTo(0.4365, 3);
    expect(volume.value).toBe(-7.2);
  });

  it('is back at its level when playback starts before the timer', () => {
    vi.useFakeTimers();
    const volume = unrenderedVolume(-7.2, 0.00097);
    const engine = engineWith(volume);
    engine.releaseAll();
    (engine as unknown as { endReleaseFades(): void }).endReleaseFades();
    expect(volume._param.value).toBeCloseTo(0.4365, 3);
  });
});

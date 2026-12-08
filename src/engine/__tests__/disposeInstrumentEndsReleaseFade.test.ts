/**
 * Regression (2026-12-08, FIX-10A-6): disposing one instrument left its pending
 * releaseAll restore keyed under the instrument key. A new instrument at the same
 * key released inside the 100 ms window cancelled that restore without running it.
 * The WASM engine singletons share one output GainNode with every instrument synth
 * of that engine, so the shared gain stayed at 0 and later keys of that engine were
 * silent. disposeAllInstruments already ends the fades first; per-instrument
 * dispose must do the same.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('tone', async (orig) => {
  const actual = await orig<typeof import('tone')>();
  return { ...actual, now: () => 0 };
});

import { ToneEngine } from '../ToneEngine';

/** GainNode stand-in: a ramp to 0 lands at once, like the fade after 50 ms. */
function fakeGainNode() {
  const gain = {
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn((v: number) => { gain.value = v; }),
    linearRampToValueAtTime: vi.fn((v: number) => { gain.value = v; }),
  };
  return { gain, connect: vi.fn(), disconnect: vi.fn(), numberOfOutputs: 1, numberOfInputs: 1, context: {} };
}

function nativeSynth(output: ReturnType<typeof fakeGainNode>) {
  return { name: 'native', output, triggerAttack: vi.fn(), triggerRelease: vi.fn(), dispose: vi.fn() };
}

afterEach(() => vi.useRealTimers());

describe('ToneEngine.disposeInstrument', () => {
  it('reopens a shared engine output that a release faded, even when a new instrument at that key releases at once', () => {
    vi.useFakeTimers();
    const sharedOutput = fakeGainNode(); // one engine output, shared by every synth of that engine
    const key = (3 << 16) | 0;
    const engine = Object.create(ToneEngine.prototype) as ToneEngine;
    const internals = engine as unknown as Record<string, unknown>;
    internals['instruments'] = new Map<number, unknown>([[key, nativeSynth(sharedOutput)]]);
    internals['releaseRestoreTimeouts'] = new Map();
    internals['releaseRestoreVolumeDb'] = new Map();
    internals['releaseRestores'] = new Map();
    for (const m of ['activeVoices', 'channelActivePlayer', 'channelPitchState', 'slicePlayersMap', 'nativeEngineRouting',
      'instrumentSynthTypes', 'instrumentLoadingPromises', 'pendingEffectChains']) {
      internals[m] = new Map();
    }
    internals['disposeInstrumentEffectChain'] = vi.fn();

    engine.releaseAll();
    expect(sharedOutput.gain.value).toBe(0);

    engine.disposeInstrument(3);
    (internals['instruments'] as Map<number, unknown>).set(key, nativeSynth(fakeGainNode()));
    engine.releaseAll(); // inside the old restore window
    vi.advanceTimersByTime(500);

    expect(sharedOutput.gain.value).toBe(1);
  });
});

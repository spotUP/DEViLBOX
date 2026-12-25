// @vitest-environment node
/**
 * Switches in the organ, TAL, ZynAddSubFX, Aeolus and FluidSynth editors did nothing: a layout toggle stores
 * true/false and a select stores '3', and applyConfig threw one or both away.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({ getDevilboxAudioContext: () => ({}), noteToMidi: () => 60 }));
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: () => {} }));

import { AeolusSynthImpl } from '@/engine/aeolus/AeolusSynth';
import { FluidSynthSynthImpl } from '@/engine/fluidsynth/FluidSynthSynth';
import { SetBfreeSynthImpl, setbfreeConfigFromNativeValues } from '@/engine/setbfree/SetBfreeSynth';
import { SETBFREE_NATIVE_FACTORY_PRESETS } from '@/engine/setbfree/setbfreeNativePresets';
import { TalNoizeMakerSynthImpl } from '@/engine/tal-noizemaker/TalNoizeMakerSynth';
import { ZynAddSubFXSynthImpl } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';
import { SETBFREE_LAYOUT } from '@/constants/synthLayouts/setbfree';

interface Settable { set(key: string, value: number): void }

/** What applyConfig hands to set(), without starting a worklet. */
function applied(proto: object, config: object): Array<[string, unknown]> {
  const calls: Array<[string, unknown]> = [];
  const self = Object.assign(Object.create(proto) as object, {
    config: {}, isInitialized: true, pendingOverrides: {}, get: () => undefined,
    set: (key: string, value: unknown) => { calls.push([key, value]); },
  });
  (self as unknown as { applyConfig(c: object): void }).applyConfig(config);
  return calls;
}

const CASES: Array<[string, object, string, string]> = [
  ['SetBfree', SetBfreeSynthImpl.prototype, 'percEnable', 'leslieSpeed'],
  ['Aeolus', AeolusSynthImpl.prototype, 'tremulantOn', 'volume'],
  ['FluidSynth', FluidSynthSynthImpl.prototype, 'reverbSize', 'chorusType'],
  ['TAL', TalNoizeMakerSynthImpl.prototype, 'osc1Sync', 'filterType'],
  ['ZynAddSubFX', ZynAddSubFXSynthImpl.prototype, 'subEnable', 'filterType'],
];

describe('editor switches', () => {
  it.each(CASES)('%s takes a toggle and a select, and still refuses text', (_name, proto, toggle, select) => {
    expect(applied(proto, { [toggle]: true, [select]: '1' })).toEqual([[toggle, 1], [select, 1]]);
    expect(applied(proto, { [toggle]: false })).toEqual([[toggle, 0]]);
    expect(applied(proto, { [select]: 'x', [toggle]: '' })).toEqual([]);
  });

  it('FluidSynth tunes its slot', () => {
    const post = vi.fn();
    const self = Object.assign(Object.create(FluidSynthSynthImpl.prototype) as Settable, { config: {}, host: { post }, slot: 3 });
    self.set('tuning', 440 * 2 ** (1 / 24)); // half a semitone up
    expect(post).toHaveBeenCalledWith({ type: 'pitchBend', channel: 3, val: 10240 });
  });
});

describe('the organ', () => {
  it('sends every control of its editor except tuning to the engine', () => {
    const keys = [...new Set([...JSON.stringify(SETBFREE_LAYOUT).matchAll(/"key":"(\w+)"/g)].map((m) => m[1]))];
    const silent = keys.filter((key) => {
      const postMessage = vi.fn();
      const self = Object.assign(Object.create(SetBfreeSynthImpl.prototype) as Settable, { config: {}, isInitialized: true, _worklet: { port: { postMessage } } });
      self.set(key, 1);
      return postMessage.mock.calls.length === 0;
    });
    expect(keys.length).toBeGreaterThan(40);
    expect(silent).toEqual(['tuning']);
  });

  it('reads vibrato and rotary speed of a factory registration from their own places', () => {
    const c3 = setbfreeConfigFromNativeValues(SETBFREE_NATIVE_FACTORY_PRESETS.find((p) => p.name === 'Brian Auger 3rd')!.values);
    expect(c3).toMatchObject({ vibratoType: 6, leslieSpeed: 1, percEnable: 1, percHarmonic: 1, volume: 0.7 });
    expect(c3.percGain).toBeUndefined();
    expect(c3.hornFastRpm).toBeUndefined();
  });
});

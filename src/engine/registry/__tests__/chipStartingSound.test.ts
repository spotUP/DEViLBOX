/**
 * @vitest-environment happy-dom
 *
 * New chip instruments must sound and must come back with the program they were saved with.
 * Measured on the old source: the MEA8000 and the RF5C400 were silent, the
 * ES5506 sat at -58 dB, the AY8930 played noise, and every program was overwritten by the declared defaults.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { CHIP_SYNTH_DEFS } from '@constants/chipParameters';
import { maxVolumeOfChannel } from '@engine/furnace-dispatch/channelVolume';
import { FurnaceDispatchPlatform } from '@engine/furnace-dispatch/platforms';
import { FurnaceDispatchSynth } from '@engine/furnace-dispatch/FurnaceDispatchSynth';
import { MEA8000Synth } from '@engine/mea8000/MEA8000Synth';
import { RF5C400Synth } from '@engine/rf5c400/RF5C400Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { instrumentOffsetDb } from '@engine/factories/volumeNormalization';
import { applyChipParameters } from '../sdk/mame';
import { SynthRegistry } from '../SynthRegistry';

type Sent = { paramId: number; value: number };

/** The register writes one knob sends, without starting the worklet. */
function sentBy(proto: { setParam: (key: string, value: number) => void }, key: string, value: number): Sent[] {
  const sent: Sent[] = [];
  const self = Object.assign(Object.create(proto) as Record<string, unknown>, {
    _isReady: true, _pendingCalls: [], setParameterById: (paramId: number, v: number) => { sent.push({ paramId, value: v }); },
  });
  proto.setParam.call(self as never, key, value);
  return sent;
}
const declared = (synth: string, key: string) => CHIP_SYNTH_DEFS[synth].parameters.find((p) => p.key === key)!.default as number;

describe('a new chip instrument', () => {
  beforeAll(async () => { await SynthRegistry.ensure('MAMETMS5220'); });

  it('starts the MEA8000 on an audible amplitude step', () => {
    const [{ value }] = sentBy(MEA8000Synth.prototype, 'amplitude', declared('MAMEMEA8000', 'amplitude'));
    expect(value).toBe(12);
    expect(sentBy(MEA8000Synth.prototype, 'amplitude', 1)[0].value).toBe(15);
    expect(sentBy(MEA8000Synth.prototype, 'amplitude', 0)[0].value).toBe(0);
  });

  it('starts the RF5C400 on its normal clock', () => {
    const at = (v: number) => sentBy(RF5C400Synth.prototype, 'clock', v)[0].value;
    expect(at(declared('MAMERF5C400', 'clock'))).toBe(16934400);
    expect(at(1) / at(0)).toBeCloseTo(4);
  });

  it('opens the virtual analog filter: the 0-1 knobs become Hz, resonance and semitones', () => {
    const at = (key: string, v: number) => sentBy(VASynthSynth.prototype, key, v)[0].value;
    expect(at('filter_cutoff', declared('MAMEVASynth', 'filter_cutoff'))).toBeGreaterThan(4000);
    expect([at('filter_cutoff', 0), at('filter_cutoff', 1)].map(Math.round)).toEqual([20, 20000]);
    expect([at('filter_res', 1), at('osc2_detune', 1), at('volume', 0.5), at('osc1_wave', 4)]).toEqual([4.5, 12, 0.5, 4]);
    const wave = CHIP_SYNTH_DEFS.MAMEVASynth.parameters.find((q) => q.key === 'osc1_wave')!;
    expect([wave.max, wave.options?.map((o) => o.label)]).toEqual([4, ['Saw', 'Square', 'Triangle', 'Sine', 'Pulse']]);
  });

  // Level with the offset of that day, dead-controls sweep: +13.8, +13.3 and +9.9 dB; the median synth is at -14.7.
  // MAMEVASynth: -5.4 dB at offset 20 once its filter opened.
  it.each([['Aeolus', 7.8], ['MAMES14001A', -18.7], ['MAMEHC55516', -20.1], ['MAMEVASynth', -25.4]])('does not start %s too loud', (synth, withoutOffset) => {
    expect(withoutOffset + instrumentOffsetDb(synth)).toBeLessThan(-10);
  });

  it('keeps a saved chip program: defaults first, then the program, then the stored values', () => {
    const calls: string[] = [];
    const synth = { loadPreset: (i: number) => { calls.push(`program ${i}`); }, setParam: vi.fn((key: string) => { calls.push(key); }) };
    applyChipParameters(synth, { synthType: 'MAMEMSM5232', parameters: { _program: 3, attack: 6 } } as unknown as InstrumentConfig);
    expect(calls.indexOf('program 3')).toBeGreaterThan(0);
    expect(calls.slice(calls.indexOf('program 3') + 1)).toEqual(['attack']);
  });

  it('scales a key to the volume range each Furnace chip really has', () => {
    expect(maxVolumeOfChannel(FurnaceDispatchPlatform.ES5506, 0)).toBe(255);
    expect(maxVolumeOfChannel(FurnaceDispatchPlatform.PCM_DAC, 0)).toBe(255);
    expect(maxVolumeOfChannel(FurnaceDispatchPlatform.UPD1771C, 0)).toBe(31);
  });

  it('plays an AY8930 key as tone, not noise', () => {
    const mode = (FurnaceDispatchSynth.prototype as unknown as { psgToneModeValue: (pt: number, chan: number) => number | undefined }).psgToneModeValue;
    // The core stores value + 1; bit 0 is tone, bit 1 is noise
    expect(mode.call({} as never, FurnaceDispatchPlatform.AY8930, 0)! + 1).toBe(1);
    expect(mode.call({} as never, FurnaceDispatchPlatform.AY, 0)! + 1).toBe(1);
  });
});

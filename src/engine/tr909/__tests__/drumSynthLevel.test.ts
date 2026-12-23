/**
 * "The 303 demo clips": the TR909 and TR808 wrappers borrowed the Tone.js DrumMachine offset (+18 dB), but those
 * engines synthesize at full scale (909 kick +0.6 dBFS at unity), so a 909 at volume 0 hit the master at +19 dBFS and
 * drove the safety limiter 20 dB into reduction. A live volume change used the instrument's own type (offset 0), so
 * creation and a knob move also disagreed by 18 dB. Both now use the instrument's own synth type.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('tone', () => {
  class Node { connect() { return this; } disconnect() { return this; } dispose() { return this; } }
  class Gain extends Node { input = {}; gain = { value: 1 }; }
  class Volume extends Node { volume: { value: number }; constructor(db: number) { super(); this.volume = { value: db }; } }
  return { Gain, Volume, getContext: () => ({ rawContext: {} }), now: () => 0 };
});
vi.mock('../TR909Synth', () => ({ TR909Synth: class { trigger() { /* no audio in unit test */ } } }));
vi.mock('../../io808/IO808Synth', () => ({ IO808Synth: class { trigger() { /* no audio in unit test */ } } }));

import { createTR909Instrument } from '../createTR909Instrument';
import { createIO808Instrument } from '../../io808/createIO808Instrument';
import { getNormalizedVolume } from '../../factories/volumeNormalization';
import type { InstrumentConfig } from '../../../types/instrument';

const level = (node: unknown) => (node as { volume: { value: number } }).volume.value;

describe('TR909 / TR808 output level', () => {
  it('a 909 at volume 0 is not boosted past full scale (was +18 dB)', () => {
    const cfg = { id: 1, name: '909', synthType: 'TR909', volume: 0 } as unknown as InstrumentConfig;
    expect(level(createTR909Instrument(cfg))).toBeLessThanOrEqual(1);
  });

  it('creation and a live volume change give the same level (same synth type key)', () => {
    const c909 = { id: 1, name: '909', synthType: 'TR909', volume: -6 } as unknown as InstrumentConfig;
    const c808 = { id: 2, name: '808', synthType: 'TR808', volume: -6 } as unknown as InstrumentConfig;
    expect(level(createTR909Instrument(c909))).toBe(getNormalizedVolume('TR909', -6));
    expect(level(createIO808Instrument(c808))).toBe(getNormalizedVolume('TR808', -6));
  });
});

/**
 * SYNTH-VOLUME-ON-EMPTY-ROW, the third way a synth gets its volume. rowVolumeReachesLaterNote.test.ts proves the
 * note velocity (SoundFont players, shared synths). A synth with a level per channel gets the channel volume on that
 * level from the SynthEffectProcessor instead, and its velocity leaves the volume out: this file proves that level.
 *
 * The rule is the one of the sample channels (OpenMPT soundlib/Snd_fx.cpp ProcessEffects, chn.nVolume, the same for
 * MOD, XM, S3M and IT): the volume belongs to the channel; an instrument number sets the default, then the volume
 * column, then Cxx, with or without a note; a note without an instrument number plays at what is there.
 */
import { describe, expect, it } from 'vitest';
import { SynthEffectProcessor } from '../replayer/SynthEffectProcessor';

type Cell = { note?: number; instrument?: number; volume?: number; effTyp?: number; eff?: number; effTyp2?: number; eff2?: number };
const NOTE = { note: 49 }, FIRST = { note: 49, instrument: 1 };
const SPEED = 6;

/** The level (0-64) on the channel at the end of every row, for an instrument whose default volume is 48. */
function levels(cells: Cell[]): number[] {
  const rows = cells.map((c) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...c }));
  let level = -1;
  let instrument = 0;
  const effects = new SynthEffectProcessor({
    getReplacedInstruments: () => new Set([1]), getPatternCell: (_c, r) => rows[r] ?? null, getChannelCount: () => 1, getEditorMode: () => 'classic',
    applySynthFrequency() {}, getInstrumentDefaultVolume: () => 48, noteVolumeIsVelocity: () => false,
    setChannelGain: (_c, gain) => { level = Math.round(gain * 64); }, setChannelPan() {},
    getChannelBaseFrequency: () => 261.6, getChannelInstrumentId: () => instrument, retriggerNote() {}, triggerDelayedNote() {},
  });
  return rows.map((cell, row) => {
    if (cell.instrument) instrument = cell.instrument;
    for (let tick = 0; tick < SPEED; tick++) effects.process(row * SPEED * 0.02 + tick * 0.0201, row, 0, SPEED, 125);
    return level;
  });
}

describe('the level of a synth channel after a row without a note', () => {
  it.each([
    ['nothing between the notes', {}, 48, 48],
    ['Cxx on a row without a note', { effTyp: 0xc, eff: 20 }, 20, 20],
    ['Cxx in the second effect column', { effTyp2: 0xc, eff2: 20 }, 20, 20],
    ['the volume column on a row without a note', { volume: 0x1a }, 10, 10],
    ['both: Cxx is read last', { volume: 0x1a, effTyp: 0xc, eff: 20 }, 20, 20],
    ['C00', { effTyp: 0xc, eff: 0 }, 0, 0],
    ['the volume column beside a note off', { note: 97, volume: 0x1a }, 10, 10],
  ])('%s: the sounding note takes it at once, and the next note without an instrument number keeps it', (_name, between, onTheRow, onTheNextNote) => {
    expect(levels([FIRST, between, NOTE])).toEqual([48, onTheRow, onTheNextNote]);
  });

  it('goes back to the default volume with an instrument number, with or without a note', () => {
    expect(levels([FIRST, { effTyp: 0xc, eff: 20 }, FIRST])).toEqual([48, 20, 48]);
    expect(levels([FIRST, { effTyp: 0xc, eff: 20 }, { instrument: 1 }, NOTE])).toEqual([48, 20, 48, 48]);
  });

  it('keeps where a volume slide ended', () => {
    // A04 lowers by 4 on each of the five ticks after the first
    expect(levels([FIRST, { effTyp: 0xa, eff: 0x04 }, NOTE])).toEqual([48, 28, 28]);
  });
});

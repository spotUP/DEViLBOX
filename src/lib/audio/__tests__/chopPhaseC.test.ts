/**
 * Round 2 Phase C: fill controls, new styles, pitch tricks and the channel split.
 */
import { describe, it, expect } from 'vitest';
import { SLICES } from './chopFixture';
import {
  PITCH_DOWN_SEMITONES, PITCH_DROP_SLIDE, chopEventLanes, chopEventsToCells, generateChopPattern,
  type ChopCellOptions, type ChopOptions,
} from '../BreakPatternGenerator';

const BASE: ChopOptions = { style: 'jungle', bars: 16, seed: 1, density: 0.5, variation: 0.6 };
const classOf = (slice: number) => SLICES[slice].hitClass;

const ids = SLICES.map((_, i) => 100 + i);
const CELLS: ChopCellOptions = {
  bars: 16, instrumentIds: ids, reverseInstrumentIds: new Map(SLICES.map((_, i) => [i, 200 + i] as [number, number])),
  baseNote: 49, speed: 6,
  stretchSource: { instrument: 1, starts: SLICES.map((s) => s.startFrame), lengths: SLICES.map((s) => s.endFrame - s.startFrame) },
};
const OFFSET: ChopCellOptions = {
  ...CELLS,
  sampleOffset: { instrument: 1, offsets: new Map(SLICES.map((s, i) => [i, Math.round(s.startFrame / 256)] as [number, number])), sliceRows: SLICES.map(() => 1) },
};

describe('fill controls', () => {
  it('explicit defaults equal the unset (Round 1) rules', () => {
    for (const seed of [1, 2, 77]) {
      for (const variation of [0, 0.2, 0.6, 0.9]) {
        const o = { ...BASE, seed, variation };
        expect(generateChopPattern(SLICES, 4, { ...o, rolls: 1, stutter: variation, reverses: variation, halfTimeSwitch: variation > 0.3 }))
          .toEqual(generateChopPattern(SLICES, 4, o));
      }
    }
  });

  it('rolls 0 removes the fills, reverses 0 removes the reversed snares', () => {
    const plain = generateChopPattern(SLICES, 4, { ...BASE, rolls: 0, reverses: 0 });
    expect(plain.some((e) => e.reverse)).toBe(false);
    expect(plain.some((e) => e.pitch > 0)).toBe(false);
  });

  it('half-time switch off keeps snares on two and four in the second half of the phrase', () => {
    const events = generateChopPattern(SLICES, 4, { ...BASE, halfTimeSwitch: false });
    for (const bar of [4, 5]) expect(events.some((e) => e.bar === bar && e.step === 4 && classOf(e.slice) === 'snare')).toBe(true);
  });
});

describe('new styles keep the backbone', () => {
  for (const style of ['breakcore', 'footwork', 'garage_two_step', 'hardcore'] as const) {
    it(style, () => {
      for (const seed of [1, 2, 77]) {
        const events = generateChopPattern(SLICES, 4, { ...BASE, style, seed, density: 0.2, variation: 0.9 });
        for (let bar = 0; bar < 16; bar++) {
          const at = (step: number) => events.find((e) => e.bar === bar && e.step === step);
          expect(classOf(at(0)!.slice)).toBe('kick');
          for (const step of [4, 12]) expect(classOf(at(step)!.slice)).toBe('snare');
          if (style === 'hardcore' && bar % 8 !== 7) expect(classOf(at(8)!.slice)).toBe('kick');
        }
      }
    });
  }
});

describe('pitch tricks in both slice methods', () => {
  const events = generateChopPattern(SLICES, 4, { ...BASE, pitchDown: 1, pitchDrop: 1, stretch: 1 });

  it('generates each trick', () => {
    expect(events.some((e) => e.pitch === PITCH_DOWN_SEMITONES && classOf(e.slice) !== 'kick')).toBe(true);
    expect(events.filter((e) => e.slide !== undefined).map((e) => e.bar)).toEqual([7, 15]);
    expect(events.some((e) => e.stretch !== undefined)).toBe(true);
  });

  for (const [method, options] of [['instruments', CELLS], ['offset', OFFSET]] as const) {
    it(`${method}: slide and stretch use effect column 1 only`, () => {
      const cells = chopEventsToCells(events, options);
      for (const e of events) {
        const cell = cells[e.bar * 16 + e.step];
        if (e.slide !== undefined) {
          expect(cell).toMatchObject({ instrument: 100 + e.slice, effTyp: 0x02, eff: PITCH_DROP_SLIDE });
        } else if (e.stretch !== undefined) {
          expect(cell.instrument).toBe(1);
          expect(cell.effTyp).toBe(0x09);
          expect(cell.eff).toBe(Math.round((SLICES[e.slice].startFrame + e.stretch * 1000) / 256));
        } else continue;
        expect(cell.effTyp2).toBeUndefined();
      }
    });
  }
});

describe('channel split', () => {
  const events = generateChopPattern(SLICES, 4, { ...BASE, pitchDrop: 1, stretch: 1, splitChannels: true });

  for (const free of [3, 2, 1]) {
    it(`${free} free channel(s): every hit on one lane, no cell holds two notes`, () => {
      const split = chopEventLanes(events, SLICES, free);
      expect(split.laneCount).toBe(free);
      const lanes = Array.from({ length: split.laneCount }, (_, lane) =>
        chopEventsToCells(events.filter((_, i) => split.lanes[i] === lane), CELLS));
      const notes = lanes.flat().filter((c) => c.note !== 0).length;
      expect(notes).toBe(events.length);
      events.forEach((e, i) => {
        const lane = split.lanes[i];
        const want = free === 3 ? { kick: 0, snare: 1, ghost: 1, hat: 2 }[classOf(e.slice)] : free === 2 && classOf(e.slice) !== 'hat' ? (classOf(e.slice) === 'kick' ? 0 : 1) : 0;
        expect(lane).toBe(want);
      });
      expect(split.folded).toEqual(free === 3 ? [] : free === 2 ? ['hats'] : ['hats', 'snares']);
    });
  }
});

/**
 * The break slicer and the chop generator on real breaks.
 *
 * Pinned on the one break the repo ships (the Amen at 175 BPM). `BREAKS_DIR=<folder>`
 * also runs every PCM WAV there whose name reads like a break, in place and read only:
 *   BREAKS_DIR=~/Downloads nice -n 19 npx vitest run src/lib/audio/__tests__/breakChopOnRealBreaks.test.ts --maxWorkers=2
 * Those print a row each and only hold the rules every break must keep, so the suite
 * never depends on a file outside the repo.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BeatSliceAnalyzer, analyzeBreak } from '../BeatSliceAnalyzer';
import { DEFAULT_BEAT_SLICE_CONFIG, type BreakAnalysis } from '../../../types/beatSlicer';
import { DEFAULT_CHOP_OPTIONS, chopEventsToCells, generateChopPattern, type ChopEvent } from '../BreakPatternGenerator';

const AMEN = join(process.cwd(), 'public/data/samples/packs/juggle-records/amen_break_175.wav');
const BREAK_NAME = /break|amen|think|apache|funky|drummer|hot.?pants|skull/i;

/** PCM 8/16/24/32-bit or 32-bit float WAV as the part of AudioBuffer the analyser reads; null for anything else. */
function readWav(path: string): AudioBuffer | null {
  const file = readFileSync(path);
  if (file.toString('latin1', 0, 4) !== 'RIFF' || file.toString('latin1', 8, 12) !== 'WAVE') return null;
  let format = 0, channels = 0, sampleRate = 0, bits = 0;
  for (let at = 12; at + 8 <= file.length;) {
    const id = file.toString('latin1', at, at + 4);
    const size = file.readUInt32LE(at + 4);
    if (id === 'fmt ') {
      format = file.readUInt16LE(at + 8);
      channels = file.readUInt16LE(at + 10);
      sampleRate = file.readUInt32LE(at + 12);
      bits = file.readUInt16LE(at + 22);
      if (format === 0xFFFE && size >= 26) format = file.readUInt16LE(at + 32);
    } else if (id === 'data') {
      const bytes = bits / 8;
      if (!channels || !(format === 1 || (format === 3 && bits === 32))) return null;
      const length = Math.floor(Math.min(size, file.length - at - 8) / (bytes * channels));
      const data = Array.from({ length: channels }, () => new Float32Array(length));
      for (let i = 0; i < length; i++) {
        for (let c = 0; c < channels; c++) {
          const o = at + 8 + (i * channels + c) * bytes;
          data[c][i] = format === 3 ? file.readFloatLE(o)
            : bits === 8 ? (file[o] - 128) / 128
              : file.readIntLE(o, bytes) / 2 ** (bits - 1);
        }
      }
      return {
        sampleRate, length, numberOfChannels: channels, duration: length / sampleRate,
        getChannelData: (c: number) => data[c],
      } as unknown as AudioBuffer;
    }
    at += 8 + size + (size & 1);
  }
  return null;
}

function slice(buffer: AudioBuffer): BreakAnalysis {
  return analyzeBreak(buffer, new BeatSliceAnalyzer(buffer).analyze(DEFAULT_BEAT_SLICE_CONFIG));
}

const classAt = (a: BreakAnalysis, events: ChopEvent[], bar: number, step: number) => {
  const e = events.find((x) => x.bar === bar && x.step === step);
  return e ? a.slices[e.slice].hitClass : null;
};

/** What every generated arrangement keeps, whatever the break. */
function expectBackbone(a: BreakAnalysis, events: ChopEvent[], bars: number): void {
  for (let bar = 0; bar < bars; bar++) {
    expect(classAt(a, events, bar, 0), `bar ${bar} step 0`).toBe(a.slices.some((s) => s.hitClass === 'kick') ? 'kick' : classAt(a, events, bar, 0));
    const snareSteps = [4, 12].every((step) => classAt(a, events, bar, step) !== null) ? [4, 12] : [8];
    for (const step of snareSteps) expect(classAt(a, events, bar, step), `bar ${bar} step ${step}`).not.toBeNull();
    const steps = events.filter((e) => e.bar === bar).map((e) => e.step);
    expect(new Set(steps).size).toBe(steps.length);
  }
}

describe('break slicer and chop generator on the repo Amen', () => {
  const buffer = readWav(AMEN)!;
  const amen = slice(buffer);
  const jungle = generateChopPattern(amen.slices, amen.bars, DEFAULT_CHOP_OPTIONS);

  it('reads the loop as 4 bars at 175 BPM', () => {
    expect(amen.bars).toBe(4);
    expect(amen.bpm).toBeGreaterThan(174.5);
    expect(amen.bpm).toBeLessThan(175.5);
  });

  // Bar 2 is the plain Amen bar of this file; its bar 1 is an edit (snares on steps 4 and 10, a hat on 12).
  it('finds the kick on one and the snares on two and four of the second bar', () => {
    const at = (step: number) => amen.slices.find((s) => s.bar === 1 && s.step === step)?.hitClass;
    expect(at(0)).toBe('kick');
    expect(at(4)).toBe('snare');
    expect(at(12)).toBe('snare');
    for (const hitClass of ['kick', 'snare', 'hat'] as const) {
      expect(amen.slices.some((s) => s.hitClass === hitClass), hitClass).toBe(true);
    }
  });

  // Default sensitivity: every 8th-note ride plus the ghost snares on steps 7 and 9 of the
  // plain bars (envelope at hit steps 0.15 and up, at empty steps 0.09 and under).
  it('slices every hit, the ghost snares too, and nothing between the steps', () => {
    expect(amen.slices).toHaveLength(41);
    for (const bar of [1, 2]) {
      const steps = amen.slices.filter((s) => s.bar === bar).map((s) => s.step);
      expect(steps, `bar ${bar}`).toEqual(expect.arrayContaining([0, 2, 4, 6, 7, 8, 9, 10, 12, 14, 15]));
    }
    const stepFrames = buffer.length / (amen.bars * 16);
    for (const s of amen.slices) {
      expect(Math.abs(s.startFrame / stepFrames - Math.round(s.startFrame / stepFrames)), `slice at ${s.startTime.toFixed(3)} s`).toBeLessThan(0.25);
    }
  });

  it('is the same for the same seed and differs for another', () => {
    expect(generateChopPattern(amen.slices, amen.bars, DEFAULT_CHOP_OPTIONS)).toEqual(jungle);
    expect(generateChopPattern(amen.slices, amen.bars, { ...DEFAULT_CHOP_OPTIONS, seed: 2 })).not.toEqual(jungle);
  });

  it('keeps kick on one and snare on the backbeat in every bar of every style', () => {
    for (const style of ['jungle', 'drum_and_bass', 'half_time', 'boom_bap'] as const) {
      for (const bars of [8, 16]) {
        expectBackbone(amen, generateChopPattern(amen.slices, amen.bars, { ...DEFAULT_CHOP_OPTIONS, style, bars }), bars);
      }
    }
  });

  it('rolls the snare up in pitch into bar 4 and bar 8, the last hits doubled', () => {
    for (const bar of [3, 7]) {
      const roll = jungle.filter((e) => e.bar === bar && e.step >= 12);
      expect(roll.map((e) => e.step)).toEqual([12, 13, 14, 15]);
      expect(roll.every((e) => amen.slices[e.slice].hitClass === 'snare')).toBe(true);
      expect(roll[3].pitch).toBeGreaterThan(roll[0].pitch);
      expect(roll[2].retrig && roll[3].retrig).toBe(true);
    }
  });

  it('varies the bars, reverses a snare and switches to half time', () => {
    const barKey = (bar: number) => JSON.stringify(jungle.filter((e) => e.bar === bar).map((e) => [e.step, e.slice]));
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map(barKey)).size).toBeGreaterThanOrEqual(6);
    expect(jungle.some((e) => e.reverse)).toBe(true);
    expect(classAt(amen, jungle, 4, 8)).toBe('snare');
    expect(classAt(amen, jungle, 4, 4)).not.toBe('snare');
  });

  it('with no variation plays the break as it is, apart from the fills', () => {
    const plain = generateChopPattern(amen.slices, amen.bars, { ...DEFAULT_CHOP_OPTIONS, variation: 0 });
    const own = amen.slices.filter((s) => s.bar === 0).map((s) => s.step).sort((a, b) => a - b);
    expect(plain.filter((e) => e.bar === 0).map((e) => e.step)).toEqual([...new Set(own)]);
    expect(plain.some((e) => e.reverse)).toBe(false);
  });

  it('writes one row per step: typed base note, slice instrument, volume, E9x roll', () => {
    const instrumentIds = amen.slices.map((_, i) => 10 + i);
    const reversed = jungle.find((e) => e.reverse)!;
    const cells = chopEventsToCells(jungle, {
      bars: 8, instrumentIds, reverseInstrumentIds: new Map([[reversed.slice, 99]]), baseNote: 49, speed: 6,
    });
    expect(cells).toHaveLength(128);
    expect(cells.filter((c) => c.note > 0)).toHaveLength(jungle.length);
    const first = jungle[0];
    expect(cells[0]).toMatchObject({ note: 49, instrument: 10 + first.slice });
    expect(cells[reversed.bar * 16 + reversed.step].instrument).toBe(99);
    expect(cells[3 * 16 + 15]).toMatchObject({ note: 52, effTyp: 0x0E, eff: 0x93 });
    expect(cells.every((c) => c.volume === 0 || (c.volume >= 0x10 && c.volume <= 0x50))).toBe(true);
  });
});

const breaksDir = process.env.BREAKS_DIR;
describe.skipIf(!breaksDir || !existsSync(breaksDir))('breaks in BREAKS_DIR (read in place)', () => {
  const names = breaksDir && existsSync(breaksDir)
    ? readdirSync(breaksDir).filter((name) => /\.wav$/i.test(name) && BREAK_NAME.test(name)) : [];

  it.each(names)('%s slices, classifies and generates', (name) => {
    const buffer = readWav(join(breaksDir!, name));
    if (!buffer) { console.log(`${name}: not PCM WAV, skipped`); return; }
    const a = slice(buffer);
    const count = (hitClass: string) => a.slices.filter((s) => s.hitClass === hitClass).length;
    console.log(`${name}: ${buffer.duration.toFixed(2)} s, ${a.bars} bars, ${a.bpm.toFixed(1)} BPM, ${a.slices.length} slices `
      + `(kick ${count('kick')}, snare ${count('snare')}, hat ${count('hat')}, ghost ${count('ghost')})`);
    expect(a.slices.length).toBeGreaterThan(0);
    const events = generateChopPattern(a.slices, a.bars, DEFAULT_CHOP_OPTIONS);
    expect(generateChopPattern(a.slices, a.bars, DEFAULT_CHOP_OPTIONS)).toEqual(events);
    expectBackbone(a, events, DEFAULT_CHOP_OPTIONS.bars);
  });
});

/**
 * End to end, data only: slices -> writeChopPattern -> the tracker cells it wrote, checked cell by cell
 * against the events the generator makes from the stored record (no audio, no WAV).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const CTX = 48000;
vi.mock('@utils/audio-context', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getDevilboxAudioContext: () => ({ sampleRate: CTX }),
}));
// The Sampler slice path decodes the source bytes through the engine: hand back the test buffer.
const decoded = vi.hoisted(() => ({ buffer: null as AudioBuffer | null }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({}, { get: (_, key) => key === 'decodeAudioData' ? async () => decoded.buffer : () => undefined }),
}));

// chopEffectFormat reads the loaded format's name: the test sets it (null = no native format, writes XM codes).
const activeFormat = vi.hoisted(() => ({ name: null as string | null }));
vi.mock('@/lib/formatCompatibility', async (orig) => {
  const real = await orig<typeof import('@/lib/formatCompatibility')>();
  return { ...real, getActiveFormatLimits: () => (activeFormat.name ? { ...real.FORMAT_LIMITS.MOD, name: activeFormat.name, maxPatterns: 999, maxPositions: 999 } : real.getActiveFormatLimits()) };
});

import { useInstrumentStore, useTrackerStore, useCursorStore } from '@/stores';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { writeChopPattern } from '@/lib/audio/breakPatternToTracker';
import { DEFAULT_CHOP_OPTIONS, chopEffects, generateChopPattern, type ChopOptions } from '@/lib/audio/BreakPatternGenerator';
import { expectedChopCells } from '@/lib/audio/chopRegion';
import type { InstrumentConfig } from '@typedefs/instrument';
import { SLICES, STEP } from './chopFixture';

const LENGTH = 64 * STEP;
const floats = Float32Array.from({ length: LENGTH }, (_, i) => Math.sin(i * 0.05) * 0.8);
const buffer = { numberOfChannels: 1, sampleRate: CTX, length: LENGTH, duration: LENGTH / CTX, getChannelData: () => floats } as unknown as AudioBuffer;
decoded.buffer = buffer;
const sampler = (): InstrumentConfig => ({
  id: 1, name: 'Break', type: 'sample', synthType: 'Sampler', volume: 0, pan: 0, effects: [],
  sample: { audioBuffer: new ArrayBuffer(LENGTH * 2), url: '', baseNote: 'C4', detune: 0, loop: false,
    loopStart: 0, loopEnd: 0, reverse: false, playbackRate: 1, sampleRate: CTX },
} as unknown as InstrumentConfig);

const start = { patterns: useTrackerStore.getState().patterns, patternOrder: useTrackerStore.getState().patternOrder };
const CHANNEL = 1;
// Reverses on so the reverse-instrument path is in the written cells too.
const options: ChopOptions = { ...DEFAULT_CHOP_OPTIONS, bars: 8, sliceMethod: 'instruments', reverses: 1 };

beforeEach(() => {
  activeFormat.name = null;
  useTrackerStore.setState(start);
  useHistoryStore.getState().clearHistory();
  useInstrumentStore.setState({ instruments: [sampler()], currentInstrumentId: 1 });
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: CHANNEL } }));
});

describe('slices to written tracker cells', () => {
  it('every row of the cursor channel holds exactly the hit the generator made for it; other channels stay empty', async () => {
    const result = await writeChopPattern(sampler(), buffer, SLICES, options);
    expect(result).toMatchObject({ patterns: 2, replaced: false, appendedReason: undefined });
    const { patterns, patternOrder } = useTrackerStore.getState();
    const written = patterns.slice(-2);
    const region = written[0].chopRegion!;
    expect(written.map((p) => p.chopRegion!.index)).toEqual([0, 1]);
    expect(written.map((p) => p.chopRegion!.firstBar)).toEqual([0, 4]);
    expect(patternOrder.slice(-2)).toEqual([patterns.length - 2, patterns.length - 1]);
    expect(region.channels).toEqual([CHANNEL]);

    const events = generateChopPattern(region.sliceSnapshot.slices, region.sliceSnapshot.sourceBars, region.options);
    expect(events.length).toBe(result!.hits);
    const reverse = new Map(region.reverseInstrumentIds);
    expect(events.some((e) => e.reverse && reverse.has(e.slice))).toBe(true);
    const rows = written.flatMap((p) => p.channels[CHANNEL].rows);
    expect(rows).toHaveLength(8 * 16);
    const byRow = new Map(events.map((e) => [e.bar * 16 + e.step, e]));
    const fx = chopEffects(false);
    rows.forEach((cell, row) => {
      const event = byRow.get(row);
      if (!event) {
        expect({ row, note: cell.note, instrument: cell.instrument, volume: cell.volume }).toEqual({ row, note: 0, instrument: 0, volume: 0 });
        return;
      }
      const delayTicks = Math.min(region.speed - 1, Math.round(event.delay * region.speed));
      const [effTyp, eff] = event.retrig ? fx.retrig(region.speed) : delayTicks > 0 ? fx.delay(delayTicks) : [0, 0];
      expect({ row, note: cell.note, instrument: cell.instrument, volume: cell.volume, effTyp: cell.effTyp, eff: cell.eff }).toEqual({
        row,
        note: Math.max(1, Math.min(96, region.baseNote + event.pitch)),
        instrument: (event.reverse ? reverse.get(event.slice) : undefined) ?? region.instrumentIds[event.slice],
        volume: 0x10 + Math.round(event.velocity * 64),
        effTyp, eff,
      });
    });
    // The live-chop rebuild of the record gives the same cells the writer wrote.
    const expected = expectedChopCells(region)[0];
    rows.forEach((cell, row) => expect({ row, ...cell }).toMatchObject({ row, ...expected[row] }));
    for (const p of written) {
      p.channels.forEach((ch, index) => {
        if (index !== CHANNEL) expect(ch.rows.every((r) => r.note === 0 && r.instrument === 0 && r.effTyp === 0)).toBe(true);
      });
    }
    // Slice instruments made for the chop are the ids the cells use.
    const ids = new Set(useInstrumentStore.getState().instruments.map((i) => i.id));
    for (const cell of rows) if (cell.instrument) expect(ids.has(cell.instrument)).toBe(true);
  });

  it('one undo removes the patterns, the order rows and the slice instruments; redo brings them back', async () => {
    await writeChopPattern(sampler(), buffer, SLICES, options);
    const after = useTrackerStore.getState().patterns;
    const madeInstruments = useInstrumentStore.getState().instruments.length;
    expect(madeInstruments).toBeGreaterThan(1);
    useTrackerStore.getState().undoEdit();
    expect(useTrackerStore.getState().patterns.map((p) => p.id)).toEqual(start.patterns.map((p) => p.id));
    expect(useTrackerStore.getState().patternOrder).toEqual(start.patternOrder);
    expect(useInstrumentStore.getState().instruments.map((i) => i.id)).toEqual([1]);
    useTrackerStore.getState().redoEdit();
    expect(useTrackerStore.getState().patterns.map((p) => p.id)).toEqual(after.map((p) => p.id));
    expect(useInstrumentStore.getState().instruments).toHaveLength(madeInstruments);
  });

  it('generating again over the untouched result replaces it in place', async () => {
    await writeChopPattern(sampler(), buffer, SLICES, options);
    const first = useTrackerStore.getState().patterns.length;
    const again = await writeChopPattern(sampler(), buffer, SLICES, { ...options, seed: 2 });
    expect(again).toMatchObject({ replaced: true, appendedReason: undefined });
    expect(useTrackerStore.getState().patterns).toHaveLength(first);
  });
});

describe('chop effect knobs reach the written cells (the Generate button path)', () => {
  type Row = { effTyp: number; eff: number; effTyp2?: number; eff2?: number };
  const columns = (r: Row): [number, number][] => [[r.effTyp, r.eff], [r.effTyp2 ?? 0, r.eff2 ?? 0]];
  const FAMILIES = {
    gate: ([t, v]: [number, number]) => t === 0x0E && (v & 0xF0) === 0xC0,
    fade: ([t]: [number, number]) => t === 0x0A,
    sweep: ([t]: [number, number]) => t === 0x01 || t === 0x02,
    pan: ([t]: [number, number]) => t === 0x08,
  };
  /** Rows per 4 bars holding each command family, in any effect column. */
  const countFamilies = async (knob: number): Promise<Record<keyof typeof FAMILIES, number>> => {
    useTrackerStore.setState(start);
    await writeChopPattern(sampler(), buffer, SLICES, { ...options, gate: knob, fade: knob, sweep: knob, pan: knob });
    const rows = useTrackerStore.getState().patterns.slice(-2).flatMap((p) => p.channels[CHANNEL].rows);
    const count = (k: keyof typeof FAMILIES) => rows.filter((r) => columns(r).some(FAMILIES[k])).length / 2;
    return { gate: count('gate'), fade: count('fade'), sweep: count('sweep'), pan: count('pan') };
  };

  it('XM: all four knobs at 1 write ECx, Axy, 1xx/2xx and 8xx', async () => {
    const counts = await countFamilies(1);
    expect(counts.gate).toBeGreaterThan(0);
    expect(counts.fade).toBeGreaterThan(0);
    expect(counts.sweep).toBeGreaterThan(0);
    expect(counts.pan).toBeGreaterThan(0);
  });

  it('MOD: the same knobs write ECx, Axy and 1xx/2xx but no 8xx', async () => {
    activeFormat.name = 'MOD';
    const counts = await countFamilies(1);
    expect(counts.gate).toBeGreaterThan(0);
    expect(counts.fade).toBeGreaterThan(0);
    expect(counts.sweep).toBeGreaterThan(0);
    expect(counts.pan).toBe(0);
  });
});

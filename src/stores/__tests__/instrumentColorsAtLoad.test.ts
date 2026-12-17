// Owner 2026-12-17: an AHX song showed one colour for every instrument (every HivelySynth was typed
// 'synthesizer'). The load-time pass types each instrument from its own data, synchronously, before the first draw.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { parseHivelyFile } from '@/lib/import/formats/HivelyParser';
import { useInstrumentTypeStore } from '../useInstrumentTypeStore';
import { instrumentColor } from '../instrumentCategoryColors';
import { modernTheme } from '../useThemeStore';

function load(path: string) {
  const b = readFileSync(path);
  return parseHivelyFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), path).instruments;
}

describe('instrument colours at load', () => {
  const saved = (globalThis as { Worker?: unknown }).Worker;
  beforeEach(() => { delete (globalThis as { Worker?: unknown }).Worker; });
  afterEach(() => { if (saved !== undefined) (globalThis as { Worker?: unknown }).Worker = saved; });

  it.each(['public/data/songs/ahx/aces_high.ahx', 'public/data/songs/hivelytracker/hexplosion.hvl'])('%s: every instrument coloured, not all alike', (path) => {
    const insts = load(path);
    const store = useInstrumentTypeStore.getState();
    store.resetClassified();
    store.classifyInstruments(insts);
    const { results } = useInstrumentTypeStore.getState();
    const colours = insts.map((i) => instrumentColor(i, modernTheme, results.get(i.id)?.instrumentType)?.[0]);
    expect(colours.every(Boolean)).toBe(true);
    expect(new Set(colours).size).toBeGreaterThanOrEqual(4);
  });

  it('a later CED result does not replace a type set at load', () => {
    const store = useInstrumentTypeStore.getState();
    store.resetClassified();
    store.classifyInstruments(load('public/data/songs/ahx/aces_high.ahx'));
    const before = useInstrumentTypeStore.getState().results.get(1)?.instrumentType;
    store._onWorkerMessage({ type: 'result', instrumentId: 1, topLabels: [], instrumentType: 'voice', confidence: 0.9 });
    expect(useInstrumentTypeStore.getState().results.get(1)?.instrumentType).toBe(before);
  });
});

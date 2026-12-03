/**
 * A Furnace note-map drum kit (furnaceDrumKit.ts) written to .fur: every kit sample becomes a file
 * sample, the instrument keeps its note map with each key pointing at the file sample index.
 * A single-userSample voice is still written with one sample and no note map.
 */
import { describe, expect, it } from 'vitest';
import pako from 'pako';
import { exportFurnaceModule } from '../FurnaceModuleExporter';
import { parseFurnaceSong } from '@/lib/import/formats/FurnaceSongParser';
import { buildFurnaceDrumKit } from '@/stores/instrument/furnaceDrumKit';
import { readNoteMapEntry } from '@/lib/furnace/noteMap';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { EMPTY_CELL } from '@/types/tracker';
import type { Pattern, ChannelData } from '@/types/tracker';
import type { InstrumentConfig, FurnaceConfig } from '@/types/instrument';
import type { BeatSlice } from '@typedefs/beatSlicer';
import type { FurnaceUserSample } from '@/types/instrument/furnace';

const ROWS = 16;
const channel = (i: number): ChannelData => ({
  id: `c${i}`, name: `Ch ${i + 1}`, rows: Array.from({ length: ROWS }, () => ({ ...EMPTY_CELL })),
  muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
});
const pattern = (): Pattern => ({ id: 'p0', name: 'p0', length: ROWS, channels: Array.from({ length: 14 }, (_, i) => channel(i)) });
const inst = (id: number, name: string, furnace: FurnaceConfig): InstrumentConfig =>
  ({ id, name, type: 'synth', synthType: 'FurnaceOPNB', furnace } as unknown as InstrumentConfig);
const adpcmA = (extra: Partial<FurnaceConfig>): FurnaceConfig =>
  ({ ...DEFAULT_FURNACE, chipType: 14, divInsType: 37, operators: [], macros: [], opMacros: [], ...extra }) as FurnaceConfig;

const RATE = 18500;
const pcm: FurnaceUserSample = { name: 'Break', data: Int16Array.from({ length: 3000 }, (_, i) => (i * 37) % 2000 - 1000), rate: RATE };
const slices: BeatSlice[] = [
  { id: 'a', startFrame: 0, endFrame: 900, startTime: 0, endTime: 0, confidence: 1 },
  { id: 'b', startFrame: 1000, endFrame: 1900, startTime: 0, endTime: 0, confidence: 1 },
  { id: 'c', startFrame: 2000, endFrame: 2900, startTime: 0, endTime: 0, confidence: 1 },
];

async function exportAndParse(instruments: InstrumentConfig[]) {
  const p = pattern();
  p.channels[7].rows[0] = { ...EMPTY_CELL, note: 49, instrument: instruments[0].id };
  const r = exportFurnaceModule({ name: 'Kit', patterns: [p], instruments, songPositions: [0], initialSpeed: 6, initialBPM: 125 });
  expect(pako.inflate(r.bytes).length).toBeGreaterThan(0);
  return parseFurnaceSong(r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength) as ArrayBuffer);
}

describe('exportFurnaceModule: note-map drum kit', () => {
  it('writes the 3 kit samples after the single-sample voice and maps MIDI 36..38 to their file indices', async () => {
    const single = inst(1, 'Kick', adpcmA({ userSample: { name: 'kick', data: new Int16Array([5, -5, 9]), rate: 22050 } }));
    const kit = buildFurnaceDrumKit(inst(2, 'Break', adpcmA({ userSample: pcm })), slices, 2, pcm);
    expect(kit.furnace?.userSamples).toHaveLength(3);

    const mod = await exportAndParse([single, kit]);

    expect(mod.samples).toHaveLength(4);
    expect(mod.samples[0].name).toBe('kick');
    kit.furnace!.userSamples!.forEach((s, i) => expect(Array.from(mod.samples[i + 1].data as Int16Array)).toEqual(Array.from(s.data)));
    const amiga = mod.instruments[1].amiga!;
    expect(amiga.useNoteMap).toBe(true);
    expect(amiga.initSample).toBe(1);
    // Note-map index = MIDI + 48: MIDI 36..38 -> 84..86, played at C-4 (108).
    expect([84, 85, 86].map((n) => readNoteMapEntry(amiga.noteMap?.[n], n))).toEqual([
      { freq: 108, map: 1 }, { freq: 108, map: 2 }, { freq: 108, map: 3 },
    ]);
    expect(amiga.noteMap?.filter((e) => e.map >= 0)).toHaveLength(3);
  });

  it('writes a single-userSample voice as one sample with no note map', async () => {
    const single = inst(1, 'Kick', adpcmA({ userSample: { name: 'kick', data: new Int16Array([5, -5, 9]), rate: 22050 } }));
    const mod = await exportAndParse([single]);
    expect(mod.samples).toHaveLength(1);
    expect(Array.from(mod.samples[0].data as Int16Array)).toEqual([5, -5, 9]);
    expect(mod.instruments[0].amiga).toMatchObject({ initSample: 0, useNoteMap: false, useSample: true });
  });
});

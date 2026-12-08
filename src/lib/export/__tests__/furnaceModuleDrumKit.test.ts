/**
 * A Furnace note-map drum kit (furnaceDrumKit.ts) written to .fur: every kit sample becomes a file
 * sample, the instrument keeps its note map with each key pointing at the file sample index.
 * A single-userSample voice is still written with one sample and no note map.
 */
import { describe, expect, it } from 'vitest';
import pako from 'pako';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expandNeoGeoDrumKits, NEO, NeoGeoSongBuilder } from '../neogeo/neoGeoCompose';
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

const FURTOOL = resolve(__dirname, '../../../../third-party/ngdevkit/tools/furtool.py');

describe('Neo Geo export: a drum kit becomes one instrument per sample (furtool plays one sample per instrument)', () => {
  /** 2-slice kit on ADPCM-A1: MIDI 36 (cell 25) and MIDI 37 (cell 26), the kit's first two keys. */
  function kitSong() {
    const s = new NeoGeoSongBuilder('kit', 6, 16);
    const id = s.addInstrument('Break', adpcmA({ userSample: pcm }));
    s.instruments[0] = buildFurnaceDrumKit(s.instruments[0], slices.slice(0, 2), id, pcm);
    const p = s.pattern();
    p.pattern.channels[NEO.A1].rows[0] = { ...EMPTY_CELL, note: 25, instrument: id };
    p.pattern.channels[NEO.A1].rows[4] = { ...EMPTY_CELL, note: 26 };
    s.order.push(0);
    return s.build();
  }

  it('two kit notes reference two instruments with two different samples, at the key\'s note', async () => {
    const song = kitSong();
    const kitSamples = song.instruments[0].furnace!.userSamples!;
    const out = expandNeoGeoDrumKits(song);
    expect(song.instruments).toHaveLength(1); // input untouched
    expect(song.patterns[0].channels[NEO.A1].rows[4].instrument).toBe(0);
    const rows = out.patterns[0].channels[NEO.A1].rows;
    const [a, b] = [rows[0], rows[4]].map((c) => out.instruments.find((i) => i.id === c.instrument)!);
    expect(a.id).not.toBe(b.id);
    expect(a.furnace!.userSample!.data).toBe(kitSamples[0].data);
    expect(b.furnace!.userSample!.data).toBe(kitSamples[1].data);
    expect([a, b].map((i) => i.furnace!.amiga!.useNoteMap)).toEqual([false, false]);
    // Kit keys play at C-4 (Furnace note 108 = cell 49).
    expect([rows[0].note, rows[4].note]).toEqual([49, 49]);

    const r = exportFurnaceModule(out);
    const mod = parseFurnaceSong(r.bytes.buffer.slice(r.bytes.byteOffset, r.bytes.byteOffset + r.bytes.byteLength) as ArrayBuffer);
    const fileIns = (await mod).instruments;
    expect(fileIns.map((i) => i.amiga?.useNoteMap)).toEqual([false, false]);
    expect(new Set(fileIns.map((i) => i.amiga?.initSample)).size).toBe(2);
  });

  it.skipIf(!existsSync(FURTOOL))('furtool emits two ADPCM-A sample descriptors for the expanded kit, and refuses an unexpanded kit', () => {
    const dir = mkdtempSync(join(tmpdir(), 'furtool-kit-'));
    try {
      const furtool = (song: ReturnType<typeof kitSong>, name: string) => {
        const fur = join(dir, `${name}.fur`);
        writeFileSync(fur, exportFurnaceModule(song).bytes);
        return spawnSync('python3', [FURTOOL, '-i', '-o', join(dir, `${name}.s`), fur], { encoding: 'utf8' });
      };
      const ok = furtool(expandNeoGeoDrumKits(kitSong()), 'expanded');
      expect(ok.status, ok.stderr).toBe(0);
      const asm = readFileSync(join(dir, 'expanded.s'), 'utf8');
      const descs = [...asm.matchAll(/\.db\s+(\S+)_START_LSB/g)].map((m) => m[1]);
      expect(new Set(descs).size).toBe(2);
      const bad = furtool(kitSong(), 'kit');
      expect(bad.status).not.toBe(0);
      expect(bad.stderr).toMatch(/sample note map/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the neogeo-kit rom-check song (ADPCM-B kit, kick/snare/hat) plays three samples after expansion', async () => {
    const { default: neoGeoKit } = await import('../../../../tools/neogeo-compose/songs/neogeo-kit');
    const out = expandNeoGeoDrumKits(neoGeoKit(resolve(__dirname, '../../../..')).build());
    const byId = new Map(out.instruments.map((i) => [i.id, i]));
    const played = out.patterns[0].channels[NEO.B].rows.filter((c) => c.note > 0 && c.note < 97).map((c) => byId.get(c.instrument)!);
    // beat C-2 D-2 C#2 D-2 C-2 C-2 C#2 D-2 = kick hat snare hat kick kick snare hat
    expect(played.map((i) => i.furnace!.userSample!.name)).toEqual(['Slice 1', 'Slice 3', 'Slice 2', 'Slice 3', 'Slice 1', 'Slice 1', 'Slice 2', 'Slice 3']);
    expect(new Set(played.map((i) => i.furnace!.userSample!.data)).size).toBe(3);
    expect(out.instruments.every((i) => !i.furnace?.amiga?.useNoteMap)).toBe(true);
  });
});

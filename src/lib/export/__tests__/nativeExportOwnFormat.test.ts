/**
 * GoatTracker Ultra, V2M, TD-3, MIDI and SunVox songs resolve to format 'XM' (no pattern sourceFormat tag),
 * so they fell through to the OpenMPT route and exported as .xm. Their own source-byte
 * fields must pick their own route first.
 */
import { describe, it, expect } from 'vitest';
import { selectNativeExporter, exportNativeSong } from '../nativeExportRouter';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { setGridBaseline } from '@/lib/song/gridBaseline';
import { parseTD3File } from '@/lib/import/TD3PatternLoader';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { td3FileToPatterns } from '@/lib/song/songBranches';

const base = { format: 'XM', patterns: [], songPositions: [0], instruments: [], initialBPM: 125, initialSpeed: 6 } as unknown as TrackerSong;

describe('native export picks the song\'s own format', () => {
  it('routes a GoatTracker Ultra song to the .sng writer, not .xm', () => {
    expect(selectNativeExporter({ ...base, goatTrackerData: new Uint8Array([1, 2, 3]) })?.id).toBe('goatTracker');
  });
  it('routes a V2M song to the .v2m writer, not .xm', () => {
    expect(selectNativeExporter({ ...base, v2mFileData: new ArrayBuffer(4) })?.id).toBe('v2m');
  });
  it('routes a TD-3 song to the .seq writer, not .xm', () => {
    expect(selectNativeExporter({ ...base, td3FileData: new ArrayBuffer(4) })?.id).toBe('td3');
  });
  it('routes a MIDI song to the .mid writer, not .xm', () => {
    expect(selectNativeExporter({ ...base, midiFileData: new ArrayBuffer(4) })?.id).toBe('midi');
  });
  it('routes a SunVox song to its own route, not .xm', () => {
    expect(selectNativeExporter({ ...base, sunvoxFileData: new ArrayBuffer(4) })?.id).toBe('sunvox');
  });
  it('writes every pattern of an edited TD-3 song as .seq records the loader reads back', async () => {
    const row = (note: number) => ({ note, instrument: note ? 1 : 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    const pat = (id: string, note: number) => ({ id, name: id, length: 16, channels: [{ rows: Array.from({ length: 16 }, (_, r) => row(r === 0 ? note : 0)) }] });
    const patterns = [pat('a', 37), pat('b', 40), pat('c', 44)];
    setGridBaseline([[]]); // a baseline of another shape: the grid counts as edited
    try {
      const song = { ...base, patterns, songPositions: [0, 1, 2], td3FileData: new ArrayBuffer(32) } as unknown as TrackerSong;
      const out = await exportNativeSong({ ...song, name: 'x' } as TrackerSong);
      expect(out!.filename).toBe('x.seq');
      const back = await parseTD3File(out!.data.slice().buffer);
      expect(back.patterns.length).toBe(3);
    } finally { setGridBaseline(null); }
  });
  it('writes an edited TD-3 pattern back into its source slot and keeps the slots the import skipped', async () => {
    // No .seq in the corpus holds more than one record: build a 3-slot file from a real one, slot 0 cleared
    // (all steps rest, like the TD-3's unused init patterns) and slots 1 and 2 the real record.
    const real = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/behringer-td-3/Acid Pattern 8.seq')));
    expect(real.length).toBe(146);
    const rec = real.subarray(32, 146);
    const cleared = rec.slice();
    for (let b = 0; b < 4; b++) { cleared[4 + 102 + b] = 0x0f; cleared[4 + 106 + b] = 0x0f; } // every step a trigger, every trigger a rest
    const src = new Uint8Array(32 + 3 * 114);
    src.set(real.subarray(0, 32), 0);
    src.set(cleared, 32);
    src.set(rec, 32 + 114);
    src.set(rec, 32 + 228);
    const patterns = await td3FileToPatterns(await parseTD3File(src.slice().buffer), 1, 1); // the import's pattern builder
    expect(patterns.map((p) => p.td3Slot)).toEqual([1, 2]); // the empty slot 0 was skipped
    const edited = patterns.map((p, i) => i === 1
      ? { ...p, channels: [{ ...p.channels[0], rows: p.channels[0].rows.map((r, ri) => ri === 0 ? { ...r, note: r.note === 49 ? 50 : 49, instrument: 1 } : r) }] }
      : p);
    setGridBaseline([[]]);
    try {
      const song = { ...base, name: 'three', patterns: edited, songPositions: [0, 1], td3FileData: src.slice().buffer } as unknown as TrackerSong;
      const out = (await exportNativeSong(song))!.data;
      expect(out.length).toBe(src.length);
      expect(Array.from(out.subarray(0, 32 + 114))).toEqual(Array.from(src.subarray(0, 32 + 114))); // header + skipped slot 0 untouched
      expect(Array.from(out.subarray(32 + 228))).not.toEqual(Array.from(src.subarray(32 + 228))); // the edit landed in slot 2
      const back = await parseTD3File(out.slice().buffer);
      expect(back.patterns.length).toBe(3);
      expect(back.patterns[0].steps.every((st) => st.note === null)).toBe(true);
    } finally { setGridBaseline(null); }
  });
  it('refuses an edited SunVox song instead of writing another format', async () => {
    setGridBaseline([[]]);
    try {
      const song = { ...base, patterns: [{ id: 'p', channels: [{ rows: [] }] }, { id: 'q', channels: [{ rows: [] }] }], sunvoxFileData: new ArrayBuffer(4) } as unknown as TrackerSong;
      await expect(exportNativeSong(song)).rejects.toThrow(/sunvox/i);
    } finally { setGridBaseline(null); }
  });
  it('still routes a plain XM song to OpenMPT', () => {
    expect(selectNativeExporter(base)?.id).toBe('openMpt');
  });
});

/**
 * Kris Hatlelid is editable: pattern blocks encode back to their bytes, an unedited
 * export is byte-identical, an edited note cell changes only the note byte of the event that played it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseKrisHatlelidFile } from '@/lib/import/formats/KrisHatlelidParser';
import { buildKrisHatlelidGrid } from '@/lib/import/formats/KrisHatlelidGrid';
import { exportKrisHatlelid } from '@/lib/export/KrisHatlelidExporter';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';
import { encodeRobHubbardPattern } from '@/engine/uade/encoders/RobHubbardEncoder';
import { setGridBaseline, baselineOf } from '@/lib/song/gridBaseline';

const NAME = 'fiendish freddys - songs.kh';
const raw = readFileSync(`public/data/songs/kris-hatlelid/${NAME}`);
const bytes = new Uint8Array(raw);
const driver = new Uint8Array(readFileSync('public/data/songs/kris-hatlelid/songplay'));
const load = () => parseKrisHatlelidFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME, driver);
const diffAt = (a: Uint8Array, b: Uint8Array) => a.reduce<number[]>((l, v, k) => (v !== b[k] ? [...l, k] : l), []);

describe('Kris Hatlelid grid and export', () => {
  it('finds the tables', () => {
    expect(buildKrisHatlelidGrid(bytes, driver)!.patterns.length).toBeGreaterThan(1);
  });

  it('every pattern block encodes back to its file bytes', () => {
    const layout = load().uadeVariableLayout!;
    expect(layout.formatId).toBe('krisHatlelid');
    expect(layout.numFilePatterns).toBeGreaterThan(0);
    layout.blockRows!.forEach((rows, i) => {
      const addr = layout.filePatternAddrs[i];
      expect(Array.from(encodeRobHubbardPattern(rows))).toEqual(Array.from(bytes.subarray(addr, addr + layout.filePatternSizes[i])));
    });
  });

  it('note cells name note bytes', () => {
    const song = load();
    const nb = song.uadeVariableLayout!.noteBytes!;
    expect(nb.length).toBeGreaterThan(1);
    for (const n of nb) expect(song.patterns[n.pattern].channels[n.channel].rows[n.row].note).toBe(n.note);
  });

  it('an unedited song exports byte-identical', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const r = await exportKrisHatlelid(song);
    expect(diffAt(r.data, bytes)).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it('an edited note changes only its note byte, through the export router, and reloads', async () => {
    const song = load();
    setGridBaseline(baselineOf(song.patterns));
    const x = song.uadeVariableLayout!.noteBytes!.find((y) => (bytes[y.offset] & 0x7f) < 0x5e)!;
    song.patterns[x.pattern].channels[x.channel].rows[x.row].note = x.note + 1;
    const out = await exportNativeSong(song, {});
    expect(out).not.toBeNull();
    const data = out!.data instanceof Blob ? new Uint8Array(await out!.data.arrayBuffer()) : new Uint8Array(out!.data as unknown as Uint8Array);
    expect(diffAt(data, bytes)).toEqual([x.offset]);
    expect(data[x.offset]).toBe(bytes[x.offset] + 1);
    expect(data[x.offset] & 0x80).toBe(bytes[x.offset] & 0x80);
    const re = parseKrisHatlelidFile(data.slice().buffer as ArrayBuffer, NAME, driver);
    expect(re.patterns[x.pattern].channels[x.channel].rows[x.row].note).toBe(x.note + 1);
  });
});

/**
 * Regression: a loaded Delta Music 1 or 2 song was exported from its own bytes with only the grid edits written, so every
 * instrument edit of the panel was lost from the file.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { DeltaMusic1Config, DeltaMusic2Config } from '@/types/instrument';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { exportDeltaMusic2 } from '@/lib/export/DeltaMusic2Exporter';
import { parseDeltaMusic1File } from '@/lib/import/formats/DeltaMusic1Parser';
import { parseDeltaMusic2File } from '@/lib/import/formats/DeltaMusic2Parser';

const DM1 = 'public/data/songs/delta-music', DM2 = 'public/data/songs/delta-music-2';
const files = (dir: string, ext: string) => readdirSync(dir).filter((f) => f.endsWith(ext)).map((f) => join(dir, f));
const read = (path: string) => new Uint8Array(readFileSync(path));
const bytesOf = async (out: Promise<{ data: Blob }>) => new Uint8Array(await (await out).data.arrayBuffer());
const changed = (a: Uint8Array, b: Uint8Array) => Array.from(a.keys()).filter((i) => a[i] !== b[i]);

describe.each(files(DM2, '.dm2'))('Delta Music 2 export of %s', (path) => {
  const source = read(path);
  const load = () => parseDeltaMusic2File(read(path), path)!;
  const synthAt = (song: TrackerSong) => song.instruments.findIndex((i) => i.deltaMusic2?.isSample === false && i.deltaMusic2.waveformPCM);

  it('without an edit is the file itself', async () => {
    const { data, warnings } = await exportDeltaMusic2(load());
    expect(changed(source, new Uint8Array(await data.arrayBuffer()))).toEqual([]);
    expect(data.size).toBe(source.length);
    expect(warnings).toEqual([]);
  });

  const flip = (v: number) => v ^ 0x55;
  const edits: Record<string, (c: DeltaMusic2Config) => Partial<DeltaMusic2Config>> = {
    volTable: (c) => ({ volTable: c.volTable.map((e) => ({ speed: flip(e.speed), level: flip(e.level), sustain: flip(e.sustain) })) }),
    vibTable: (c) => ({ vibTable: c.vibTable.map((e) => ({ speed: flip(e.speed), delay: flip(e.delay), sustain: flip(e.sustain) })) }),
    pitchBend: () => ({ pitchBend: 0xFEDC }),
    tableDelay: (c) => ({ tableDelay: flip(c.tableDelay!) }),
    // The first entry stays: it names the wave the parser shows.
    table: (c) => ({ table: Uint8Array.from(c.table, (v, i) => (i === 0 ? v : flip(v))) }),
    waveformPCM: (c) => ({ waveformPCM: c.waveformPCM!.map((_, i) => (i % 251) - 125), waveDrawn: true }),
  };
  it.each(Object.keys(edits))('keeps an edited %s of a synth instrument, and changes nothing else', async (field) => {
    const song = load(), at = synthAt(song), inst = song.instruments[at];
    const edit = edits[field](inst.deltaMusic2!);
    Object.assign(inst.deltaMusic2!, edit);
    const out = await bytesOf(exportDeltaMusic2(song));
    const back = parseDeltaMusic2File(out, path)!, original = load();
    const key = field as keyof DeltaMusic2Config;
    expect(back.instruments[at].deltaMusic2![key]).toEqual(edit[key]);
    expect(back.patterns.map((p) => p.channels)).toEqual(original.patterns.map((p) => p.channels));
    if (field === 'waveformPCM') { // in place, and heard by every instrument that shares the wave
      const diff = changed(source, out);
      expect(out.length).toBe(source.length);
      expect(diff[diff.length - 1] - diff[0]).toBeLessThan(256);
      return;
    }
    original.instruments.forEach((o, n) => {
      expect(back.instruments[n].sample?.audioBuffer, `sound of instrument ${n + 1}`).toEqual(o.sample?.audioBuffer);
      if (n !== at) expect(back.instruments[n].deltaMusic2, `instrument ${n + 1}`).toEqual(o.deltaMusic2);
    });
  });

  it('keeps an edited level of every instrument, sample instruments too', async () => {
    const song = load();
    song.instruments.forEach((i, n) => { i.deltaMusic2!.volTable[0].level = n + 1; });
    const back = parseDeltaMusic2File(await bytesOf(exportDeltaMusic2(song)), path)!;
    expect(back.instruments.map((i) => i.deltaMusic2!.volTable[0].level)).toEqual(song.instruments.map((_, n) => n + 1));
  });

  // The player reads byte 39 whole as the ticks between two sound table steps (0x624: move.b 39(a2),22(a0)).
  it('keeps the 88 header bytes of every synth instrument in a song written without its file', async () => {
    const song = load();
    const headers = (bytes: Uint8Array, from: TrackerSong) => from.instruments.filter((i) => i.deltaMusic2?.isSample === false)
      .map((i) => Array.from(bytes.subarray(i.uadeChipRam!.instrBase, i.uadeChipRam!.instrBase + 88)));
    const expected = headers(source, song);
    expect(expected.length).toBeGreaterThan(0);
    delete song.deltaMusic2FileData;
    song.uadePatternLayout = undefined;
    const out = await bytesOf(exportDeltaMusic2(song));
    expect(headers(out, parseDeltaMusic2File(out, path)!)).toEqual(expected);
  });

  it('names an instrument the module has no place for and leaves the file alone', async () => {
    const song = load();
    song.instruments.push({ ...song.instruments[0], id: 120, deltaMusic2: { ...song.instruments[0].deltaMusic2!, pitchBend: 7 } });
    const { data, warnings } = await exportDeltaMusic2(song);
    expect(changed(source, new Uint8Array(await data.arrayBuffer()))).toEqual([]);
    expect(warnings.join()).toContain('120');
  });
});

describe.each(files(DM1, '.dm'))('Delta Music 1 export of %s', (path) => {
  const source = read(path);
  const load = () => parseDeltaMusic1File(read(path).buffer as ArrayBuffer, path);

  it('without an edit is the file itself', async () => {
    const { data, warnings } = await exportDeltaMusic1(await load());
    expect(changed(source, new Uint8Array(await data.arrayBuffer()))).toEqual([]);
    expect(data.size).toBe(source.length);
    expect(warnings).toEqual([]);
  });

  it('keeps every edited panel field of every instrument', async () => {
    const song = await load();
    const edited = song.instruments.filter((i) => i.deltaMusic1);
    expect(edited.length).toBeGreaterThan(0);
    for (const { id, deltaMusic1: c } of edited) {
      Object.assign(c!, {
        volume: id, attackStep: id + 1, attackDelay: id + 2, decayStep: id + 3, decayDelay: id + 4, sustain: 0x1200 + id,
        releaseStep: id + 5, releaseDelay: id + 6, vibratoWait: id + 7, vibratoStep: id + 8, vibratoLength: id + 9,
        bendRate: -id, portamento: id + 10, tableDelay: id + 11, arpeggio: c!.arpeggio.map((_, i) => id + i),
        table: c!.table && c!.table.map((v, i) => (i === 0 ? v : (id + i) & 0x1F)),
      } satisfies Partial<DeltaMusic1Config>);
    }
    const out = await bytesOf(exportDeltaMusic1(song));
    const back = await parseDeltaMusic1File(out.buffer as ArrayBuffer, path);
    for (const { id, deltaMusic1 } of edited) expect(back.instruments[id - 1].deltaMusic1, `instrument ${id}`).toEqual(deltaMusic1);
  });
});

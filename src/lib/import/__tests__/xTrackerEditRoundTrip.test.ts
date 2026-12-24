/**
 * X-Tracker (.dmf) pattern cells: what is written is what the loader and OpenMPT read. The old encoder used other flag bits,
 * another field order, no note offset and wrote one track over the whole interleaved pattern; the old parser showed notes an
 * octave high, note offs as 254 and read the sample rate, volume and flags two bytes early.
 * The five X-Tracker songs on this Mac are not in the repo: they run where present, the small built module runs everywhere.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { decodeDMFPattern, encodeDMFPattern } from '@/engine/uade/encoders/XTrackerEncoder';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { TrackerCell } from '@/types';
import { shimOpenMptScriptTag } from '../../export/__tests__/openMptShim';
import { parseXTrackerFile } from '../formats/XTrackerParser';

const FOLDERS = [path.join(homedir(), 'Downloads/mods/artists/bomb20'), path.resolve(__dirname, '../../../../server/data/modland-cache/files')];
const SONGS = FOLDERS.filter((d) => existsSync(d))
  .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.dmf')).map((f) => path.join(d, f)))
  .filter((f) => readFileSync(f).subarray(0, 4).toString('latin1') === 'DDMF');

const le = (n: number, bytes: number): number[] => Array.from({ length: bytes }, (_, i) => (n >>> (8 * i)) & 0xff);
const chunk = (id: string, data: number[]): number[] => [...Buffer.from(id), ...le(data.length, 4), ...data];
const pattern = (tracks: number, rows: number, stream: number[]): number[] => [tracks, 0, ...le(rows, 2), ...le(stream.length, 4), ...stream];

/** Version 8, two tracks, 8 rows. Order list 0, 1, 0. */
function builtModule(): Uint8Array {
  const first = [
    0x80, 7, /* track 1 */ 0xf0, 3, 1, 37, 128, /* track 2 */ 0x80, 7, // row 0: C-4 with instrument 1, volume 128
    0xa0, 3, 255, // row 4, track 1: note off
  ];
  const second = [0x80, 7, 0x80, 7, 0x80, 7];
  const sample = [...le(4, 4), ...le(0, 4), ...le(4, 4), ...le(45400, 2), 255, 1];
  return Uint8Array.from([
    ...Buffer.from('DDMF'), 8, ...new Array<number>(61).fill(0),
    ...chunk('SEQU', [0, 0, 2, 0, 0, 0, 1, 0, 0, 0]),
    ...chunk('PATT', [2, 0, 2, ...pattern(2, 8, first), ...pattern(2, 8, second)]),
    ...chunk('SMPI', [1, 1, 0x41, ...sample, ...new Array<number>(14).fill(0)]),
    ...chunk('SMPD', [4, 0, 0, 0, 1, 2, 3, 4]),
  ]);
}

/** Offset of a chunk's data in a version 8 file. */
function chunkData(file: Uint8Array, id: string): number {
  let at = 66;
  while (Buffer.from(file.subarray(at, at + 4)).toString('latin1') !== id) at += 8 + Buffer.from(file).readUInt32LE(at + 4);
  return at + 8;
}

/** Tracks of the pattern at an order position, the global track not counted. */
const trackCount = (file: Uint8Array, position: number): number =>
  file[patternSlots(file)[Buffer.from(file).readUInt16LE(chunkData(file, 'SEQU') + 4 + position * 2)][0]];

/** Every pattern of the file: [offset, size]. */
function patternSlots(file: Uint8Array): Array<[number, number]> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const patt = chunkData(file, 'PATT');
  let pos = patt + 3;
  return Array.from({ length: view.getUint16(patt, true) }, () => {
    const slot: [number, number] = [pos, 8 + view.getUint32(pos + 4, true)];
    pos += slot[1];
    return slot;
  });
}

const parse = (file: Uint8Array) => parseXTrackerFile(file, 'song.dmf')!;
const cellAt = (file: Uint8Array, p: number, ch: number, row: number): TrackerCell => parse(file).patterns[p].channels[ch].rows[row];
const at = (p: number, ch: number, row: number): string => `${p}:${ch}:${row}`;

/** Edits one cell as the export does and returns the new module. */
function edited(file: Uint8Array, p: number, ch: number, row: number, change: Partial<TrackerCell>) {
  const song = parse(file);
  setGridBaseline(baselineOf(song.patterns));
  Object.assign(song.patterns[p].channels[ch].rows[row], change);
  return patchModuleByLayout(file, song.uadePatternLayout!, song.patterns);
}
const refusal = (file: Uint8Array, p: number, ch: number, row: number, change: Partial<TrackerCell>) => {
  const song = parse(file);
  return song.uadePatternLayout!.effectPatches!(p, row, ch, { ...song.patterns[p].channels[ch].rows[row], ...change }).refusal;
};

afterEach(() => setGridBaseline(null));

describe('X-Tracker cells', () => {
  it('shows the notes, note offs, volumes and samples the file holds', () => {
    const song = parse(builtModule());
    expect(song.patterns).toHaveLength(3);
    expect(song.patterns[0].channels[1].rows[0]).toMatchObject({ note: 49, instrument: 1, volume: 0x10 + 32 });
    expect(song.patterns[0].channels[1].rows[4].note).toBe(97);
    expect(song.instruments[0].sample).toMatchObject({ sampleRate: 45400, baseNote: 'C4', loop: true, loopEnd: 4 });
  });

  it('writes a note into a held row and reads it back at every position of the pattern, nothing else changed', () => {
    const file = builtModule();
    const { bytes, growRefused } = edited(file, 2, 2, 5, { note: 61, instrument: 1, volume: 0x10 + 64 });
    expect(growRefused).toEqual([]);
    const before = parse(file).patterns, after = parse(bytes).patterns;
    const changed: string[] = [];
    after.forEach((p, pi) => p.channels.forEach((c, ci) => c.rows.forEach((cell, r) => {
      if (JSON.stringify(cell) !== JSON.stringify(before[pi].channels[ci].rows[r])) changed.push(at(pi, ci, r));
    })));
    expect(changed).toEqual([at(0, 2, 5), at(2, 2, 5)]);
    expect(cellAt(bytes, 0, 2, 5)).toMatchObject({ note: 61, instrument: 1, volume: 0x50, effTyp: 0 });
    expect(parse(bytes).instruments[0].sample).toMatchObject({ sampleRate: 45400 }); // the chunks behind the grown one still load
    // info with counter, instrument, note, volume: raw note 49, 2 rows held after it
    expect(Buffer.from(bytes).includes(Buffer.from([0xf0, 2, 1, 49, 255]))).toBe(true);
  });

  it('writes a note off as 255 and empties a cell', () => {
    const file = builtModule();
    expect(cellAt(edited(file, 0, 1, 2, { note: 97 }).bytes, 0, 1, 2).note).toBe(97);
    expect(cellAt(edited(file, 0, 1, 0, { note: 0, instrument: 0, volume: 0 }).bytes, 0, 1, 0)).toMatchObject({ note: 0, instrument: 0, volume: 0 });
    expect(cellAt(edited(file, 0, 1, 0, { volume: 0x10 }).bytes, 0, 1, 0).volume).toBe(0x10);
  });

  it('refuses what the file cannot hold, and accepts the rest', () => {
    const file = builtModule();
    expect(refusal(file, 0, 2, 5, { note: 12, instrument: 1 })).toMatch(/C-1 to B-7/);
    expect(refusal(file, 0, 2, 5, { note: 61 })).toMatch(/instrument/);
    expect(refusal(file, 0, 2, 5, { effTyp: 1, eff: 4 })).toMatch(/effects/);
    expect(refusal(file, 0, 0, 0, { effTyp: 15, eff: 4 })).toMatch(/Global/);
    expect(refusal(file, 0, 2, 5, { note: 61, instrument: 1 })).toBeNull();
    expect(refusal(file, 0, 1, 0, {})).toBeNull();
  });
});

describe.skipIf(SONGS.length === 0)('X-Tracker songs on this Mac', () => {
  it.each(SONGS)('%s: every pattern decodes and encodes to its own bytes', (name) => {
    const file = new Uint8Array(readFileSync(name));
    const slots = patternSlots(file);
    let entries = 0;
    for (const [pos, size] of slots) {
      const stored = file.slice(pos, pos + size);
      const stream = decodeDMFPattern(stored, file[4])!;
      expect(stream).not.toBeNull();
      expect(Buffer.from(encodeDMFPattern(stream)).equals(Buffer.from(stored))).toBe(true);
      entries += stream.tracks.reduce((n, t) => n + t.size, 0);
    }
    console.log(`[dmf] ${path.basename(name)}: ${slots.length} patterns, ${entries} entries byte exact`);
  });

  it.each(SONGS)('%s: a note typed on an empty row reads back, stored notes can be moved', (name) => {
    const file = new Uint8Array(readFileSync(name));
    const song = parse(file);
    // The first empty row of the first note track that has one takes a note; then up to 200 stored notes are asked to move a semitone.
    const isEmpty = (c: TrackerCell) => !c.note && !c.instrument && !c.volume && !c.effTyp && !c.effTyp2;
    const track = song.patterns[0].channels.findIndex((c, i) => i > 0 && c.rows.some(isEmpty));
    const empty = song.patterns[0].channels[track].rows.findIndex(isEmpty);
    const typed = edited(file, 0, track, empty, { note: 50, instrument: 1 });
    expect(typed.growRefused).toEqual([]);
    expect(cellAt(typed.bytes, 0, track, empty)).toMatchObject({ note: 50, instrument: 1 });
    const where = song.patterns.flatMap((p, pi) => p.channels.flatMap((c, ci) => c.rows.flatMap((cell, r) => (ci > 0 && cell.note >= 13 && cell.note < 96 && cell.instrument ? [{ pi, ci, r, note: cell.note }] : []))));
    let accepted = 0;
    const sample = where.filter((_, i) => i % Math.ceil(where.length / 200) === 0);
    for (const w of sample) if (refusal(file, w.pi, w.ci, w.r, { note: w.note + 1 }) === null) accepted++;
    console.log(`[dmf] ${path.basename(name)}: ${accepted} of ${sample.length} sampled notes can be moved a semitone`);
    expect(accepted).toBeGreaterThan(0);
  });

  it.each(SONGS)('%s: the grid names the notes, instruments and samples libopenmpt reads', async (name) => {
    shimOpenMptScriptTag();
    const { parseWithOpenMPT } = await import('@lib/import/wasm/OpenMPTConverter');
    const file = new Uint8Array(readFileSync(name));
    const ours = parse(file);
    const theirs = await parseWithOpenMPT(file.buffer.slice(0) as ArrayBuffer, 'song.dmf');
    let notes = 0;
    const wrong: string[] = [];
    let addedCuts = 0;
    theirs.songPositions.forEach((pos, i) => {
      const mine = ours.patterns[i];
      if (!mine) return;
      const tracks = trackCount(file, i);
      theirs.patterns[pos].channels.forEach((c, ci) => c.rows.forEach((cell, r) => {
        const own = mine.channels[ci]?.rows[r];
        if (!own || (!cell.note && !own.note)) return;
        // libopenmpt adds a cut on row 0 of every track the pattern does not have (Load_dmf.cpp:334-339); the file holds no such cell
        if (r === 0 && ci > tracks && cell.note === 97 && !own.note) { addedCuts++; return; }
        notes++;
        if (own.note !== cell.note || own.instrument !== cell.instrument) wrong.push(`${at(i, ci, r)} ours ${own.note}/${own.instrument} libopenmpt ${cell.note}/${cell.instrument}`);
      }));
    });
    const rates = ours.instruments.map((x) => x.sample?.sampleRate), theirRates = theirs.instruments.map((x) => x.sample?.sampleRate);
    console.log(`[dmf] ${path.basename(name)}: ${notes} note cells, ${wrong.length} differ ${wrong.slice(0, 5).join(' | ')}, ${addedCuts} cuts added by libopenmpt`);
    expect(notes).toBeGreaterThan(100);
    expect(wrong).toEqual([]);
    rates.forEach((rate, i) => { if (rate && theirRates[i]) expect(rate).toBe(theirRates[i]); });
  });
});

/**
 * A2M-WRITER: an Adlib Tracker II song exports to its own file. Unedited: byte-identical to the loaded file.
 * Edited (note, instrument, effect, volume, order): the re-imported grid shows the edit and nothing else moved.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '@/lib/import/formats/AdPlugWasmExtractor';
import { exportNativeSong } from '../nativeExportRouter';
import { exportA2m, type CreateA2mEdit } from '../A2mExporter';
import { adplugLoadArgs } from '../CmfExporter';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const root = path.resolve(__dirname, '../../../..');
const dir = path.join(root, 'public/data/songs/ad-lib/AdLib Tracker 2');
// v1 (sixpack, 9 channels) and v5 (sixpack, 18 channels) songs, small and large pattern counts
const SONGS = ['Nula/kulje.a2m', 'Nula/super mario.a2m', 'Subz3ro/class05.a2m', 'Nula/fresh.a2m', 'Malfunction/little boring trance.a2m', 'DJ Speedstar/come to dance.a2m'];

const create: CreateA2mEdit = async () => (await import('../../../../public/a2m/A2mEdit.js')).default({
  locateFile: (f: string) => path.join(root, 'public/a2m', f),
});

function bytes(p: string): ArrayBuffer {
  const b = readFileSync(p);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

async function load(data: ArrayBuffer, name: string): Promise<TrackerSong> {
  const song = await extractAdPlugPatterns(data, name);
  if (!song) throw new Error(`${name} did not import`);
  return song as TrackerSong;
}

describe('A2M writer', () => {
  beforeAll(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      const file = path.join(root, 'public', url.split('?')[0]);
      const type = file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript';
      return new Response(readFileSync(file), { headers: { 'Content-Type': type } });
    });
  });
  afterAll(() => { invalidateAdPlugModule(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each(SONGS)('unedited %s exports byte-identical', async (rel) => {
    const data = bytes(path.join(dir, rel));
    const out = await exportA2m(await load(data, path.basename(rel)), create);
    expect(out.warnings).toEqual([]);
    expect(Buffer.from(out.data).equals(Buffer.from(new Uint8Array(data)))).toBe(true);
  }, 60_000);

  // v1-4 have no file effect that loads as set-volume, so the volume column is only writable in v5-8
  it.each([['Nula/kulje.a2m', false], ['Nula/fresh.a2m', true]] as const)('edits in %s survive export and re-import', async (rel, volWritable) => {
    const name = path.basename(rel);
    const song = await load(bytes(path.join(dir, rel)), name);
    const p = song.songPositions[0];
    const cell = song.patterns[p].channels[1].rows[5];
    Object.assign(cell, { note: 37, instrument: 2, effTyp: 1, eff: 0x23, volume: 0 });
    const volCell = song.patterns[p].channels[2].rows[7];
    Object.assign(volCell, { note: 49, instrument: 1, effTyp: 0, eff: 0, volume: volWritable ? 0x30 : 0 });
    song.songPositions = [...song.songPositions, p];

    const out = await exportA2m(song, create);
    expect(out.warnings).toEqual([]);
    const back = await load(out.data.buffer.slice(0) as ArrayBuffer, name);
    const got = back.patterns[p].channels[1].rows[5];
    expect([got.note, got.instrument, got.effTyp, got.eff]).toEqual([37, 2, 1, 0x23]);
    const vol = back.patterns[p].channels[2].rows[7];
    expect([vol.note, vol.instrument, vol.effTyp, vol.eff]).toEqual([49, 1, volWritable ? 12 : 0, volWritable ? 0x20 : 0]);
    expect(back.songPositions).toEqual(song.songPositions);
    // every other cell is as loaded
    const orig = await load(bytes(path.join(dir, rel)), name);
    let moved = 0;
    orig.patterns.forEach((pat, pi) => pat.channels.forEach((ch, c) => ch.rows.forEach((row, r) => {
      if (pi === p && ((c === 1 && r === 5) || (c === 2 && r === 7))) return;
      const b = back.patterns[pi].channels[c].rows[r];
      if (row.note !== b.note || row.effTyp !== b.effTyp || row.eff !== b.eff) moved++;
    })));
    expect(moved).toBe(0);
  }, 60_000);

  it.each(['Nula/kulje.a2m', 'Nula/fresh.a2m'])('AdPlug is given %s with its edits at the next play', async (rel) => {
    const data = bytes(path.join(dir, rel)), name = path.basename(rel);
    const song = await load(data, name);
    const played = async (): Promise<ArrayBuffer> => (await adplugLoadArgs(song, song.adplugFileData!))[0];
    expect(Buffer.from(await played()).equals(Buffer.from(data)), 'unedited: the loaded bytes').toBe(true);
    const p = song.songPositions[0];
    Object.assign(song.patterns[p].channels[1].rows[5], { note: 37, instrument: 2 });
    song.songPositions = [...song.songPositions, p];
    const back = await load(await played(), name);
    expect(back.patterns[p].channels[1].rows[5]).toMatchObject({ note: 37, instrument: 2 });
    expect(back.songPositions).toEqual(song.songPositions);
  }, 60_000);

  it('the native export router writes an edited .a2m', async () => {
    const name = 'kulje.a2m';
    const song = await load(bytes(path.join(dir, 'Nula', name)), name);
    const p = song.songPositions[0];
    Object.assign(song.patterns[p].channels[1].rows[5], { note: 37, instrument: 2 });
    const out = await exportNativeSong(song);
    expect(out?.filename).toMatch(/\.a2m$/);
    const back = await load(out!.data.buffer.slice(0) as ArrayBuffer, name);
    const got = back.patterns[p].channels[1].rows[5];
    expect([got.note, got.instrument]).toEqual([37, 2]);
  }, 60_000);
});

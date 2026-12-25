/**
 * A2M-WRITER: an Adlib Tracker II song exports to its own file. Unedited: byte-identical to the loaded file.
 * Edited (note, instrument, effect, volume, order): the re-imported grid shows the edit and nothing else moved.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { extractAdPlugPatterns, invalidateAdPlugModule } from '@/lib/import/formats/AdPlugWasmExtractor';
import { exportNativeSong } from '../nativeExportRouter';
import { a2mCellRefusal, exportA2m, writeA2m, type CreateA2mEdit } from '../A2mExporter';
import type { TrackerCell } from '@/types';
import { playerCells } from '@/lib/import/formats/__tests__/adplugPlayerCells';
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

  it.each(['Nula/kulje.a2m', 'Nula/fresh.a2m'])('edits in %s survive export and re-import', async (rel) => {
    const name = path.basename(rel);
    const song = await load(bytes(path.join(dir, rel)), name);
    const p = song.songPositions[0];
    const cell = song.patterns[p].channels[1].rows[5];
    Object.assign(cell, { note: 37, instrument: 2, effTyp: 1, eff: 0x23, volume: 0 });
    const volCell = song.patterns[p].channels[2].rows[7];
    Object.assign(volCell, { note: 49, instrument: 1, effTyp: 0, eff: 0, volume: 0x30 });
    Object.assign(song.patterns[p].channels[3].rows[9], { note: 40, instrument: 1, effTyp: 0, eff: 0x47, volume: 0 });
    song.songPositions = [...song.songPositions, p];

    const out = await exportA2m(song, create);
    expect(out.warnings).toEqual([]);
    const back = await load(out.data.buffer.slice(0) as ArrayBuffer, name);
    const got = back.patterns[p].channels[1].rows[5];
    expect([got.note, got.instrument, got.effTyp, got.eff]).toEqual([37, 2, 1, 0x23]);
    const vol = back.patterns[p].channels[2].rows[7];
    expect([vol.note, vol.instrument, vol.effTyp, vol.eff]).toEqual([49, 1, 12, 0x20]);
    // What the player itself reads: 17 sets the volume (protrack.cpp:371), 0 with a value is the arpeggio (protrack.cpp:119).
    const at = await playerCells(out.data.slice().buffer as ArrayBuffer, name);
    expect(at(p, 2, 7)).toEqual({ command: 17, param: 0x20 });
    expect(at(p, 3, 9)).toEqual({ command: 0, param: 0x47 });
    expect(back.songPositions).toEqual(song.songPositions);
    // every other cell is as loaded
    const orig = await load(bytes(path.join(dir, rel)), name);
    let moved = 0;
    orig.patterns.forEach((pat, pi) => pat.channels.forEach((ch, c) => ch.rows.forEach((row, r) => {
      if (pi === p && ((c === 1 && r === 5) || (c === 2 && r === 7) || (c === 3 && r === 9))) return;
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

  // Versions 4 and 8 are the unpacked forms of 1 and 5; the writer makes them from an edited song.
  const songOfVersion = async (version: number): Promise<TrackerSong> => {
    const name = version < 5 ? 'kulje.a2m' : 'fresh.a2m';
    const song = await load(bytes(path.join(dir, 'Nula', name)), name);
    if (version === 1 || version === 5) return song;
    song.songPositions = [...song.songPositions, song.songPositions[0]];
    const out = (await writeA2m(song, create)).bytes;
    expect(out[14]).toBe(version);
    return load(out.slice().buffer as ArrayBuffer, name);
  };

  it.each([1, 4, 5, 8])('version %i: the edit gate refuses exactly the cells the writer cannot store', async (version) => {
    const song = await songOfVersion(version);
    const file = song.adplugFileData!;
    const empty: TrackerCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
    const typed: Array<Partial<TrackerCell>> = [];
    // The shared effects and the player's own commands (adplugEffectGlyphs.ts).
    for (const effTyp of [...Array.from({ length: 36 }, (_, i) => i), ...Array.from({ length: 32 }, (_, i) => 0x800 + i)]) for (let eff = 0; eff < 256; eff++) typed.push({ effTyp, eff });
    for (let v = 0; v < 256; v++) typed.push({ note: v }, { instrument: v }, { volume: v }, { eff2: v }, { effTyp2: v }, { volume: v, effTyp: 1, eff: 2 });

    // Every place without a stored event, one typed cell each. The accepted set must lose nothing, the refused set must lose every cell.
    const channels = version >= 5 ? 18 : 9;
    const places: Array<[number, number, number]> = [];
    song.patterns.forEach((pat, p) => pat.channels.slice(0, channels).forEach((ch, c) => ch.rows.forEach((cell, r) => {
      if (!cell.note && !cell.instrument && !cell.effTyp && !cell.eff) places.push([p, c, r]);
    })));
    const lossyOf = async (cells: Array<Partial<TrackerCell>>): Promise<number> => {
      let lossy = 0;
      for (let from = 0; from < cells.length; from += places.length) {
        const patterns = structuredClone(song.patterns);
        cells.slice(from, from + places.length).forEach((t, i) => { const [p, c, r] = places[i]; patterns[p].channels[c].rows[r] = { ...empty, ...t }; });
        lossy += (await writeA2m({ ...song, patterns }, create)).lossy;
      }
      return lossy;
    };
    const refused = typed.filter((t) => a2mCellRefusal(file, { ...empty, ...t }, empty));
    const accepted = typed.filter((t) => !refused.includes(t));
    expect(await lossyOf(accepted)).toBe(0);
    expect(refused.length).toBeGreaterThan(0);
    expect(await lossyOf(refused)).toBe(refused.length);
  }, 120_000);

  it.each([1, 4, 5, 8])('version %i: a volume on every loaded cell is refused where the writer has no free effect slot', async (version) => {
    const song = await songOfVersion(version);
    const file = song.adplugFileData!, channels = version >= 5 ? 18 : 9;
    let refused = 0;
    const patterns = structuredClone(song.patterns);
    patterns.forEach((pat) => pat.channels.slice(0, channels).forEach((ch) => ch.rows.forEach((was, r) => {
      const cell = { ...was, volume: 0x30 };
      if (a2mCellRefusal(file, cell, was)) refused++;
      ch.rows[r] = cell;
    })));
    expect((await writeA2m({ ...song, patterns }, create)).lossy).toBe(refused);
    expect(refused).toBeGreaterThan(0);
  }, 60_000);
});

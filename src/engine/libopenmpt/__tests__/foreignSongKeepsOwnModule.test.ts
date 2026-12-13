// @vitest-environment node
/**
 * Row 1191: a song reaching the tracker store while the edit bridge still
 * holds the previous song's module. Restored sessions, projects, revisions,
 * tabs and syncs go through applySong, which loads the patterns before
 * adoptStoredLibopenmptModule re-adopts the bytes; every OpenMPT import names
 * its patterns pat-0, pat-1, ..., so the bridge's "shares no pattern id" guard
 * passed, and the structure sync reshaped song A's module (A's cells, edits
 * included) to song B's shape, interleaved with B's adopt.
 *
 * Real soundlib wasm, real songs.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as bridge from '../OpenMPTEditBridge';
import { parseWithOpenMPT, adoptOpenMPTModule } from '@lib/import/wasm/OpenMPTConverter';
import type { TrackerCell } from '@typedefs/tracker';

const read = (path: string): ArrayBuffer => {
  const f = readFileSync(path);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) as ArrayBuffer;
};
const cellsOf = (s: { patterns: { channels: { rows: TrackerCell[] }[] }[] }) =>
  s.patterns.map(p => p.channels.map(c => c.rows.map(r => [r.note, r.instrument, r.effTyp, r.eff].join())));

describe('a song loaded while the bridge holds another song keeps its own module', () => {
  it('the structure sync of song B never reshapes song A\'s module', async () => {
    bridge.reset();
    const a = await parseWithOpenMPT(read('public/data/songs/mod/a sleep so deep.mod'), 'a sleep so deep.mod');
    expect(bridge.isActive()).toBe(true);
    const aEdit = { ...a.patterns[0].channels[0].rows[0], note: 37, instrument: 1 };
    await bridge.syncCellEdit(0, 0, 0, aEdit, aEdit);

    // Song B as a restored session holds it: parsed beside the tracker song, bridge untouched.
    const b = await parseWithOpenMPT(read('public/data/songs/xm/flo boarding - level 1.xm'), 'flo boarding - level 1.xm', true);
    expect(bridge.getFormat()).toBe('mod');
    expect(b.patterns.some(p => a.patterns.some(q => q.id === p.id))).toBe(true); // the colliding ids

    // applySong: release the outgoing module, the store takes B's patterns (its subscriber syncs), then adopt.
    bridge.releaseUnlessOwns(b.libopenmptFileData);
    // applySong awaits a lot between the two (editor mode, extras, warm-up): the sync lands first.
    expect(await bridge.syncSongStructure({ numChannels: b.numChannels, patterns: b.patterns, songPositions: b.songPositions })).toBe(false);
    expect(bridge.isActive()).toBe(false); // a song whose bytes the bridge does not hold has no bridge until adopted
    expect(await adoptOpenMPTModule(b)).toBe(true);

    const bEdit = { ...b.patterns[0].channels[1].rows[2], note: 49, instrument: 2 };
    await bridge.syncCellEdit(0, 1, 2, bEdit, bEdit);
    const saved = await bridge.serialize();
    expect(saved).not.toBeNull();
    const back = await parseWithOpenMPT(saved!, 'back.xm', true);

    const want = cellsOf(b);
    want[0][1][2] = [49, 2, bEdit.effTyp, bEdit.eff].join();
    expect(back.numChannels).toBe(b.numChannels);
    expect(back.patterns.map(p => p.length)).toEqual(b.patterns.map(p => p.length));
    expect(cellsOf(back)).toEqual(want);
    expect(back.songPositions).toEqual(b.songPositions);
  }, 60000);

  it('a song change while a DJ deck parses still releases song A\'s module', async () => {
    bridge.reset();
    const a = await parseWithOpenMPT(read('public/data/songs/mod/a sleep so deep.mod'), 'a sleep so deep.mod');
    expect(bridge.isActive()).toBe(true);
    const b = await parseWithOpenMPT(read('public/data/songs/xm/flo boarding - level 1.xm'), 'flo boarding - level 1.xm', true);
    expect(b.patterns.some(p => a.patterns.some(q => q.id === p.id))).toBe(true);

    // applySong runs beside a deck parse (isolateForeignLoad): reset() is a no-op in there, the release must not be.
    await bridge.isolateForeignLoad(async () => {
      bridge.releaseUnlessOwns(b.libopenmptFileData);
      expect(bridge.isActive()).toBe(false);
    });
    expect(bridge.isActive()).toBe(false); // the deck's restore does not bring song A back
    expect(await bridge.syncSongStructure({ numChannels: b.numChannels, patterns: b.patterns, songPositions: b.songPositions })).toBe(false);
    expect(await adoptOpenMPTModule(b)).toBe(true);
    const back = await parseWithOpenMPT((await bridge.serialize())!, 'back.xm', true);
    expect(back.numChannels).toBe(b.numChannels);
    expect(cellsOf(back)).toEqual(cellsOf(b));
    expect(back.songPositions).toEqual(b.songPositions);
  }, 60000);
});

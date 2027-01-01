/**
 * A press on a block of the TFMX arrangement only selected its pattern (row TFMX-TIME-AXIS-BUILD, point c). It now
 * also puts the cursor where the block starts, and that place is read from the song walk and the grid's own row
 * ticks: the grid pattern of the played line the block starts in (of its own pass, in a song where a line has one
 * grid pattern per pass) and the last row that starts at or before the block's tick.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { walkTfmxSong } from '../tfmxSongWalk';
import { tfmxGridPlaceOfTick, tfmxVisitAtTick } from '../tfmxTimeAxis';

const load = (name: string) => {
  const file = readFileSync(resolve(process.cwd(), 'public/data/songs/tfmx', name));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
  const native = parseTFMXFile(bytes.slice(0), name).tfmxNative!;
  return { native, walk: walkTfmxSong(new Uint8Array(bytes), native) };
};

describe('the grid place of a TFMX arrangement block', () => {
  it.each(['mdat.monkey island', 'mdat.hbtitle', 'mdat.masterblazer race', 'mdat.turrican 2 level 0-intro'])('%s: every block starts in the row its tick is in', (name) => {
    const { native, walk } = load(name);
    const blocks = walk.blocks.filter((b) => b.ticks > 0 && b.tick < walk.ticks);
    expect(blocks.length).toBeGreaterThan(0);
    let later = 0;
    for (const b of blocks) {
      const place = tfmxGridPlaceOfTick(walk, native, b.tick)!;
      expect(place, `block at tick ${b.tick}`).toBeDefined();
      const at = tfmxVisitAtTick(walk, b.tick)!;
      // the grid pattern shows the trackstep line the block starts in, and the pass it starts in
      expect(native.gridSteps[place.position]).toBe(walk.visits[at.visit].step);
      if (native.gridPasses) expect(native.gridPasses[at.visit].pattern).toBe(place.position);
      // the row starts at or before the block's tick, and the next row after it
      const rows = native.gridRowTicks[place.position];
      expect(rows[place.row]).toBeLessThanOrEqual(at.tick);
      if (place.row + 1 < rows.length) expect(rows[place.row + 1]).toBeGreaterThan(at.tick);
      if (place.position > 0 || place.row > 0) later++;
    }
    // not every block starts with the song
    expect(later).toBeGreaterThan(0);
  });

  it('gives no place for a tick the song never plays', () => {
    const { native, walk } = load('mdat.hbtitle');
    expect(tfmxGridPlaceOfTick(walk, native, walk.ticks + 1)).toBeUndefined();
    expect(tfmxGridPlaceOfTick(walk, native, -1)).toBeUndefined();
  });
});

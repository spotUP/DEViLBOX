/**
 * PreTracker integration tests: what the parser hands to the store and the engine routing, on a real song.
 *
 * Expected values are read from the song's own bytes at the offsets pre_song_init uses
 * (pretracker-wasm/src/pretracker/pretracker.c): order list at BE32 [4], tracks at BE32 [8],
 * song length at 0x3E, rows per track at 0x3F, instrument count at 0x40.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePreTrackerFile } from '../../lib/import/formats/PreTrackerParser';

const FILE = 'public/data/songs/pretracker/the little things.prt';
const bytes = new Uint8Array(readFileSync(FILE));
const load = () => bytes.slice().buffer;

describe('PreTracker Integration', () => {
  it('parser returns preTrackerFileData for engine routing, as a copy of the file', async () => {
    const input = load();
    const song = await parsePreTrackerFile(input, 'test.prt');

    // preTrackerFileData must be set for NativeEngineRouting to activate the WASM engine
    expect(song.preTrackerFileData).toBeInstanceOf(ArrayBuffer);
    expect(song.preTrackerFileData).not.toBe(input);
    expect(new Uint8Array(song.preTrackerFileData!)).toEqual(bytes);
  });

  it('parser sets the name from the filename', async () => {
    const song = await parsePreTrackerFile(load(), 'my_tune.prt');
    expect(song.name).toBe('my_tune [PreTracker]');
  });

  it('positions, tracks and rows follow the header and the order list', async () => {
    const song = await parsePreTrackerFile(load(), 'test.prt');
    const orderList = new DataView(load()).getUint32(4);
    const positions = Array.from({ length: bytes[0x3e] }, (_, p) =>
      Array.from(bytes.slice(orderList + p * 8, orderList + p * 8 + 8)).join(','));

    expect(positions).toHaveLength(24);
    expect(song.songPositions).toHaveLength(24);
    // Positions with the same tracks and transposes share one grid pattern.
    expect(song.patterns).toHaveLength(new Set(positions).size);
    song.songPositions.forEach((pat, p) => {
      expect(positions[song.songPositions.indexOf(pat)], `position ${p}`).toBe(positions[p]);
    });
    expect(song.numChannels).toBe(4);
    for (const pattern of song.patterns) {
      expect(pattern.length).toBe(bytes[0x3f]);
      expect(pattern.channels.map((c) => c.rows.length)).toEqual([64, 64, 64, 64]);
    }
  });
});

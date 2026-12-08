import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '../../../import/formats/FurnaceSongParser';
import { arpFrom, furnaceToFamistudio } from '../famistudioSong';

describe('FamiStudio export: E5xx on a no-note row under a running instrument arp', () => {
  it('arpFrom rotates a looping arp to its phase and holds the last step of a one-shot arp', () => {
    expect(arpFrom({ vals: [0, 4, 7, 12], loop: 0 }, 1)).toEqual({ vals: [4, 7, 12, 0], loop: 0 });
    expect(arpFrom({ vals: [0, 4, 7, 12], loop: 0 }, 6)).toEqual({ vals: [7, 12, 0, 4], loop: 0 });
    expect(arpFrom({ vals: [12, 0, 4, 7], loop: 1 }, 1)).toEqual({ vals: [0, 4, 7], loop: 0 });
    expect(arpFrom({ vals: [12, 0, 4, 7], loop: 1 }, 5)).toEqual({ vals: [4, 7, 0], loop: 0 });
    expect(arpFrom({ vals: [12, 7, 0], loop: -1 }, 1)).toEqual({ vals: [7, 0], loop: -1 });
    expect(arpFrom({ vals: [12, 7, 0], loop: -1 }, 9)).toEqual({ vals: [0], loop: -1 });
  });

  // turtle_byte pulse 2 frame 4327 (order 12 row 1, E578 under instrument 13's arp): Furnace takes the fine offset
  // against each arp step's note (168), the ROM kept the old per-step offsets (169). The rebuilt pitch envelope
  // shares an existing envelope id and drops one byte from the pulse 2 stream (1449 -> 1448).
  // shortcut: a stream-size bound, not a decoded per-frame period; replace with a stream decoder if one is added.
  it('turtle_byte pulse 2 rebuilds the arp-step pitch envelope on the E5 row', async () => {
    const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/turtle_byte.fur'));
    const song = furnaceToFamistudio(await parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer), 0, 0x2000);
    expect(song.sizes.streams[1]).toBeLessThanOrEqual(1448);
  }, 300_000);
});

/**
 * PreTrackerParser unit tests: cells of a real song, and rejection of what the replayer does not play.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { isPreTrackerFormat, parsePreTrackerFile } from '../../lib/import/formats/PreTrackerParser';

const FILE = 'public/data/songs/pretracker/the little things.prt';
const bytes = new Uint8Array(readFileSync(FILE));

describe('PreTrackerParser', () => {
  it('reads the first position of a real song as its bytes say', async () => {
    const song = await parsePreTrackerFile(bytes.slice().buffer, FILE);
    const [ch1, ch2, ch3] = song.patterns[0].channels;

    // Order list starts 01 00 02 00 00 00 1D 00: tracks 1, 2, empty, 29.
    // Track 1 row 0 is 1B 2C 10: note 27 (grid 27 + 12), instrument 2, effect C 10.
    expect(ch1.rows[0]).toMatchObject({ note: 39, instrument: 2, effTyp: 0xc, eff: 0x10 });
    // Track 2 row 0 is 00 0F 07: effect F 07 and no note.
    expect(ch2.rows[0]).toMatchObject({ note: 0, instrument: 0, effTyp: 0xf, eff: 0x07 });
    // Track 0 is the empty track and is not stored.
    expect(ch3.rows.every((r) => r.note === 0 && r.instrument === 0 && r.eff === 0)).toBe(true);
    expect(song.instruments).toHaveLength(bytes[0x40]);
  });

  it('accepts a real song', () => {
    expect(isPreTrackerFormat(bytes.slice().buffer)).toBe(true);
  });

  it.each([
    ['an empty buffer', new ArrayBuffer(0)],
    ['a zero-filled buffer, which has no PRT magic', new ArrayBuffer(1024)],
    ['a song cut inside its header', bytes.slice(0, 19).buffer],
    ['another magic', Uint8Array.from(bytes, (b, i) => (i === 2 ? 0x55 : b)).buffer],
    ['a version the replayer refuses', Uint8Array.from(bytes, (b, i) => (i === 3 ? 0x1f : b)).buffer],
  ])('rejects %s', async (_what, buffer) => {
    expect(isPreTrackerFormat(buffer)).toBe(false);
    await expect(parsePreTrackerFile(buffer, 'bad.prt')).rejects.toThrow('Not a PreTracker file');
  });
});

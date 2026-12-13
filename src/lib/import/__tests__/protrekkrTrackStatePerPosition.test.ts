/**
 * ProTrekkr switches tracks off per song position (Chan_Active_State), not per pattern. The parser puts that
 * state in the song's position table, so the order view can show which tracks are off at each position.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';

describe('ProTrekkr per-position track state', () => {
  it('devenirunpoulet.ptk has tracks that are off at some positions and on at others', async () => {
    const b = readFileSync(join(process.cwd(), 'public/data/songs/protrekkr/devenirunpoulet.ptk'));
    const song = await parseProTrekkrFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, 'devenirunpoulet.ptk');
    const table = song.positionTable;
    expect(table?.followsSongPosition).toBe(true);
    expect(table?.voices).toHaveLength(song.numChannels);
    for (const voice of table?.voices ?? []) expect(voice.rows).toHaveLength(song.songPositions.length);
    const states = (table?.voices ?? []).map((v) => v.rows.map((r) => r[0]));
    expect(states.flat()).toContain('Off');
    // the same track changes state between positions: the state is per position
    expect(states.some((s) => s.includes('Off') && s.includes('On'))).toBe(true);
  });
});

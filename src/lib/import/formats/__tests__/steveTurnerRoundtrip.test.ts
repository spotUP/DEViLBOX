/**
 * Regression: Steve Turner (.jpo) pattern data is a set of variable-length
 * command BLOCKS addressed via the OFFTBL (pattern index → signed offset).
 * Blocks are shared across channels/positions, so the parser previously used
 * placeholder addresses + fabricated sizes and the harness measured 0.0000.
 *
 * Fixed with the structural raw-block carrier: each DISTINCT block (deduped by
 * its REAL file offset, sized by scanning to its terminator) carries its
 * original bytes + decoded baseline rows, re-emitted verbatim when unedited
 * (byte-exact) and re-packed on edit. See variableBlockCarrier.testkit.ts for
 * the asserted invariants; on revert of the carrier assertion 1 fails.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { exportSteveTurner } from '@/lib/export/SteveTurnerExporter';
import { parseSteveTurnerFile } from '../SteveTurnerParser';
import { describeVariableBlockCarrier } from './variableBlockCarrier.testkit';

function parse(buffer: ArrayBuffer, filename: string): TrackerSong {
  return parseSteveTurnerFile(buffer, filename);
}

describeVariableBlockCarrier('steveTurner', parse);

describe('a Steve Turner $FE pause takes its duration, as in the player', () => {
  // Read as "no time", every note after the pause sat too early in the grid.
  it.each(['paradroid90.jpo', 'offroad.jpo', 'rainbow islands.jpo'])('%s: a note typed on a paused row is written and read back there', async (name) => {
    const file = readFileSync(resolve(__dirname, '../../../../../public/data/songs/steve-turner', name));
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const song = parse(buffer, name);
    // The first block with a pause, and the row it falls on, walked as steveturner.c parse_data_stream walks it.
    let at: { pattern: number; channel: number; row: number } | null = null;
    for (const e of song.uadeVariableLayout!.steveTurnerBlocks!.entries) {
      let dur = e.durIn, row = 0;
      for (let p = e.start; at === null; p++) {
        const b = file[p]!;
        if (b === 0xfe) at = { pattern: e.pattern, channel: e.channel, row };
        else if (b >= 0xf9) break;
        else if (b >= 0x80 && b <= 0xaf) dur = b - 0x7f;
        else if (b <= 0xcf) row += dur;
      }
      if (at) break;
    }
    expect(at, 'a block with a pause').not.toBeNull();
    const cells = (s: TrackerSong) => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => r.note)));
    const want = cells(song);
    setGridBaseline(baselineOf(song.patterns));
    const { pattern, channel, row } = at!;
    const cell = song.patterns[pattern]!.channels[channel]!.rows[row]!;
    expect(cell.note, 'the paused row is empty').toBe(0);
    song.patterns[pattern]!.channels[channel]!.rows[row] = { ...cell, note: 40 };
    want[pattern]![channel]![row] = 40;
    const { data, warnings } = await exportSteveTurner(song);
    expect(warnings).toEqual([]);
    const got = cells(parse(await data.arrayBuffer(), name));
    expect(got[pattern]![channel]).toEqual(want[pattern]![channel]);
    expect(got.length).toBe(want.length);
  });
});

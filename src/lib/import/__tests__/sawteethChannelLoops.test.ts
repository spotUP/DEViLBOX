/**
 * Sawteeth per-channel loops. The engine (sawteeth-wasm/src/sawteeth.c: seq_count > r_loop -> l_loop) loops every
 * channel lLoop..rLoop on its own. okolaNUKE.st has equal loops and lLoop 0 on every channel (no real song in the
 * corpus differs), so its loop points are patched: channels 0 and 1 get different intros, so their loop lengths differ too
 * (okolaNUKE is version 1000: lLoop is stored, rLoop is always len - 1).
 * The grid must show what the engine plays on every channel past the first loop, including after the grid wraps
 * to restartPosition, and the unedited song must still export byte-exact.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSawteethFile, type SawteethStored } from '../formats/SawteethParser';
import { exportSawteeth } from '@/lib/export/SawteethExporter';

const original = new Uint8Array(readFileSync(resolve(process.cwd(), 'public/data/songs/sawteeth/okolaNUKE.st')));

/** Byte offset of each channel's lLoop field (file version 910..1199: lLoop stored, rLoop = len - 1). */
function lLoopOffsets(b: Uint8Array): number[] {
  const version = (b[4] << 8) | b[5];
  expect(version).toBeGreaterThanOrEqual(910);
  expect(version).toBeLessThan(1200);
  let off = 9; // SWTD, version, spsPal, channel count
  const out: number[] = [];
  for (let ch = 0; ch < b[8]; ch++) {
    const len = (b[off + 2] << 8) | b[off + 3];
    out.push(off + 4);
    off += 6 + 3 * len;
  }
  return out;
}

const patched = original.slice();
const offs = lLoopOffsets(patched);
const put16 = (at: number, v: number) => { patched[at] = v >> 8; patched[at + 1] = v & 0xff; };
// Loop rows (rowTicks 3): channels 0 and 1 loop 64 rows after a 528-row intro, channels 2 and 3 loop all 592 rows.
// Before the fix the grid wrapped every channel to row 0 at row 592, while the engine replayed step 9 / 27.
// Realign: restart 576 (intro rounded to a pattern), cycle lcm(64, 592) = 2368, grid 2944 rows.
put16(offs[0], 9); // channel 0: steps 0..8 once, then 9..12 forever
put16(offs[1], 27); // channel 1: steps 0..26 once, then 27..30 forever

/** Engine model: the (part, part row) that starts at each tick on one channel, for the first `ticks` ticks. */
function engineStarts(st: SawteethStored, ch: number, ticks: number): Map<number, string> {
  const c = st.channels[ch];
  const starts = new Map<number, string>();
  let t = 0;
  let seq = 0;
  while (t < ticks) {
    const partIdx = Math.min(c.steps[seq].part, st.parts.length - 1);
    const part = st.parts[partIdx];
    for (let row = 0; row < part.len; row++) { starts.set(t, `${partIdx}:${row}`); t += part.sps; }
    seq++;
    if (seq > c.rLoop) seq = c.lLoop;
  }
  return starts;
}

describe('Sawteeth per-channel loops (okolaNUKE.st, loop points patched)', () => {
  const song = parseSawteethFile(patched, 'patched.st');
  if (!song) throw new Error('parse failed');
  const st = (song as unknown as { sawteethStored: SawteethStored }).sawteethStored;
  const source = (song as unknown as { sawteethGridSource: Array<Array<{ partIdx: number; row: number } | null>> }).sawteethGridSource;

  it('grid row timing matches the engine on every channel through two grid wraps', () => {
    const total = song.patterns.reduce((n, p) => n + p.length, 0);
    const restartRow = song.restartPosition * 64;
    expect([restartRow, total]).toEqual([576, 2944]);
    const playedRows = total + 2 * (total - restartRow);
    for (let ch = 0; ch < song.numChannels; ch++) {
      const starts = engineStarts(st, ch, playedRows * st.rowTicks);
      for (let r = 0; r < playedRows; r++) {
        const gridRow = r < total ? r : restartRow + ((r - total) % (total - restartRow));
        const src = source[ch][gridRow];
        expect(src ? `${src.partIdx}:${src.row}` : null, `ch ${ch} row ${r}`).toBe(starts.get(r * st.rowTicks) ?? null);
      }
    }
  });

  it('unedited song exports byte-exact', async () => {
    const { data, warnings } = await exportSawteeth(song);
    expect(warnings).toEqual([]);
    expect(new Uint8Array(await data.arrayBuffer())).toEqual(patched);
  });

  it('a note edit on an unrolled copy past the first pass writes back to the stored step every copy shows', async () => {
    const copy = parseSawteethFile(patched, 'patched.st');
    if (!copy) throw new Error('parse failed');
    const grid = (copy as unknown as { sawteethGridSource: Array<Array<{ partIdx: number; row: number } | null>> }).sawteethGridSource;
    const at = (row: number) => copy.patterns[row >> 6].channels[3].rows[row & 63];
    // First note on channel 3 (loops all 592 rows), and its copy two loops later (past the old 592-row grid).
    let first = 0;
    while (first < 592 && !(at(first).note > 0)) first++;
    const later = first + 2 * 592;
    expect(first).toBeLessThan(592);
    expect(grid[3][later]).toEqual(grid[3][first]);
    const cell = at(later);
    cell.note = cell.note === 40 ? 41 : 40;
    const { data, warnings } = await exportSawteeth(copy);
    expect(warnings).toEqual([]);
    const back = parseSawteethFile(new Uint8Array(await data.arrayBuffer()), 'back.st');
    if (!back) throw new Error('reparse failed');
    for (const row of [first, later]) expect(back.patterns[row >> 6].channels[3].rows[row & 63].note).toBe(cell.note);
  });
});

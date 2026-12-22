/**
 * Paul Summers (.snk): the grid is read from the voice command streams of one tune (paulSummersGrid.ts).
 * Real song: everton_fc_-_jingles.snk.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parsePaulSummersFile, isPaulSummersFormat } from '../PaulSummersParser';
import type { TrackerCell } from '@/types';
import { exportPaulSummers } from '@/lib/export/PaulSummersExporter';
import { encodeVariableBlock } from '@/engine/uade/UADEPatternEncoder';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { PS_FX } from '../commandStreamEffectGlyphs';
import { buildPaulSummersGrid, PAUL_SUMMERS_ROWS_PER_PATTERN } from '../paulSummersGrid';

const FIXTURE = resolve(__dirname, '../../../../../public/data/songs/paul-summers/everton_fc_-_jingles.snk');

async function load(tune = 0) {
  const b = readFileSync(FIXTURE);
  const ab = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  return { raw: new Uint8Array(ab), song: await parsePaulSummersFile(ab, 'everton_fc_-_jingles.snk', tune) };
}

describe('Paul Summers command-stream grid', () => {
  it('detects the real module and rejects junk', async () => {
    expect(isPaulSummersFormat((await load()).raw)).toBe(true);
    expect(isPaulSummersFormat(new Uint8Array(4096))).toBe(false);
  });

  it('shows real notes on the tick grid', async () => {
    const { raw } = await load();
    const grid = buildPaulSummersGrid(raw, 'x.snk')!;
    expect(grid.placements.length).toBeGreaterThan(20);
    expect(grid.patterns.length).toBe(Math.ceil(grid.ticks / PAUL_SUMMERS_ROWS_PER_PATTERN));
    for (const pl of grid.placements) {
      expect(pl.note).toBeGreaterThanOrEqual(1);
      expect(pl.note).toBeLessThanOrEqual(NOTE_OFF_VALUE);
    }
    // Every placement is a cell on the grid, and so is the End of each of the four voices.
    const notes = grid.patterns.reduce((n, p) => n + p.channels.reduce((m, c) => m + c.rows.filter(r => r.note > 0).length, 0), 0);
    expect(notes).toBe(grid.placements.length + 4);
    // The first voice plays the C-2 .. B-3 band the period table spans (36 = C-3 and 42 = F#-3 in this jingle).
    expect(grid.placements.find((pl) => pl.note < NOTE_OFF_VALUE)!.note).toBe(36);
  });

  it('re-encodes every stream byte-exact and exports the module unchanged', async () => {
    const { raw, song } = await load();
    const l = song.uadeVariableLayout!;
    expect(l.formatId).toBe('paulSummers');
    expect(song.uadePlayerTickGrid).toBe(true);
    l.filePatternAddrs.forEach((addr, fp) => {
      const re = encodeVariableBlock(l, fp, l.blockRows![fp], fp);
      expect(Array.from(re)).toEqual(Array.from(raw.subarray(addr, addr + l.filePatternSizes[fp])));
    });
    const out = await exportPaulSummers(song);
    expect(out.warnings).toEqual([]);
    expect(Array.from(out.data)).toEqual(Array.from(raw));
  });

  it('one changed note changes only the stored byte it is played from', async () => {
    const { raw, song } = await load();
    const nb = song.uadeVariableLayout!.noteBytes!;
    let hit = 0;
    for (const n of nb) {
      const cell = song.patterns[n.pattern].channels[n.channel].rows[n.row];
      cell.note = n.note + 1;
      const out = await exportPaulSummers(song);
      cell.note = n.note;
      if (out.warnings.length) continue;
      const diff: number[] = [];
      out.data.forEach((b, i) => { if (b !== raw[i]) diff.push(i); });
      // A byte shared by several cells moves them all, so more than one cell may read it; the file differs only there.
      expect(diff).toEqual([n.offset]);
      expect(out.data[n.offset]).toBe(raw[n.offset] + 1);
      hit++;
      break;
    }
    expect(hit).toBe(1);
  });

  it('an edit on a cell with no note is refused with a warning', async () => {
    const { raw, song } = await load();
    const nb = song.uadeVariableLayout!.noteBytes!;
    const used = new Set(nb.map(x => `${x.pattern}:${x.channel}:${x.row}`));
    let row = 0;
    while (used.has(`0:0:${row}`)) row++;
    song.patterns[0].channels[0].rows[row].note = 30;
    const out = await exportPaulSummers(song);
    expect(out.warnings.length).toBe(1);
    expect(Array.from(out.data)).toEqual(Array.from(raw));
  });

  /** Edit the first cell `pick` accepts, export, and return the bytes that changed. */
  async function editOne(pick: (note: number) => boolean, edit: (cell: TrackerCell) => void) {
    const { raw, song } = await load();
    const n = song.uadeVariableLayout!.noteBytes!.find((x) => pick(x.note))!;
    edit(song.patterns[n.pattern].channels[n.channel].rows[n.row]);
    const out = await exportPaulSummers(song);
    const diff = [...out.data.keys()].filter((i) => out.data[i] !== raw[i]);
    const back = await parsePaulSummersFile(out.data.slice().buffer, 'x.snk', 0);
    return { n, out, diff, cell: back.patterns[n.pattern].channels[n.channel].rows[n.row] };
  }

  it('a note off typed on a note is saved as a rest, and a note typed on a silent cell is saved as that note', async () => {
    const off = await editOne((n) => n < NOTE_OFF_VALUE, (c) => { c.note = NOTE_OFF_VALUE; c.instrument = 0; });
    expect(off.out.warnings).toEqual([]);
    expect(off.diff).toEqual([off.n.offset]);
    expect(off.cell.note).toBe(NOTE_OFF_VALUE);
    const on = await editOne((n) => n === NOTE_OFF_VALUE, (c) => { c.note = 36; });
    expect(on.out.warnings).toEqual([]);
    expect(on.diff).toEqual([on.n.offset]);
    expect(on.cell.note).toBe(36);
  });

  it('a changed volume is saved, a removed command is refused with a warning', async () => {
    const { raw, song } = await load();
    const cell = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).find((c) => c.effTyp2 === PS_FX.volume)!;
    cell.eff2 = 7;
    const out = await exportPaulSummers(song);
    expect(out.warnings).toEqual([]);
    expect([...out.data.keys()].filter((i) => out.data[i] !== raw[i])).toHaveLength(1);
    cell.effTyp2 = 0; cell.eff2 = 0;
    const refused = await exportPaulSummers(song);
    expect(refused.warnings).toHaveLength(1);
    expect(Array.from(refused.data)).toEqual(Array.from(raw));
  });

  it('every tune of the file has its own grid and saves unchanged', async () => {
    const lengths: number[] = [];
    for (let tune = 0; tune < 6; tune++) {
      const { raw, song } = await load(tune);
      expect(song.fileSubsongs).toMatchObject({ count: 6, current: tune });
      lengths.push(song.patterns.reduce((n, p) => n + p.length, 0));
      const out = await exportPaulSummers(song);
      expect(out.warnings).toEqual([]);
      expect(Array.from(out.data)).toEqual(Array.from(raw));
    }
    expect(new Set(lengths).size).toBeGreaterThan(3);
  });
});

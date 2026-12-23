/**
 * Owner follow-up 2026-12-17 (TFMX one row per tick): several commands of one voice on one tick share a grid row.
 * The row has one note column, so a second note of the stack was hidden, and a command of a second track (not
 * stored back to back with the row's first) could not be edited.
 *
 * Now every other note shows raw in effect columns (K note index, M macro, L volume), and the layout's
 * extraCellRuns writes the commands stored elsewhere. An unedited row writes the stored bytes back.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseTFMXFile } from '@/lib/import/formats/TFMXParser';
import { TFMX_DELAY_EFFTYP, TFMX_NOTE_EFFTYP, TFMX_MACRO_EFFTYP, TFMX_VOLUME_EFFTYP } from '@/types/tfmxNative';
import { tfmxCommandDelay } from '@/engine/tfmx/tfmxPlayPosition';
import type { TrackerCell } from '@/types';

const SLOTS = [['effTyp', 'eff'], ['effTyp2', 'eff2'], ['effTyp3', 'eff3'], ['effTyp4', 'eff4'], ['effTyp5', 'eff5'], ['effTyp6', 'eff6'], ['effTyp7', 'eff7'], ['effTyp8', 'eff8']] as const;

describe.each(['mdat.hbtitle', 'mdat.turrican_bonus', 'mdat.rocknroll'])('TFMX stacked rows (%s)', (name) => {
  const bytes = readFileSync(`public/data/songs/tfmx/${name}`);
  const buf = new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const song = parseTFMXFile(buf.slice().buffer, name);
  const layout = song.uadePatternLayout!;
  // Every stacked row: its command offsets in order (the row's first, then gridStackOffsets).
  const rows: Array<{ p: number; ch: number; row: number; offsets: number[] }> = [];
  song.tfmxNative!.gridStackOffsets?.forEach((flat, p) => {
    for (let i = 0; i + 2 < (flat?.length ?? 0); i += 3) {
      const [offset, ch, row] = [flat[i], flat[i + 1], flat[i + 2]];
      let at = rows.find((r) => r.p === p && r.ch === ch && r.row === row);
      if (!at) rows.push(at = { p, ch, row, offsets: [layout.getCellFileOffset!(p, row, ch)] });
      at.offsets.push(offset);
    }
  });
  // A row is the song's step (owner 2026-12-17) and can hold several ticks: the note column is the note that sounds
  // on the row's first tick group (the last note of the commands with the first command's delay). Every other note,
  // of that tick or a later one, shows as K/M/L.
  const delayOf = (r: { p: number; ch: number; row: number }, offset: number): number =>
    tfmxCommandDelay(song.tfmxNative!.gridDelays?.[r.p], offset, r.ch, song.tfmxNative!.gridDelayRows?.[r.p], r.row);
  const soundingOf = (r: { p: number; ch: number; row: number; offsets: number[] }): number | undefined =>
    r.offsets.filter((o) => buf[o] < 0xF0 && delayOf(r, o) === delayOf(r, r.offsets[0])).at(-1);
  const cellOf = (r: { p: number; ch: number; row: number }): TrackerCell => song.patterns[r.p].channels[r.ch].rows[r.row];
  const written = (r: { p: number; ch: number; row: number }, cell: TrackerCell): Uint8Array => {
    const out = buf.slice();
    out.set(layout.encodeCell(cell, undefined, r.ch, r.p, r.row), layout.getCellFileOffset!(r.p, r.row, r.ch));
    for (const run of layout.extraCellRuns!(r.p, r.row, r.ch, cell)) out.set(run.bytes, run.offset);
    return out;
  };

  it('an unedited stacked row writes the module bytes back', () => {
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(Buffer.compare(written(r, cellOf(r)), buf), `pattern ${r.p} column ${r.ch} row ${r.row}`).toBe(0);
  });

  it('every note of a stack but the one in the note column shows as K/M/L effect columns, raw from its bytes, and edits its own command', () => {
    let shown = 0, split = 0;
    for (const r of rows) {
      const notes = r.offsets.filter((o) => buf[o] < 0xF0);
      const cell = cellOf(r);
      const typs = SLOTS.map(([t]) => cell[t] ?? 0), pars = SLOTS.map(([, v]) => cell[v] ?? 0);
      let from = 0;
      const sounding = soundingOf(r);
      for (const o of notes.filter((n) => n !== sounding)) {
        const k = typs.indexOf(TFMX_NOTE_EFFTYP, from);
        if (k < 0 || k + 2 >= SLOTS.length) break; // more than the 8 effect columns hold
        from = k + 1;
        expect([typs[k + 1], typs[k + 2]], `pattern ${r.p} column ${r.ch} row ${r.row}`).toEqual([TFMX_MACRO_EFFTYP, TFMX_VOLUME_EFFTYP]);
        expect([pars[k], pars[k + 1], pars[k + 2]]).toEqual([buf[o] & 0x3F, buf[o + 1], buf[o + 2] >> 4]);
        shown++;
        if (o !== r.offsets[0] + 4 * r.offsets.indexOf(o)) split++;
        // Type another macro for this note: its command's macro byte changes, and no other byte of the module.
        const macro = (buf[o + 1] + 1) & 0x7F;
        const out = written(r, { ...cell, [SLOTS[k + 1][1]]: macro });
        const diff = [...out.keys()].filter((i) => out[i] !== buf[i]);
        expect(diff, `pattern ${r.p} column ${r.ch} row ${r.row} command at ${o}`).toEqual([o + 1]);
        expect(out[o + 1]).toBe(macro);
      }
    }
    console.log(`${name}: ${rows.length} stacked rows, ${shown} second notes shown, ${split} of them in a second track`);
  });

  it('a changed delay changes the module or is refused with a reason, never neither', () => {
    let written_ = 0, refused = 0;
    const refusalOf = (r: { p: number; ch: number; row: number }, cell: TrackerCell) => layout.effectPatches!(r.p, r.row, r.ch, cell).refusal;
    song.patterns.forEach((pattern, p) => pattern.channels.forEach((channel, ch) => channel.rows.forEach((cell, row) => {
      const at = { p, ch, row }, where = `pattern ${p} column ${ch} row ${row}`;
      expect(refusalOf(at, cell), `${where} unedited`).toBeNull();
      if (!SLOTS.some(([t]) => cell[t] === TFMX_DELAY_EFFTYP)) return;
      expect(refusalOf(at, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }), `${where} cleared`).toBeNull();
      for (const [t, v] of SLOTS) for (const change of [1, -1]) {
        if (cell[t] !== TFMX_DELAY_EFFTYP) continue;
        const edited = { ...cell, [v]: ((cell[v] ?? 0) + change) & 0xFF };
        const same = Buffer.compare(written(at, edited), buf) === 0;
        const refusal = refusalOf(at, edited);
        expect(Boolean(refusal), `${where} ${t} ${change}`).toBe(same);
        if (refusal) refused++; else written_++;
      }
    })));
    console.log(`${name}: ${written_} delay edits written, ${refused} refused`);
    expect(written_ + refused).toBeGreaterThan(0);
  });

  it('a note typed on a stacked row changes the command of the note that sounds, wherever it is stored', () => {
    let apart = 0;
    for (const r of rows) {
      const sounding = soundingOf(r);
      const cell = cellOf(r);
      if (sounding === undefined || cell.note < 1 || cell.note >= 76) continue;
      const out = written(r, { ...cell, note: cell.note + 1 });
      const diff = [...out.keys()].filter((i) => out[i] !== buf[i]);
      expect(diff[0], `pattern ${r.p} column ${r.ch} row ${r.row}`).toBe(sounding);
      expect(out[sounding] & 0x3F).toBe((buf[sounding] & 0x3F) + 1);
      expect(diff.every((i) => i < sounding + 4)).toBe(true);
      if (sounding >= r.offsets[0] + 4 * r.offsets.length || sounding < r.offsets[0]) apart++;
    }
    console.log(`${name}: ${apart} sounding notes stored apart from the row's first command`);
  });
});

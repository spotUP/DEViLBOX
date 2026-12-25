/**
 * SunTronic V1.3: the grid against the original 68k replayer (UADE), per tick.
 *
 * Per song and voice, on every row where the replayer starts a note: the period UADE writes
 * to Paula on that vblank, named by periodNotes (428 = C-2), against the note the grid shows;
 * and the vblank the row is decoded on against the time the grid's speed gives that row.
 * Covers synth voices (period writes, not sample-pointer writes).
 *
 * A file's tunes above the first are compared too (verdict name `file#tune`). UADE's number of a tune is its entry in the
 * module's own sequence table, counted from 0: the module is a DeliTracker player, its DTP_SubSongRange routine (hunk 0
 * + $128) returns 0 .. entries - 1, and its sound start (hunk 1 + $35c) takes `table[number * 4]` as the sequence.
 *
 * SUN_ORACLE_OUT=<json> writes one verdict per tune (resumable: tunes in the file are skipped); SUN_ORACLE_ONLY=a,b
 * compares those files or `file#tune` names only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseSunTronicFile } from '@/lib/import/formats/SunTronicParser';
import { isSunTronicV13Format, parseSunTronicV13Score } from '@/lib/import/formats/SunTronicV13';
import { SunTronicPlayer, type SunWalkGroup } from '@/engine/suntronic/SunTronicPlayer';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { addCompanions } from '../../../tools/uade-audit/uadeRenderCore';
import { uadeEditableLoadArgs } from '@/engine/uade/uadeLoadArgs';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';
import { timeOrderPositions } from '@/lib/tracker/orderWalk';
import { openUade, PaulaSession, gridVoiceRows } from './gridOracle';

const DIR = 'public/data/songs/suntronic';
const OUT = process.env.SUN_ORACLE_OUT;
const ONLY = process.env.SUN_ORACLE_ONLY?.split(',');
const STEPS = Number(process.env.SUN_ORACLE_STEPS ?? 1500);

/** The stored value of a period's note: periodToGridNote, and the names below c_1 for the table's last three periods. */
const noteOf = (period: number): number => {
  const pitch = periodToPitch(period);
  return pitch > 0 ? pitch : pitch - 1;
};

export interface SunVerdict {
  subsongs: number;
  reason?: string;
  /** Note-on rows compared / rows whose grid note is the note of UADE's period. */
  notes: number; pitchOk: number;
  /** grid note minus measured note -> count. */
  deltas: Record<string, number>;
  /** Player period equals UADE's on the note-on vblank. */
  playerOk: number;
  /** Rows timed / rows the grid's speed puts within one row of the replayer's vblank. */
  rows: number; timeOk: number;
  /** Vblanks per row the replayer ran -> count; and the grid's claim. */
  rowLens: Record<string, number>; gridRowLen: number;
  firstBad?: string;
}

describe('SunTronic V1.3 grid against UADE per tick', () => {
  it('every tune of every corpus song', { timeout: 3_000_000 }, async () => {
    const mod = await openUade();
    addCompanions(mod, readdirSync(join(DIR, 'instr')).filter((f) => !f.startsWith('.'))
      .map((f) => ({ name: f, data: new Uint8Array(readFileSync(join(DIR, 'instr', f))) })));
    const done: Record<string, SunVerdict> = OUT && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
    for (const f of readdirSync(DIR, { withFileTypes: true })) {
      if (!f.isFile()) continue;
      const bytes = new Uint8Array(readFileSync(join(DIR, f.name)));
      if (!isSunTronicV13Format(bytes)) continue;
      const score = parseSunTronicV13Score(bytes);
      const count = score.subsongs.length;
      for (let tune = 0; tune < count; tune++) {
      const key = tune ? `${f.name}#${tune}` : f.name;
      if (done[key] || (ONLY && !ONLY.includes(f.name) && !ONLY.includes(key))) continue;
      const fileSubsongs = { count, current: tune, fileName: f.name };
      const song = parseSunTronicFile(bytes.slice().buffer as ArrayBuffer, f.name, undefined, fileSubsongs);
      const v: SunVerdict = { subsongs: count, notes: 0, pitchOk: 0, deltas: {}, playerOk: 0, rows: 0, timeOk: 0, rowLens: {}, gridRowLen: 0 };
      done[key] = v;
      if (song.gridUnmatchedReason) { v.reason = song.gridUnmatchedReason; continue; }

      const session = new PaulaSession(mod, bytes, f.name);
      if (tune > 0) {
        mod._uade_wasm_set_subsong(uadeEditableLoadArgs({ fileSubsongs })[1]);
        session.drain();
      }
      const per: number[][] = [[], [], [], []];
      for (let c = 0; c < 40000 && Math.min(...per.map((a) => a.length)) < STEPS + 6; c++) {
        const writes = session.step();
        if (!writes) break;
        for (const w of writes) if (w.reg === 3 && w.voice < 4) per[w.voice].push(w.value);
      }
      session.close();

      const player = new SunTronicPlayer(score, { subsong: tune });
      const mine: number[][] = [[], [], [], []];
      const rowsAt: Array<Array<{ c: number; g: SunWalkGroup }>> = [[], [], [], []];
      let c = 0;
      player.groupRecorder = (g) => rowsAt[g.channel].push({ c, g });
      for (; c < STEPS; c++) {
        const vs = player.stepVblankOnce().voices;
        for (let ch = 0; ch < 4; ch++) mine[ch].push(vs[ch].period);
      }
      const avail = Math.min(...per.map((a) => a.length));
      let shift = 0, best = -1;
      for (let sh = 0; sh <= 4; sh++) {
        let tot = 0;
        for (let ch = 0; ch < 4; ch++) for (let k = 8; k < Math.min(STEPS, avail - sh) - 8; k++) if (mine[ch][k] === per[ch][k + sh]) tot++;
        if (tot > best) { best = tot; shift = sh; }
      }
      const end = Math.min(STEPS, avail - shift);

      // Row time: the grid's speed commands against the vblank the replayer decodes the row on.
      const gridRowLen = (song.initialSpeed ?? 6) * 125 / (song.initialBPM ?? 125);
      v.gridRowLen = gridRowLen;
      const gridTicks = timeOrderPositions(song).rowTicks.flat();
      const base = rowsAt[0];
      for (let r = 0; r < gridTicks.length && r + 1 < base.length && base[r + 1].c < end; r++) {
        const len = base[r + 1].c - base[r].c;
        v.rowLens[len] = (v.rowLens[len] ?? 0) + 1;
        v.rows++;
        if (Math.abs(gridTicks[r] - (base[r].c - base[0].c)) < len) v.timeOk++;
        else v.firstBad ??= `row ${r}: grid time ${gridTicks[r]} vblanks, replayer ${base[r].c - base[0].c}`;
      }

      for (let ch = 0; ch < 4; ch++) {
        const grid = gridVoiceRows(song, ch);
        const sounded = song.songPositions.flatMap((p) => song.patterns[p].channels[ch].rows
          .map((cell, i) => soundedGridNote(song.uadeVariableLayout, cell.note, p, i, ch)));
        // A song that loops decodes its positions again: those rows belong to the grid rows of the first pass,
        // not to the empty rows that fill up the last pattern.
        const firstRow = new Map<string, number>();
        for (let n = 0; n < rowsAt[ch].length; n++) {
          const { c: at, g } = rowsAt[ch][n];
          const key = `${g.position}:${g.row}`;
          if (!firstRow.has(key)) firstRow.set(key, n);
          const r = firstRow.get(key)!;
          if (r >= grid.length) break;
          if (at >= end) break;
          if (!g.notes.some((n) => n.fired)) continue;
          const p = per[ch][at + shift];
          const heard = p > 0 ? periodToPitch(p) : NaN;
          v.notes++;
          if (mine[ch][at] === p) v.playerOk++;
          // Typed note: the note of the period this file's own PERIODS table holds for the pitch the
          // replayer decoded (the last fired one sounds). The instrument's arp row and vibrato then move
          // the heard period; `deltas` tallies heard minus typed, and playerOk ties that to UADE.
          const typed = g.notes.filter((n) => n.fired).pop()!.pitch;
          const periodOf = (i: number) => i < 72 ? (score.h1[score.periodsOff + i * 2] << 8) | score.h1[score.periodsOff + i * 2 + 1] : 0;
          const tablePeriod = periodOf(typed);
          if (!tablePeriod) {
            // The transpose moved the index past the 72-entry table (tank1: 0 - 1 = 255). The replayer then plays half
            // of a relocated pointer, a period that depends on the load address and has no note name: the cell must
            // hold the stored byte's own note.
            const stored = periodOf((typed + g.transpose) & 0xff);
            if (stored && grid[r].note === noteOf(stored)) v.pitchOk++;
            else v.firstBad ??= `voice ${ch + 1} row ${r}: grid note ${grid[r].note}, stored byte ${(typed + g.transpose) & 0xff}`;
            continue;
          }
          const want = noteOf(tablePeriod);
          const d = heard - periodToPitch(tablePeriod);
          v.deltas[String(d)] = (v.deltas[String(d)] ?? 0) + 1;
          if (sounded[r] === want) v.pitchOk++;
          else if (!v.firstBad || !v.firstBad.includes('period')) v.firstBad = `${v.firstBad ? v.firstBad + '; ' : ''}voice ${ch + 1} row ${r}: grid note ${grid[r].note} sounding ${sounded[r]}, table note ${want} (period ${tablePeriod}), UADE period ${p} = note ${heard} (transpose ${g.transpose}, raw ${g.notes.map((n) => n.pitch).join('/')})`;
        }
      }
      if (OUT) writeFileSync(OUT, JSON.stringify(done, null, 1));
      }
    }
    if (OUT) { writeFileSync(OUT, JSON.stringify(done, null, 1)); return; }
    const bad = Object.entries(done).filter(([, d]) => !d.reason && (d.pitchOk !== d.notes || d.timeOk !== d.rows));
    expect(bad.map(([n, d]) => `${n}: pitch ${d.pitchOk}/${d.notes}, player ${d.playerOk}/${d.notes}, time ${d.timeOk}/${d.rows} ${d.firstBad ?? ''}`)).toEqual([]);
  });
});

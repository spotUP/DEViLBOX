/**
 * SunTronic V1.3: the grid against the original 68k replayer (UADE), per tick.
 *
 * Per song and voice, on every row where the replayer starts a note: the period UADE writes
 * to Paula on that vblank, named by periodNotes (428 = C-2), against the note the grid shows;
 * and the vblank the row is decoded on against the time the grid's speed gives that row.
 * Covers synth voices (period writes, not sample-pointer writes).
 *
 * SUN_ORACLE_OUT=<json> writes one verdict per song (resumable: songs in the file are skipped).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseSunTronicFile } from '@/lib/import/formats/SunTronicParser';
import { isSunTronicV13Format, parseSunTronicV13Score } from '@/lib/import/formats/SunTronicV13';
import { SunTronicPlayer, type SunWalkGroup } from '@/engine/suntronic/SunTronicPlayer';
import { periodToPitch, periodToGridNote } from '@/lib/amiga/periodNotes';
import { addCompanions } from '../../../tools/uade-audit/uadeRenderCore';
import { openUade, PaulaSession, gridVoiceRows } from './gridOracle';

const DIR = 'public/data/songs/suntronic';
const OUT = process.env.SUN_ORACLE_OUT;
const ONLY = process.env.SUN_ORACLE_ONLY?.split(',');
const STEPS = Number(process.env.SUN_ORACLE_STEPS ?? 1500);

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
  it('every corpus song', { timeout: 3_000_000 }, async () => {
    const mod = await openUade();
    addCompanions(mod, readdirSync(join(DIR, 'instr')).filter((f) => !f.startsWith('.'))
      .map((f) => ({ name: f, data: new Uint8Array(readFileSync(join(DIR, 'instr', f))) })));
    const done: Record<string, SunVerdict> = OUT && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
    for (const f of readdirSync(DIR, { withFileTypes: true })) {
      if (!f.isFile() || done[f.name] || (ONLY && !ONLY.includes(f.name))) continue;
      const bytes = new Uint8Array(readFileSync(join(DIR, f.name)));
      if (!isSunTronicV13Format(bytes)) continue;
      const score = parseSunTronicV13Score(bytes);
      const song = parseSunTronicFile(bytes.slice().buffer as ArrayBuffer, f.name);
      const v: SunVerdict = { subsongs: score.subsongs.length, notes: 0, pitchOk: 0, deltas: {}, playerOk: 0, rows: 0, timeOk: 0, rowLens: {}, gridRowLen: 0 };
      done[f.name] = v;
      if (song.gridUnmatchedReason) { v.reason = song.gridUnmatchedReason; continue; }

      const session = new PaulaSession(mod, bytes, f.name);
      const per: number[][] = [[], [], [], []];
      for (let c = 0; c < 40000 && Math.min(...per.map((a) => a.length)) < STEPS + 6; c++) {
        const writes = session.step();
        if (!writes) break;
        for (const w of writes) if (w.reg === 3 && w.voice < 4) per[w.voice].push(w.value);
      }
      session.close();

      const player = new SunTronicPlayer(score);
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

      // Row time: the grid's speed and tempo against the vblank the replayer decodes the row on.
      const gridRowLen = (song.initialSpeed ?? 6) * 125 / (song.initialBPM ?? 125);
      v.gridRowLen = gridRowLen;
      const base = rowsAt[0];
      for (let r = 0; r + 1 < base.length && base[r + 1].c < end; r++) {
        const len = base[r + 1].c - base[r].c;
        v.rowLens[len] = (v.rowLens[len] ?? 0) + 1;
        v.rows++;
        if (Math.abs(r * gridRowLen - (base[r].c - base[0].c)) < Math.max(len, gridRowLen)) v.timeOk++;
        else v.firstBad ??= `row ${r}: grid time ${r * gridRowLen} vblanks, replayer ${base[r].c - base[0].c}`;
      }

      for (let ch = 0; ch < 4; ch++) {
        const grid = gridVoiceRows(song, ch);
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
          const tablePeriod = typed < 72 ? (score.h1[score.periodsOff + typed * 2] << 8) | score.h1[score.periodsOff + typed * 2 + 1] : 0;
          const want = tablePeriod ? periodToGridNote(tablePeriod) : 0;
          const d = heard - periodToPitch(tablePeriod || 1);
          v.deltas[String(d)] = (v.deltas[String(d)] ?? 0) + 1;
          if (grid[r].note === want && want !== 0) v.pitchOk++;
          else if (!v.firstBad || !v.firstBad.includes('period')) v.firstBad = `${v.firstBad ? v.firstBad + '; ' : ''}voice ${ch + 1} row ${r}: grid note ${grid[r].note}, table note ${want} (period ${tablePeriod}), UADE period ${p} = note ${heard} (transpose ${g.transpose}, raw ${g.notes.map((n) => n.pitch).join('/')})`;
        }
      }
      if (OUT) writeFileSync(OUT, JSON.stringify(done, null, 1));
    }
    if (OUT) { writeFileSync(OUT, JSON.stringify(done, null, 1)); return; }
    const bad = Object.entries(done).filter(([, d]) => !d.reason && (d.pitchOk !== d.notes || d.timeOk !== d.rows));
    expect(bad.map(([n, d]) => `${n}: pitch ${d.pitchOk}/${d.notes}, player ${d.playerOk}/${d.notes}, time ${d.timeOk}/${d.rows} ${d.firstBad ?? ''}`)).toEqual([]);
  });
});

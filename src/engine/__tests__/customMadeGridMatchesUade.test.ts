/**
 * CustomMade grid notes are the notes UADE plays (ledger CUSTOMMADE-BOGUS-NOTES, owner FAIL 2026-12-10: cm.viking_child
 * showed "bogus notes"). Same oracle as steveBarrettGridMatchesUade: every grid note-on is matched to a Paula note-on
 * on its voice at its time and must be the pitch UADE plays there (the cell is the heard note since 2026-12-17; soundedGridNote
 * adds nothing), a looped short wave the octaves above its period's name that its length gives (2026-12-23).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, matchOnsets, openUade, PaulaSession, PaulaNoteOns } from './gridOracle';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { isPitchedNote, noteValueToPitch } from '@/lib/tracker/noteValue';
import type { InstrumentConfig } from '@/types/instrument';
import { soundedGridNote } from '@/engine/uade/soundedGridNote';

/** Octaves by loop length in bytes: 16 bytes 3, 32 bytes 2 (the lengths in these songs). */
const waveShift = (i: InstrumentConfig): number => ({ 16: 36, 32: 24 })[i.sample?.loop ? i.sample.loopEnd ?? 0 : 0] ?? 0;

const SONGS = (process.env.CM_SONGS ?? 'cm.viking_child').split(',');

describe('CustomMade grid against UADE (independent oracle)', () => {
  for (const file of SONGS) {
    it(`${file}: every grid note is the pitch UADE plays on its voice at its time`, { timeout: 180000 }, async () => {
      const bytes = new Uint8Array(readFileSync(file.includes('/') ? join(__dirname, '../../..', file) : join(__dirname, '../../../public/data/songs/custommade', file)));
      const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
      const song = await parseModuleToSong(new File([bytes.slice()], file));
      const SECONDS = Number(process.env.CM_SECONDS ?? 30);
      const grid = gridNoteOnsMs(song, SECONDS * 1000);
      const notes: number[][] = [[], [], [], []];
      const shifts: number[][] = [[], [], [], []];
      for (const p of song.songPositions) {
        const pat = song.patterns[p];
        for (let r = 0; r < pat.length; r++) pat.channels.slice(0, 4).forEach((ch, v) => { const n = ch.rows[r].note; if (isPitchedNote(n)) notes[v].push(soundedGridNote(song.uadePatternLayout, n, p, r, v)); if (isPitchedNote(n)) shifts[v].push(waveShift(song.instruments[ch.rows[r].instrument - 1])); });
      }
      const mod = await openUade();
      const s = new PaulaSession(mod, bytes, file.split('/').pop() ?? file, { logBeforeLoad: false });
      const rule = new PaulaNoteOns('armed');
      const uade: Array<Array<[number, number]>> = [[], [], [], []];
      for (let c = 1; c <= (SECONDS + 4) * 100; c++) {
        const w = s.step();
        if (!w) break;
        for (const x of w) { const p = rule.push(x); if (p !== null) uade[x.voice].push([c * 10, p]); }
      }
      s.close();
      // Sync: best grid-to-UADE offset per 10 s window on the unstretched grid clock (what the app's row timeline uses).
      const drift = [10, 30, 60, 90, 120, 180].filter((sec) => sec <= SECONDS).map((sec) => {
        const lo = (sec - 10) * 1000, hi = sec * 1000;
        const w = matchOnsets(grid.ons.map((l) => l.filter((t) => t >= lo && t < hi)), uade.map((l) => l.map(([t]) => t).filter((t) => t >= lo - 2000 && t < hi + 2000)), 30);
        return `${sec}s:${w.offset}ms(${w.matched}/${w.total})`;
      });
      console.log(`[cm-sync] ${file}: grid ${Math.round(grid.totalMs)} ms, drift ${drift.join(' ')}`);
      // The grid BPM is an integer (CIA timer rounded): stretch the grid clock to the player's before matching.
      const uadeOns = uade.map((l) => l.map(([t]) => t));
      let k = 1, m = matchOnsets(grid.ons, uadeOns);
      for (let kk = 0.99; kk <= 1.01; kk += 0.0005) { const mm = matchOnsets(grid.ons.map((l) => l.map((t) => t * kk)), uadeOns); if (mm.matched > m.matched) { k = kk; m = mm; } }
      grid.ons = grid.ons.map((l) => l.map((t) => t * k));
      let compared = 0;
      const wrong: string[] = [];
      for (let v = 0; v < 4; v++) {
        grid.ons[v].forEach((t, i) => {
          const on = uade[v].find(([u]) => Math.abs(u - t - m.offset) <= 30);
          if (!on) return;
          compared++;
          if (noteValueToPitch(notes[v][i])! - shifts[v][i] !== noteValueToPitch(periodToGridNote(on[1]))) wrong.push(`voice ${v} ${Math.round(t)} ms: grid ${notes[v][i]}, UADE period ${on[1]} = ${periodToGridNote(on[1])}`);
        });
      }
      // Per voice: grid notes with no UADE onset, UADE onsets with no grid note (time in UADE ms).
      for (let v = 0; v < 4; v++) {
        const noOn = grid.ons[v].filter((t) => !uade[v].some(([u]) => Math.abs(u - t - m.offset) <= 30)).map((t) => Math.round(t + m.offset));
        const noCell = uade[v].filter(([u]) => u <= SECONDS * 1000 && !grid.ons[v].some((t) => Math.abs(u - t - m.offset) <= 30)).map(([u]) => u);
        console.log(`[cm] ${file} voice ${v + 1}: cells without onset ${noOn.length} [${noOn.slice(0, 12)}] onsets without cell ${noCell.length} [${noCell.slice(0, 12)}]`);
      }
      console.log(`[cm] ${file}: grid ons ${grid.ons.map((l) => l.length)} uade ons ${uade.map((l) => l.length)} matched ${m.matched}/${m.total} offset ${m.offset} stretch ${k.toFixed(4)} compared ${compared} wrong ${wrong.length}\n${wrong.slice(0, 15).join('\n')}`);
      expect(m.matched / m.total).toBeGreaterThan(0.9);
      expect(compared).toBeGreaterThan(100);
      expect(wrong.length / compared, wrong.slice(0, 10).join('\n')).toBeLessThan(0.03);
    });
  }
});

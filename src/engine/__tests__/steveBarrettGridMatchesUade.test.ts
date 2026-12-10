/**
 * Steve Barrett grid time is UADE's audio time (ledger GRID-TIMELINE-ALL-FORMATS, batch 5). The driver advances every
 * voice on one row step of tempo + 1 ticks (stevebarrett.c run_tick; tempo 1 at start, $F0.. prefixes set it) at the
 * build's CIA rate (sbr_module.c find_instruments: 50 or 100 Hz). The grid had a fixed speed 6: street_fighter.sb ran
 * 92 s on the grid against 46 s in UADE.
 *
 * Pitch (SB-NOTE-DECODE, 2026-12-10): a grid note is the period the driver writes for note number byte + transpose
 * (its period table: number 48 = period 428 = C-2), not the number + 1, which showed every note two octaves high.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gridNoteOnsMs, uadeNoteOnsMs, matchOnsets, openUade, PaulaSession, PaulaNoteOns } from './gridOracle';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { parseSteveBarrettFile } from '@/lib/import/formats/SteveBarrettParser';

const SONG = 'public/data/songs/steve-barrett/street_fighter.sb';

describe('Steve Barrett grid against UADE (independent oracle)', () => {
  it('grid length and note-ons are UADE\'s', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseSteveBarrettFile(bytes.slice().buffer, 'street_fighter.sb');
    const grid = gridNoteOnsMs(song, 30000);
    const uade = await uadeNoteOnsMs(bytes, 'street_fighter.sb', 30, 120);
    expect(Math.abs(grid.totalMs - uade.endMs), `grid ${grid.totalMs} ms, UADE ${uade.endMs} ms`).toBeLessThan(200);
    // One UADE note-on per grid note on every voice.
    for (const v of [0, 1, 2, 3]) expect(Math.abs(grid.ons[v].length - uade.ons[v].length), `voice ${v}`).toBeLessThanOrEqual(2);
    const m = matchOnsets(grid.ons, uade.ons);
    expect(m.total).toBeGreaterThan(200);
    expect(m.matched / m.total).toBeGreaterThan(0.97);
  });

  // SB-MISSING-NOTES-KEYBOARD (2026-12-10): voice 0's list is shorter than the others and the driver restarts it at its
  // $FF until every voice has read its own; the grid walked one pass, so voice 0 went silent after 2 s (13 of 203 notes).
  it('every note UADE plays over the whole song has a grid note', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseSteveBarrettFile(bytes.slice().buffer, 'street_fighter.sb');
    const grid = gridNoteOnsMs(song, 60000);
    const uade = await uadeNoteOnsMs(bytes, 'street_fighter.sb', 60, 120);
    for (let v = 0; v < 4; v++) {
      // UADE note-ons as the matched side: the share of heard notes that have a cell (one row = 60 ms here).
      const m = matchOnsets([uade.ons[v], [], [], []], [grid.ons[v], [], [], []], 30);
      const missing = uade.ons[v].filter((u) => !grid.ons[v].some((t) => Math.abs(u + m.offset - t) <= 30));
      expect(m.matched / m.total, `voice ${v}: ${m.matched} of ${m.total} UADE notes have a grid note (grid ${grid.ons[v].length}, end grid ${Math.round(grid.totalMs)} UADE ${uade.endMs}); missing ms ${missing.slice(0, 12).join(',')}`).toBeGreaterThanOrEqual(0.95);
    }
  });

  it('every grid note is the pitch UADE plays on its voice at its time', { timeout: 120000 }, async () => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../', SONG)));
    const song = parseSteveBarrettFile(bytes.slice().buffer, 'street_fighter.sb');
    const SECONDS = 30;
    const grid = gridNoteOnsMs(song, SECONDS * 1000);
    // The grid notes in the order gridNoteOnsMs times them (positions in order, one per note cell).
    const notes: number[][] = [[], [], [], []];
    for (const p of song.songPositions) {
      const pat = song.patterns[p];
      for (let r = 0; r < pat.length; r++) pat.channels.slice(0, 4).forEach((ch, v) => { const n = ch.rows[r].note; if (isPitchedNote(n)) notes[v].push(n); });
    }
    // UADE: every note-on (a sample pointer, then a period) with the period it plays, per voice.
    const mod = await openUade();
    const s = new PaulaSession(mod, bytes, 'street_fighter.sb', { logBeforeLoad: false });
    const rule = new PaulaNoteOns('armed');
    const uade: Array<Array<[number, number]>> = [[], [], [], []];
    for (let c = 1; c <= (SECONDS + 4) * 100; c++) {
      const w = s.step();
      if (!w) break;
      for (const x of w) { const p = rule.push(x); if (p !== null) uade[x.voice].push([c * 10, p]); }
    }
    s.close();
    const { offset } = matchOnsets(grid.ons, uade.map((l) => l.map(([t]) => t)));
    let compared = 0;
    const wrong: string[] = [];
    for (let v = 0; v < 4; v++) {
      grid.ons[v].forEach((t, i) => {
        const on = uade[v].find(([u]) => Math.abs(u - t - offset) <= 30);
        if (!on) return;
        compared++;
        if (notes[v][i] !== periodToGridNote(on[1])) wrong.push(`voice ${v} ${Math.round(t)} ms: grid ${notes[v][i]}, UADE period ${on[1]} = ${periodToGridNote(on[1])}`);
      });
      expect(grid.ons[v].length, `voice ${v} has notes`).toBeGreaterThan(5);
    }
    expect(compared).toBeGreaterThan(200);
    expect(wrong.length / compared, wrong.slice(0, 10).join('\n')).toBeLessThan(0.03);
  });
});

/**
 * Ron Klaren grid vs the real replayer, tick by tick: every song in public/data/songs/ron-klaren is played by the nuade
 * C port (Nuade.wasm, ronklaren.c) for one whole song and half of the next, so the loop point is covered too.
 *
 * On each tick and voice the replayer's last started note (the typed note encoded, plus the layout's playTranspose,
 * clamped to the period table as the replayer does) and instrument are those of the last note row at or above the
 * row the engine's own position clock (RonKlarenEngine: tickGridPosition(ticks - 2)) puts the playhead on. A note row
 * shown empty (its instrument's envelope holds only zeros) must bring
 * the voice to silence in the replayer and never raise its volume.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { songTickGrid } from '@/engine/replayer/tickGridFollow';
import { tickGridPosition } from '@/lib/tracker/tickGridPosition';
import { getCellFileOffset } from '@/engine/uade/UADEPatternEncoder';
import { parseRonKlarenFile } from '../RonKlarenParser';

const DIR = resolve(__dirname, '../../../../../public/data/songs/ron-klaren');
const FILES = readdirSync(DIR).filter((f) => /\.rk$|^rk\./i.test(f));
const RATE = 48000;
/** A silent note takes the old volume down at the envelope's next step, which the ADSR speed command delays by a few ticks. */
const REST_TICKS = 4;
/** nuade_tracker.c names period 856 (table index 36) note 12. */
const playerNote = (index: number): number => Math.max(0, Math.min(69, index)) - 24;

describe('Ron Klaren grid = replayer, per tick and voice', () => {
  it('finds the corpus', () => expect(FILES.length).toBe(3));

  it.each(FILES)('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(resolve(DIR, name)));
    const song = parseRonKlarenFile(bytes, name)!;
    expect(song.gridUnmatchedReason).toBeUndefined();
    const layout = song.uadePatternLayout!;
    const grid = songTickGrid(song);
    const tickSeconds = readCia(bytes) / 709379;
    expect(song.initialBPM).toBe(Math.round(2.5 / tickSeconds));
    const frameOf = (tick: number): number => Math.floor(tick * tickSeconds * RATE);

    const h = await NuadeHeadless.create(RATE);
    h.clearFiles();
    h.open(bytes, name, 'ronklaren');
    expect(h.start(0)).toBe(true);
    const songTicks = song.patterns.reduce((n, p) => n + p.length, 0) * song.initialSpeed;
    const mismatches: string[] = [];
    const last: Array<{ index: number | null; instrument: number; since: number } | null> = [null, null, null, null];
    const volumes = [0, 0, 0, 0];
    let notes = 0, rests = 0;
    for (let t = 0; t < songTicks * 1.5; t++) {
      h.render(frameOf(t + 1) - frameOf(t), true);
      const pass = t - 1; // the replayer's first tick only sets up; it reads row 0 on the second
      if (pass < 0) continue;
      const pos = tickGridPosition(pass, grid);
      const pattern = song.songPositions[pos.songPos];
      const state = h.snapshot(frameOf(t + 1))!;
      for (let ch = 0; ch < 4; ch++) {
        const cell = song.patterns[pattern].channels[ch].rows[pos.row];
        if (pass % song.initialSpeed === 0 && layout.getCellFileOffset!(pattern, pos.row, ch) >= 0) {
          const typed = cell.note ? layout.encodeCell(cell, undefined, ch, pattern, pos.row)[0] : -1;
          if (cell.note && typed !== bytes[getCellFileOffset(layout, pattern, pos.row, ch)]) mismatches.push(`row ${pos.row} ch${ch} typed ${typed}`);
          last[ch] = { index: cell.note ? typed + layout.entryTranspose!(pattern, pos.row, ch) : null, instrument: cell.instrument, since: pass };
          if (cell.note) notes++; else rests++;
        }
        const want = last[ch];
        const now = state.voices[ch];
        const bad = !want ? now.instrument >= 0
          : want.index !== null ? now.note !== playerNote(want.index) || now.instrument + 1 !== want.instrument
            : pass > want.since + (now.volume <= volumes[ch] ? REST_TICKS : 0) && now.volume !== 0;
        if (bad) mismatches.push(`tick ${t} ch${ch} grid ${JSON.stringify(want)} player ${JSON.stringify(now)}`);
        volumes[ch] = now.volume;
      }
    }
    h.close();
    console.log(`${name}: ${songTicks} ticks, ${notes} notes, ${rests} silent notes, ${mismatches.length} mismatches`);
    expect(mismatches.slice(0, 8)).toEqual([]);
    expect(notes).toBeGreaterThan(100);
  }, 300_000);
});

/** The CIA timer the module's init code loads: move.b #lo,$bfd400 / move.b #hi,$bfd500. */
function readCia(b: Uint8Array): number {
  const find = (reg: number): number => {
    for (let i = 0; i + 8 <= b.length; i += 2) {
      if (b[i] === 0x13 && b[i + 1] === 0xfc && b[i + 4] === 0x00 && b[i + 5] === 0xbf && b[i + 6] === reg && b[i + 7] === 0x00) return b[i + 3];
    }
    return -1;
  };
  return find(0xd5) * 256 + find(0xd4);
}

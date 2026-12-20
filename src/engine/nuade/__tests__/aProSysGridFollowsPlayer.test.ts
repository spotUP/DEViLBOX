/**
 * Owner report on cliffs.aps: "audio and video is not synced". The player reported no position, so the pattern view ran
 * on a fixed six ticks per row while an AProSys row lasts its step's duration times the speed. Each song on disk is
 * played headless with the real player to its end, or through its loop: the row shown is the row the player reads, it is
 * shown as long as the player stays on it, and each note it shows is the note and the instrument the player starts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@engine/replayer/tickGridFollow';
import { parseAProSysFile } from '@/lib/import/formats/AProSysParser';
import { APS_NOTE0 } from '@/engine/uade/encoders/AProSysEncoder';
import { tickGridPosition } from '@/lib/tracker/tickGridPosition';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { NUADE_FORMATS } from '../nuadeFormats';
import { NuadeHeadless } from '../nuadeHeadless';

const DIR = join(__dirname, '../../../../public/data/songs/aprosys');
const SONGS = (readdirSync(DIR, { recursive: true }) as string[]).filter((f) => f.endsWith('.aps')).sort();
const RATE = 48000;
const STEP = 960; // 20 ms, one player tick
const TICK_HZ = 709379 / 14187; // the CIA timer period nearest below 50 Hz
const LIMIT = RATE * 3600;
const PERIODS = 48; // the player's period table (aprosys_voice.c k_periods, C-1 to B-4)

describe('AProSys: the grid is where the player is', () => {
  it('finds the songs on disk', () => { expect(SONGS.length).toBeGreaterThanOrEqual(30); });

  it.each(SONGS)('%s, the whole song', async (path) => {
    const bytes = new Uint8Array(readFileSync(join(DIR, path)));
    const name = path.split('/').pop()!;
    const song = parseAProSysFile(bytes.slice().buffer, name);
    const follow = new GridFollow();
    const grid = songTickGrid(song);
    follow.setGrid(grid);
    let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
    follow.onPosition((p) => { at = p; });
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes.slice(), name, 'aprosys');
    nu.start(0);
    const wrong: string[] = [];
    const seen = new Set<number>();
    let notes = 0;
    let before = '';
    let ended = false;
    let looped = false;
    let held = 0; // frames on the last row
    const late: string[] = []; // rows that do not start on the tick the grid counts for them
    for (let frame = 0; frame < LIMIT && !ended && !looped;) {
      const r = nu.render(STEP, true);
      frame += r.frames;
      ended = (r.flags & 1) !== 0 || r.frames === 0;
      const s = nu.snapshot(frame);
      if (!s || ended) continue;
      if (NUADE_FORMATS.aprosys!.followBy === 'tick') follow.followTicks(s.row * Math.max(1, s.speed) + s.tick);
      else follow.followOrderRow(s.order, s.row);
      const now = `${s.order}:${s.row}`;
      if (`${at.songPos}:${at.row}` !== now) { if (wrong.length < 5) wrong.push(`player ${now}, grid ${at.songPos}:${at.row}`); continue; }
      if (now === before) { held += r.frames; looped = held > RATE * 30; continue; } // an order list past the last step holds its row
      held = 0;
      looped = seen.size > 0 && s.order < Math.max(...seen);
      before = now;
      const tick = Math.floor((frame / RATE) * TICK_HZ) + 1; // row 0 starts in InitSound, so the interrupt at frame 0 is tick 1
      const counted = tickGridPosition(tick, grid);
      if (!looped && `${counted.songPos}:${counted.row}` !== now && late.length < 5) late.push(`tick ${tick}: player ${now}, counted ${counted.songPos}:${counted.row}`);
      seen.add(s.order);
      const pattern = song.songPositions[at.songPos]!;
      song.patterns[pattern]!.channels.forEach((ch, c) => {
        const cell = ch.rows[at.row]!;
        if (cell.note < 1) return;
        notes++;
        const v = s.voices[c]!;
        const instrument = cell.instrument - 1 + song.uadePatternLayout!.playInstrumentTranspose!(pattern, at.row, c);
        // The player names the period it starts (nuade numbers C-1 as 0). A note past its table sounds the 68k player's
        // own data read as a period (aps_period_lookup), so there only the instrument can be compared.
        const sameNote = cell.note - 1 >= PERIODS || v.note === cell.note - 1;
        if ((!sameNote || v.instrument !== instrument) && wrong.length < 5) {
          wrong.push(`${now} channel ${c + 1}: player note ${v.note} instrument ${v.instrument}, grid note ${cell.note - 1} instrument ${instrument}`);
        }
      });
    }
    nu.close();
    expect(wrong).toEqual([]);
    expect(late).toEqual([]);
    expect(notes).toBeGreaterThan(0);
    expect(ended || looped).toBe(true);
    expect(seen.size).toBe(song.songPositions.length);
  }, 300000);

  it('numbers a grid note as the player does', () => { expect(periodToNote(1710)).toBe(APS_NOTE0); });
});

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
/** Semitones a one-cycle wave of so many words sounds above its period's name (3546895 / (period * bytes) Hz). */
const WAVE_SEMITONES: Record<number, number> = { 4: 48, 8: 36, 16: 24, 32: 12 };
const PERIODS = 48; // the player's period table (aprosys_voice.c k_periods, C-1 to B-4)

describe('AProSys: the grid is where the player is', () => {
  it('finds the songs on disk', () => { expect(SONGS.length).toBeGreaterThanOrEqual(30); });

  it.each(SONGS)('%s, the whole song', async (path) => {
    const bytes = new Uint8Array(readFileSync(join(DIR, path)));
    const name = path.split('/').pop()!;
    const song = parseAProSysFile(bytes.slice().buffer, name);
    const plain = parseAProSysFile(bytes.slice().buffer, name, false); // every note by its period's index
    // The player reads instruments and sample records past the end of their section on in the module.
    const sections: number[] = [];
    for (let i = 0, at = 8; i < 9; i++) { sections.push(at + 4); at += 4 + new DataView(bytes.buffer).getUint32(at); }
    const [instrumentsAt, recordsAt] = [sections[4]!, sections[6]!];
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
        // The cell names the pitch heard: a generated wave (record kind 3) sounds octaves above its period's name.
        const stored = song.uadePatternLayout!.getCellFileOffset!(pattern, at.row, c);
        const record = recordsAt + (bytes[instrumentsAt + instrument * 26]! + (bytes[stored + 2]! & 0x80 ? bytes[stored + 1]! : 0)) * 6;
        const kind = bytes[record]! >> 4;
        const words = kind === 3 ? bytes[record + 3]! : kind === 0 ? bytes[record + 4]! * 256 + bytes[record + 5]! : 0;
        const index = plain.patterns[pattern]!.channels[c]!.rows[at.row]!.note - 1;
        const named = index + 1 + (index < PERIODS ? WAVE_SEMITONES[words] ?? 0 : 0);
        if (cell.note !== named && wrong.length < 5) wrong.push(`${now} channel ${c + 1}: grid ${cell.note}, heard ${named}`);
        const sameNote = index >= PERIODS || v.note === index;
        if ((!sameNote || v.instrument !== instrument) && wrong.length < 5) {
          wrong.push(`${now} channel ${c + 1}: player note ${v.note} instrument ${v.instrument}, grid note ${index} instrument ${instrument}`);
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

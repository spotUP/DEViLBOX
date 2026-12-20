/**
 * The pattern view showed the wrong row and jumped back while EMS (and six more formats) played: their players report a
 * real order and row, and the table read the report as a tick count. Played headless with the real player: the row the
 * table's follow mode shows holds the note the player sounds.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerSong } from '@engine/TrackerReplayer';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@engine/replayer/tickGridFollow';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { parseEMSFile } from '@/lib/import/formats/EMSParser';
import { parseEMSv6File } from '@/lib/import/formats/EMSv6Parser';
import { parseDavidHanneyFile } from '@/lib/import/formats/DavidHanneyParser';
import { parseMMDCFile } from '@/lib/import/formats/MMDCParser';
import { parseTMEFile } from '@/lib/import/formats/TMEParser';
import { parseSynTrackerFile } from '@/lib/import/formats/SynTrackerParser';
import { parseTomyTrackerFile } from '@/lib/import/formats/TomyTrackerParser';
import { parsePaulShieldsFile } from '@/lib/import/formats/PaulShieldsParser';
import { buildPaulShieldsGrid } from '@/lib/import/formats/paulShieldsGrid';
import { parseTronicFile } from '@/lib/import/formats/TronicParser';
import { NUADE_FORMATS } from '../nuadeFormats';
import { NuadeHeadless } from '../nuadeHeadless';

const SONGS = join(__dirname, '../../../../public/data/songs');
const RATE = 48000;
const STEP = 240;
const read = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(join(SONGS, path)));

type Parse = (buffer: ArrayBuffer, name: string) => TrackerSong | Promise<TrackerSong>;
interface Played { song: TrackerSong; positions: string[]; wrongPosition: number; notes: number; heard: number }

/** Plays `path` and, per row shown, checks that each note of the grid row sounds while the row is shown. `offset` = the player's note number minus the grid's;
 * `transposes` = what the player adds for an instrument (the grid shows the typed note). */
async function play(id: string, path: string, parse: Parse, offset: number, seconds: number, transposes: Readonly<Record<number, number>> = {}): Promise<Played> {
  const bytes = read(path);
  const name = path.split('/').pop()!;
  const song = await parse(bytes.slice().buffer, name);
  const followBy = NUADE_FORMATS[id]!.followBy;
  const follow = new GridFollow();
  follow.setGrid(songTickGrid(song));
  let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
  follow.onPosition((p) => { at = p; });
  const transpose = song.uadePatternLayout?.playTranspose;
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, name, id);
  nu.start(0);
  const out: Played = { song, positions: [], wrongPosition: 0, notes: 0, heard: 0 };
  let sounded: Set<number>[] = [];
  const close = (): void => {
    const pattern = song.songPositions[at.songPos]!;
    song.patterns[pattern]!.channels.forEach((ch, c) => {
      const cell = ch.rows[at.row];
      if (!cell || cell.note < 1 || cell.note > 96) return;
      out.notes++;
      if (sounded[c]?.has(cell.note + (transpose?.(pattern, at.row, c) ?? 0) + (transposes[cell.instrument] ?? 0) + offset)) out.heard++;
    });
    sounded = [];
  };
  for (let frame = 0; frame < RATE * seconds;) {
    const r = nu.render(STEP, true);
    frame += r.frames;
    const s = nu.snapshot(frame);
    if (s) {
      const before = `${at.songPos}:${at.row}`;
      const shown = { ...at };
      if (followBy === 'tick') follow.followTicks(s.row * Math.max(1, s.speed) + s.tick);
      else follow.followOrderRow(s.order, s.row);
      const now = `${at.songPos}:${at.row}`;
      if (now !== before) { const next = at; at = shown; close(); at = next; }
      if (out.positions.at(-1) !== now) out.positions.push(now);
      if (now !== `${s.order}:${s.row}`) out.wrongPosition++;
      s.voices.forEach((v, c) => (sounded[c] ??= new Set()).add(v.note));
    }
    if (r.flags & 1) break;
  }
  nu.close();
  return out;
}

describe('the row shown is the row the player reads', () => {
  it.each([
    ['ems/je taime.ems', 13],
    ['ems/ballade.song.ems', 8],
  ])('EMS %s, a full pass: no jump, every note heard on its row, every cell the bytes ems.c reads', async (path, orders) => {
    const p = await play('ems', path, parseEMSFile, -1, 200);
    expect(p.wrongPosition).toBe(0);
    expect(p.song.songPositions).toHaveLength(orders);
    expect(new Set(p.positions.map((x) => x.split(':')[0])).size).toBe(orders);
    // A row is followed by the next one, or by the next order.
    p.positions.slice(1).forEach((now, i) => {
      const [o, r] = p.positions[i]!.split(':').map(Number) as [number, number];
      const [o2, r2] = now.split(':').map(Number) as [number, number];
      expect(o2 === o ? r2 === r + 1 : o2 === (o + 1) % orders, `${o}:${r} then ${now}`).toBe(true);
    });
    expect(p.notes).toBeGreaterThan(300);
    expect(p.notes - p.heard).toBe(0);
    const b = read(path);
    p.song.patterns.forEach((pattern, pi) => pattern.channels.forEach((ch, c) => ch.rows.forEach((cell, row) => {
      const o = 0x13a + pi * 1024 + row * 16 + c * 4; // ems.c read_cell
      const period = (b[o]! << 8) | b[o + 1]!;
      expect([cell.note, cell.instrument, cell.effTyp, cell.eff], `${pi}:${c}:${row}`)
        .toEqual([period === 0 ? 0 : periodToNote(period), b[o + 2]! >> 4, b[o + 2]! & 15, b[o + 3]]);
    })));
  }, 120000);

  it.each<[string, string, Parse, number, number, Record<number, number>?]>([
    ['davidhanney', 'david-hanney/tearaway_thomas.dh', parseDavidHanneyFile, 35, 0.95],
    ['mmdc', 'octamed-mmdc/captain planet and the planeteers - title.mmdc', parseMMDCFile, -1, 0.95, { 3: 9, 7: 12 }], // MMD0 sample transposes, mmdc.c:151
    ['musicalenlightenment', 'the-musical-enlightenment/64_conversion.tme', parseTMEFile, -1, 0.95],
    ['syntracker', 'syntracker/autumn melodies.synmod', parseSynTrackerFile, 23, 0.95],
    ['tomytracker', 'tomy-tracker/irrepressible intro.sg', parseTomyTrackerFile, -1, 0.95],
    ['tronic', 'tronic/locomotion.dp', parseTronicFile, -1, 0.95],
  ])('%s: the notes shown are the notes heard past the first pattern', async (id, path, parse, offset, share, transposes) => {
    const p = await play(id, path, parse, offset, 60, transposes);
    expect(p.wrongPosition).toBe(0);
    expect(new Set(p.positions.map((x) => x.split(':')[0])).size).toBeGreaterThan(1);
    expect(p.notes).toBeGreaterThan(50);
    expect(p.heard / p.notes).toBeGreaterThan(share);
  }, 120000);

  // Owner report 2026-12-19: "plays too fast, too much space between notes". A row was one 50 Hz tick.
  it.each([
    ['paul-shields/jug-hiscore.ps', 4],
    ['paul-shields/airball-gameover.ps', 8],
  ])('Paul Shields %s: a row lasts the step the notes start on and holds the notes heard', async (path, step) => {
    const bytes = read(path);
    const name = path.split('/').pop()!;
    const song = await parsePaulShieldsFile(bytes.slice().buffer, name);
    expect(song.initialSpeed).toBe(step);
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(song));
    let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
    follow.onPosition((p) => { at = p; });
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'paulshields');
    nu.start(0);
    const played: { voices: number[]; shown: number[] }[] = [];
    for (let frame = 0; frame < RATE * 60;) {
      const r = nu.render(STEP, true);
      frame += r.frames;
      const s = nu.snapshot(frame);
      if (s) {
        const tick = s.row * Math.max(1, s.speed) + s.tick;
        follow.followTicks(tick);
        played[tick] = { voices: s.voices.map((v) => v.note), shown: song.patterns[song.songPositions[at.songPos]!]!.channels.map((ch) => ch.rows[at.row]!.note) };
      }
      if (r.flags & 1) break;
    }
    nu.close();
    // The player reports the note byte from C-0 (byte 48, and 0 below it; ps_voice.c psh_display_note), before the tunes the grid adds.
    const due = buildPaulShieldsGrid(bytes, name)!.placements.filter((pl) => played[pl.tick]);
    expect(due.length).toBeGreaterThan(50);
    // A slide (command 0x20) starts a note too, but the player keeps reporting the note before it.
    expect(due.filter((pl) => bytes[pl.offset - 1] !== 0x20 && played[pl.tick]!.voices[pl.voice] !== Math.max(0, pl.note - pl.delta - 48)).slice(0, 5)).toEqual([]);
    expect(due.filter((pl) => played[pl.tick]!.shown[pl.voice] !== pl.note).slice(0, 5)).toEqual([]);
  }, 120000);

  it('EMS v6: the song sets its speed with 0xFC07, so a grid row lasts seven ticks and holds the notes heard', async () => {
    const p = await play('emsv6', 'ems/perception.ems', parseEMSv6File, 35, 45);
    expect(p.song.initialSpeed).toBe(7);
    expect(p.notes).toBeGreaterThan(300);
    expect(p.heard / p.notes).toBeGreaterThan(0.95);
  }, 120000);
});

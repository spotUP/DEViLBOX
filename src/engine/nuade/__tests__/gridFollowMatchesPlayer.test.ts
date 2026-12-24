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
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { parsePT36File } from '@/lib/import/formats/PT36Parser';
import { GLUE_FIRST_DRUM_INSTRUMENT } from '@/engine/uade/encoders/GlueMonEncoder';
import { decodeActionamicsModule } from '@/lib/import/formats/ActionamicsModule';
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

/** SynTracker instruments 1-16 loop a 32-byte wave: the grid names them 24 above the player's note number (255 keeps the voice's instrument, a wave in this song). */
const SYNTRACKER_WAVES = Object.fromEntries([...Array.from({ length: 16 }, (_, i) => i + 1), 255].map((id) => [id, -24]));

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
    ['mmdc', 'octamed-mmdc/captain planet and the planeteers - title.mmdc', parseMMDCFile, -1, 0.95], // MMD0 sample transposes come from the layout's playTranspose (mmdc.c:151)
    ['musicalenlightenment', 'the-musical-enlightenment/64_conversion.tme', parseTMEFile, -1, 0.95],
    ['syntracker', 'syntracker/autumn melodies.synmod', parseSynTrackerFile, 23, 0.95, SYNTRACKER_WAVES],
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

  // The report counted interrupts, and the sequencer runs on mixed samples (482 a tick at 24128 Hz): 12 ticks behind by row 782.
  it('EMS v6: the tick reported keeps its distance to the sound up to the end of the song', async () => {
    const bytes = read('ems/perception.ems');
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, 'perception.ems', 'emsv6');
    nu.start(0);
    const late: number[] = [];
    let last = 0;
    for (let frame = 0; frame < RATE * 115;) {
      const r = nu.render(STEP, true);
      frame += r.frames;
      const s = nu.snapshot(frame);
      if (s && s.row > last) { last = s.row; late.push(frame / RATE - (s.row * 482) / 24128); }
      if (r.flags & 1 || r.frames === 0) break;
    }
    nu.close();
    console.log(`[emsv6] ${last} ticks, sound behind the tick count by ${Math.min(...late).toFixed(3)} to ${Math.max(...late).toFixed(3)} s`);
    expect(last).toBeGreaterThan(5000);
    expect(Math.max(...late) - Math.min(...late)).toBeLessThan(0.045); // one interrupt plus one render step, not the 0.3 s of drift
  }, 120000);
});

/**
 * The playhead went back to the first pattern at each pattern change: these players report a row inside the pattern plus an
 * order, and the table read the row as a tick count of the whole song. On the first tick of each row shown, the voice reports
 * the note of that row; the players number notes differently, so the distance to the grid is the most frequent one of the song.
 */
async function visits(id: string, bytes: Uint8Array<ArrayBuffer>, name: string, seconds: number): Promise<{ song: TrackerSong; orders: number[]; jumps: string[]; share: number; notes: number; twice: number[]; twiceShare: number; twiceNotes: number; byTickOrders: number[] }> {
  // A FORM/MODL song goes to UADE by default, which has no audio context here: read it with the format's own parser.
  const song = id === 'protracker4' ? await parsePT36File(bytes.slice().buffer, name) : await parseModuleToSong(new File([bytes.slice()], name));
  const follow = new GridFollow();
  follow.setGrid(songTickGrid(song));
  let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
  follow.onPosition((p) => { at = p; });
  // The mapping these players had: the row read as a tick count.
  const byTick = new GridFollow();
  byTick.setGrid(songTickGrid(song));
  const byTickOrders = new Set<number>();
  byTick.onPosition((p) => { byTickOrders.add(p.songPos); });
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, name, id);
  expect(nu.start(0)).toBe(true);
  const hits: { pos: number; distance: number }[] = [];
  const orders: number[] = [];
  const jumps: string[] = [];
  let shown = '', reported = '';
  for (let frame = 0; frame < RATE * seconds;) {
    const r = nu.render(STEP, true);
    frame += r.frames;
    const s = nu.snapshot(frame);
    if (s) {
      if (NUADE_FORMATS[id]!.followBy === 'tick') follow.followTicks(s.row * Math.max(1, s.speed) + s.tick);
      else follow.followOrderRow(s.order, s.row);
      byTick.followTicks(s.row * Math.max(1, s.speed) + s.tick);
      const now = `${at.songPos}:${at.row}`;
      const player = `${s.order}:${s.row}`;
      if (player !== reported && now === shown) jumps.push(`${player} stays on ${now}`);
      reported = player;
      if (now !== shown) {
        shown = now;
        if (orders.at(-1) !== at.songPos) orders.push(at.songPos);
        const pattern = song.songPositions[at.songPos]!;
        song.patterns[pattern]!.channels.forEach((ch, c) => {
          const cell = ch.rows[at.row]!;
          if (cell.note < 1 || cell.note > 96 || !s.voices[c]) return;
          // A GlueMon drum command sets a waveform and a period, never the voice's note (gluemon.c play_percussion).
          if (id === 'gluemon' && (cell.instrument ?? 0) >= GLUE_FIRST_DRUM_INSTRUMENT) return;
          hits.push({ pos: at.songPos, distance: s.voices[c]!.note - cell.note - (song.uadePatternLayout?.playTranspose?.(pattern, at.row, c) ?? 0) });
        });
      }
    }
    if (r.flags & 1 || r.frames === 0) break;
  }
  nu.close();
  const count = new Map<number, number>();
  for (const h of hits) count.set(h.distance, (count.get(h.distance) ?? 0) + 1);
  const usual = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  const shareOf = (list: typeof hits): number => list.filter((h) => h.distance === usual).length / Math.max(1, list.length);
  // Positions that play a pattern an earlier position of the song played.
  const twice = [...new Set(orders)].filter((p) => song.songPositions.indexOf(song.songPositions[p]!) < p);
  const again = hits.filter((h) => twice.includes(h.pos));
  return { song, orders, jumps, share: shareOf(hits), notes: hits.length, twice, twiceShare: shareOf(again), twiceNotes: again.length, byTickOrders: [...byTickOrders] };
}

describe('the playhead goes on to the next pattern where the player reports an order and a row in it', () => {
  it.each([
    ['actionamics', 'actionamics/dynablaster.ast'],
    ['digmug', 'digital-mugician-2/cockwise.mug'],
    ['digmug', 'digital-mugician/flight.dmu'],
    ['digmug', 'digital-mugician-2/snickle.mug2'],
    ['protracker4', 'protracker-iff/the drainer.ptm'],
    ['gluemon', 'gluemon/memphis.glue'],
    ['majortom', 'major-tom/pseudofever.arp'],
    ['gluemon', 'gluemon/gnu-song.glue'],
  ])('%s %s', async (id, path) => {
    const v = await visits(id, read(path), path.split('/').pop()!, 120);
    console.log(`[order-row] ${id} ${path}: order ${v.orders.join(' ')}; ${v.notes} notes, ${v.share.toFixed(3)} on their row; used again ${v.twice.join(' ')}: ${v.twiceNotes} notes, ${v.twiceShare.toFixed(3)}; by tick only ${v.byTickOrders.join(' ')}; patterns ${v.song.songPositions.join(' ')}`);
    expect(v.jumps.slice(0, 5)).toEqual([]);
    expect(v.orders.length).toBeGreaterThan(2);
    // Up one position at a time, back to an earlier one when the song loops, or to the position a ProTracker Bxx in the pattern names.
    const jumpsTo = (from: number, to: number): boolean => id === 'protracker4'
      && v.song.patterns[v.song.songPositions[from]!]!.channels.some((ch) => ch.rows.some((c) => c.effTyp === 0x0b && c.eff === to));
    v.orders.slice(1).forEach((o, i) => expect(o === v.orders[i]! + 1 || v.orders[i] === v.song.songPositions.length - 1 || jumpsTo(v.orders[i]!, o), `${v.orders[i]} then ${o}`).toBe(true));
    // Read as a tick count, the row never leaves the first pattern (in the Actionamics song it does, so that song proves only the rows).
    if (id !== 'actionamics') expect(v.byTickOrders).toEqual([0]);
    expect(v.notes).toBeGreaterThan(20);
    expect(v.share).toBeGreaterThan(0.9);
    // Actionamics draws one pattern per position, so no pattern of its grid is used twice.
    if (v.twiceNotes > 0) expect(v.twiceShare).toBeGreaterThan(0.9);
  }, 120000);

  it('Actionamics: a song that starts at position 3 of the file starts at the top of its grid, and Play from here finds the row', async () => {
    const bytes = read('actionamics/dynablaster.ast');
    const u32 = (at: number): number => new DataView(bytes.buffer).getUint32(at);
    const part = (i: number): number => u32(2 + i * 4);
    // The song list: after the module info, the positions (three tables), the instruments and the five lists.
    const songs = 62 + [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].reduce((n, i) => n + part(i), 0);
    bytes[songs] = 3;
    expect(decodeActionamicsModule(bytes)!.songs[0]!.start).toBe(3);
    const v = await visits('actionamics', bytes, 'dynablaster.ast', 60);
    expect(v.orders.slice(0, 3)).toEqual([0, 1, 2]);
    expect(v.share).toBeGreaterThan(0.9);
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(v.song));
    expect(follow.targetOf(1, 5, 'orderRow')).toEqual({ kind: 'orderRow', order: 4, row: 5 });
  }, 120000);
});

/**
 * Ashley Hogg, old family (ash.): the grid is what the player plays. The song runs headless in the real player (nuade, id
 * 'ashleyhogg') to the end of the grid and, where it does not stop, a second time round. On every tick a voice reads a note
 * the grid has that note: the stored byte, the instrument, and with the layout's play transpose the period the player
 * writes on the next tick. On every other tick there is no note.
 * Nobby, the one song on disk, has two notes: songs made of the commands it lacks run through the same player.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import { parseAshleyHoggFile } from '../AshleyHoggParser';
import { applyAshleyHoggGridEdits, ashleyHoggOldTables, buildAshleyHoggOldGrid, ASHLEY_HOGG_ROWS_PER_PATTERN as R } from '../AshleyHoggOldGrid';

const nobby = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/ashley-hogg/ash.nobby the aardvark')));
const RATE = 48000;
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
/** AhPlayer (third-party/nuade/include/nuade/players/ashleyhogg.h) in wasm32. */
const P = { moduleSize: 8, periods: 16, arpOffsets: 24, arpBase: 28, songs: 56, allVoices: 68, voices: 72, voice: 88, paula: 424, channel: 28, master: 536 };
const V = { arpTable: 4, arpPos: 6, pitch: 44, stepCount: 46, wait: 48, track: 52, pattern: 56, note: 68, instrument: 84 };

type Ending = 'restart' | 'restart at an entry' | 'stop' | 'fade' | 'one voice';

/** Nobby with a song of three voices: speeds, repeats, waits, releases, sustain, slide, kept instruments, transpositions. */
function commandModule(ending: Ending): Uint8Array {
  const out = nobby.slice(), view = new DataView(out.buffer), t = ashleyHoggOldTables(out)!;
  // The player tells the driver versions apart by code words. Nobby's driver plays only voice 4 and has no fade command.
  const replace = (from: number[], to: number[]): void => {
    for (let o = 0; o < 0x900; o += 2) if (from.every((w, i) => view.getUint16(o + i * 2) === w)) to.forEach((w, i) => view.setUint16(o + i * 2, w));
  };
  if (ending !== 'one voice') replace([0xbe3c, 0x0008], [0x0c12, 0x0082]); // four voices, $82 fades
  if (ending === 'restart at an entry') replace([0x2168, 0x003a, 0x0032], [0, 0, 0]);
  // Instruments 0 and 1 are copies of the song's own (4): 0 ignores the transposition, 1 adds it.
  for (const [n, word] of [[0, 0], [1, 0xffff]]) {
    out.copyWithin(t.instruments + n * 0x2c, t.instruments + 4 * 0x2c, t.instruments + 5 * 0x2c);
    view.setUint16(t.instruments + n * 0x2c + 0x2a, word);
  }
  const table = 30000; // in the sample data
  let at = table + 16;
  const place = (bytes: number[]): number => { const start = at; out.set(bytes, at); at += bytes.length; return start; };
  const patterns = [
    [0x64, 3, 0x10, 1, 0x63, 2, 0x12, 0x3f, 0x65, 0x20, 0x62, 0x63, 4, 0xff],
    [0x64, 6, 0x15, 0, 0x63, 3, 0xff],
    [0x64, 4, 0x1c, 1, 0x60, 0, 4, 0x63, 5, 0xff],
    [0x64, 2, 0x18, 4, 0x63, 0x0b, 0xff],
  ];
  patterns.forEach((p, i) => view.setUint32(table + i * 4, place(p) - t.patternBase));
  const end = ending === 'stop' ? [0x80, 0] : ending === 'restart at an entry' ? [0x81, 3] : [0x81, 0];
  const fade = ending === 'fade' ? [0x82, 2] : [];
  const tracks = [[5, 0x80, 3, ...fade, 0xfd, 1, ...end], [2, 2, 0x81, 0], null, [0, 3, 0x81, 0]];
  tracks.forEach((track, v) => view.setUint32(t.songs + v * 4, track ? place(track) - t.trackBase : 0));
  // `lea d16(pc)` of the pattern table: the operand word that names it now names the new one.
  for (let o = 0; o < 0x900; o += 2) {
    if (view.getUint16(o) === 0x47fa && view.getUint32(o + 4) === 0x21731000 && o + 2 + view.getInt16(o + 2) === t.patternOffsets) {
      view.setInt16(o + 2, table - o - 2);
      return out;
    }
  }
  throw new Error('no operand for the pattern table');
}

async function compare(name: string, bytes: Uint8Array) {
  const t = ashleyHoggOldTables(bytes)!;
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, 'ash.song', 'ashleyhogg');
  expect(nu.start(0)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
  const init = read();
  const bases: number[] = [];
  for (let o = 0; o + P.master < size; o += 4) {
    if (init.getUint32(o + P.moduleSize, true) === bytes.length && init.getUint32(o + P.periods, true) === t.periods && init.getUint32(o + P.songs, true) === t.songs) bases.push(o);
  }
  expect(bases, `the player in ${size} bytes of state`).toHaveLength(1);
  const base = bases[0];
  const allVoices = init.getUint8(base + P.allVoices) !== 0;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const grid = buildAshleyHoggOldGrid(bytes)!;
  const song = parseAshleyHoggFile(bytes.slice().buffer, 'ash.song');
  const playTranspose = song.uadeVariableLayout!.playTranspose!;
  expect(song.patterns.reduce((n, p) => n + p.length, 0) * song.initialSpeed!).toBe(grid.ticks);
  expect(song.restartPosition! * R * song.initialSpeed!).toBe(grid.loopTick);
  const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));

  const heard = { notes: 0, offs: 0, waits: 0, transposed: 0, kept: 0, periods: 0 };
  const wrong: string[] = [];
  const total = grid.stops ? grid.ticks : 2 * grid.ticks - grid.loopTick;
  // Every sample is taken in the middle of a tick; the player's first tick only loads the tracks.
  let rendered = 0;
  const sample = (playerTick: number) => { const until = Math.round((playerTick + 0.5) * FRAMES_PER_TICK); nu.render(until - rendered, false); rendered = until; return read(); };
  let before = sample(0);
  const due: Array<{ index: number } | null> = [null, null, null, null];
  for (let tick = 0; tick < total; tick++) {
    const s = sample(tick + 1);
    const at = tick < grid.ticks ? tick : grid.loopTick + tick - grid.ticks;
    for (let v = 0; v < 4; v++) {
      const o = base + P.voices + v * P.voice;
      const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
      const eq = (what: string, player: number, shown: number) => { if (player !== shown) bad(`${what} ${player}, grid ${shown}`); };
      const pending = due[v];
      if (pending) {
        heard.periods++;
        eq('period', s.getUint16(base + P.paula + v * P.channel + 6, true), (view.getUint16(t.periods + pending.index * 2) + s.getInt16(o + V.pitch, true)) & 0xffff);
        due[v] = null;
      }
      const row = at / grid.rowTicks;
      const cell = Number.isInteger(row) ? song.patterns[Math.floor(row / R)].channels[v].rows[row % R] : undefined;
      const plays = (allVoices || v === 3) && before.getUint32(o + V.track, true) !== t.trackBase;
      const reads = plays && before.getUint8(o + V.stepCount) === 1 && before.getUint8(o + V.wait) <= 1;
      if (!reads) { if (cell?.note || cell?.instrument) bad(`cell ${cell.note}, the player read nothing`); continue; }
      if (!cell) { bad('the player reads an event between two rows'); continue; }
      if (s.getUint8(o + V.wait) !== 0) { // a wait; the note goes on or was released
        heard.waits++;
        const released = view.getUint8(before.getUint32(o + V.pattern, true)) === 0x62;
        if (released) heard.offs++;
        eq('note on a wait', released ? NOTE_OFF_VALUE : 0, cell.note);
        continue;
      }
      const note = s.getInt16(o + V.note, true);
      const pl = placed.get(at * 4 + v);
      if (!cell.note || !pl) { bad(`the player starts note ${note}, the grid shows ${cell.note}`); continue; }
      const transpose = playTranspose(Math.floor(row / R), row % R, v);
      heard.notes++;
      if (transpose) heard.transposed++;
      if (!cell.instrument) heard.kept++;
      eq('stored byte', view.getUint8(pl.offset), note);
      eq('note name', periodToPitch(view.getUint16(t.periods + note * 2)), noteValueToPitch(cell.note)!);
      if (cell.instrument) eq('instrument', s.getInt32(o + V.instrument, true) + 1, cell.instrument);
      const arp = s.getUint32(base + P.arpBase, true) + view.getUint32(s.getUint32(base + P.arpOffsets, true) + s.getUint16(o + V.arpTable, true) * 4) + s.getInt16(o + V.arpPos, true);
      due[v] = { index: view.getInt8(arp) + note + transpose };
    }
    before = s;
  }
  if (grid.stops) expect(sample(total + 1).getUint16(base + P.master, true), 'master volume after the end').toBe(0);
  nu.m._free(buf);
  console.log(`[ashley hogg] ${name}: ${total} ticks, row ${grid.rowTicks}, loop ${grid.loopTick}, stops ${grid.stops}, ${JSON.stringify(heard)}, ${wrong.length} wrong`);
  expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  expect(grid.unnamedNotes, 'notes without a cell').toBe(0);
  return { grid, heard };
}

describe('Ashley Hogg: the pattern grid is what the player plays', () => {
  it('nobby the aardvark', async () => {
    const { grid, heard } = await compare('nobby', nobby);
    expect(heard.notes).toBe(4); // two notes, two rounds
    expect(grid.stops).toBe(false);
  }, 120_000);

  it('a driver that plays only voice 4 leaves the other voices of a song empty', async () => {
    const { grid } = await compare('one voice', commandModule('one voice'));
    expect(new Set(grid.placements.map((p) => p.voice))).toEqual(new Set([3]));
  }, 120_000);

  const endings: Ending[] = ['restart', 'restart at an entry', 'stop', 'fade'];
  it.each(endings)('a song of the other commands, ending "%s"', async (ending) => {
    const { grid, heard } = await compare(ending, commandModule(ending));
    expect(grid.stops).toBe(ending === 'stop' || ending === 'fade');
    for (const k of ['offs', 'transposed', 'kept', 'periods'] as const) expect(heard[k], k).toBeGreaterThan(0);
  }, 120_000);

  it('writes a note edit into its own byte at every play and refuses the rest', () => {
    const module = commandModule('restart');
    const { patterns, placements, offs, rowTicks } = buildAshleyHoggOldGrid(module)!;
    expect(applyAshleyHoggGridEdits(module, patterns)).toEqual({ data: module, patched: 0, warnings: [] });
    const cell = (of: typeof patterns, x: { tick: number; voice: number }) => of[Math.floor(x.tick / rowTicks / R)].channels[x.voice].rows[(x.tick / rowTicks) % R];
    const plays = placements.filter((p) => p.offset === placements[0].offset);
    expect(plays.length).toBeGreaterThan(1);
    const edited = structuredClone(patterns);
    for (const p of plays) cell(edited, p).note = p.note + 1;
    const want = module.slice();
    want[plays[0].offset]++;
    expect(applyAshleyHoggGridEdits(module, edited)).toEqual({ data: want, patched: 1, warnings: [] });

    const refused: Array<[{ tick: number; voice: number }, Partial<(typeof patterns)[0]['channels'][0]['rows'][0]>, RegExp]> = [
      [plays[0], { note: 0 }, /not removed/],
      [plays[0], { note: 96 }, /period table/],
      [plays[0], { volume: 0x20 }, /volume and effect/],
      [plays[0], { instrument: 3 }, /only the note/],
      [offs[0], { note: 30 }, /releases/],
      [{ tick: 0, voice: 2 }, { note: 30 }, /no note stored/],
    ];
    for (const [x, change, why] of refused) {
      const other = structuredClone(patterns);
      Object.assign(cell(other, x), change);
      const { data, warnings } = applyAshleyHoggGridEdits(module, other);
      expect(data).toEqual(module);
      const row = x.tick / rowTicks;
      expect(warnings).toEqual([expect.stringContaining(` voice ${x.voice + 1}, pattern ${Math.floor(row / R)}, row ${row % R}: `)]);
      expect(warnings[0]).toMatch(why);
    }
  });
});

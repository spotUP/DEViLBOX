/**
 * Mike Davies (.md): the grid is what the player plays. Every tune runs headless in the real player (nuade, id 'mikedavies')
 * to the end of the grid and, where it does not stop, a second time round. On every tick a voice reads a note the grid has
 * that note: the stored word, which with the layout's play transpose is the index and the period the player set, and the
 * instrument whose sample, length and volume the player holds. On every other tick there is no cell.
 * Strider, the one song on disk, has no loops in its tracks: a tune made of the commands it lacks runs through the same player.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import { parseMikeDaviesFile } from '../MikeDaviesParser';
import {
  applyMikeDaviesGridEdits, buildMikeDaviesGrid, mikeDaviesSubsongCount, mikeDaviesTables, MIKE_DAVIES_ROWS_PER_PATTERN as R,
} from '../MikeDaviesGrid';

const strider = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/mike-davies/strider.md')));
const RATE = 48000;
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
const LOAD_ADDRESS = 0xf000;
/** MdPlayer (third-party/nuade/include/nuade/players/mikedavies.h) in wasm32. */
const P = { moduleSize: 8, subsongCount: 532, voices: 552, voice: 80, size: 896 };
const V = { paulaPeriod: 6, paulaVolume: 8, period: 28, volume: 30, sample: 36, words: 40, duration: 44, main: 48, note: 76 };
const NO_TRACK = 0xffffffff;

/** Tune 0 replaced by three voices with loops, a call inside a called track, plain track ends and a changed transpose. */
function commandModule(ending: number[]): Uint8Array {
  const t = mikeDaviesTables(strider)!;
  const at = (strider.length + 1) & ~1;
  const inner = [0x1e, 5, 0x94];
  const outer = [0x9e, 2, 0x20, 3, 0x21, 3, 0x9d, 0x94];
  const nested = [0x22, 4, 0x95, 2, 5, 0, 0];
  const words: number[] = [];
  const place = (track: number[]): number => { const start = at + words.length * 2; words.push(...track); return start; };
  const call = (plays: number, transpose: number, start: number): number[] => {
    const address = t.base + start;
    return [0x95, plays, transpose & 0xffff, Math.floor(address / 65536), address & 0xffff];
  };
  const innerAt = place(inner), outerAt = place(outer);
  // The position of a called track stays when it calls another one: the new track is entered 4 bytes in.
  const target = place([0x10, 1, 0x23, 6, 0x94]);
  const nestedAt = place([...nested.slice(0, 2), ...call(2, 5, target)]);
  const first = place([0x80, 0x1c, 2, ...call(3, 7, outerAt), ...call(1, -3, innerAt), 0x9e, 3, 0x1d, 4, 0x9d, ...ending]);
  // A call in a called track moves the main track on once more: these five words are never played.
  const skipped = [0x26, 3, 0x26, 3, 0x94];
  const second = place([0x81, ...call(1, 2, nestedAt), ...skipped, 0x24, 7, 0x84, 0, 9, ...ending]);
  const out = new Uint8Array(at + words.length * 2);
  out.set(strider);
  words.forEach((w, i) => { out[at + i * 2] = w >> 8; out[at + i * 2 + 1] = w & 0xff; });
  const view = new DataView(out.buffer);
  view.setUint32(t.subsongs, t.base + first);
  view.setUint32(t.subsongs + 4, t.base + second);
  view.setUint32(t.subsongs + 8, NO_TRACK);
  view.setUint32(t.subsongs + 12, NO_TRACK);
  return out;
}

async function compare(bytes: Uint8Array, tune: number) {
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, 'song.md', 'mikedavies');
  expect(nu.start(tune)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
  const init = read();
  const bases: number[] = [];
  for (let o = 0; o + P.size <= size; o += 4) {
    if (init.getUint32(o + P.moduleSize, true) === bytes.length && init.getUint32(o + P.subsongCount, true) === mikeDaviesSubsongCount(bytes)) bases.push(o);
  }
  expect(bases, `the player in ${size} bytes of state`).toHaveLength(1);

  const t = mikeDaviesTables(bytes)!;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const grid = buildMikeDaviesGrid(bytes, 'song.md', tune)!;
  const song = parseMikeDaviesFile(bytes.slice().buffer, 'song.md', { count: mikeDaviesSubsongCount(bytes), current: tune, fileName: 'song.md' });
  const playTranspose = song.uadeVariableLayout!.playTranspose!;
  const rows = song.patterns.reduce((n, p) => n + p.length, 0);
  expect(rows * song.initialSpeed!).toBe(grid.ticks);
  expect(song.restartPosition! * R * song.initialSpeed!).toBe(grid.loopTick);
  const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
  const unheard = new Set(grid.unheard.map((p) => p.tick * 4 + p.voice));

  const heard = { ticks: 0, notes: 0, rests: 0, unheard: 0, transposed: 0, instruments: new Set<number>() };
  const wrong: string[] = [];
  const total = grid.stops ? grid.ticks : 2 * grid.ticks - grid.loopTick;
  let rendered = 0, before = init;
  for (let tick = 0; tick < total; tick++) {
    // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    nu.render(until - rendered, false);
    rendered = until;
    const s = read();
    heard.ticks++;
    const at = tick < grid.ticks ? tick : grid.loopTick + tick - grid.ticks;
    const restarted = tick === 0 || (tick === grid.ticks && grid.loopTick === 0);
    for (let v = 0; v < 4; v++) {
      const o = bases[0] + P.voices + v * P.voice;
      const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
      const eq = (name: string, player: number, shown: number) => { if (player !== shown) bad(`${name} ${player}, grid ${shown}`); };
      const row = at / grid.rowTicks;
      const cell = Number.isInteger(row) ? song.patterns[Math.floor(row / R)].channels[v].rows[row % R] : undefined;
      const active = s.getUint32(o + V.main, true) !== NO_TRACK;
      const reads = active && (restarted || before.getUint16(o + V.duration, true) === 1);
      if (!reads) {
        if (cell?.note || cell?.instrument) bad(`cell ${cell.note}, the player read nothing`);
        continue;
      }
      if (!cell) { bad('the player reads a note between two rows'); continue; }
      const period = s.getUint16(o + V.period, true), index = s.getInt16(o + V.note, true);
      if (unheard.has(at * 4 + v)) {
        heard.unheard++;
        if (period >= t.minPeriod) bad(`period ${period} sounds, the grid says it does not`);
        if (cell.note) bad('a cell for a note that does not sound');
        continue;
      }
      eq('Paula period', s.getUint16(o + V.paulaPeriod, true), period);
      if (cell.note === NOTE_OFF_VALUE) {
        heard.rests++;
        eq('volume of a rest', s.getUint8(o + V.paulaVolume), 0);
        continue;
      }
      const pl = placed.get(at * 4 + v);
      if (!cell.note || !pl) { bad(`the player starts note ${index}, the grid shows none`); continue; }
      const transpose = playTranspose(Math.floor(row / R), row % R, v);
      heard.notes++;
      heard.instruments.add(cell.instrument!);
      if (transpose) heard.transposed++;
      eq('stored word', view.getUint16(pl.offset - 1), cell.note - pl.delta);
      eq('note', index, view.getUint16(pl.offset - 1) + transpose);
      eq('period note', periodToPitch(period), noteValueToPitch(cell.note)! + transpose);
      const record = t.instruments + (cell.instrument! - 1) * 24;
      eq('sample', s.getUint32(o + V.sample, true) - LOAD_ADDRESS, view.getUint32(record) - t.base);
      eq('sample words', s.getUint16(o + V.words, true), view.getUint16(record + 6));
      eq('volume', s.getUint16(o + V.volume, true), view.getUint16(record + 14));
    }
    before = s;
  }
  if (grid.stops) {
    nu.render(Math.round((total + 0.5) * FRAMES_PER_TICK) - rendered, false);
    const s = read();
    for (let v = 0; v < 4; v++) if (s.getUint32(bases[0] + P.voices + v * P.voice + V.main, true) !== NO_TRACK) wrong.push(`voice ${v} plays on after the stop`);
  }
  nu.m._free(buf);
  if (process.env.MD_REPORT) console.log(tune, 'ticks', grid.ticks, 'row', grid.rowTicks, 'patterns', song.patterns.length, 'loop', grid.loopTick, 'stops', grid.stops, JSON.stringify({ ...heard, instruments: [...heard.instruments] }), 'range', Math.min(...grid.placements.map((p) => p.note)), Math.max(...grid.placements.map((p) => p.note)), 'delta', [...new Set(grid.placements.map((p) => p.delta))], wrong.length, wrong.slice(0, 8));
  expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  expect(grid.unnamedNotes, 'notes without a cell').toBe(0);
  return { grid, heard };
}

describe('Mike Davies: the pattern grid is what the player plays', () => {
  it('finds the five tunes', () => {
    expect(mikeDaviesSubsongCount(strider)).toBe(5);
  });

  it.each([0, 1, 2, 3, 4])('strider tune %i', async (tune) => {
    const { heard } = await compare(strider, tune);
    expect(heard.notes).toBeGreaterThan(0);
  }, 300_000);

  it.each([['restart', [0xff]], ['stop', [0xfe]], ['track end', [0x94]]] as const)('loops, a call in a called track, a rest, and the ending "%s"', async (name, ending) => {
    const { grid, heard } = await compare(commandModule([...ending]), 0);
    expect(grid.stops).toBe(name === 'stop');
    expect(heard.transposed).toBeGreaterThan(0);
    expect(heard.rests).toBeGreaterThan(0);
  }, 300_000);

  it('writes a note edit into its own word and refuses the rest', () => {
    const { patterns, placements, rests, rowTicks } = buildMikeDaviesGrid(strider)!;
    expect(applyMikeDaviesGridEdits(strider, patterns)).toEqual({ data: strider, patched: 0, warnings: [] });
    const place = (tick: number) => { const row = tick / rowTicks; return [Math.floor(row / R), row % R] as const; };
    const cell = (of: typeof patterns, tick: number, voice: number) => { const [p, r] = place(tick); return of[p].channels[voice].rows[r]; };
    const pl = placements[0];
    const edited = structuredClone(patterns);
    for (const p of placements) if (p.offset === pl.offset) cell(edited, p.tick, p.voice).note = p.note + 1;
    const want = strider.slice();
    want[pl.offset]++;
    expect(applyMikeDaviesGridEdits(strider, edited)).toEqual({ data: want, patched: 1, warnings: [] });

    const other = structuredClone(patterns);
    cell(other, pl.tick, pl.voice).note = 0;
    const next = placements[1], rest = rests[0];
    cell(other, next.tick, next.voice).instrument = 9;
    cell(other, rest.tick, rest.voice).note = 30;
    other[0].channels[3].rows[5].note = 30;
    const { data, warnings } = applyMikeDaviesGridEdits(strider, other);
    expect(data).toEqual(strider);
    expect(warnings).toHaveLength(4);
    for (const [v, tick] of [[pl.voice, pl.tick], [next.voice, next.tick], [rest.voice, rest.tick], [3, 5 * rowTicks]]) {
      const [p, r] = place(tick);
      expect(warnings).toContainEqual(expect.stringContaining(` voice ${v + 1}, pattern ${p}, row ${r}: `));
    }
  });
});

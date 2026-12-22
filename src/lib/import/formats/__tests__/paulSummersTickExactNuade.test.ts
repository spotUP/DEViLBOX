/**
 * Paul Summers (.snk): the grid is what the player plays. Every tune runs headless in the real player (nuade, id
 * 'paulsummers') to the end of the grid, or a second time round its loop. On every tick a voice reads its stream the grid
 * has a cell, from the same stored byte, with the note of the period the player set and the player's instrument number; on
 * every other tick (a tempo tick too) it has none. Volume and slide commands are followed from the effect columns alone
 * and must give the player's values on every tick. The one song on disk has no slide, LengthHigh or timer value, so a
 * second file with a stream that has them is made from it.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerCell } from '@/types';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { parsePaulSummersFile } from '../PaulSummersParser';
import { buildPaulSummersGrid, detectPaulSummers, PAUL_SUMMERS_ROWS_PER_PATTERN as R } from '../paulSummersGrid';
import { PS_FX } from '../commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from '../paulRobothamGrid';

const SONG = join(process.cwd(), 'public/data/songs/paul-summers/everton_fc_-_jingles.snk');
const RATE = 48000;
/** PsPlayer (third-party/nuade/players/paulsummers/paulsummers.c) in wasm32: field offsets of the player state. */
const SIZE = 944;
const AT = { voices: 44, voice: 208, volume: 8, dma: 9, stream: 28, length: 164, stopped: 168, stopDone: 169, active: 170, step: 182, steps: 183, period: 200, instrument: 204 };

/** The module with tune 1 replaced by one voice that slides, holds a note over 255 ticks, repeats and jumps back. */
function slidingModule(source: Uint8Array): Uint8Array {
  const { songTable } = detectPaulSummers(source)!;
  const table = 0xd6e;
  const start = (source.length + 1) & ~1;
  const s32 = (v: number): number[] => [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
  const note = buildPaulSummersGrid(source, '')!.placements.find((p) => p.table === table && p.note < NOTE_OFF_VALUE)!;
  const byte = note.note - note.delta;
  const stream = [0x86, ...s32(table - (start + 1)), 0x8e, 40, 0x89, 12];
  stream.push(0x84, 0, 3);
  stream.push(0xf8, 0, 2, 0xf8, 32, 3, 0xf8, 64, 5, byte, 20); // a slide of three positions
  stream.push(0x8e, 20, byte, 1, 0x80, 4, 0x85);
  stream.push(0x89, 5, 0xf8, 16, 2, 0xf8, 48, 9, byte, 6); // cut by the end of the note
  stream.push(0x87, 1, byte, 10); // 0x10a ticks
  stream.push(0x81, ...s32(9 - (stream.length + 1)));
  const out = new Uint8Array(start + stream.length);
  out.set(source);
  out.set(stream, start);
  out.set([...s32(start - songTable), ...s32(0), ...s32(0), ...s32(0), 0x90, 0xf0, 0x30, 0x00], songTable + 20);
  return out;
}

async function compare(bytes: Uint8Array, tune: number) {
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, 'song.snk', 'paulsummers');
  const size = nu.m._nw_state_size();
  expect(size - SIZE, 'the struct, rounded up by the allocator').toBeGreaterThanOrEqual(0);
  expect(size - SIZE).toBeLessThan(8);
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
  const grid = buildPaulSummersGrid(bytes, 'song.snk', tune)!;
  const song = await parsePaulSummersFile(bytes.slice().buffer, 'song.snk', tune);
  const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
  expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(grid.ticks);

  expect(nu.start(tune)).not.toBe(false);
  const framesPerTick = (RATE * grid.timer) / 709379;
  const loop = grid.loopTick >= 0 ? grid.ticks - grid.loopTick : 0;
  const wrong: string[] = [];
  const heard = { notes: 0, offs: 0, slides: 0, silentTicks: 0 };
  const fx = [0, 1, 2, 3].map(() => ({ volume: 0, steps: 0, step: 0 }));
  let rendered = 0, before: DataView | null = null;
  for (let tick = 0; tick < grid.ticks + loop; tick++) {
    // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
    const until = Math.round((tick + 0.5) * framesPerTick);
    nu.render(until - rendered, false);
    rendered = until;
    const s = read();
    const row = tick < grid.ticks ? tick : grid.loopTick + ((tick - grid.ticks) % loop);
    for (let v = 0; v < 4; v++) {
      const o = AT.voices + v * AT.voice;
      const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
      const cell: TrackerCell = song.patterns[Math.floor(row / R)].channels[v].rows[row % R];
      for (const [typ, val] of EFFECT_SLOTS) {
        if (cell[typ] === PS_FX.volume) fx[v].volume = cell[val]! & 0x7f;
        if (cell[typ] === PS_FX.slideSteps) fx[v].steps = cell[val]!;
        if (cell[typ] === PS_FX.slideStep) { fx[v].step = cell[val]!; heard.slides++; }
      }
      if (s.getUint8(o + AT.volume) !== fx[v].volume) bad(`volume ${s.getUint8(o + AT.volume)}, effects ${fx[v].volume}`);
      if (s.getUint8(o + AT.steps) !== fx[v].steps) bad(`slide steps ${s.getUint8(o + AT.steps)}, effects ${fx[v].steps}`);
      if (s.getUint8(o + AT.step) !== fx[v].step) bad(`slide position ${s.getUint8(o + AT.step)}, effects ${fx[v].step}`);

      const stream = s.getUint32(o + AT.stream, true), stopped = !!s.getUint8(o + AT.stopped);
      const moved = !before ? !!s.getUint8(o + AT.active) : stream !== before.getUint32(o + AT.stream, true) || stopped !== !!before.getUint8(o + AT.stopped);
      if (!moved) { heard.silentTicks++; if (cell.note) bad(`cell ${cell.note}, the player read nothing`); continue; }
      if (stopped) { if (cell.note !== NOTE_OFF_VALUE) bad(`the voice ends, cell ${cell.note}`); continue; }
      const at = stream - 2;
      if (placed.get(row * 4 + v)?.offset !== at) bad(`byte ${at}, grid ${placed.get(row * 4 + v)?.offset}`);
      const sounding = !!s.getUint8(o + AT.dma);
      if (cell.note === NOTE_OFF_VALUE) { heard.offs++; if (sounding) bad('the player sounds, the cell is a note off'); continue; }
      heard.notes++;
      // a note of one tick is cut on the tick it starts
      if (!sounding && s.getUint16(o + AT.length, true) > 0) bad(`cell ${cell.note}, the player is silent`);
      if (periodToNote(s.getInt32(o + AT.period, true)) !== cell.note) bad(`period ${s.getInt32(o + AT.period, true)}, cell ${cell.note}`);
      if (s.getInt32(o + AT.instrument, true) + 1 !== cell.instrument) bad(`instrument ${s.getInt32(o + AT.instrument, true) + 1}, cell ${cell.instrument}`);
    }
    before = s;
  }
  if (!loop) {
    const until = Math.round((grid.ticks + 0.5) * framesPerTick);
    nu.render(until - rendered, false);
    const s = read();
    expect([0, 1, 2, 3].map((v) => s.getUint8(AT.voices + v * AT.voice + AT.stopDone)), 'every voice has ended').toEqual([1, 1, 1, 1]);
  }
  nu.m._free(buf);
  if (process.env.PS_REPORT) console.log(tune, grid.ticks, grid.loopTick, grid.timer, JSON.stringify(heard), wrong.length, wrong.slice(0, 8));
  expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  return { grid, heard };
}

describe('Paul Summers: the pattern grid is what the player plays', () => {
  const source = new Uint8Array(readFileSync(SONG));

  it.each([0, 1, 2, 3, 4, 5])('tune %i', async (tune) => {
    const { heard } = await compare(source, tune);
    expect(heard.notes).toBeGreaterThan(0);
  }, 120_000);

  it('slides, long notes, repeats and the timer of a song', async () => {
    const { grid, heard } = await compare(slidingModule(source), 0);
    expect(grid.loopTick).toBeGreaterThanOrEqual(0);
    expect(grid.timer).toBe(0x3000);
    expect(heard.slides).toBeGreaterThan(10);
  }, 120_000);
});

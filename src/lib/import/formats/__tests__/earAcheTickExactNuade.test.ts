/**
 * EarAche: the grid is what the player plays. Both songs run headless in the real player (nuade, id 'earache') for one
 * pass: each grid row is the module row the player is on, in play order and for as many ticks as the grid's speed; each
 * note cell starts the player's note on that row, and the period it plays is that grid note (the grid showed every note
 * one octave too high before 2026-12-21).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { decodeEarAcheCell, encodeEarAcheCell } from '@/engine/uade/encoders/EarAcheEncoder';
import { parseEarAcheFile } from '../EarAcheParser';

const SONGS = join(process.cwd(), 'public/data/songs/earache');
const RATE = 48000;
const ROWS_AT = 4 + 0x18;

/**
 * What the instrument adds to the note's period on its first tick (earache.c `note_period`, `slide_step`): its fine tune,
 * shifted by the note's octave, and the first pitch table step when the slide waits one tick. Not part of the typed note.
 */
function instrumentOffset(file: Uint8Array, note: number, inst: number): number {
  const u32 = (at: number) => new DataView(file.buffer, file.byteOffset).getUint32(4 + at);
  const at = 4 + u32(8) + inst * 16;
  const s8 = (b: number) => (b << 24) >> 24;
  const fine = s8(file[at + 10]!) << ((5 - Math.floor(note / 12)) & 7);
  const arpeggio = (file[at + 3]! & 0x80) !== 0;
  return fine + (!arpeggio && file[at + 6] === 1 ? s8(file[4 + u32(20) + (file[at + 3]! & 0x7f) * 64]!) : 0);
}

/** EaPlayer (third-party/nuade/include/nuade/players/earache.h) in wasm32: field offsets of the player state. */
const AT = { row: 48, speedTicks: 56, voices: 60, voiceSize: 64, period: 28, note: 30, instrument: 60 };

describe('EarAche: the pattern grid is what the player plays', () => {
  it.each(['bladerunner.ea', 'skythebest.ea'])('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(SONGS, name)));
    const song = parseEarAcheFile(bytes.slice().buffer, name);
    const offsetOf = song.uadePatternLayout!.getCellFileOffset!;
    let speed = song.initialSpeed;
    const grid = song.songPositions.flatMap((p) => song.patterns[p]!.channels[0]!.rows.map((first, row) => {
      if (first.effTyp2 === 0x0f) speed = first.eff2;
      return { p, row, speed };
    }));

    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'earache');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const wrong: string[] = [];
    let step = -1, last = -1, started = 0, checked = 0, frame = 0;
    const lengths: number[] = [];
    while (step < grid.length) {
      const r = nu.render(240, true);
      frame += r.frames;
      if (!r.frames) break;
      nu.m._nw_state_read(0, size, buf);
      const s = new DataView(nu.m.HEAPU8.buffer, buf, size);
      const left = s.getUint8(AT.speedTicks);
      const newRow = last < 0 || left > last; // a new row sets the countdown back up
      last = left;
      if (!newRow) continue;
      if (step >= 0) lengths.push(frame - started);
      started = frame;
      step++;
      const g = grid[step];
      if (!g) break;
      const row = s.getUint16(AT.row, true);
      if (offsetOf(g.p, g.row, 0) !== ROWS_AT + row * 8) wrong.push(`step ${step}: player row ${row}, grid pattern ${g.p} row ${g.row}`);
      for (let v = 0; v < 4; v++) {
        const at = AT.voices + v * AT.voiceSize;
        const cell = song.patterns[g.p]!.channels[v]!.rows[g.row]!;
        const raw = bytes[offsetOf(g.p, g.row, v)]!, inst = bytes[offsetOf(g.p, g.row, v) + 1]!;
        const note = s.getUint8(at + AT.note), period = s.getUint16(at + AT.period, true) - instrumentOffset(bytes, raw, inst);
        if ((cell.note !== 0) !== (raw !== 0)) wrong.push(`step ${step} voice ${v}: byte ${raw}, cell ${cell.note}`);
        if (!cell.note) continue;
        checked++;
        if (note !== raw || s.getInt32(at + AT.instrument, true) !== inst || cell.instrument !== inst + 1) wrong.push(`step ${step} voice ${v}: plays ${note}, file ${raw}/${inst}, cell instrument ${cell.instrument}`);
        if (periodToGridNote(period) !== cell.note) wrong.push(`step ${step} voice ${v}: period ${period} is note ${periodToGridNote(period)}, grid ${cell.note}`);
      }
    }
    nu.m._free(buf);
    nu.close();
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(step).toBeGreaterThanOrEqual(grid.length); // the pass was played to its end
    expect(checked).toBeGreaterThan(100);
    // Grid time is audio time: a row lasts its speed in ticks of 14187 / 709379 s; seen at most one render block off.
    const tick = (RATE * 14187) / 709379;
    expect(lengths.map((n, i) => ({ i, n, due: grid[i]!.speed * tick })).filter((x) => Math.abs(x.n - x.due) > 480).slice(0, 5)).toEqual([]);
    const insts = Math.max(...song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((x) => x.instrument))));
    expect(song.instruments.length).toBeGreaterThanOrEqual(insts);
  }, 120000);

  it('writes every cell byte pair back unchanged', () => {
    for (let note = 0; note < 256; note++) for (const inst of [0, 1, 7, 254]) {
      expect([...encodeEarAcheCell(decodeEarAcheCell([note, inst]))]).toEqual([note, inst]);
    }
  });
});

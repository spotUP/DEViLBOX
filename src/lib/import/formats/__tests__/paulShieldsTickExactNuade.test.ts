/**
 * Paul Shields: the grid is what the player plays. Each song runs headless in the real player (nuade, id 'paulshields')
 * for the grid's whole length: on every tick a voice starts a note exactly where the grid has a cell, from the stored
 * note byte of that cell, with the cell's sample and at the cell's pitch
 * plus the order list's transpose.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { parsePaulShieldsFile } from '../PaulShieldsParser';
import { buildPaulShieldsGrid, PAUL_SHIELDS_ROWS_PER_PATTERN } from '../paulShieldsGrid';

const RATE = 48000;
const TICK = RATE / 50;
/** PSH_ENVELOPE_END (ps_internal.h). */
const ENVELOPE_END = 0x80;
/** PshPlayer (third-party/nuade/include/nuade/players/paulshields.h) in wasm32: field offsets of the player state. */
const AT = {
  samples: 36, sampleSize: 20, voices: 552, voiceSize: 104, paula: 968, paulaSize: 28, paulaPeriod: 6,
  dmaPending: 3, direct: 2, noteOffset: 6, sample: 12, stream: 40, period: 58, periodSlide: 64, pitchRestart: 72, pitchInterval: 80,
};

describe('Paul Shields: the pattern grid is what the player plays', () => {
  it.each(['airball-gameover.ps', 'amigasoccer-1.ps', 'amnios-highscore.ps', 'jug-hiscore.ps'])('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/paul-shields', name)));
    const grid = buildPaulShieldsGrid(bytes, name)!;
    const slideOp = grid.variant === 'veryold' ? 0x84 : 0x20;
    const placed = new Map(grid.placements.map((p) => [`${p.voice}:${p.tick}`, p]));

    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'paulshields');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return nu.m.HEAPU8.slice(buf, buf + size); };
    const voicesOf = (b: Uint8Array) => b.subarray(AT.voices, AT.voices + 4 * AT.voiceSize).join();
    const wrong: string[] = [];
    let before = voicesOf(read()), tick = -1, frame = 0, tickFrame = 0, played = 0, pitched = 0;
    while (tick < grid.ticks) {
      const r = nu.render(240, true);
      if (!r.frames) break;
      frame += r.frames;
      const b = read(), now = voicesOf(b);
      if (now === before) { if (frame - tickFrame > RATE) break; continue; }
      before = now;
      tick += tick < 0 ? 1 : Math.max(1, Math.round((frame - tickFrame) / TICK));
      tickFrame = frame;
      if (tick >= grid.ticks) break;
      const s = new DataView(b.buffer, b.byteOffset, size);
      for (let v = 0; v < 4; v++) {
        const o = AT.voices + v * AT.voiceSize;
        const started = s.getUint8(o + AT.dmaPending) !== 0;
        const p = placed.get(`${v}:${tick}`);
        if (started !== !!p) { wrong.push(`tick ${tick} voice ${v}: started ${started}, cell ${p?.note ?? 0}`); continue; }
        if (!p) continue;
        played++;
        const row = tick / grid.rowTicks;
        const cell = grid.patterns[Math.floor(row / PAUL_SHIELDS_ROWS_PER_PATTERN)]!.channels[v]!.rows[row % PAUL_SHIELDS_ROWS_PER_PATTERN]!;
        if (cell.note !== p.note) wrong.push(`tick ${tick} voice ${v}: placement ${p.note}, cell ${cell.note}`);
        const dur = p.offset + (bytes[p.offset - 1] === slideOp && s.getUint32(o + AT.periodSlide, true) !== 0 ? 2 : 1);
        const end = dur + (bytes[dur] === 0 ? 3 : 1);
        if (s.getInt32(o + AT.stream, true) !== end) wrong.push(`tick ${tick} voice ${v}: stream ${s.getInt32(o + AT.stream, true)}, cell byte ends ${end}`);
        const sampleStart = p.instrument ? s.getUint32(AT.samples + (p.instrument - 1) * AT.sampleSize, true) : -1;
        if (p.instrument && s.getUint32(o + AT.sample, true) !== sampleStart) wrong.push(`tick ${tick} voice ${v}: sample ${s.getUint32(o + AT.sample, true)}, cell ${p.instrument} ${sampleStart}`);
        // A slide's first step is already in the period: the byte check above covers those notes.
        if (s.getUint32(o + AT.periodSlide, true) !== 0) continue;
        pitched++;
        // A one-tick envelope has taken its first step too: note units for a table note, period for a direct one.
        const first = bytes[s.getInt32(o + AT.pitchRestart, true)]!;
        const step = s.getUint8(o + AT.pitchInterval) === 1 && first !== ENVELOPE_END ? (first << 24) >> 24 : 0;
        if (step !== 0 && !s.getUint8(o + AT.direct)) {
          const units = s.getUint16(o + AT.period, true) - step;
          if (units !== bytes[p.offset]! * 8) wrong.push(`tick ${tick} voice ${v}: units ${units}, stored byte ${bytes[p.offset]}`);
          continue;
        }
        const period = s.getUint16(AT.paula + v * AT.paulaSize + AT.paulaPeriod, true) - s.getInt16(o + AT.noteOffset, true) - step;
        if (periodToGridNote(period) !== p.note + p.transpose) wrong.push(`tick ${tick} voice ${v}: period ${period} is note ${periodToGridNote(period)}, cell ${p.note} + ${p.transpose} (byte ${bytes[p.offset]})`);
      }
    }
    nu.m._free(buf);
    nu.close();
    expect(wrong.slice(0, 8)).toEqual([]);
    expect(played).toBe(grid.placements.length);
    expect(pitched).toBeGreaterThan(0);

    // What the order list adds is reported beside the cell, not written into it.
    const layout = parsePaulShieldsFile(bytes.slice().buffer, name).uadeVariableLayout!;
    for (const p of grid.placements) {
      const row = p.tick / grid.rowTicks;
      expect(layout.playTranspose!(Math.floor(row / PAUL_SHIELDS_ROWS_PER_PATTERN), row % PAUL_SHIELDS_ROWS_PER_PATTERN, p.voice)).toBe(p.transpose);
    }
    if (name === 'jug-hiscore.ps') expect(new Set(grid.placements.map((p) => p.transpose)).has(12)).toBe(true);
  }, 120000);
});

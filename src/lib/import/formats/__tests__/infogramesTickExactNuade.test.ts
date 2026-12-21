/**
 * Infogrames (DUM): the grid is what the player plays. Each song runs headless in the real player (nuade, id
 * 'infogrames') to the end of the grid: on every tick a voice reads a note exactly where the grid has a cell, from the
 * stored byte of that cell, and the period it plays is the cell's note plus the transpose of the pattern stream.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { INFOGRAMES_PERIODS } from '@/engine/uade/encoders/InfogramesEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { parseInfogramesFile } from '../InfogramesParser';

const RATE = 48000;
/** IgPlayer (third-party/nuade/include/nuade/players/infogrames.h) in wasm32: field offsets of the player state. */
const AT = { tempoCounter: 56, voices: 64, voiceSize: 60, track: 4, pattern: 8, stopped: 13, period: 18 };

describe('Infogrames: the pattern grid is what the player plays', () => {
  it.each([
    ['advantage tennis-intro.dum', 'advantage tennis-intro.ins'],
    ['bob4e.dum', 'bob4.ins'],
    ['ranx.dum', 'ranx.ins'],
  ])('%s', async (name, samples) => {
    const load = (f: string) => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/infogrames', f)));
    const bytes = load(name);
    const song = parseInfogramesFile(bytes.slice().buffer, name);
    const layout = song.uadePatternLayout!;
    // The first note is read at tick 0, every later one on the last tick of the step before its row.
    const cells = new Map<string, { off: number; note: number; transpose: number }>();
    let lastTick = 0;
    song.patterns.forEach((p, k) => p.channels.forEach((ch, v) => ch.rows.forEach((cell, r) => {
      const off = layout.getCellFileOffset!(k, r, v);
      if (off < 0) return;
      const tick = Math.max(0, (k * layout.rowsPerPattern + r) * song.initialSpeed - 1);
      lastTick = Math.max(lastTick, tick);
      cells.set(`${v}:${tick}`, { off, note: cell.note, transpose: layout.playTranspose?.(k, r, v) ?? 0 });
    })));

    const nu = await NuadeHeadless.create(RATE);
    nu.addFile(samples, load(samples));
    nu.open(bytes, name, 'infogrames');
    expect(nu.start(0)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const at = (s: DataView, v: number, field: number) => s.getInt32(AT.voices + v * AT.voiceSize + field, true);
    const wrong: string[] = [];
    let before = read(), tick = -1, played = 0;
    while (tick < lastTick) {
      if (!nu.render(240, false).frames) break;
      const s = read();
      if (s.getUint8(AT.tempoCounter) === before.getUint8(AT.tempoCounter)) continue;
      tick++;
      for (let v = 0; v < 4; v++) {
        const o = AT.voices + v * AT.voiceSize;
        const stream = at(s, v, AT.pattern);
        const started = !s.getUint8(o + AT.stopped) && (stream !== at(before, v, AT.pattern) || at(s, v, AT.track) !== at(before, v, AT.track));
        const cell = cells.get(`${v}:${tick}`);
        if (started !== !!cell) { wrong.push(`tick ${tick} voice ${v}: started ${started}, cell ${cell?.note ?? 'none'}`); continue; }
        if (!cell) continue;
        played++;
        if (stream - 1 !== cell.off) wrong.push(`tick ${tick} voice ${v}: byte ${stream - 1}, cell ${cell.off}`);
        const period = s.getUint16(o + AT.period, true);
        if (cell.note !== periodToGridNote(INFOGRAMES_PERIODS[bytes[cell.off]]) || periodToGridNote(period) !== cell.note + cell.transpose) {
          wrong.push(`tick ${tick} voice ${v}: period ${period} is note ${periodToGridNote(period)}, cell ${cell.note} + ${cell.transpose} (byte ${bytes[cell.off]})`);
        }
      }
      before = s;
    }
    nu.m._free(buf);
    nu.close();
    expect({ count: wrong.length, first: wrong.slice(0, 8) }).toEqual({ count: 0, first: [] });
    expect(played).toBe(cells.size);
    if (name === 'ranx.dum') expect(new Set([...cells.values()].map((c) => c.transpose))).toContain(-12);
  }, 120000);
});

/**
 * Core Design: the grid is what the player plays. Each song runs headless in the real player (nuade, id 'coredesign')
 * to the end of the grid: on every tick a track reads an event exactly where the grid has a cell, from that cell's
 * stored byte; the period it plays is the cell's note plus the order list's transpose, with the instrument last shown.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { parseCoreDesignFile, readCoreDesignGrid } from '../CoreDesignParser';

const RATE = 48000;
/** Offset of the code hunk in the file: the player's offsets count from it. */
const CODE = 32;
/** CdPlayer (third-party/nuade/include/nuade/players/coredesign.h) in wasm32, with the `file_size` patch 0022 adds. Counted from
 * the start: the state's size is its allocation's, which is rounded up. */
const TRACK = { at: 340, size: 44, count: 3, patternPos: 8, instrument: 12, noteTicks: 27, active: 28 };
const VOICE = { at: 84, size: 64, period: 32 };

describe('Core Design: the pattern grid is what the player plays', () => {
  it.each(['dynamite dux.core', 'action fighter.core', 'rick dangerous.core'])('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/core-design', name)));
    const song = parseCoreDesignFile(bytes.slice().buffer, name);
    const layout = song.uadePatternLayout!;
    const grid = readCoreDesignGrid(bytes, CODE)!;
    const instruments = new DataView(bytes.buffer, bytes.byteOffset).getUint32(CODE + 32);
    const cellAt = (tick: number, c: number) => {
      const p = Math.floor(tick / layout.rowsPerPattern), r = tick % layout.rowsPerPattern;
      const cell = song.patterns[p].channels[c].rows[r];
      return { cell, off: layout.getCellFileOffset!(p, r, c), transpose: layout.playTranspose!(p, r, c) };
    };

    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'coredesign');
    expect(nu.start(grid.subsong)).not.toBe(false);
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const tracks = TRACK.at, voices = VOICE.at;
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const wrong: string[] = [];
    const shown = [1, 1, 1];
    let before = read(), tick = -1, notes = 0;
    while (tick < grid.songTicks - 1) {
      if (!nu.render(240, false).frames) break;
      const s = read();
      let changed = false;
      for (let i = tracks; i < tracks + TRACK.count * TRACK.size; i++) changed ||= s.getUint8(i) !== before.getUint8(i);
      if (!changed) continue;
      tick++;
      for (let c = 0; c < TRACK.count; c++) {
        const o = tracks + c * TRACK.size;
        const { cell, off, transpose } = cellAt(tick, c);
        const pos = s.getUint32(o + TRACK.patternPos, true) + CODE;
        // An event is read on the tick its predecessor's counter runs out; a pattern end met on that tick wraps it instead.
        const started = before.getUint8(o + TRACK.noteTicks) === 1 && s.getUint8(o + TRACK.active) === 1
          && s.getUint8(o + TRACK.noteTicks) === bytes[pos - 1] && bytes[pos - 2] < 0x80;
        const has = cell.period !== undefined;
        if (started !== has) { wrong.push(`tick ${tick} track ${c}: started ${started}, cell ${has}`); continue; }
        if (!has) continue;
        if (cell.instrument) shown[c] = cell.instrument;
        const playing = (s.getUint32(o + TRACK.instrument, true) - instruments) / 14 + 1;
        if (playing !== shown[c]) wrong.push(`tick ${tick} track ${c}: instrument ${playing}, cell ${shown[c]}`);
        if (cell.period === 0x7f) continue;
        notes++;
        if (cell.period !== 0x7e && pos - 2 !== off) wrong.push(`tick ${tick} track ${c}: byte ${pos - 2}, cell ${off}`);
        const period = s.getUint16(voices + (c + 1) * VOICE.size + VOICE.period, true);
        if (!(cell.note > 0) || periodToNote(period) !== cell.note + transpose) {
          wrong.push(`tick ${tick} track ${c}: period ${period} is note ${periodToNote(period)}, cell ${cell.note} + ${transpose}`);
        }
      }
      before = s;
    }
    nu.m._free(buf);
    nu.close();
    expect({ count: wrong.length, first: wrong.slice(0, 8) }).toEqual({ count: 0, first: [] });
    expect(tick + 1).toBe(grid.songTicks);
    expect(notes).toBe(grid.tracks.flat().filter((e) => e.kind !== 'rest' && e.tick < grid.songTicks).length);
    expect(notes).toBeGreaterThan(100);
  }, 120000);
});

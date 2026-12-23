/**
 * Desire (.dsr): the grid is what the player plays. Every tune of the module runs headless in the real player (nuade, id
 * 'desire') to the end of the grid and on into its loop. On every tick a voice reads a note or a rest the grid has a cell
 * from the same stored byte, with the note of the pitch the player goes to and the player's instrument; on every other tick
 * it has none. The volume, slide, pitch offset and modulation commands are followed from the effect columns.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { buildDesireGrid, desirePeriod, DESIRE_FIRST_TICK, DESIRE_ROWS_PER_PATTERN as R, type DesirePlacement } from '../desireGrid';
import { DSR_FX } from '../commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from '../paulRobothamGrid';

const RATE = 48000;
/** DsrPlayer (third-party/nuade/include/nuade/players/desire.h) in wasm32. */
const AT = {
  voices: 60, voice: 80, mode: 0, pitchBase: 8, speed: 10, counter: 11, pos: 16, slide: 22, target: 26, pitchOffset: 28,
  transpose: 30, instrumentTranspose: 31, volume: 38, note: 72, instrument: 76,
};
/** Ticks played per tune: the longest tunes run on for more than 20 minutes. */
const MAX_TICKS = 27000;

const source = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/desire/batmanreturns.dsr')));

describe('Desire: the pattern grid is what the player plays', () => {
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])('tune %i', async (tune) => {
    const nu = await NuadeHeadless.create(RATE);
    nu.open(source, 'song.dsr', 'desire');
    const size = nu.m._nw_state_size();
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const grid = buildDesireGrid(source, 'song.dsr', tune)!;
    const byTick = new Map<number, DesirePlacement>(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
    expect(nu.start(tune)).not.toBe(false);

    const wrong: string[] = [];
    const heard = { notes: 0, offs: 0, rests: 0, effects: 0, loopNotes: 0 };
    const endTick = DESIRE_FIRST_TICK + grid.rows * grid.ticksPerRow;
    const last = Math.min(MAX_TICKS, endTick + (grid.loopRow < 0 || !grid.repeats ? 0 : Math.min(2000, (grid.rows - grid.loopRow) * grid.ticksPerRow)));
    const fx: Array<Record<number, number>> = [{}, {}, {}, {}];
    let rendered = 0, before: DataView | null = null, silentFrom = -1;
    for (let tick = 0; tick < last; tick++) {
      const until = Math.round(((tick + 0.5) * RATE * 14187) / 709379);
      nu.render(until - rendered, false);
      rendered = until;
      const s = read();
      if (tick >= DESIRE_FIRST_TICK && [0, 1, 2, 3].every((v) => s.getUint32(AT.voices + v * AT.voice, true) === 0)) { silentFrom = tick; break; }
      const looped = tick >= endTick;
      for (let v = 0; v < 4; v++) {
        const o = AT.voices + v * AT.voice;
        const bad = (text: string) => wrong.push(`tick ${tick} voice ${v}: ${text}`);
        const pos = s.getUint16(o + AT.pos, true);
        const moved = !!before && tick >= DESIRE_FIRST_TICK && s.getUint8(o + AT.counter) === s.getUint8(o + AT.speed)
          && (before.getUint8(o + AT.counter) === 1);
        // the loop is compared by row: the fade of a voice is the one thing that moves a cell inside its row
        const gridTick = looped ? DESIRE_FIRST_TICK + (grid.loopRow + ((tick - endTick) / grid.ticksPerRow) % (grid.rows - grid.loopRow)) * grid.ticksPerRow : tick;
        const pl = byTick.get(gridTick * 4 + v);
        if (!moved) { if (pl) bad(`cell from byte ${pl.off}, the player read nothing`); continue; }
        if (!pl) { bad(`the player read byte ${pos - 1}, no cell`); continue; }
        if (pl.off !== pos - 1) { bad(`byte ${pos - 1}, grid ${pl.off}`); continue; }
        const cell = grid.patterns[Math.floor(pl.row / R)].channels[v].rows[pl.row % R];
        if (!looped) for (const [typ, val] of EFFECT_SLOTS) if (cell[typ]) { fx[v][cell[typ]!] = cell[val] ?? 0; heard.effects++; }
        const follows = (typ: number, now: number, name: string) => { if (typ in fx[v] && fx[v][typ] !== now) bad(`${name} ${now}, effects ${fx[v][typ]}`); };
        if (!looped) {
          follows(DSR_FX.slideSpeed, s.getUint16(o + AT.slide, true), 'slide');
          follows(DSR_FX.pitchOffset, s.getUint8(o + AT.pitchOffset), 'pitch offset');
          follows(DSR_FX.volume, s.getUint16(o + AT.volume, true) & 0xff, 'volume');
        }
        if (source[pos - 1] === 0) {
          if (cell.note !== 0 && cell.note !== NOTE_OFF_VALUE) bad(`a rest, cell ${cell.note}`);
          if (cell.note === 0) heard.rests++; else heard.offs++;
          continue;
        }
        heard[looped ? 'loopNotes' : 'notes']++;
        const target = s.getUint16(o + AT.target, true);
        const note = periodToGridNote(desirePeriod(source, grid.tables, (target >> 1) + s.getInt16(o + AT.pitchBase, true) + 16));
        if (note !== cell.note) bad(`target ${target}, note ${note}, cell ${cell.note}`);
        if (s.getInt32(o + AT.instrument, true) + 1 !== cell.instrument) bad(`instrument ${s.getInt32(o + AT.instrument, true) + 1}, cell ${cell.instrument}`);
      }
      before = s;
    }
    nu.m._free(buf);
    if (process.env.DSR_REPORT) console.log('DSR', tune, 'rows', grid.rows, 'row', grid.ticksPerRow, 'loopRow', grid.loopRow, 'end', endTick, 'played', last, 'repeats', grid.repeats, 'idle', silentFrom, JSON.stringify(heard), 'wrong', wrong.length, wrong.slice(0, 6));
    expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
    // the one fade of the module: the song is silent where the grid ends
    if (tune === 1) expect(silentFrom - endTick).toBeLessThanOrEqual(0);
    else expect(silentFrom).toBe(-1);
    if (tune > 0) expect(heard.notes).toBeGreaterThan(20);
  }, 300_000);
});

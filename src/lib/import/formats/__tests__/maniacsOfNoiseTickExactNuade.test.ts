/**
 * Maniacs of Noise (.mon): the grid is what the player plays. Each song runs headless in the real player (nuade, id
 * 'maniacsofnoise') to the end of the grid and a second time round its loop. On every tick a voice reads its pattern the
 * grid has a cell exactly where the player played a note, a glide or a silence, from the same stored byte, and the
 * period, instrument and volume the player set are those of the cell (note + playTranspose). The note is the pitch heard:
 * a wave of 16 / 32 / 64 bytes sounds 36 / 24 / 12 semitones above the name of its period.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { periodToPitch } from '@/lib/amiga/periodNotes';
import { NOTE_OFF_VALUE, noteValueToPitch } from '@/lib/tracker/noteValue';
import { parseManiacsOfNoiseFile } from '../ManiacsOfNoiseParser';
import { buildManiacsOfNoiseGrid, maniacsOfNoiseWaveShift, monCommandOf, MON_VOLUME_BASE } from '../maniacsOfNoiseGrid';

const DIR = process.env.MON_DIR ?? join(process.cwd(), 'public/data/songs/maniacs-of-noise');
const RATE = 48000;
/** MonPlayer (third-party/nuade/players/maniacsofnoise/mon_internal.h) in wasm32: field offsets of the player state. */
const SIZE = 548;
const AT = { voices: 148, voice: 96, running: 0, envelopeOn: 1, pattern: 16, volume: 25, start: 32, ticksLeft: 40, notePeriod: 42, instrument: 92, playing: 532 };
const FRESH = 2, LEGATO = 3;
/** The player's timer: 14187 CIA cycles of 709379 Hz (just under 20 ms). */
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
const MAX_CHECKED = 40000;

const songs = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.mon')).sort() : [];

describe('Maniacs of Noise: the pattern grid is what the player plays', () => {
  it('has songs', () => expect(songs.length).toBeGreaterThan(1));

  it.each(songs)('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(DIR, name)));
    const info = buildManiacsOfNoiseGrid(bytes, name)!;
    expect(info, 'a known replayer version').not.toBeNull();
    const version = info.module.layout.version;
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'maniacsofnoise');
    const size = nu.m._nw_state_size();
    expect(size).toBe(SIZE);
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const report: string[] = [];
    const wrong: string[] = [];

    for (let subsong = 0; subsong < info.module.subsongCount; subsong++) {
      const grid = buildManiacsOfNoiseGrid(bytes, name, subsong)!;
      const song = parseManiacsOfNoiseFile(bytes.slice().buffer, name, { current: subsong, count: info.module.subsongCount } as never);
      const layout = song.uadeVariableLayout!;
      const R = 64;
      const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
      const cellAt = (v: number, tick: number) => song.patterns[Math.floor(tick / R)].channels[v].rows[tick % R];
      expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(grid.ticks);

      expect(nu.start(subsong)).not.toBe(false);
      const loop = grid.loopTick >= 0 ? grid.ticks - grid.loopTick : 0;
      const last = Math.min(grid.ticks + loop, MAX_CHECKED);
      let tick = -1, rendered = 0, notes = 0, offs = 0, glides = 0, before = read();
      const bad = (v: number, text: string) => wrong.push(`${subsong}: tick ${tick} voice ${v}: ${text}`);
      // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
      for (tick = 0; tick < last; tick++) {
        const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
        nu.render(until - rendered, false);
        rendered = until;
        const s = read();
        const row = tick < grid.ticks ? tick : grid.loopTick + ((tick - grid.ticks) % loop);
        for (let v = 0; v < 4; v++) {
          const o = AT.voices + v * AT.voice;
          const cell = cellAt(v, row);
          const pl = placed.get(row * 4 + v);
          const due = !!s.getUint8(o + AT.running) && (tick === 0 || before.getUint16(o + AT.ticksLeft, true) === 1);
          if (!due) { if (cell.note) bad(v, `cell ${cell.note}, the player read nothing`); continue; }
          if (!s.getUint8(AT.playing) && s.getUint32(o + AT.pattern, true) === before.getUint32(o + AT.pattern, true)) { if (cell.note) bad(v, 'cell after the stop'); continue; }
          const at = s.getUint32(o + AT.pattern, true);
          const start = s.getUint32(o + AT.start, true);
          const glide = start === LEGATO && monCommandOf(version, bytes[at - 4]) === 'SlideNote';
          const note = !glide && start === FRESH && s.getUint8(o + AT.envelopeOn) !== 0 && monCommandOf(version, bytes[at - 2]) === 'Note';
          if (!glide && !note) {
            offs++;
            if (cell.note !== NOTE_OFF_VALUE) bad(v, `the player rests (${monCommandOf(version, bytes[at - 2])}), cell ${cell.note}`);
            continue;
          }
          if (glide) glides++; else notes++;
          // A stored byte past the period table can give period 0: a start with no pitch, which the grid leaves blank.
          if (!pl && s.getUint16(o + AT.notePeriod, true) === 0 && !cell.note) continue;
          if (!pl) { bad(v, `the player plays period ${s.getUint16(o + AT.notePeriod, true)}, no note in the grid`); continue; }
          const offset = glide ? at - 3 : at - 2;
          if (pl.offset !== offset) bad(v, `byte ${offset}, cell ${pl.offset}`);
          const heard = periodToPitch(s.getUint16(o + AT.notePeriod, true)) + maniacsOfNoiseWaveShift(bytes, info.module, s.getInt32(o + AT.instrument, true));
          const shown = noteValueToPitch(cell.note)! + layout.playTranspose!(Math.floor(row / R), row % R, v);
          if (heard !== shown) bad(v, `note ${heard}, cell ${shown}`);
          const instrument = s.getInt32(o + AT.instrument, true) + 1;
          if (instrument !== cell.instrument) bad(v, `instrument ${instrument}, cell ${cell.instrument}`);
          const volume = s.getUint8(o + AT.volume);
          const own = instrument > 0 ? bytes[info.module.instruments + (instrument - 1) * 64 + 0xe] : volume;
          if (volume !== (cell.volume ? cell.volume - MON_VOLUME_BASE : own)) bad(v, `volume ${volume}, cell ${cell.volume}, own ${own}`);
          if (glide && (cell.effTyp2 !== 4 || cell.eff2 !== bytes[at - 2])) bad(v, 'glide length not shown');
        }
        before = s;
      }
      const ends = !before.getUint8(AT.playing);
      if (ends !== (grid.loopTick < 0)) wrong.push(`${subsong}: the player ${ends ? 'ends' : 'plays on'}, grid loop ${grid.loopTick} of ${grid.ticks}`);
      const typed = grid.placements.map((p) => p.note);
      report.push(`${subsong}: ${grid.ticks} ticks loop ${grid.loopTick}, ${notes} notes ${glides} glides ${offs} offs, notes ${Math.min(...typed)}..${Math.max(...typed)}, transposed ${grid.placements.filter((p) => p.playTranspose).length}`);
    }
    nu.m._free(buf);
    if (process.env.MON_DIR) console.log(`${name} [${version}]\n  ${report.join('\n  ')}\n  wrong ${wrong.length}\n  ${wrong.slice(0, 8).join('\n  ')}`);
    expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  }, 300_000);

  it.each([
    ['gyroscope.mon', { 1: 12, 2: 12, 3: 36, 4: 24, 12: 24 }],
    ['mysterworlds-endofgame.mon', { 12: 36 }],
    ['unreal level 2.mon', { 1: 24, 2: 24, 5: 0, 7: 0 }],
    ['dragonwars-combat.mon', { 1: 0, 2: 0 }],
  ])('%s: only the short waves are named above their period, and their keys go down by as much', (name, shifts) => {
    const bytes = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/maniacs-of-noise', name)));
    const song = parseManiacsOfNoiseFile(bytes.slice().buffer, name);
    const { module } = buildManiacsOfNoiseGrid(bytes, name)!;
    for (const [id, shift] of Object.entries(shifts)) {
      expect(maniacsOfNoiseWaveShift(bytes, module, Number(id) - 1), `instrument ${id}`).toBe(shift);
      expect(shift + (song.instruments[Number(id) - 1].metadata?.modPlayback?.relativeNote ?? 0), `key ${id}`).toBe(0);
    }
  });
});

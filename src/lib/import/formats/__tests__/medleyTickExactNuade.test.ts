/**
 * Medley (.mso): the grid is what the player plays. Every tune runs headless in the real player (nuade, id 'medley') to
 * the end of the grid and a second time round its loop. On every tick a voice reads its track the grid has a cell exactly
 * where the player started a note, tied one, released the key or went silent, from the same stored byte, and the pitch
 * (cell + playTranspose, against the period and wave length the player set) and the instrument are the player's.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { AMIGA_PAL_FREQUENCY } from '@/engine/replayer/PeriodTables';
import { freqToMidi } from '@/engine/mame/MAMEPitchUtils';
import { periodToNote } from '@/lib/amiga/periodNotes';
import { xmNoteToMidi } from '@/lib/xmConversions';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { parseMedleyFile } from '../MedleyParser';
import { buildMedleyGrid, medleySubsongCount, MEDLEY_FIRST_TUNE, MEDLEY_ROWS_PER_PATTERN as R } from '../medleyGrid';
import { MD_FX } from '../commandStreamEffectGlyphs';

const DIR = process.env.MSO_DIR ?? join(process.cwd(), 'public/data/songs/medley');
const RATE = 48000;
/** MdlPlayer (third-party/nuade/include/nuade/players/medley.h) in wasm32: field offsets of the player state. */
const SIZE = 1512;
const AT = { ended: 60, tickCount: 62, voices: 136, voice: 344, active: 36, sequence: 40, duration: 48, keyOn: 51, instrument: 55, type: 56, basePeriod: 286, octave: 292, waveLength: 296 };
const LOOPED = 1, SYNTH = 2;
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
const MAX_CHECKED = Number(process.env.MSO_TICKS ?? 20000);

const songs = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.mso')).sort() : [];

describe('Medley: the pattern grid is what the player plays', () => {
  it('has songs', () => expect(songs.length).toBeGreaterThan(1));

  it.each(songs)('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(join(DIR, name)));
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'medley');
    const size = nu.m._nw_state_size();
    expect(size - SIZE, 'the struct, rounded up by the allocator').toBeGreaterThanOrEqual(0);
    expect(size - SIZE).toBeLessThan(8);
    const buf = nu.m._malloc(size);
    const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
    const report: string[] = [];
    const wrong: string[] = [];
    let played = 0;

    for (let tune = 0; tune < medleySubsongCount(bytes); tune++) {
      const grid = buildMedleyGrid(bytes, name, tune + MEDLEY_FIRST_TUNE)!;
      const song = await parseMedleyFile(bytes.slice().buffer, name, tune);
      const layout = song.uadeVariableLayout!;
      const placed = new Map(grid.placements.map((p) => [p.tick * 4 + p.voice, p]));
      const held = new Map(grid.holds.map((h) => [h.tick * 4 + h.voice, h]));
      expect(song.patterns.reduce((n, p) => n + p.length, 0)).toBe(grid.ticks);

      expect(nu.start(tune)).not.toBe(false);
      const loop = grid.loopTick >= 0 ? grid.ticks - grid.loopTick : 0;
      const last = Math.min(grid.ticks + loop, MAX_CHECKED);
      let tick = 0, rendered = 0, notes = 0, ties = 0, offs = 0, blank = 0, before = read();
      const bad = (v: number, text: string) => wrong.push(`${tune}: tick ${tick} voice ${v}: ${text}`);
      // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
      for (; tick < last; tick++) {
        const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
        nu.render(until - rendered, false);
        rendered = until;
        const s = read();
        if (tick < 0xffff) expect(s.getUint16(AT.tickCount, true)).toBe(tick + 1);
        if (s.getUint8(AT.ended)) { bad(0, 'the player ended'); break; }
        const row = tick < grid.ticks ? tick : grid.loopTick + ((tick - grid.ticks) % loop);
        for (let v = 0; v < 4; v++) {
          const o = AT.voices + v * AT.voice;
          const cell = song.patterns[Math.floor(row / R)].channels[v].rows[row % R];
          const wasActive = tick === 0 ? s.getUint8(o + AT.active) : before.getUint8(o + AT.active);
          const due = !!wasActive && (tick === 0 || before.getUint8(o + AT.duration) === 1);
          if (!due) { if (cell.note) bad(v, `cell ${cell.note}, the player read nothing`); continue; }
          if (!s.getUint8(o + AT.active)) { offs++; if (cell.note !== NOTE_OFF_VALUE) bad(v, `the voice stops, cell ${cell.note}`); continue; }
          const at = s.getUint32(o + AT.sequence, true) - 2;
          if (held.get(row * 4 + v)?.offset !== at) bad(v, `byte ${at}, item ${held.get(row * 4 + v)?.offset}`);
          if (!s.getUint8(o + AT.keyOn)) { offs++; if (cell.note !== NOTE_OFF_VALUE) bad(v, `the key goes up, cell ${cell.note}`); continue; }
          const base = s.getUint16(o + AT.basePeriod, true), type = s.getUint8(o + AT.type), octave = s.getUint8(o + AT.octave);
          const period = type === SYNTH ? base >> Math.min(octave, 4) : base;
          const cycle = type === SYNTH ? 32 / 2 ** Math.max(octave - 4, 0) : type === LOOPED ? s.getUint16(o + AT.waveLength, true) >> 1 : s.getUint16(o + AT.waveLength, true);
          const heard = type > SYNTH ? periodToNote(period) : Math.round(freqToMidi(AMIGA_PAL_FREQUENCY / (period * cycle)) - xmNoteToMidi(13)!) + 13;
          if (!placed.has(row * 4 + v)) {
            // no note of the grid has this pitch: the cell stays blank
            if (heard >= 1 && heard < NOTE_OFF_VALUE && period > 0) bad(v, `the player plays ${heard}, no note in the grid`);
            else blank++;
            continue;
          }
          const tie = !!(bytes[at + 1] & 0x80);
          if (tie) ties++; else notes++;
          const shown = cell.note + layout.playTranspose!(Math.floor(row / R), row % R, v);
          if (heard !== shown) bad(v, `note ${heard} (period ${period}, cycle ${cycle}), cell ${shown}`);
          if (cell.instrument !== s.getUint8(o + AT.instrument)) bad(v, `instrument ${s.getUint8(o + AT.instrument)}, cell ${cell.instrument}`);
          const types = [cell.effTyp, cell.effTyp2, cell.effTyp3, cell.effTyp4, cell.effTyp5];
          if (types.includes(MD_FX.tie) !== tie) bad(v, `tie ${tie}, cell effects ${types}`);
        }
        before = s;
      }
      played += notes;
      const [low, high] = grid.placements.reduce(([lo, hi], p) => [Math.min(lo, p.note), Math.max(hi, p.note)], [NOTE_OFF_VALUE, 0]);
      report.push(`${tune}: ${grid.ticks} ticks loop ${grid.loopTick}, checked ${tick}: ${notes} notes ${ties} ties ${offs} offs ${blank} blank, notes ${low}..${high}`);
    }
    nu.m._free(buf);
    if (process.env.MSO_DIR) console.log(`${name}\n  ${report.join('\n  ')}\n  wrong ${wrong.length}\n  ${wrong.slice(0, 12).join('\n  ')}`);
    expect(played).toBeGreaterThan(0);
    expect(wrong.slice(0, 20), `${wrong.length} of all`).toEqual([]);
  }, 300_000);
});

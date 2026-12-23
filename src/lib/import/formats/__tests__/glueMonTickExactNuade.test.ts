/**
 * GlueMon: the grid is what the player plays. Both songs run headless in the real player (nuade, id 'gluemon') for a whole pass and
 * two positions into the next one. On every tick the player's position, note, period, volume and drum slide are what the grid's cells
 * say; nothing here reads the pattern bytes. The edited modules are played the same way.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { GLUE_DRUMS, GLUE_FIRST_DRUM_INSTRUMENT, glueMonNoteToByte } from '@/engine/uade/encoders/GlueMonEncoder';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import type { TrackerCell } from '@/types';
import { isGlueMonPercussion, parseGlueMonFile } from '../GlueMonParser';

const DIR = 'public/data/songs/gluemon/';
const GNU = 'gnu-song.glue', MEMPHIS = 'memphis.glue';
const load = (name: string) => new Uint8Array(readFileSync(DIR + name));
const parse = (b: Uint8Array, name: string) => parseGlueMonFile(b.slice().buffer as ArrayBuffer, name);
/** GmPlayer / GmVoice (third-party/nuade/include/nuade/players/gluemon.h) in wasm32. */
const AT = { size: 260, speed: 33, rows: 34, tick: 52, row: 54, order: 56, pattern: 58, drumPeriod: 60, voices: 100, voiceSize: 40, paulaPeriod: 6, paulaVolume: 8, volume: 32, note: 36 };
/** The player's table (gm_module.c). */
const PERIODS = [
  3424, 3232, 3048, 2880, 2712, 2560, 2416, 2280, 2152, 2032, 1920, 1808, 1712, 1616, 1524, 1440, 1356, 1280, 1208, 1140, 1076, 1016, 960, 904,
  856, 808, 762, 720, 678, 640, 604, 570, 538, 508, 480, 452, 428, 404, 381, 360, 339, 320, 302, 285, 269, 254, 240, 226, 214,
];
const FRAMES_PER_TICK = (48000 * 14187) / 709379;

async function compare(bytes: Uint8Array, name: string): Promise<{ wrong: string[]; started: number; drums: number; ticks: number }> {
  const song = parse(bytes, name);
  const drumSong = isGlueMonPercussion(bytes);
  const nu = await NuadeHeadless.create(48000);
  nu.open(bytes, name, 'gluemon');
  expect(nu.start(0)).not.toBe(false);
  expect(nu.m._nw_state_size()).toBeGreaterThanOrEqual(AT.size);
  const buf = nu.m._malloc(AT.size);
  // The drum lane's envelope is the player's own (gm_module.c k_percussion_envelope); a command brings volume and decay.
  const voices = [0, 1, 2, 3].map((v) => ({
    note: -1, period: 0, volume: 0,
    env: drumSong && v === 3 ? { reload: 0x30, decrement: 1, threshold: 0 } : { reload: bytes[0x10 + v * 3]!, decrement: bytes[0x11 + v * 3]!, threshold: bytes[0x12 + v * 3]! },
  }));
  const wrong: string[] = [], rows = song.patterns[0]!.length, speed = song.initialSpeed;
  let position = 0, row = 0, started = 0, drums = 0, tick = 0, frames = 0, step = 0, at = '', passes = 0;
  for (; passes * song.songPositions.length + position < song.songPositions.length + 2 && tick < 60000; tick++) {
    voices.forEach((v) => { if (v.volume > v.env.threshold) v.volume = (v.volume - v.env.decrement) & 0xffff; });
    if (tick % speed === 0) {
      if (tick > 0 && ++row === rows) {
        row = 0;
        if (++position === song.songPositions.length) { position = 0; passes++; }
      }
      at = `${song.songPositions[position]}:${row}`;
      song.patterns[song.songPositions[position]!]!.channels.forEach((c, i) => {
        const cell = c.rows[row]!, v = voices[i]!;
        if (drumSong && i === 3) {
          if (!cell.instrument) return;
          const drum = GLUE_DRUMS[cell.instrument - GLUE_FIRST_DRUM_INSTRUMENT]!;
          [v.period, step, v.volume, v.env.decrement] = [drum.period, drum.step, drum.volume, drum.decrement];
          drums++;
        } else if (cell.note === 97) v.volume = 0;
        else if (cell.note) {
          v.note = glueMonNoteToByte(cell.note)! >> 1;
          v.period = PERIODS[v.note]!;
          v.volume = v.env.reload;
          started++;
        }
      });
    }
    if (drumSong) voices[3]!.period = (voices[3]!.period - step) & 0xffff;
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    while (frames < until) frames += nu.render(until - frames, true).frames;
    nu.m._nw_state_read(0, AT.size, buf);
    const s = new DataView(nu.m.HEAPU8.slice(buf, buf + AT.size).buffer);
    const check = (what: string, player: number, grid: number) => { if (player !== grid) wrong.push(`tick ${tick} ${at} ${what}: player ${player}, grid ${grid}`); };
    check('speed', s.getUint8(AT.speed), speed);
    check('rows', s.getUint8(AT.rows), rows);
    check('tick', s.getUint8(AT.tick), tick % speed);
    check('row', s.getUint16(AT.row, true), row);
    check('position', s.getUint16(AT.order, true), position);
    check('pattern', s.getUint8(AT.pattern), song.songPositions[position]!);
    if (drumSong) check('drum period', s.getUint16(AT.drumPeriod, true), voices[3]!.period);
    voices.forEach((voice, v) => {
      const base = AT.voices + v * AT.voiceSize;
      check(`voice ${v} note`, s.getInt32(base + AT.note, true), voice.note);
      check(`voice ${v} period`, s.getUint16(base + AT.paulaPeriod, true), voice.period);
      check(`voice ${v} volume`, s.getUint16(base + AT.volume, true), voice.volume);
      check(`voice ${v} Paula volume`, s.getUint8(base + AT.paulaVolume), voice.volume & 0xff);
    });
  }
  nu.m._free(buf);
  nu.close();
  return { wrong, started, drums, ticks: tick };
}

describe('GlueMon: the pattern grid is what the player plays', () => {
  it.each([[GNU, false], [MEMPHIS, true]])('%s: every tick of a pass and two positions', async (name, drumSong) => {
    const r = await compare(load(name), name);
    console.log(`[gluemon] ${name}: ${r.ticks} ticks, ${r.started} notes, ${r.drums} drums, ${r.wrong.length} wrong`);
    expect(r.wrong.slice(0, 8)).toEqual([]);
    expect(r.ticks).toBeLessThan(60000);
    expect(r.started).toBeGreaterThan(20);
    expect(r.drums > 0).toBe(drumSong);
  }, 180000);

  const NONE = { note: 0, instrument: 0 };
  it.each<[string, Array<[number, number, Partial<TrackerCell>]>]>([
    [GNU, [[0, 1, { note: 25, instrument: 1 }], [0, 3, { note: 97, instrument: 0 }], [1, 2, { note: 37, instrument: 2 }], [2, 5, { note: -11, instrument: 3 }], [3, 7, { note: 30, instrument: 4 }], [3, 0, NONE]]],
    [MEMPHIS, [[0, 1, { note: 25, instrument: 1 }], [1, 2, NONE], [2, 5, { note: 97, instrument: 0 }], ...GLUE_DRUMS.map((_, i): [number, number, Partial<TrackerCell>] => [3, i + 2, { instrument: i + 4 }]), [3, 11, NONE]]],
  ])('%s: typed and cleared cells are exported, reload as typed, and the player plays them', async (name, edits) => {
    const original = load(name);
    const song = parse(original, name);
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    const p = song.songPositions[0]!;
    for (const [ch, row, over] of edits) {
      const next = { ...song.patterns[p]!.channels[ch]!.rows[row]!, ...over };
      expect(layout.effectPatches!(p, row, ch, next).refusal, JSON.stringify([ch, row, over])).toBeNull();
      song.patterns[p]!.channels[ch]!.rows[row] = next;
    }
    const out = patchModuleByLayout(original, layout, song.patterns);
    setGridBaseline(null);
    expect(out.unplaced).toEqual([]);
    expect(out.bytes.length).toBe(original.length);
    const back = parse(out.bytes, name);
    for (const [ch, row, over] of edits) expect(back.patterns[p]!.channels[ch]!.rows[row], `${ch}:${row}`).toMatchObject(over);
    expect((await compare(out.bytes, name)).wrong.slice(0, 8)).toEqual([]);
  }, 180000);

  it('refuses what the one byte of a cell cannot hold', () => {
    const song = parse(load(MEMPHIS), MEMPHIS);
    const layout = song.uadePatternLayout!;
    const why = (ch: number, cell: Partial<TrackerCell>) => layout.effectPatches!(0, 0, ch, { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...cell }).refusal;
    expect(why(0, { effTyp: 12, eff: 0x20 })).toContain('no effects');
    expect(why(0, { volume: 0x20 })).toContain('no volume');
    expect(why(0, { note: 25, instrument: 3 })).toContain('always plays instrument 1');
    expect(why(0, { instrument: 1 })).toContain('needs a note');
    expect(why(0, { note: 60, instrument: 1 })).toContain('up to C-3');
    expect(why(3, { note: 97 })).toContain('no note off');
    expect(why(3, { instrument: 2 })).toContain('4 to 11');
    expect(why(3, { note: 60 })).toContain('no drum');
    expect(why(0, { note: 25, instrument: 1 })).toBeNull();
    expect(why(0, { note: 25 })).toBeNull();
    expect(why(3, { instrument: 5 })).toBeNull();
  });
});

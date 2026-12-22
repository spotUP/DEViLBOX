/**
 * Mark II (.mk2): the grid is what the player plays. The song runs headless in the real player (nuade, id 'markii') to its
 * end and a second time round. The cells alone (note, instrument, volume, effect columns) and the layout's play transpose
 * drive a model of the voices; on every tick each column's note, period, parameter bit and channel, and each Paula
 * channel's sample, period, volume and restart must be the player's own. astarrsonix, the one song on disk, uses no
 * slide, hold or voice swap: the same module with sequences made of them runs through the same player.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import type { TrackerCell } from '@/types';
import { buildMarkIIGrid, identifyMarkII, markIISamples, parseMarkIIFile } from '../MarkIIParser';
import { applyMarkIIGridEdits } from '../markIIEdits';
import { MK2_FX } from '../commandStreamEffectGlyphs';
import { EFFECT_SLOTS } from '../paulRobothamGrid';

const song = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/mark-ii/astarrsonix.mk2')));
const layout = identifyMarkII(song)!;
const RATE = 48000;
const FRAMES_PER_TICK = (RATE * 14187) / 709379;
/** Mk2Player (third-party/nuade/include/nuade/players/markii.h) in wasm32: field offsets. */
const PLAYER = { row: 88, stepBytes: 90, stepNext: 92, fault: 93, tracks: 94, track: 14, voices: 152, voice: 36 };
const T = { voice: 0, param: 4, note: 6, lastPeriod: 8 };
const V = { sample: 0, words: 4, period: 6, volume: 8, restart: 28, instrument: 32 };

const u16 = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];

/** astarrsonix with the sequences of its first song row made of every command, and volume ramps on the next rows. */
function commandModule(): Uint8Array {
  const out = song.slice();
  const { plays, sequences } = buildMarkIIGrid(song)!;
  const used = [...sequences.keys()];
  const steps: number[][][] = [
    [[0, 24, 64, 0], [0, 24, 64, 1], [0, 26, 60, 1], [0, 0x85, 60, 0x81], [0, 0x83, 60, 1], [0, 26, 60, 1], [1, 0x32, 50, 0], [1, 20, 0, 0], [1, 36, 3, 1]],
    [[0x82, 20, 40, 0x18], [0x82, 20, 40, 0x19], [0x82, 20, 40, 0x59], [2, 20, 40 | 0x80, 1], [2, 22, 41, 0], [2, 22, 0x80 | 41, 1]],
    [[3, 12, 33, 0], [3, 12, 33 | 0x80, 0], [3, 12, 33, 1], [4, 12, 33, 1], [4, 12, 32, 1], [0x83, 0xff & 0x81, 9, 0x43]],
    [[5, 30, 20, 0], [5, 30, 20 | 0x80, 1], [6, 0x32, 20, 1], [6, 0x32, 20, 1], [6, 30, 20, 1]],
  ];
  steps.forEach((list, channel) => list.forEach((bytes, i) => out.set(bytes, used[channel] + 4 * i)));
  const number = (start: number) => plays.find((p) => p.start === start)!;
  for (let row = 0; row < 6; row++) for (let channel = 0; channel < 4; channel++) {
    const play = number(used[(channel + row) % 4]);
    const at = layout.data + row * 8 + 2 * channel;
    out[at] = song[layout.data + play.row * 8 + 2 * play.channel];
    out[at + 1] = [0, 0x20, 0x40, 0x43, 0x82, 0x25][row];
  }
  return out;
}

const effectsOf = (cell: TrackerCell): Map<number, number> => new Map(EFFECT_SLOTS.filter(([typ]) => cell[typ]).map(([typ, value]) => [cell[typ]!, cell[value] ?? 0]));

async function compare(bytes: Uint8Array) {
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, 'song.mk2', 'markii');
  expect(nu.start(0)).not.toBe(false);
  const size = nu.m._nw_state_size();
  const buf = nu.m._malloc(size);
  const read = () => { nu.m._nw_state_read(0, size, buf); return new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer); };
  const parsed = parseMarkIIFile(bytes.slice().buffer, 'song.mk2');
  const playTranspose = parsed.uadeVariableLayout!.playTranspose!;
  const samples = markIISamples(bytes, layout);
  const rowsPerPattern = parsed.patterns[0].length;
  const total = parsed.patterns.length * rowsPerPattern;
  const chip = read().getUint32(0, true);

  const heard = { ticks: 0, notes: 0, carried: 0, transposed: 0, ramped: 0, effects: new Set<number>() };
  const wrong: string[] = [];
  const columns = Array.from({ length: 4 }, (_, i) => ({ voice: i, note: -1, sample: -1, volume: -1, last: 0, fall: 0, rise: 0, sounding: 0 }));
  const init = read();
  columns.forEach((c, ch) => {
    // the counters the module starts with
    c.fall = u16(bytes, layout.envelope + 2 * (3 - ch));
    c.rise = u16(bytes, layout.envelope + 8 + 2 * (3 - ch));
    c.last = init.getUint16(PLAYER.tracks + (3 - ch) * PLAYER.track + T.lastPeriod, true);
  });
  const paula = Array.from({ length: 4 }, () => ({ sample: -1, period: 0, volume: 0, restart: false }));
  const period = (index: number) => u16(bytes, layout.periods + 2 * index);

  let rendered = 0, seen = -1, step = -1;
  for (let tick = 0; step < 2 * total; tick++) {
    // The interrupt runs at the start of each tick: every sample is taken in the middle of a tick.
    const until = Math.round((tick + 0.5) * FRAMES_PER_TICK);
    nu.render(until - rendered, false);
    rendered = until;
    const s = read();
    if (s.getUint8(PLAYER.fault)) { wrong.push(`tick ${tick}: the player left the module`); break; }
    const at = s.getUint16(PLAYER.row, true) * rowsPerPattern + s.getUint16(PLAYER.stepBytes, true) / 4;
    const eq = (name: string, player: number, shown: number) => { if (player !== shown) wrong.push(`tick ${tick} step ${step} ${name}: player ${player}, grid ${shown}`); };
    const newStep = at !== seen;
    // The start plays the first step, so the first tick is already that step's second one.
    const slides = !newStep || seen === -1;
    if (newStep) {
      // the first tick may already be past the step that the start plays: the grid must follow without a gap
      do {
        step++;
        advance(step % total);
      } while (seen === -1 && step < at);
      eq('song step', at, step % total);
      seen = at;
    }
    if (slides) {
      // the second tick of a step: the step slides, on the channel the column starts on
      const row = step % total;
      columns.forEach((c, ch) => {
        const fx = effectsOf(parsed.patterns[Math.floor(row / rowsPerPattern)].channels[ch].rows[row % rowsPerPattern]);
        if (fx.has(MK2_FX.stepUp)) paula[ch].period = period((c.sounding & 0x7f) + fx.get(MK2_FX.stepUp)!);
        if (fx.has(MK2_FX.stepDown)) paula[ch].period = period((c.sounding & 0x7f) - fx.get(MK2_FX.stepDown)!);
      });
    }
    heard.ticks++;
    columns.forEach((c, ch) => {
      const o = PLAYER.tracks + (3 - ch) * PLAYER.track;
      eq(`column ${ch} channel`, s.getUint8(o + T.voice), c.voice);
      eq(`column ${ch} period`, s.getUint16(o + T.lastPeriod, true), c.last);
      if (c.note >= 0) eq(`column ${ch} note`, s.getUint16(o + T.note, true), c.sounding);
    });
    paula.forEach((p, v) => {
      const o = PLAYER.voices + v * PLAYER.voice;
      eq(`channel ${v} instrument`, s.getInt32(o + V.instrument, true), p.sample);
      eq(`channel ${v} period`, s.getUint16(o + V.period, true), p.period);
      eq(`channel ${v} volume`, s.getUint8(o + V.volume), p.volume);
      eq(`channel ${v} restart`, s.getUint8(o + V.restart), p.restart ? 1 : 0);
      const pcm = samples.get(p.sample + 1);
      if (!pcm) return;
      eq(`channel ${v} sample words`, s.getUint16(o + V.words, true), pcm.length / 2);
      const from = s.getUint32(o + V.sample, true) - chip;
      if (pcm.subarray(0, 32).some((x, i) => x !== bytes[from + i])) wrong.push(`tick ${tick} channel ${v}: the player's sample is at ${from}`);
    });
    if (wrong.length > 200) break;
  }
  nu.m._free(buf);

  /** One step of the grid, read from the cells. */
  function advance(row: number): void {
    const pattern = Math.floor(row / rowsPerPattern), line = row % rowsPerPattern;
    paula.forEach((p) => { p.restart = false; });
    columns.forEach((c, ch) => {
      const cell = parsed.patterns[pattern].channels[ch].rows[line];
      const fx = effectsOf(cell);
      fx.forEach((_, typ) => heard.effects.add(typ));
      const transpose = playTranspose(pattern, line, ch);
      if (cell.instrument) c.sample = cell.instrument - 1;
      if (cell.volume) c.volume = cell.volume - 0x10;
      const moves = [MK2_FX.periodUp, MK2_FX.periodDown, MK2_FX.hold].some((t) => fx.has(t));
      if (fx.has(MK2_FX.swap) && ch < 3) [c.voice, columns[ch + 1].voice] = [columns[ch + 1].voice, c.voice];
      if (moves) {
        c.note = -1;
        // a period move is a note byte with bit 7 set: a slide on the same step counts from that byte
        if (!fx.has(MK2_FX.hold)) c.sounding = ((0x80 | (fx.get(MK2_FX.periodUp) ?? fx.get(MK2_FX.periodDown)!)) + transpose) & 0xff;
        c.last = (c.last + (fx.get(MK2_FX.periodUp) ?? 0) - (fx.get(MK2_FX.periodDown) ?? 0)) & 0xffff;
      } else {
        if (cell.note) { c.note = cell.note - 1; heard.notes++; if (transpose) heard.transposed++; } else heard.carried++;
        c.sounding = (c.note + transpose) & 0xff;
        c.last = period(c.sounding);
      }
      // the volume ramps of the song row
      const first = effectsOf(parsed.patterns[pattern].channels[ch].rows[0]);
      const stored = Math.max(1, c.volume);
      let ramp = 0;
      if (first.has(MK2_FX.fadeIn)) { if (c.fall) { c.fall = (c.fall - 1) & 0xffff; c.rise = c.fall; ramp = (c.fall << 16) >> 16; } }
      else {
        c.fall = 64;
        if (first.has(MK2_FX.fadeOut)) { ramp = c.rise = c.fall = Math.min(64, c.rise + 1); } else c.rise = 0;
      }
      if (ramp) heard.ramped++;
      const keeps = fx.has(MK2_FX.keep) || (!cell.note && !moves);
      Object.assign(paula[c.voice], { sample: c.sample, period: c.last, volume: stored > ramp ? stored - ramp : 1, restart: !keeps });
    });
  }

  if (process.env.MK2_REPORT) console.log(JSON.stringify({ ...heard, effects: [...heard.effects].map((e) => e.toString(16)) }), 'steps', total, wrong.length, wrong.slice(0, 12));
  expect(wrong.slice(0, 20), `${wrong.length} differences`).toEqual([]);
  expect(heard.ticks, 'two ticks a step, twice round').toBeGreaterThanOrEqual(4 * total - 2);
  return heard;
}

describe('Mark II: the pattern grid is what the player plays', () => {
  it('astarrsonix, twice round', async () => {
    const heard = await compare(song);
    expect(heard.notes).toBeGreaterThan(0);
    expect(heard.transposed).toBeGreaterThan(0);
    expect(heard.ramped).toBeGreaterThan(0);
  }, 300_000);

  it('every command, twice round', async () => {
    const heard = await compare(commandModule());
    expect([...heard.effects].sort()).toEqual(Object.values(MK2_FX).filter((t) => t !== MK2_FX.noteByte).sort());
  }, 300_000);
});

describe('Mark II: edits', () => {
  const grid = buildMarkIIGrid(song)!;
  /** A sequence played once, with a note, then a blank step, then another note later on. */
  const play = grid.plays.find((p) => grid.plays.filter((q) => q.start === p.start).length === 1
    && grid.sequences.get(p.start)!.some(({ cell }, i, all) => i > 0 && cell.note && !cell.effTyp && all[i + 1] && !all[i + 1].cell.note))!;
  const steps = grid.sequences.get(play.start)!;
  const at = steps.findIndex(({ cell }, i) => i > 0 && cell.note && !cell.effTyp && steps[i + 1] && !steps[i + 1].cell.note);
  const edit = (step: number, change: Partial<TrackerCell>, bytes = song) => {
    const patterns = structuredClone(buildMarkIIGrid(bytes)!.patterns);
    Object.assign(patterns[play.row].channels[play.channel].rows[step], change);
    return { patterns, ...applyMarkIIGridEdits(bytes, patterns) };
  };

  it('leaves an unedited song alone', () => {
    expect(applyMarkIIGridEdits(song, structuredClone(grid.patterns))).toEqual({ data: song, patched: 0, warnings: [] });
  });

  it('a changed note, instrument or volume, a removed note and a typed note read back as edited', () => {
    const { note, instrument } = steps[at].cell;
    for (const [step, change] of [
      [at, { note: note + 2 }], [at, { instrument: instrument === 1 ? 2 : 1 }], [at, { volume: 0x10 + 21 }],
      [at + 1, { note: note + 3, instrument }], [at, { note: 0, instrument: 0, volume: 0 }],
    ] as Array<[number, Partial<TrackerCell>]>) {
      const { data, warnings, patterns } = edit(step, change);
      expect(warnings).toEqual([]);
      expect(data).not.toEqual(song);
      const got = buildMarkIIGrid(data)!.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument])));
      expect(got).toEqual(patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument]))));
      if (change.volume) expect(buildMarkIIGrid(data)!.patterns[play.row].channels[play.channel].rows[step].volume).toBe(change.volume);
    }
  });

  it('refuses what a step cannot hold', () => {
    const tag = (step: number) => ` voice ${play.channel + 1}, pattern ${play.row}, row ${step}: `;
    for (const [step, change] of [
      [at, { effTyp: 0xf, eff: 6 }], [at, { note: 96 }], [at, { note: 97 }], [at, { note: 0x33 }], [at, { instrument: 128 }], [at, { volume: 0x60 }],
      [at + 1, { instrument: 3 }], [0, { note: 0 }],
    ] as Array<[number, Partial<TrackerCell>]>) {
      const { data, warnings } = edit(step, change);
      expect(data, JSON.stringify(change)).toEqual(song);
      expect(warnings, JSON.stringify(change)).toEqual([expect.stringContaining(tag(step))]);
    }
  });
});

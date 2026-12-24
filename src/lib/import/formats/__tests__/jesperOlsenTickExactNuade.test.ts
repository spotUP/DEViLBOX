/**
 * Jesper Olsen: the grid is what the real player reads, tick by tick, and every edit lands in the module.
 *
 * The oracle is nuade's C port of the replay routines (third-party/nuade/players/jesperolsen), its state read after every
 * tick: jo_c.c for the LollyPop and the Georg Glaxo song, jo_a.c (A2) for the Guldkornsexpressen game music.
 * NUADE-GEORG-GLAXO-TEMPO: nuade played Georg Glaxo with the LollyPop routine, about 7.5 ticks a row in place of 3, until
 * nuade-wasm/patches/0025. Its Paula registers are compared with JoPlayer, whose writes are those of UADE.
 *
 * Fails on the parser of before 2026-12-23: its notes had the voice transpose in the cell, a removed note was dropped
 * without a word, and the Guldkornsexpressen song had no grid at all.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import { exportJesperOlsen } from '@/lib/export/JesperOlsenExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { isPitchedNote, noteValueToPitch, pitchToNoteValue } from '@/lib/tracker/noteValue';
import { parseJesperOlsenFile } from '../JesperOlsenParser';
import { buildJoGrid } from '../jesperOlsenGrid';
import { JoPlayer } from '../JesperOlsenModule';
import { buildJoOldGrid } from '../jesperOlsenOldGrid';
import { joEffectsOf, joEmptyCell, joSetEffects, type JoEffect } from '../jesperOlsenCells';
import { JO_FX, JO_OLD_FX } from '../jesperOlsenEffectGlyphs';

const DIR = join(process.cwd(), 'public/data/songs/jesper-olsen');
const LOLLYPOP = 'lollypop-subgame 01.jo';
const GLAXO = 'georg glaxo/JO.GeorgGlaxo title';
const GULDKORN = 'guldkornsexpressen ingame.jo';
const load = (name: string) => new Uint8Array(readFileSync(join(DIR, name)));
const parse = (b: Uint8Array, name: string, subsong = 0) => parseJesperOlsenFile(b.slice().buffer as ArrayBuffer, name.split('/').pop()!, subsong);

const RATE = 48000, TICK_FRAMES = (RATE * 14187) / 709379;

/** Runs the player and hands its state (JoPlayer of jo_internal.h, wasm32) to `see` after every tick. */
async function eachTick(bytes: Uint8Array, name: string, subsong: number, ticks: number, see: (tick: number, state: DataView) => void): Promise<void> {
  const nu = await NuadeHeadless.create(RATE);
  nu.open(bytes, name.split('/').pop()!, 'jesperolsen');
  expect(nu.start(subsong)).not.toBe(false);
  const size = nu.m._nw_state_size(), buf = nu.m._malloc(size);
  let frames = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const until = Math.round((tick + 0.5) * TICK_FRAMES);
    while (frames < until) {
      const got = nu.render(until - frames, true).frames;
      if (got <= 0) throw new Error(`the player stopped at tick ${tick}`);
      frames += got;
    }
    nu.m._nw_state_read(0, size, buf);
    see(tick, new DataView(nu.m.HEAPU8.slice(buf, buf + size).buffer));
  }
  nu.m._free(buf);
  nu.close();
}

const cellOf = (song: TrackerSong, g: number, ch: number): TrackerCell => song.patterns[g >> 6].channels[ch].rows[g & 63];
/** The period index the player gets from a grid cell: the typed note plus the layout's transpose. */
function playedIndex(song: TrackerSong, g: number, ch: number): number {
  const cell = cellOf(song, g, ch);
  const raw = joEffectsOf(cell).find(([t]) => t === JO_FX.rawNote)?.[1];
  const typed = isPitchedNote(cell.note) ? noteValueToPitch(cell.note)! + 47 : raw!;
  return (typed + song.uadePatternLayout!.playTranspose!(g >> 6, g & 63, ch)) & 0x7f;
}

/** Records of the four voices of jo_c.c, on every tick up to the song end. The Georg Glaxo routine keeps the transpose out of the note. */
async function compareRecords(bytes: Uint8Array, name: string, transposeApart: boolean): Promise<{ ticks: number; notes: number; expected: number; wrong: string[] }> {
  const song = parse(bytes, name), grid = buildJoGrid(bytes, 0), due = grid.rowTicks;
  const ticks = grid.endTick;
  const rowOf = new Map(due.map((t, g) => [t, g]));
  const wrong: string[] = [];
  const held = [-1, -1, -1, -1];
  let notes = 0;
  await eachTick(bytes, name, 0, ticks, (tick, s) => {
    const g = rowOf.get(tick);
    for (let ch = 0; ch < 4; ch++) for (let n = 0; n < 8; n++) {
      const at = 24 + 48 * n;
      if (s.getUint32(444 + 4 * ch, true) === 0 || s.getUint8(at + 46) === 0 || s.getUint8(at + 42) !== ch) continue;
      const read = g === undefined ? undefined : grid.reads[g][ch];
      if (read && read.a < 0x7e) { held[ch] = playedIndex(song, g!, ch); notes++; }
      if (read && read.a >= 0x7e) held[ch] = -1;
      if (held[ch] < 0) continue;
      const got = [(s.getUint8(at + 36) + (transposeApart ? s.getUint8(at + 7) : 0)) & 0x7f, s.getUint8(at + 7)], want = [held[ch], read?.transpose ?? got[1]];
      if (String(got) !== String(want)) wrong.push(`tick ${tick} voice ${ch}: player ${got}, grid ${want}`);
    }
  });
  const expected = grid.reads.reduce((n, row, g) => n + (due[g] < ticks ? row.filter((r) => r && r.a < 0x7e).length : 0), 0);
  return { ticks, notes, expected, wrong };
}

const compareLollypop = (bytes: Uint8Array) => compareRecords(bytes, LOLLYPOP, false);
const compareGlaxo = (bytes: Uint8Array) => compareRecords(bytes, GLAXO, true);

/** The Paula registers of nuade after every tick against those JoPlayer has written: sample, length, period, volume, DMA. */
async function compareRegisters(bytes: Uint8Array, name: string, ticks: number): Promise<{ compared: number; wrong: string[] }> {
  const PAULA = 472, SIZE = 28; // NuadePaulaChannel of the four channels in the state, wasm32
  const player = new JoPlayer(bytes);
  player.start(1);
  const regs = Array.from({ length: 4 }, () => ({ LC: -1, LEN: -1, PER: -1, VOL: -1, dma: false }));
  let read = 0, base: number | undefined, compared = 0;
  const wrong: string[] = [];
  await eachTick(bytes, name, 0, ticks, (tick, s) => {
    player.tick();
    for (; read < player.writes.length; read++) {
      const { ch, reg, value } = player.writes[read];
      if (reg !== 'DMACON') regs[ch][reg] = value;
      else regs.forEach((r, c) => { if (value & (1 << c)) r.dma = (value & 0x8000) !== 0; });
    }
    regs.forEach((r, ch) => {
      const at = PAULA + SIZE * ch;
      if (r.PER < 0) return;
      base ??= s.getUint32(at, true) - r.LC;
      const got = [s.getUint32(at, true) - base, s.getUint16(at + 4, true), s.getUint16(at + 6, true), s.getUint8(at + 8), s.getUint8(at + 9)];
      const want = [r.LC, r.LEN, r.PER, r.VOL, Number(r.dma)];
      compared++;
      if (String(got) !== String(want)) wrong.push(`tick ${tick} channel ${ch}: nuade ${got}, module's player ${want}`);
    });
  });
  return { compared, wrong };
}

/** The four voices of jo_a.c (A2), on every tick of the subsong up to its end or its jump back. */
async function compareOld(bytes: Uint8Array, subsong: number): Promise<{ ticks: number; notes: number; wrong: string[] }> {
  const song = parse(bytes, GULDKORN, subsong), grid = buildJoOldGrid(bytes, subsong);
  const wrong: string[] = [];
  const after: Array<number[] | undefined> = [];
  const ticks = grid.steps * grid.speed + grid.firstTick;
  let notes = 0;
  await eachTick(bytes, GULDKORN, subsong, ticks, (tick, s) => {
    const at = tick - grid.firstTick;
    const g = at >= 0 && at % grid.speed === 0 ? at / grid.speed : -1;
    for (let ch = 0; ch < 4; ch++) {
      const v = 28 + 52 * ch, read = grid.reads[g]?.[ch];
      if (read) after[ch] = [read.after.trackPosition, read.after.patternPosition, read.after.sampleEntry, read.after.reload];
      if (read && !read.rest) {
        notes++;
        if ((s.getUint8(v + 47) & 0x7f) !== playedIndex(song, g, ch)) wrong.push(`sub ${subsong} tick ${tick} voice ${ch}: player note ${s.getUint8(v + 47)}, grid ${playedIndex(song, g, ch)}`);
      }
      if (read && (s.getUint8(v + 50) !== 0) !== (cellOf(song, g, ch).note === 254)) wrong.push(`sub ${subsong} tick ${tick} voice ${ch}: rest`);
      if (!after[ch]) continue;
      const got = [6, 8, 4, 2].map((o) => s.getUint16(v + o, true));
      if (String(got) !== String(after[ch])) wrong.push(`sub ${subsong} tick ${tick} voice ${ch}: player ${got}, grid ${after[ch]}`);
    }
  });
  return { ticks, notes, wrong };
}

/** Every stored row changed once: note, instrument, each effect value, the on/off effects; returns the effects typed. */
function editEverything(song: TrackerSong): Map<number, number> {
  const layout = song.uadePatternLayout!;
  const typed = new Map<number, number>(), done = new Set<number>();
  const put = (p: number, r: number, ch: number, change: (c: TrackerCell) => void): boolean => {
    const cell = song.patterns[p].channels[ch].rows[r], next = { ...cell };
    change(next);
    if (layout.effectPatches!(p, r, ch, next).refusal) return false;
    const others = layout.sharedCells!(p, r, ch, cell, next, song.patterns);
    Object.assign(cell, next);
    for (const o of others) Object.assign(song.patterns[o.pattern].channels[o.channel].rows[o.row], o.values);
    return true;
  };
  const withEffects = (c: TrackerCell, effects: JoEffect[]) => {
    for (const k of ['', '2', '3', '4', '5', '6', '7', '8']) Object.assign(c, { [`effTyp${k}`]: 0, [`eff${k}`]: 0 });
    joSetEffects(c, effects);
  };
  song.patterns.forEach((pat, p) => pat.channels.forEach((col, ch) => col.rows.forEach((_, r) => {
    const at = layout.getCellFileOffset!(p, r, ch);
    if (at < 0 || done.has(at)) return;
    done.add(at);
    const cell = () => song.patterns[p].channels[ch].rows[r];
    const count = (t: number, ok: boolean) => { if (ok) typed.set(t, (typed.get(t) ?? 0) + 1); };
    if (isPitchedNote(cell().note)) {
      const pitch = noteValueToPitch(cell().note)!;
      count(-1, put(p, r, ch, (c) => { c.note = pitchToNoteValue(pitch + 1); }) || put(p, r, ch, (c) => { c.note = pitchToNoteValue(pitch - 1); }));
      if (cell().instrument) count(-2, put(p, r, ch, (c) => { c.instrument = c.instrument === 1 ? 2 : c.instrument - 1; }));
      for (const t of [JO_OLD_FX.held, JO_OLD_FX.fixed, JO_FX.tie]) {
        count(t, put(p, r, ch, (c) => { const e = joEffectsOf(c); withEffects(c, e.some(([x]) => x === t) ? e.filter(([x]) => x !== t) : t === JO_FX.tie ? [[t, 0], ...e] : [...e, [t, 0]]); }));
      }
    }
    joEffectsOf(cell()).forEach(([t], i) => {
      if (t === JO_OLD_FX.held || t === JO_OLD_FX.fixed || t === JO_FX.tie) return;
      count(t, put(p, r, ch, (c) => { const e = joEffectsOf(c); e[i] = [t, e[i][1] ^ 1]; withEffects(c, e); }));
    });
  })));
  return typed;
}

const shown = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((x) => [x.note, x.instrument, x.volume, ...joEffectsOf(x).map(String).sort()].join())));

/** Types every edit, writes the module, and checks the module reads back as the edited grid. */
function typedCopy(bytes: Uint8Array, name: string, subsong: number): { bytes: Uint8Array; typed: Map<number, number> } {
  const song = parse(bytes, name, subsong);
  setGridBaseline(baselineOf(song.patterns));
  const typed = editEverything(song);
  const out = patchModuleByLayout(bytes, song.uadePatternLayout!, song.patterns);
  setGridBaseline(null);
  expect(out.unplaced).toEqual([]);
  expect(shown(parse(out.bytes, name, subsong))).toEqual(shown(song));
  return { bytes: out.bytes, typed };
}

describe('Jesper Olsen: the grid against the real player, tick by tick', () => {
  it('LollyPop: every note, as written and after every row is edited', async () => {
    const bytes = load(LOLLYPOP);
    const plain = await compareLollypop(bytes);
    expect(plain.wrong.slice(0, 8)).toEqual([]);
    expect(plain.notes).toBe(plain.expected);
    expect(plain.notes).toBeGreaterThan(900);
    const copy = typedCopy(bytes, LOLLYPOP, 0);
    expect(copy.typed.get(-1)).toBeGreaterThan(0);
    const edited = await compareLollypop(copy.bytes);
    expect(edited.wrong.slice(0, 8)).toEqual([]);
  }, 240000);

  it('Guldkornsexpressen: all 14 playing subsongs, as written and after every row is edited', async () => {
    const bytes = load(GULDKORN);
    const all = new Map<number, number>();
    let ticks = 0, notes = 0;
    for (let sub = 0; sub < 14; sub++) {
      const plain = await compareOld(bytes, sub);
      expect(plain.wrong.slice(0, 8)).toEqual([]);
      ticks += plain.ticks; notes += plain.notes;
      const copy = typedCopy(bytes, GULDKORN, sub);
      copy.typed.forEach((n, t) => all.set(t, (all.get(t) ?? 0) + n));
      const edited = await compareOld(copy.bytes, sub);
      expect(edited.wrong.slice(0, 8)).toEqual([]);
    }
    expect([ticks, notes]).toEqual([17068, 3535]);
    for (const t of [-1, -2, JO_FX.transpose, JO_OLD_FX.songTranspose, JO_OLD_FX.held, JO_OLD_FX.fixed, JO_OLD_FX.flags, JO_OLD_FX.portamento, JO_OLD_FX.slideHigh, JO_OLD_FX.slideLow, JO_OLD_FX.pitchFlags]) {
      expect(all.get(t) ?? 0, `effect ${t.toString(16)} typed`).toBeGreaterThan(0);
    }
  }, 240000);

  it('Georg Glaxo: nuade writes the Paula registers of the module\'s own player on every tick, at 3 ticks a row', async () => {
    const bytes = load(GLAXO), grid = buildJoGrid(bytes, 0);
    expect(new Set(grid.rowTicks.slice(1).map((t, g) => t - grid.rowTicks[g]))).toEqual(new Set([3]));
    const run = await compareRegisters(bytes, GLAXO, grid.endTick);
    expect(run.wrong.slice(0, 8)).toEqual([]);
    expect(run.compared).toBeGreaterThan(grid.endTick);
  }, 240000);

  it('LollyPop: the same registers on every tick', async () => {
    const bytes = load(LOLLYPOP);
    const run = await compareRegisters(bytes, LOLLYPOP, buildJoGrid(bytes, 0).endTick);
    expect(run.wrong.slice(0, 8)).toEqual([]);
  }, 240000);

  it('Georg Glaxo: every note on its tick, as written and after every row is edited', async () => {
    const bytes = load(GLAXO);
    const plain = await compareGlaxo(bytes);
    expect(plain.wrong.slice(0, 8)).toEqual([]);
    expect(plain.notes).toBe(plain.expected);
    const copy = typedCopy(bytes, GLAXO, 0);
    expect(copy.typed.get(-1)).toBeGreaterThan(0);
    expect(copy.typed.get(JO_FX.rawNote)).toBeGreaterThan(0);
    const edited = await compareGlaxo(copy.bytes);
    expect(edited.wrong.slice(0, 8)).toEqual([]);
  }, 240000);
});

describe('Jesper Olsen: the transpose stays out of the cell, and what a row cannot hold is refused', () => {
  it('shows the stored note byte and names the voice transpose apart', () => {
    const song = parse(load(LOLLYPOP), LOLLYPOP), grid = buildJoGrid(load(LOLLYPOP), 0);
    grid.reads.forEach((row, g) => row.forEach((r, ch) => {
      if (!r || r.a >= 0x7e) return;
      expect(noteValueToPitch(cellOf(song, g, ch).note)! + 47).toBe(r.a);
      expect(song.uadePatternLayout!.playTranspose!(g >> 6, g & 63, ch)).toBe(r.transpose);
    }));
  });

  it.each([LOLLYPOP, GLAXO, GULDKORN])('%s: refuses with a reason, writes nothing, and says so at export', async (name) => {
    const bytes = load(name), song = parse(bytes, name), layout = song.uadePatternLayout!;
    const find = (want: (c: TrackerCell, at: number) => boolean): [number, number, number] => {
      for (let p = 0; p < song.patterns.length; p++) for (let ch = 0; ch < 4; ch++) {
        const r = song.patterns[p].channels[ch].rows.findIndex((c, row) => want(c, layout.getCellFileOffset!(p, row, ch)));
        if (r >= 0) return [p, r, ch];
      }
      throw new Error('no such cell');
    };
    const refused = (at: [number, number, number], cell: TrackerCell): string => {
      const fx = layout.effectPatches!(...at, cell);
      expect(fx.patches).toEqual([]);
      return fx.refusal ?? '';
    };
    const note = find((c) => isPitchedNote(c.note)), hole = find((_, at) => at < 0);
    const cell = cellOf(song, note[0] * 64 + note[1], note[2]);
    expect(refused(note, { ...cell, note: 0 })).toMatch(/not removed/);
    expect(refused(note, { ...cell, volume: 0x30 })).toMatch(/no volume column/);
    expect(refused(note, { ...cell, effTyp8: 0x0a, eff8: 1 })).toMatch(/no room/);
    expect(refused(note, { ...cell, instrument: 200 })).toMatch(/no instrument/);
    expect(refused(note, { ...cell, note: 96 })).toMatch(/no pitch/);
    expect(refused(hole, { ...joEmptyCell(), note: 13 })).toMatch(/holds the row above/);
    expect(layout.effectPatches!(...hole, joEmptyCell())).toEqual({ patches: [], refusal: null, noteUnchanged: true });

    setGridBaseline(baselineOf(song.patterns));
    expect((await exportJesperOlsen(song)).warnings).toEqual([]);
    song.patterns[note[0]].channels[note[2]].rows[note[1]] = { ...cell, note: 0 };
    const out = await exportJesperOlsen(song);
    setGridBaseline(null);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toMatch(/not removed.*not written/);
    expect(Buffer.compare(Buffer.from(out.data), Buffer.from(bytes))).toBe(0);
  });

  it('a module with another replay routine of its own is not given a guessed grid', () => {
    const other = load(GULDKORN);
    other[0x100] ^= 1;
    expect(() => parse(other, GULDKORN)).toThrow(/no decoded grid/);
  });
});

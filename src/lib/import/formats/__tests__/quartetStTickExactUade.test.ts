/**
 * Quartet ST: the grid is what the real player plays, tick by tick, and every edit lands in the module.
 *
 * The oracle is the player itself (Wanted Team's Quartet ST replayer) run by UADE, its Paula writes read tick by tick; nuade
 * has no Quartet ST player. The expected registers come from the grid cells alone: a missing, moved or mistyped cell shows as
 * a wrong period or sample length. A record read on tick T reaches Paula on tick T + 1.
 *
 * A slide ends on its target, as in the original Atari ST player (sc68 quartet.bin @0x34e8). Wanted Team's port compared the
 * target with the period instead: a slide down jumped to its target, a slide up ran past it. uade-wasm/generate_registry.py
 * patches that, so this test fails on a UADE.wasm built before the patch.
 *
 * Fails on the parser of before 2026-12-23: rests and slide speeds were not in the grid, and a removed note, a note typed on a
 * rest and an instrument of a single cell were not written.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { openUade, PaulaSession, PAULA_REG } from '@/engine/__tests__/gridOracle';
import { addCompanions } from '../../../../../tools/uade-audit/uadeRenderCore';
import { exportQuartet } from '@/lib/export/QuartetExporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { isPitchedNote } from '@/lib/tracker/noteValue';
import { parseQuartetFile } from '../QuartetParser';
import { buildQuartetStGrid, quartetStNoteToFreq, readQuartetStSamples } from '../quartetStGrid';
import { joEffectsOf, joEmptyCell, joSetEffects } from '../jesperOlsenCells';
import { QST_FX } from '../quartetStEffectGlyphs';

const DIR = join(process.cwd(), 'public/data/songs/quartet-st');
const SONGS = ['demo5.4v', 'MIG.4v', 'tfc-tune1.4v', ...(JSON.parse(process.env.QST_EXTRA ?? '[]') as string[])];
const OFF = 97;
const MAX_TICKS = 6000;

const load = (name: string): Uint8Array => new Uint8Array(readFileSync(join(DIR, name)));
const samplesOf = (name: string): Uint8Array => {
  const own = name.replace(/\.4v$/, '.set');
  return load(existsSync(join(DIR, own)) ? own : join(dirname(name), 'SMP.set'));
};
const parse = (bytes: Uint8Array, name: string): Promise<TrackerSong> =>
  parseQuartetFile(bytes.slice().buffer as ArrayBuffer, name.split('/').pop()!, undefined, new Map([['SMP.set', samplesOf(name).slice().buffer as ArrayBuffer]]));

interface Tick { period: number[]; length: number[][] }

/** What the player writes on each tick; it sets the volume of every voice once a tick, which counts the ticks. */
async function playerTicks(bytes: Uint8Array, name: string, ticks: number): Promise<Tick[]> {
  const mod = await openUade();
  addCompanions(mod, [{ name: 'SMP.set', data: samplesOf(name) }]);
  const session = new PaulaSession(mod, bytes, 'qts.song', { loop: true });
  const out: Tick[] = [];
  const see = (writes: ReturnType<PaulaSession['drain']>): void => {
    for (const w of writes) {
      if (w.reg === PAULA_REG.VOL && w.voice === 0) out.push({ period: [], length: [[], [], [], []] });
      const tick = out[out.length - 1];
      if (!tick) continue;
      if (w.reg === PAULA_REG.PER) tick.period[w.voice] = w.value;
      if (w.reg === PAULA_REG.LEN) tick.length[w.voice].push(w.value);
    }
  };
  session.drain(); // the writes of the load come before the first tick
  while (out.length <= ticks) {
    const writes = session.step();
    if (!writes) break;
    see(writes);
  }
  session.close();
  return out;
}

/** lbC00DE66: D0 after the division; a quotient over 16 bits leaves the dividend's low word, and D0's high word is never cleared. */
function paulaPeriod(freq: number): number {
  const d0 = freq >>> 3, div = d0 & 0xffff;
  if (!div) return d0;
  const quotient = Math.floor(0x369e99 / div);
  return ((d0 & 0xffff0000) | (quotient > 0xffff ? 0x9e99 : quotient)) >>> 0;
}

/** The registers the grid stands for: the player's own arithmetic on typed notes, instruments and slide speeds. */
function gridTicks(song: TrackerSong, name: string, ticks: number): Array<Array<{ period: number; length: number | null }>> {
  const step = song.initialSpeed;
  const words = new Map(readQuartetStSamples(samplesOf(name)).map((s) => [s.slot + 1, s.pcm.length >> 1]));
  const voices = [0, 1, 2, 3].map(() => ({ freq: 0, target: 0, rate: 0, sliding: false, length: null as number | null }));
  return Array.from({ length: ticks }, (_, tick) => voices.map((v, ch) => {
    const now = { period: paulaPeriod(v.freq) & 0xffff, length: v.length };
    v.length = null;
    if (v.sliding) {
      v.freq = (v.freq + v.rate) | 0;
      if (v.rate >= 0 ? v.freq >= v.target : v.freq <= v.target) { v.freq = v.target; v.sliding = false; }
    }
    if (tick % step === 0) {
      const row = tick / step;
      const cell = song.patterns[row >> 6].channels[ch].rows[row & 63];
      const slide = new Map(joEffectsOf(cell));
      if (cell.note === OFF) { v.sliding = false; v.length = 1; }
      else if (isPitchedNote(cell.note)) {
        const freq = quartetStNoteToFreq(cell.note)!;
        v.sliding = slide.size > 0;
        if (v.sliding) { v.target = freq; v.rate = ((slide.get(QST_FX.slideHigh)! << 24) >> 16) | slide.get(QST_FX.slideLow)!; }
        else { v.freq = freq; v.length = words.get(cell.instrument) ?? -1; }
      }
    }
    return now;
  }));
}

async function compare(bytes: Uint8Array, name: string): Promise<{ ticks: number; onsets: number; wrong: string[] }> {
  const song = await parse(bytes, name);
  const ticks = Math.min(MAX_TICKS, buildQuartetStGrid(bytes, '')!.ticks);
  const want = gridTicks(song, name, ticks), got = await playerTicks(bytes, name, ticks);
  const wrong: string[] = [];
  let onsets = 0;
  want.forEach((voices, t) => voices.forEach((w, ch) => {
    const g = got[t];
    if (w.period && g?.period[ch] !== w.period) wrong.push(`tick ${t} voice ${ch}: player period ${g?.period[ch]}, grid ${w.period}`);
    if (w.length === null) return;
    onsets++;
    // -1: the set has no such sample, so only the start of a sound is known, not its length.
    if (w.length < 0 ? !g?.length[ch].length : !g?.length[ch].includes(w.length)) wrong.push(`tick ${t} voice ${ch}: player length ${g?.length[ch]}, grid ${w.length}`);
  }));
  return { ticks, onsets, wrong };
}

const cellWith = (note: number, instrument: number, rate?: number): TrackerCell => {
  const cell = { ...joEmptyCell(), note, instrument };
  if (rate !== undefined) joSetEffects(cell, [[QST_FX.slideHigh, (rate >> 8) & 0xff], [QST_FX.slideLow, rate & 0xff]]);
  return cell;
};
const shown = (song: TrackerSong) => song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, ...joEffectsOf(r).flat()].join())));

/** Types a cell as the tracker does: refused with a reason, or written and carried to every row that reads the same bytes. */
function type(song: TrackerSong, p: number, r: number, ch: number, next: TrackerCell): string | null {
  const layout = song.uadePatternLayout!;
  const rows = song.patterns[p].channels[ch].rows, before = rows[r];
  const { refusal } = layout.effectPatches!(p, r, ch, next);
  if (refusal) return refusal;
  const others = layout.sharedCells!(p, r, ch, before, next, song.patterns);
  rows[r] = next;
  for (const o of others) Object.assign(song.patterns[o.pattern].channels[o.channel].rows[o.row], o.values);
  return null;
}

/** Every stored record changed once, in turn: another note, note off, a slide put on or taken off, a note on a rest; and every 'V'. */
function editEverything(song: TrackerSong, bytes: Uint8Array, name: string): { records: number; selects: number } {
  const grid = buildQuartetStGrid(bytes, '')!;
  const slots = readQuartetStSamples(samplesOf(name)).map((s) => s.slot + 1);
  const done = new Set<number>(), selects = new Set<number>();
  // A note typed on a rest takes the instrument of the 'V' in force, which no cell may show yet.
  const governing = (vOffset: number): number => chosen.get(vOffset) ?? (new DataView(bytes.buffer, bytes.byteOffset).getUint32(vOffset + 8) >> 2) + 1;
  const chosen = new Map<number, number>();
  grid.reads.forEach((voice, ch) => voice.slice(0, grid.rows).forEach((read, row) => {
    if (!read) return;
    const p = row >> 6, r = row & 63;
    const cell = (): TrackerCell => song.patterns[p].channels[ch].rows[r];
    if (read.vOffset !== null && !selects.has(read.vOffset) && isPitchedNote(cell().note)) {
      selects.add(read.vOffset);
      const next = slots[(slots.indexOf(cell().instrument) + 1) % slots.length];
      expect(type(song, p, r, ch, { ...cell(), instrument: next })).toBeNull();
      chosen.set(read.vOffset, next);
    }
    if (done.has(read.offset)) return;
    const n = done.add(read.offset).size, c = cell();
    if (c.note === OFF && read.vOffset === null) return;
    const instrument = c.note === OFF ? governing(read.vOffset!) : c.instrument;
    const next = c.note === OFF ? cellWith(20 + (n % 20), instrument)
      : n % 4 === 1 ? cellWith(OFF, 0)
      : n % 4 === 2 && joEffectsOf(c).length === 0 ? cellWith(c.note + 2, instrument, n % 8 === 2 ? 0x180 : -0x123)
      : cellWith(c.note + 1, instrument);
    expect(type(song, p, r, ch, next), `voice ${ch} row ${row}`).toBeNull();
  }));
  return { records: done.size, selects: selects.size };
}

afterEach(() => setGridBaseline(null));

describe('Quartet ST grid against the real player', () => {
  it.each(SONGS)('%s: period and sample length on every tick, as written and after every row was edited', { timeout: 300000 }, async (name) => {
    const bytes = load(name);
    const asWritten = await compare(bytes, name);
    if (process.env.QST_EXTRA) console.log(name, asWritten.ticks, asWritten.onsets, asWritten.wrong.length);
    expect(asWritten.wrong.slice(0, 5)).toEqual([]);
    expect(asWritten.onsets).toBeGreaterThan(20);

    const song = await parse(bytes, name);
    setGridBaseline(baselineOf(song.patterns));
    expect(Array.from((await exportQuartet(song)).data)).toEqual(Array.from(bytes));
    const { records } = editEverything(song, bytes, name);
    expect(records).toBeGreaterThan(10);
    const out = await exportQuartet(song);
    expect(out.warnings).toEqual([]);
    expect(out.data).toHaveLength(bytes.length);
    const again = await parse(out.data, name);
    expect(shown(again)).toEqual(shown(song));
    expect((await compare(out.data, name)).wrong.slice(0, 5)).toEqual([]);
  });
});

describe('Quartet ST edits', () => {
  const NAME = 'demo5.4v';
  const open = async () => {
    const bytes = load(NAME), song = await parse(bytes, NAME), grid = buildQuartetStGrid(bytes, '')!;
    setGridBaseline(baselineOf(song.patterns));
    const row = grid.reads[0].findIndex((r) => r && bytes[r.offset + 1] === 0x50);
    return { bytes, song, grid, row, cell: song.patterns[row >> 6].channels[0].rows[row & 63] };
  };

  it('a removed note is a rest in the file, and the instrument Delete leaves in the cell is no reason to refuse it', async () => {
    const { bytes, song, grid, row, cell } = await open();
    const at = grid.reads[0][row]!.offset;
    for (const next of [cellWith(0, 0), cellWith(0, cell.instrument), cellWith(OFF, cell.instrument)]) {
      expect(song.uadePatternLayout!.effectPatches!(row >> 6, row & 63, 0, next)).toMatchObject({ refusal: null, patches: [[at + 1, 0x52]] });
    }
    expect(bytes[at + 1]).toBe(0x50);
  });

  it('one edit shows at every row that plays the same record', async () => {
    const { song, grid, row, cell } = await open();
    const at = grid.reads[0][row]!.offset;
    const places = grid.reads[0].slice(0, grid.rows).flatMap((r, g) => (r?.offset === at ? [g] : []));
    expect(places.length).toBeGreaterThan(1);
    expect(type(song, row >> 6, row & 63, 0, { ...cell, note: cell.note + 1 })).toBeNull();
    for (const g of places) expect(song.patterns[g >> 6].channels[0].rows[g & 63].note).toBe(cell.note + 1);
  });

  it('what the song has no byte for is refused with the reason, and the export says so', async () => {
    const { bytes, song, grid, row, cell } = await open();
    const refusal = (g: number, next: TrackerCell) => song.uadePatternLayout!.effectPatches!(g >> 6, g & 63, 0, next).refusal;
    const held = grid.reads[0].findIndex((r) => !r);
    expect(held).toBeGreaterThan(0);
    expect(refusal(held, cellWith(25, 1))).toMatch(/no byte for this place/);
    expect(refusal(row, { ...cell, volume: 0x20 })).toMatch(/no volume column/);
    expect(refusal(row, { ...cell, effTyp: 1, eff: 2 })).toMatch(/no effect but/);
    expect(refusal(row, { ...cell, instrument: 0 })).toMatch(/not removed/);
    expect(refusal(row, { ...cell, instrument: 20 })).toMatch(/no instrument 20/);
    expect(refusal(row, { ...cell, note: 96 })).toMatch(/no pitch/);
    expect(refusal(row, cellWith(OFF, 0, 5))).toMatch(/cannot slide/);
    song.patterns[held >> 6].channels[0].rows[held & 63] = cellWith(25, 1);
    const out = await exportQuartet(song);
    expect(out.warnings).toHaveLength(1);
    expect(Array.from(out.data)).toEqual(Array.from(bytes));
  });
});

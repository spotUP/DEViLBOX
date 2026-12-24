/**
 * Quartet PSG: the grid is what the real player plays, play call by play call, and note, instrument and speed edits land in the module.
 *
 * The oracle is the module's own 68000 player run by UADE (Wanted Team's Quartet PSG maps the YM-2149 to Paula), its period
 * and volume writes read once per play call. The expected values come from the grid cells (notes, rests, instruments,
 * slide speeds) and the instrument definitions the decoder points to, through the player's arithmetic (addresses: horror zombies
 * from crypt.sqt). A missing, moved or mistyped cell, or a wrong instrument definition, shows as a wrong period or volume.
 *
 * Fails on the decoder of before 2026-12-24: slide speeds were not in the grid, flimbo's quest showed no song at its real
 * place, the instruments of flimbo's quest and time machine were read 16 and 62 bytes off, and voices B and C of warlock song 4
 * restarted 60 seconds late (they share a loop stack).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pattern, TrackerCell } from '@/types';
import { openUade, PaulaSession, PAULA_REG } from '@/engine/__tests__/gridOracle';
import { installWasmNodeFetch } from '@/lib/import/__tests__/helpers/dwNodeFetch';
import { isPitchedNote, NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { joEffectsOf, joSetEffects } from '../jesperOlsenCells';
import { applyQuartetGridEdits, buildQuartetGrid, quartetInstrumentOffsets, quartetNoteToFreq, quartetSongBases } from '../quartetPsgGrid';
import { decodeQuartetPsgInstruments } from '../QuartetPsgInstrWasm';
import { QST_FX } from '../quartetStEffectGlyphs';

const DIR = join(process.cwd(), 'public/data/songs/quartet-psg');
const SONGS: Array<[string, number]> = [
  ['horror zombies from crypt.sqt', 2], ['warlock_the_avenger.sqt', 5], ["- unknown/flimbo's quest.sqt", 3], ['- unknown/time machine.sqt', 2],
];
const CASES = SONGS.flatMap(([name, songs]) => Array.from({ length: songs }, (_, sub) => [name, sub] as const));
const MAX_CALLS = 6000;
/** YM voices A, B and C go to these Paula channels. */
const PAULA = [0, 3, 2];
/** The Paula volume of each YM volume; UADE logs 64 as 63. */
const VOLUME = [0, 1, 2, 3, 4, 6, 8, 10, 13, 16, 20, 24, 30, 38, 48, 63];
/** flimbo's quest 0x712: `cmpi.b #1,26(a4); beq; tst.b d0; beq; subq.b #1,d0`, every note one volume step lower. */
const playsOneLower = (bytes: Uint8Array): boolean =>
  Buffer.from(bytes.subarray(0, 0x2000)).includes(Buffer.from('0c2c0001001a67064a0067025300', 'hex'));

const load = (name: string): Uint8Array => new Uint8Array(readFileSync(join(DIR, name)));

interface Call { period: number[]; volume: number[] }

async function playerCalls(bytes: Uint8Array, subsong: number, calls: number): Promise<Call[]> {
  const session = new PaulaSession(await openUade(), bytes, 'sqt.song', { loop: true });
  // UADE counts this player's songs from 0; the session's own option leaves out song 1
  if (subsong) session.mod._uade_wasm_set_subsong(subsong);
  const out: Call[] = [];
  session.drain();
  while (out.length <= calls + 1) {
    const writes = session.step();
    if (!writes) break;
    for (const w of writes) {
      // every voice gets its volume once a play call, voice 0 first
      if (w.reg === PAULA_REG.VOL && w.voice === 0) out.push({ period: [...(out.at(-1)?.period ?? [])], volume: [...(out.at(-1)?.volume ?? [])] });
      const now = out.at(-1);
      // 1 is UADE's YM emulation starting another waveform, never the song's period
      if (now && w.reg === PAULA_REG.PER && w.value !== 1) now.period[w.voice] = w.value;
      if (now && w.reg === PAULA_REG.VOL) now.volume[w.voice] = w.value;
    }
  }
  session.close();
  return out;
}

/** 0x2ec: the YM period of a frequency. */
const ymPeriod = (freq: number): number => Math.floor(0x369e99 / ((freq >>> 4) & 0xffff)) >> 1;
const s8 = (v: number): number => (v << 24) >> 24;

/** The Paula registers the grid stands for. */
function gridCalls(bytes: Uint8Array, patterns: Pattern[], step: number, calls: number): Call[] {
  const u16 = (o: number): number => (bytes[o] << 8) | bytes[o + 1];
  const table = quartetInstrumentOffsets(bytes);
  // the volume sequence table, `lea table,a2; movea.w a2@(0,d0.w),a2; adda.l a6,a2`, and a6
  let sequences = 0, base = 0;
  for (let p = 0x1000; p >= 0; p -= 2) {
    if (u16(p) === 0x45fa && u16(p + 4) === 0x3472 && u16(p + 6) === 0 && u16(p + 8) === 0xd5ce) sequences = p + 2 + ((u16(p + 2) << 16) >> 16);
    if (u16(p) === 0x4dfa) base = p + 2 + ((u16(p + 2) << 16) >> 16);
  }
  const voices = [0, 1, 2].map(() => ({
    state: 'R' as 'P' | 'R' | 'S', trigger: false, freq: 0, target: 0, rate: 0, instrument: 1, on: false, def: new Uint8Array(14),
    period: 0, shown: 0, volume: 0, sweep: 0, wait: 0, rateCount: 0, start: 0, at: 0,
  }));
  let mixer = 0x3f, noise = 0;
  const lower = playsOneLower(bytes) ? 1 : 0;
  return Array.from({ length: calls }, (_, call) => {
    for (let sub = call * 4; sub < call * 4 + 4; sub++) {
      if (sub % step) continue;
      const row = sub / step;
      voices.forEach((v, ch) => {
        const cell = patterns[row >> 6]?.channels[ch].rows[row & 63];
        if (!cell) return;
        if (cell.note === NOTE_OFF_VALUE) { v.state = 'R'; v.trigger = true; }
        if (!isPitchedNote(cell.note)) return;
        const speed = new Map(joEffectsOf(cell)), freq = quartetNoteToFreq(cell.note)!;
        v.instrument = cell.instrument;
        if (speed.size) { v.state = 'S'; v.target = freq; v.rate = (((speed.get(QST_FX.slideHigh)! << 24) >> 16) | speed.get(QST_FX.slideLow)!) << 2; }
        else { v.state = 'P'; v.freq = freq; v.trigger = true; }
      });
    }
    for (const v of voices) { // 0x12c: slides
      if (v.state !== 'S' || !v.on) continue;
      v.freq += v.rate;
      if (v.rate >= 0 ? v.freq >= v.target : v.freq <= v.target) { v.freq = v.target; v.state = 'P'; }
      const next = ymPeriod(v.freq);
      v.shown = (next + v.shown - v.period) & 0xffff;
      v.period = next;
    }
    for (const v of voices) { // 0x362, 0x512: note on
      const starts = v.trigger && v.state !== 'R';
      v.trigger = false;
      if (!starts) continue;
      v.def = bytes.slice(table[v.instrument - 1], table[v.instrument - 1] + 14);
      expect(v.def[7], 'random pitch is not modelled').toBe(0);
      v.period = v.shown = ymPeriod(v.freq) * (v.def[12] & 4 ? 2 : 1);
      if (!(v.def[6] & 8)) noise = v.period & 0xff;
      v.sweep = v.def[1]; v.wait = v.def[11]; v.rateCount = v.def[13];
      v.start = v.at = base + u16(sequences + 2 * s8(v.def[10]));
      v.volume = bytes[v.at];
      v.on = true;
    }
    for (const v of voices) { // 0x63e: one frame of the instrument
      const d = v.def;
      if (!v.on) continue;
      if (d[0] === 0 && !(d[12] & 1)) { v.on = false; v.volume = 0; continue; }
      d[0]--;
      const restarts = v.sweep === 0;
      if (!restarts || d[12] & 1 || d[9]) {
        if (restarts) {
          d[9]--;
          if (d[12] & 2) d[8] = -d[8];
          v.sweep = d[1];
          v.shown = v.period;
        }
        v.sweep = (v.sweep - 1) & 0xff;
        let moves = true;
        if (d[13]) { v.rateCount = (v.rateCount - 1) & 0xff; moves = v.rateCount === 0; if (moves) v.rateCount = d[13]; }
        const by = (d[4] << 8) | d[5];
        if (moves) v.shown = (v.shown + (s8(d[8]) < 0 ? by : d[8] ? -by : 0)) & 0xffff;
        if (moves && !(d[6] & 8)) noise = v.shown & 0xff;
      }
      v.wait = (v.wait - 1) & 0xff;
      if (v.wait) continue;
      v.wait = d[11];
      let value = s8(bytes[v.at]);
      if (value === -128) { v.at = v.start; value = s8(bytes[v.at]); }
      else if (value < 0) continue;
      v.at++;
      v.volume = value;
    }
    voices.forEach((v, ch) => { // 0x3f0: the mixer; a silent voice keeps its bits
      if (v.on) mixer = (mixer & ~(9 << ch)) | ((v.def[6] & 9) << ch);
    });
    const out: Call = { period: [], volume: [] };
    voices.forEach((v, ch) => {
      const tone = !(mixer & (1 << ch)), noisy = !(mixer & (8 << ch));
      out.period[ch] = tone ? (v.shown * 7) & 0xffff : noisy ? 0x280 - 0x10 * (noise & 31) : 0x100;
      out.volume[ch] = tone || noisy ? VOLUME[Math.max(0, (v.volume & 15) - lower)] : 0;
    });
    return out;
  });
}

async function compare(bytes: Uint8Array, subsong: number): Promise<{ calls: number; sounding: number; wrong: string[] }> {
  const grid = buildQuartetGrid(bytes, '', subsong)!;
  const calls = Math.min(MAX_CALLS, Math.floor((grid.rows * grid.step) / 4));
  const want = gridCalls(bytes, grid.patterns, grid.step, calls), got = await playerCalls(bytes, subsong, calls);
  const wrong: string[] = [];
  let sounding = 0;
  want.forEach((w, t) => PAULA.forEach((paula, ch) => {
    const g = got[t];
    if (w.volume[ch]) sounding++;
    if (g?.volume[paula] !== w.volume[ch]) wrong.push(`call ${t} voice ${ch}: player volume ${g?.volume[paula]}, grid ${w.volume[ch]}`);
    if (w.volume[ch] && g?.period[paula] !== w.period[ch]) wrong.push(`call ${t} voice ${ch}: player period ${g?.period[paula]}, grid ${w.period[ch]}`);
  }));
  if (process.env.QPSG_LOG) console.log(subsong, 'calls', calls, 'sounding', sounding, 'wrong', wrong.length, wrong.slice(0, 6), want.slice(0, 3), got.slice(0, 3));
  return { calls, sounding, wrong };
}

let restoreFetch: () => void = () => {};
beforeAll(() => { restoreFetch = installWasmNodeFetch('quartet', 'Quartet'); });
afterAll(() => restoreFetch());

describe('Quartet PSG grid against the real player', () => {
  it.each(SONGS)('%s: the songs its init routine can select', (name, songs) => {
    expect(quartetSongBases(load(name))).toHaveLength(songs);
  });

  it.each(CASES)('%s song %i: period and volume on every play call, as written and after every note and slide speed was edited', { timeout: 300000 }, async (name, sub) => {
    const bytes = load(name);
    const asWritten = await compare(bytes, sub);
    expect(asWritten.wrong.slice(0, 5)).toEqual([]);
    expect(asWritten.sounding).toBeGreaterThan(20);

    const grid = buildQuartetGrid(bytes, '', sub)!;
    const cellOf = (pl: (typeof grid.placements)[number]): TrackerCell => grid.patterns[pl.row >> 6].channels[pl.voice].rows[pl.row & 63];
    const done = new Set<TrackerCell>();
    for (const pl of grid.placements) {
      const cell = cellOf(pl);
      if (done.has(cell)) continue;
      done.add(cell);
      cell.note = pl.note + 1;
      const rate = pl.rate === null || pl.rate === 0 ? null : pl.rate * 2;
      if (rate !== null) joSetEffects(cell, [[QST_FX.slideHigh, (rate >> 8) & 0xff], [QST_FX.slideLow, rate & 0xff]]);
    }
    const out = applyQuartetGridEdits(bytes, grid.patterns, sub);
    expect(out.warnings).toEqual([]);
    const shown = (patterns: Pattern[]) => patterns.map((p) => p.channels.map((c) => c.rows.map((r) => [r.note, r.instrument, ...joEffectsOf(r).flat()].join())));
    expect(shown(buildQuartetGrid(out.data, '', sub)!.patterns)).toEqual(shown(grid.patterns));
    expect((await compare(out.data, sub)).wrong.slice(0, 5)).toEqual([]);
  });

  it('a slide speed taken off its record is refused with a warning', () => {
    const bytes = load('- unknown/time machine.sqt'), grid = buildQuartetGrid(bytes, '', 0)!;
    const pl = grid.placements.find((x) => x.rate)!;
    Object.assign(grid.patterns[pl.row >> 6].channels[pl.voice].rows[pl.row & 63], { effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    const out = applyQuartetGridEdits(bytes, grid.patterns, 0);
    expect(out.warnings).toHaveLength(1);
    expect(Array.from(out.data)).toEqual(Array.from(bytes));
  });
});

describe('Quartet PSG instruments count from the module base', () => {
  it.each(SONGS)('%s: quartet-wasm starts each volume sequence with the byte the player starts it with', async (name) => {
    const bytes = load(name);
    const base = { 'time machine.sqt': -62, "flimbo's quest.sqt": 16 }[name.split('/').pop()!] ?? 0;
    const table = name.includes('flimbo') ? 0x9f8 : name.includes('warlock') ? 0x904 : 0x916;
    const offsets = quartetInstrumentOffsets(bytes);
    const decoded = await decodeQuartetPsgInstruments(bytes, offsets);
    offsets.forEach((def, i) => {
      const at = table + 2 * s8(bytes[def + 10]);
      expect(decoded[i]?.volume[0], `instrument ${i}`).toBe(Math.max(0, (bytes[base + ((bytes[at] << 8) | bytes[at + 1])] & 15) - (playsOneLower(bytes) ? 1 : 0)));
    });
  });
});

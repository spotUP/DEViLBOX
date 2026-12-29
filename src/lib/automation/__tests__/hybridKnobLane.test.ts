/**
 * A lane of an Amiga Hybrid knob against the real player: the cells are put into a song, public/amiga-hybrid/AmigaHybrid.wasm (the
 * 68k core) plays it one tick per block, and the byte of the knob is read from the voice after every tick.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import { getAmigaHybridWasm, type AmigaHybridWasmModule } from '@/lib/import/formats/amigaHybridWasm';
import { songBuffer } from '@/engine/__tests__/workletHarness';
import { interpolateAutomationValue, type AutomationPoint } from '@/types/automation';
import type { TrackerCell } from '@/types';
import { cellsFromLane, hybridKnobTicks, hybridRowTicks, laneFromCells, type HybridKnob, type HybridLane } from '../hybridKnobLane';

interface Player extends AmigaHybridWasmModule {
  _hy_wasm_load(file: number, length: number, rate: number): number;
  _hy_wasm_mix_block(out: number): number;
}

const SET = 0x10, SLIDE = 0x11, LEVEL = 0, ROWS = 80, SONG_AT = 0x40000;
// hy_core.s, as amiga_hybrid_wasm.c names them: VOICES + HV_PATCH, the patch of the first track
const PATCH_AT = 0x834 + 0x8c;
const ROW_AT = 36 + 74 + 1; // hs_state + STATE_ROW, its low byte: _hy_wasm_row is only fresh in the live render
const SONG = new Uint8Array(songBuffer('public/data/songs/amiga-hybrid/test-song.hyb'));
const word = (at: number): number => new DataView(SONG.buffer, SONG.byteOffset).getUint32(at);
const levelOf = (instrument: number): number => SONG[word(word(0x2c) + (instrument - 1) * 24 + 4) + LEVEL];

let player: Player;
let restoreFetch = (): void => {};
beforeAll(async () => {
  restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]);
  player = (await getAmigaHybridWasm()) as Player;
});
afterAll(() => restoreFetch());

const cell = (over: Partial<TrackerCell> = {}): TrackerCell => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...over });
/** 80 empty rows, the first one with a note of instrument 3; `at` fills more. */
const track = (at: Record<number, Partial<TrackerCell>> = {}): TrackerCell[] =>
  Array.from({ length: ROWS }, (_, row) => cell({ ...(row ? {} : { note: 37, instrument: 3 }), ...at[row] }));
const knobOf = (cells: TrackerCell[], speed: number): HybridKnob =>
  ({ parameter: LEVEL, max: 255, start: 0, ticks: hybridRowTicks(cells.map((c) => [c]), speed), reload: levelOf });
const drawn = (points: AutomationPoint[], over: Partial<HybridLane> = {}): HybridLane => ({ points, mode: 'curve', interpolation: 'linear', ...over });
const commands = (cells: TrackerCell[]): number[] => cells.map((c) => c.effTyp);

/** The knob after every tick of the first pattern, read from the memory of the player. */
function realTicks(cells: TrackerCell[], speed: number, ticks: readonly number[]): number[][] {
  const tracks = SONG[0x10], data = (SONG.length + 3) & ~3, pattern = word(0x28);
  const file = new Uint8Array(data + ROWS * tracks * 6); // the first pattern of the song moves behind it, with 80 rows
  file.set(SONG);
  const view = new DataView(file.buffer);
  view.setUint32(pattern, data);
  view.setUint16(pattern + 4, ROWS);
  view.setUint32(0x38, file.length);
  cells.forEach((c, row) => file.set([c.note, c.instrument, 0, c.effTyp, c.eff, c.eff2 ?? 0], data + row * tracks * 6));
  file[0x18] = speed;
  file.copyWithin(0x1a, 0x0a, 0x0c); // samples per tick = samples per block
  const at = player._malloc(Math.max(file.length, 4 * 572));
  try {
    player.HEAPU8.set(file, at);
    expect(player._hy_wasm_load(at, file.length, 48000)).toBe(0);
    player.HEAPU8.fill(0, at, at + 64); // only the copy in the memory of the 68k is left to find
    const heap = Buffer.from(player.HEAPU8.buffer, player.HEAPU8.byteOffset, player.HEAPU8.length);
    const song = heap.indexOf(file.subarray(0, 64));
    expect(song).toBeGreaterThan(0);
    expect(heap.indexOf(file.subarray(0, 64), song + 1)).toBe(-1);
    const work = song - SONG_AT + ((SONG_AT + file.length + 15) & ~15);
    return ticks.map((count, row) => Array.from({ length: count }, () => {
      player._hy_wasm_mix_block(at);
      expect(player.HEAPU8[work + ROW_AT]).toBe(row);
      return player.HEAPU8[work + PATCH_AT + LEVEL];
    }));
  } finally { player._free(at); }
}

/** Written, played by the real player, read back and written again. */
function through(lane: HybridLane, cells: TrackerCell[], speed: number) {
  const knob = knobOf(cells, speed);
  const { cells: written, refused } = cellsFromLane(lane, knob, cells);
  const ticks = realTicks(written, speed, knob.ticks);
  expect(hybridKnobTicks(written, knob)).toEqual(ticks);
  const back = laneFromCells(written, knob);
  expect(cellsFromLane(back, knob, written).cells).toEqual(written);
  return { written, refused, ticks, back, knob };
}

describe('Amiga Hybrid knob lane', () => {
  it.each([3, 6])('writes a straight ramp as Slides that end on the exact value, speed %i', (speed) => {
    const { written, ticks, back } = through(drawn([{ row: 4, value: 20 / 255 }, { row: 14, value: 200 / 255 }]), track(), speed);
    expect(commands(written).slice(4, 15)).toEqual([SET, ...Array(9).fill(SLIDE), SET]);
    expect(ticks[4]).toEqual(Array(speed).fill(20));
    // from the end of the first Slide row on, every tick is on the line: 18 a row is a whole step at both speeds
    for (let row = 6; row < 14; row++) ticks[row].forEach((v, t) => expect(v).toBeCloseTo(20 + 18 * (row - 4 + (t + 1) / speed), 9));
    expect(ticks[14][0]).toBe(200);
    expect(ticks[ROWS - 1][0]).toBe(200);
    expect(back.points).toEqual([{ row: 4, value: 20 / 255, command: 'set' }, { row: 14, value: 200 / 255, command: 'set' }]);
  });

  it.each([[255, 0], [0, 255]])('does not drift over 78 rows, %i to %i', (from, to) => {
    const { written, ticks } = through(drawn([{ row: 1, value: from / 255 }, { row: 79, value: to / 255 }]), track(), 3);
    expect(commands(written).slice(2, 79)).toEqual(Array(77).fill(SLIDE));
    // a Slide has whole steps, so a row ends at most half a step times its ticks beside the line
    for (let row = 2; row < 79; row++) expect(Math.abs(ticks[row][2] - (from + (to - from) * row / 78))).toBeLessThanOrEqual(1.5);
    expect(ticks[79][0]).toBe(to);
  });

  it('writes a ramp slower than one step per tick as Sets where the value changes', () => {
    const { written, ticks, back } = through(drawn([{ row: 2, value: 10 / 255 }, { row: 32, value: 25 / 255 }]), track(), 6);
    expect(new Set(commands(written))).toEqual(new Set([0, SET]));
    for (let row = 2; row <= 32; row++) expect(Math.abs(ticks[row][0] - (10 + (row - 2) / 2))).toBeLessThanOrEqual(0.5);
    expect(back.points.map((p) => p.row)).toEqual([2, 32]);
  });

  it.each([
    ['ease in', drawn([{ row: 1, value: 0, curveType: 'easeIn' }, { row: 41, value: 1 }])],
    ['bezier', drawn([{ row: 1, value: 0, handleOut: { row: 20, value: 0 } }, { row: 41, value: 1, handleIn: { row: -5, value: -0.9 } }], { mode: 'bezier' })],
  ] as const)('writes a curve as one Set per row: %s', (_, lane) => {
    const { written, ticks } = through(lane, track(), 6);
    expect(commands(written).slice(1, 42)).toEqual(Array(41).fill(SET));
    for (let row = 1; row <= 41; row++) expect(ticks[row][5]).toBe(Math.round(interpolateAutomationValue(lane.points, row, 'linear', lane.mode)! * 255));
  });

  it('holds a step lane, also behind a cell that loads the instrument again', () => {
    const { written, ticks } = through(drawn([{ row: 1, value: 40 / 255 }, { row: 9, value: 1 }], { mode: 'steps' }), track({ 5: { note: 40, instrument: 2 } }), 6);
    expect(commands(written).flatMap((c, row) => (c ? [row] : []))).toEqual([1, 5, 9]);
    expect([ticks[5][0], ticks[8][5], ticks[9][0]]).toEqual([40, 40, 255]);
  });

  // The player harness above writes cells of six bytes, so cells with extra commands are checked against the model only.
  it('leaves other commands and marks alone: its command goes to the first free effect column', () => {
    const cells = track({ 0: { effTyp: 0x0d, eff2: 4 }, 6: { effTyp: 0x04, eff: 3, eff2: 5 }, 8: { note: 40, instrument: 3, flag1: 1 }, 9: { effTyp: 0x0d, eff2: 7 }, 14: { effTyp: SET, eff: 1, eff2: 9 } });
    const knob = knobOf(cells, 6);
    expect(knob.ticks.slice(8, 10)).toEqual([4, 7]);
    const { cells: written, refused } = cellsFromLane(drawn([{ row: 2, value: 0 }, { row: 14, value: 240 / 255 }]), knob, cells);
    expect(refused).toEqual([]);
    for (const row of [6, 9, 14]) {
      expect(written[row]).toMatchObject({ effTyp: cells[row].effTyp, eff: cells[row].eff, eff2: cells[row].eff2, eff3: LEVEL });
      expect([SET, SLIDE]).toContain(written[row].effTyp3);
    }
    expect(written[8]).toMatchObject({ note: 40, instrument: 3, flag1: 1, eff: LEVEL });
    expect(written[8].effTyp3 ?? 0).toBe(0);
    const ticks = hybridKnobTicks(written, knob);
    expect(Math.abs(ticks[7][3] - 120)).toBeLessThanOrEqual(2);
    expect(ticks[15][0]).toBe(240);
    expect(cellsFromLane(laneFromCells(written, knob), knob, written)).toEqual({ cells: written, refused: [] });
  });

  // Tick by tick as cmd_set and play_tick of the player do it; amigaHybridCore.test.ts proves the player.
  it('a Set beside a Note Delay moves the knob on the tick of the delay, and the lane keeps it', () => {
    const cells = track({ 4: { note: 40, instrument: 3, effTyp: 0x09, eff2: 2, effTyp3: SET, eff3: LEVEL, eff4: 7 } });
    const knob = knobOf(cells, 6), before = levelOf(3);
    const ticks = hybridKnobTicks(cells, knob);
    expect(ticks[4]).toEqual([before, before, 7, 7, 7, 7]);
    expect(ticks[5][0]).toBe(7);
    const back = laneFromCells(cells, knob);
    expect(back.points).toContainEqual({ row: 4, value: 7 / 255, command: 'set' });
    expect(cellsFromLane(back, knob, cells)).toEqual({ cells, refused: [] });
  });

  it('names the row whose four commands are taken, and the row where the marks need the last one', () => {
    const other = { effTyp: SET, eff: 1, eff2: 9, effTyp3: SET, eff3: 1, eff4: 9, effTyp5: SET, eff5: 1, eff6: 9 };
    const cells = track({ 5: { ...other, effTyp7: SET, eff7: 1, eff8: 9 }, 7: { ...other, flag1: 1 }, 9: other });
    const { cells: written, refused } = cellsFromLane(drawn([{ row: 5, value: 0.5 }, { row: 7, value: 0.5 }, { row: 9, value: 0.5 }], { mode: 'steps' }), knobOf(cells, 6), cells);
    expect(refused).toEqual([5, 7]);
    for (const row of refused) expect(written[row]).toEqual(cells[row]);
    expect(written[9]).toMatchObject({ ...other, effTyp7: SET, eff7: LEVEL });
  });

  it('a stroke over rows inside a run of Slides leaves every row after it at the value it had', () => {
    // awake.hyb track 1 Cutoff, owner test 2026-12-29: a drag on rows 10 to 16 left the Slides after it running on from the
    // drawn value (rows 17 to 61 played up to 255) and set the old value back only on row 62, the first row without a point.
    const at: Record<number, Partial<TrackerCell>> = {};
    for (let row = 1; row < 62; row++) if (row % 3) at[row] = { effTyp: SLIDE, eff: LEVEL, eff2: 1 };
    const cells = track(at), knob = knobOf(cells, 6);
    const before = hybridKnobTicks(cells, knob).map((row) => row.at(-1));
    const lane = laneFromCells(cells, knob);
    const stroke = [38, 70, 102, 134, 166, 198, 230];
    const painted = { ...lane, points: [...lane.points.filter((p) => p.row < 10 || p.row >= 17), ...stroke.map((byte, i) => ({ row: 10 + i, value: byte / 255 }))] };
    const { written, ticks } = through(painted, cells, 6);
    const after = ticks.map((row) => row.at(-1));
    expect(after.slice(10, 17)).toEqual(stroke);
    expect(after.slice(0, 10)).toEqual(before.slice(0, 10));
    expect(after.slice(17)).toEqual(before.slice(17));
    // The stroke, and the one row after it that brings the knob back; no Set further down.
    expect(written.flatMap((c, row) => (JSON.stringify(c) === JSON.stringify(cells[row]) ? [] : [row]))).toEqual([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(written[17]).toMatchObject({ effTyp: SET, eff: LEVEL, eff2: before[17] });
  });

  it('gives any cells back as they were', () => {
    let seed = 7;
    const random = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 65521 % n;
    for (let song = 0; song < 10; song++) {
      const cells = track();
      for (let row = 1; row < ROWS; row++) {
        const what = random(9);
        if (what < 2) cells[row] = cell({ effTyp: SET, eff: LEVEL, eff2: random(256) });
        else if (what < 5) cells[row] = cell({ effTyp: SLIDE, eff: LEVEL, eff2: random(2) ? random(6) : 255 - random(6) });
        else if (what === 5) cells[row] = cell({ effTyp: 0x09, eff2: random(8), note: 30 + random(20), instrument: 2 + random(2) });
        else if (what === 6) cells[row] = cell({ effTyp: random(2) ? 0x0d : 0x03, eff2: 1 + random(8), note: 40, instrument: 2 + random(2) });
        if (what < 5 && !random(4)) cells[row].instrument = 2 + random(2);
      }
      const knob = knobOf(cells, 6);
      expect(hybridKnobTicks(cells, knob)).toEqual(realTicks(cells, 6, knob.ticks));
      expect(cellsFromLane(laneFromCells(cells, knob), knob, cells)).toEqual({ cells, refused: [] });
    }
  });

  it('keeps a Set above the limit of the knob, which the player holds to the limit', () => {
    const cells = track({ 3: { effTyp: SET, eff: LEVEL, eff2: 200 } });
    const knob = { ...knobOf(cells, 6), max: 64 };
    expect(hybridKnobTicks(cells, knob)[3][0]).toBe(64);
    expect(cellsFromLane(laneFromCells(cells, knob), knob, cells).cells).toEqual(cells);
  });
});

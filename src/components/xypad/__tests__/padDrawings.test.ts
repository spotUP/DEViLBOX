/**
 * Every program of the effect pad has a drawing, and the drawing follows both of its axes.
 */
import { describe, expect, it } from 'vitest';
import { PAD_GROUPS, PAD_PROGRAMS, getPadProgram, type PadProgram } from '@/lib/xypad/padPrograms';
import { drawPadProgram, fieldGrid, padDrawing, type Pen } from '../padDrawings';

const W = 160;
const H = 40;

/** What a drawing puts on the canvas, as text, with every coordinate checked. */
function drawn(program: PadProgram, x: number, y: number): string {
  const calls: string[] = [];
  const at = (name: string, numbers: number[]): void => {
    for (const n of numbers) expect(Number.isFinite(n), `${program.id} ${name} at ${x},${y}`).toBe(true);
    calls.push(`${name} ${numbers.map((n) => n.toFixed(2)).join(' ')}`);
  };
  const inside = (name: string, px: number, py: number): void => {
    expect(px, `${program.id} ${name} x at ${x},${y}`).toBeGreaterThanOrEqual(-0.5);
    expect(px, `${program.id} ${name} x at ${x},${y}`).toBeLessThanOrEqual(W + 0.5);
    expect(py, `${program.id} ${name} y at ${x},${y}`).toBeGreaterThanOrEqual(-0.5);
    expect(py, `${program.id} ${name} y at ${x},${y}`).toBeLessThanOrEqual(H + 0.5);
  };
  const pen: Pen = {
    globalAlpha: 1,
    lineWidth: 1,
    beginPath: () => {}, closePath: () => {}, stroke: () => {}, fill: () => {},
    moveTo: (px, py) => { at('m', [px, py]); inside('moveTo', px, py); },
    lineTo: (px, py) => { at('l', [px, py]); inside('lineTo', px, py); },
    fillRect: (px, py, w, h) => { at('r', [px, py, w, h]); inside('fillRect', px, py); inside('fillRect end', px + w, py + h); },
  };
  drawPadProgram(pen, program, 'normal', x, y, W, H);
  return calls.join('\n');
}

describe('effect pad drawings', () => {
  it.each(PAD_PROGRAMS.map((p) => [p.id, p] as const))('%s has a drawing that stays in its box and changes along X and along Y', (_id, program) => {
    expect(padDrawing(program), `no drawing for ${program.looper ?? program.effectType}: add one to PAD_DRAWINGS`).toBeTypeOf('function');
    for (const x of [0, 0.5, 1]) for (const y of [0, 0.5, 1]) expect(drawn(program, x, y).length).toBeGreaterThan(0);
    expect(drawn(program, 0.1, 0.5)).not.toBe(drawn(program, 0.9, 0.5));
    expect(drawn(program, 0.5, 0.1)).not.toBe(drawn(program, 0.5, 0.9));
  });

  it('keeps the ids that saved slots, sets and songs hold: a new program never renames or replaces one', () => {
    const first = ['stutter', 'loopRoll', 'reverse', 'tapeStop', 'halfSpeed', 'lowPass', 'highPass', 'bitCrusher', 'ringModulator',
      'tapeDirt', 'frequencyShifter', 'tapeEcho', 'dubEcho', 'springReverb', 'grainCloud', 'vocoder'];
    const ids = PAD_PROGRAMS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of first) expect(getPadProgram(id)?.id, id).toBe(id);
    expect(getPadProgram('squeeze')?.worklet, 'a slot saved with the old compressor opens the pump').toBe('xy-pad-pump');
    expect(ids).toHaveLength(97);
    // Every program is under a heading of the picker.
    for (const p of PAD_PROGRAMS) expect(PAD_GROUPS.some((g) => g.id === p.group), p.id).toBe(true);
  });

  it('the swapped direction draws X where Y was', () => {
    const program = PAD_PROGRAMS[0];
    const pen = (calls: string[]): Pen => ({
      globalAlpha: 1, lineWidth: 1, beginPath: () => {}, closePath: () => {}, stroke: () => {}, fill: () => {},
      moveTo: (a, b) => calls.push(`${a},${b}`), lineTo: (a, b) => calls.push(`${a},${b}`), fillRect: (a, b) => calls.push(`${a},${b}`),
    });
    const normal: string[] = [];
    const swapped: string[] = [];
    drawPadProgram(pen(normal), program, 'normal', 0.1, 0.9, W, H);
    drawPadProgram(pen(swapped), program, 'swap', 0.9, 0.1, W, H);
    expect(swapped).toEqual(normal);
  });

  it('gives each place room for one lane per slot, on a phone and on a wide window', () => {
    for (const [w, h] of [[390, 800], [1440, 900], [2560, 1300]]) {
      for (const slots of [1, 2, 4]) {
        const { columns, rows } = fieldGrid(w, h, slots);
        expect(w / columns).toBeGreaterThanOrEqual(120);
        expect((h / rows - 40) / slots).toBeGreaterThanOrEqual(24);
      }
    }
  });
});

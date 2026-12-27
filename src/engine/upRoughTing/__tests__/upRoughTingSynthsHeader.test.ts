/**
 * The ranges and the ten sounds in
 * upRoughTingSynths.ts are those of up-rough-ting/core/ur_synths.h, number for number.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TING_SYNTH_RANGES, TING_SYNTH_STARTS } from '@engine/upRoughTing/upRoughTingSynths';

const HEADER = resolve(__dirname, '../../../../up-rough-ting/core/ur_synths.h');

describe('Up Rough Ting synth presets against ur_synths.h', () => {
  const text = readFileSync(HEADER, 'utf8');
  // UR_PATCH 48, then UR_SYNTH_AGE 0, the pressure amounts 1 and 2, UR_SYNTH_KNOB_X 4, UR_SYNTH_KNOB_Y 5 (ur_core.h)
  const names: Record<string, number> = { X_IS: 52, Y_IS: 53, AGE_IS: 48, TO_PITCH: 49, TO_RATE: 50 };
  for (const [, body] of text.matchAll(/enum\s*\{([^}]*)\}/g)) {
    let next = 0;
    for (const item of body.replace(/\/\*[^]*?\*\//g, '').split(',').map((s) => s.trim()).filter(Boolean)) {
      const [name, value] = item.split('=').map((s) => s.trim());
      if (value !== undefined) next = Number(value);
      names[name] = next++;
    }
  }

  it('the ranges and start values of the 48 patch bytes', () => {
    const block = /#define UR_PATCH_RANGES \\\n([^]*?)\n\n/.exec(text)![1].replace(/\/\*[^]*?\*\//g, '').replaceAll('UR_BYTE', '{0, 255, 0},').replaceAll('UR_SIGNED', '{-128, 127, 0},');
    const ranges = [...block.matchAll(/\{(-?\d+), (-?\d+), (-?\d+)\}/g)].map((m) => m.slice(1).map(Number));
    expect(ranges).toHaveLength(48);
    expect(TING_SYNTH_RANGES).toEqual(ranges);
  });

  it('what each of the ten sounds changes', () => {
    const table = text.slice(text.indexOf('ur_synth_starts[]'));
    const starts = [...table.matchAll(/\{(\d+), (\w+), (-?\w+)\}/g)].map(([, preset, id, value]) => [Number(preset), names[id], value in names ? names[value] : Number(value)]);
    expect(starts.length).toBeGreaterThan(100);
    expect(starts.flat().every(Number.isFinite)).toBe(true);
    expect(TING_SYNTH_STARTS).toEqual(starts);
  });
});

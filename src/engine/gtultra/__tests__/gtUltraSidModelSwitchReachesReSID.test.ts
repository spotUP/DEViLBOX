/**
 * Owner 2026-12-14: switching the SID chip to 8580 did nothing on a playing GT Ultra song.
 * Two gaps: the worklet wrapped gt_set_sid_model(chip, model) with one argument (model landed in
 * `chip`, reSID stayed 6581), and the SID Settings chip model never reached GT Ultra.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

import { sidModelIndexFor } from '@/lib/sid/SIDHeaderParser';

const root = resolve(__dirname, '../../../..');

/** Parameter count of each EMSCRIPTEN_KEEPALIVE export in the bridge. */
function bridgeArity(): Map<string, number> {
  const src = readFileSync(resolve(root, 'gtultra-wasm/src/GTUltraBridge.cpp'), 'utf8');
  const out = new Map<string, number>();
  for (const m of src.matchAll(/EMSCRIPTEN_KEEPALIVE\s+[\w\s*]+?\b(gt_\w+)\s*\(([^)]*)\)/g)) {
    const params = m[2].trim();
    out.set(m[1], params === '' || params === 'void' ? 0 : params.split(',').length);
  }
  return out;
}

describe('GT Ultra SID chip model switch', () => {
  it('every worklet cwrap passes as many arguments as the C export takes', () => {
    const worklet = readFileSync(resolve(root, 'public/gtultra/GTUltra.worklet.js'), 'utf8');
    const arity = bridgeArity();
    const wraps = [...worklet.matchAll(/cwrap\('(gt_\w+)',\s*[^,]+,\s*\[([^\]]*)\]/g)];
    expect(wraps.length).toBeGreaterThan(10);
    const mismatched = wraps
      .filter(([, name]) => arity.has(name))
      .map(([, name, args]) => ({ name, js: args.trim() === '' ? 0 : args.split(',').length, c: arity.get(name) }))
      .filter((w) => w.js !== w.c);
    expect(mismatched).toEqual([]);
    expect(arity.get('gt_set_sid_model')).toBe(2);
  });

  it('the SID Settings forced model wins, auto keeps the song/toolbar model', () => {
    expect(sidModelIndexFor('8580', 0)).toBe(1);
    expect(sidModelIndexFor('6581', 1)).toBe(0);
    expect(sidModelIndexFor('auto', 1)).toBe(1);
    expect(sidModelIndexFor('auto', 0)).toBe(0);
    expect(sidModelIndexFor(undefined, 1)).toBe(1);
  });

  it('a clock change keeps the model and a model change keeps the clock (one sid_init state)', () => {
    const src = readFileSync(resolve(root, 'gtultra-wasm/src/GTUltraBridge.cpp'), 'utf8');
    const body = (fn: string) => src.slice(src.indexOf(`void ${fn}(`), src.indexOf('}', src.indexOf(`void ${fn}(`)));
    expect(body('gt_set_sid_model')).toMatch(/sid_init\(gt_sample_rate, gt_sid_model, gt_sid_ntsc,/);
    expect(body('gt_set_clock')).toMatch(/sid_init\(gt_sample_rate, gt_sid_model, gt_sid_ntsc,/);
  });
});

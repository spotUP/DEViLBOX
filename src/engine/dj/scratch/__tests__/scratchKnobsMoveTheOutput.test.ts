/**
 * SCR D2: every Auto Scratch Settings control (the demo's scratch param_schema, scratchParams.ts) moves
 * what the engine plays. Plan-side keys (density, scale, gesture variety, placement velocity, channel FX)
 * change the planScratch plan; velocity-response keys change renderGesture's audio; the store keeps what
 * the panel writes (DJAutoDJ.scratchTick reads it from there).
 */
import { describe, it, expect } from 'vitest';
import { planScratch } from '../scratchPlanner';
import { renderGesture, DEMO_RATE, type DemoSource } from '../scratchRender';
import { SCRATCH_PARAMS, scratchFxOf, scratchVelOf, type ScratchParams } from '../scratchParams';
import { scenarioContext } from './fixtures/scenarioContext';
import { useDJStore } from '@/stores/useDJStore';

const ctx = scenarioContext({ permission: 4, style: 'battle', kind: 'instrumental', bpm: 100, energy: 0.8 });
const plan = (params?: ScratchParams) =>
  JSON.stringify(planScratch(ctx, { mode: 'BATTLE', seed: 5, fromBar: 16, bars: 16, routine: null, ...(params ? { params } : {}) }).events);

/** An override clearly away from the default (or from the style's value for the style-scoped keys). */
function moved(key: string): number {
  const spec = SCRATCH_PARAMS.find((p) => p.key === key)!;
  if (key === 'gesture_count') return 1;
  if (key === 'lp_thresh' || key === 'vel_lp_thresh') return 0.1;
  if (key === 'vel_hp_thresh') return 0.99;
  // the fixture's section is showcase, the ladder's top: any scale >= 0.7 clips there (scratch.py section_density)
  if (key === 'scale') return 0.4;
  if (spec.default === null) return spec.max;
  return spec.default * 0.5;
}

const src = (): DemoSource => {
  const n = DEMO_RATE * 2;
  const sig = new Float64Array(n);
  for (let i = 0; i < n; i++) sig[i] = Math.sin((2 * Math.PI * 220 * i) / DEMO_RATE) + 0.3 * Math.sin((2 * Math.PI * 3300 * i) / DEMO_RATE);
  return { sig, anchor: DEMO_RATE / 2, safe: [0, n - 1] };
};
const render = (velocity: number, params?: ScratchParams) =>
  Array.from(renderGesture(src(), 'baby', 0.5, DEMO_RATE, { velocity, seed: 3, vel: scratchVelOf(params) }).out);

describe('scratchKnobsMoveTheOutput (SCR D2)', () => {
  const planKeys = SCRATCH_PARAMS.filter((p) => p.group !== 'Velocity Response').map((p) => p.key);
  const base = plan();

  it('the default plan has strokes', () => {
    expect(JSON.parse(base).length).toBeGreaterThan(0);
  });

  it.each(planKeys)('%s changes the plan', (key) => {
    expect(plan({ [key]: moved(key) })).not.toEqual(base);
  });

  it.each(SCRATCH_PARAMS.filter((p) => p.group === 'Channel FX').map((p) => p.key))('%s lands in the section FX', (key) => {
    const fx = scratchFxOf({ [key]: 0.42 }, { hp: 100 });
    expect(fx[key.slice(3) as keyof typeof fx]).toBe(0.42);
  });

  it.each(SCRATCH_PARAMS.filter((p) => p.group === 'Velocity Response').map((p) => p.key))('%s changes the rendered audio', (key) => {
    // the low-pass curve acts below lp_thresh (0.5), the high-pass sparkle above hp_thresh (0.85); 0.9 sits
    // between the default and the moved 0.99, so the threshold switches the sparkle off
    const velocity = key.startsWith('vel_hp') ? 0.9 : 0.3;
    expect(render(velocity, { [key]: moved(key) })).not.toEqual(render(velocity));
  });

  it('the store keeps the panel values and the grit switch', () => {
    useDJStore.getState().setAutoDJConfig({ scratchParams: { scale: 1.5, vel_hp_mix: 0.4 }, scratchGrit: false });
    const s = useDJStore.getState();
    expect(s.autoDJScratchParams).toEqual({ scale: 1.5, vel_hp_mix: 0.4 });
    expect(s.autoDJScratchGrit).toBe(false);
    expect(scratchVelOf(s.autoDJScratchParams).hp_mix).toBe(0.4);
    useDJStore.getState().setAutoDJConfig({ scratchParams: {}, scratchGrit: true });
  });
});

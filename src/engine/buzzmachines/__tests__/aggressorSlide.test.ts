/**
 * TD-3 slide on the Aggressor 3o3 (Buzz3o3) and Aggressor 3o3 DF (Buzz3o3DF).
 * DEViLBOX puts the slide flag on the gliding note (td3Step.ts); the Oomek DSP glides when the
 * PREVIOUS tick had slide set (real 303 step semantics). The worklet bridges the two. Runs the
 * real worklet + WASM.
 */
import { describe, it, expect } from 'vitest';
import { runBuzzChild, lastJsonLine, CPU_BUDGET_S } from './fixtures/runBuzzChild';
import { BUZZMACHINE_INFO, BuzzmachineType } from '../BuzzmachineEngine';

interface Glide { msgs: string[]; hz: number; bright: number; hzLate: number; hz3?: number; bright3?: number }

async function glide(type: string, file: string, how: 'slide' | 'retrigger' | 'afterslide'): Promise<Glide> {
  const info = BUZZMACHINE_INFO[type as BuzzmachineType];
  const layout = info.parameters.map((p) => ({ byteOffset: p.byteOffset, size: p.type === 'word' ? 2 : 1, isTrack: p.isTrack ?? false }));
  const r = await runBuzzChild([type, file, 'glide', how], { ...process.env, BUZZ_LAYOUT: JSON.stringify(layout) });
  expect(r.hung, `hung (over ${CPU_BUDGET_S} s of CPU)`).toBeNull();
  const line = lastJsonLine(r.stdout);
  expect(line, r.stderr.slice(-400)).toBeTruthy();
  return JSON.parse(line!) as Glide;
}

const cents = (hz: number, ref: number) => Math.abs(1200 * Math.log2(hz / ref));

describe.each([
  ['OomekAggressor', 'Oomek_Aggressor'],
  ['OomekAggressorDF', 'Oomek_Aggressor_DF'],
])('%s TD-3 slide', (type, file) => {
  it('glides through intermediate pitches on the slide note without a re-attack', async () => {
    const slide = await glide(type, file, 'slide');
    const retrigger = await glide(type, file, 'retrigger');
    expect(slide.msgs).toEqual(['initialized']);
    expect(cents(retrigger.hz, 440)).toBeLessThan(30);
    // Mid-glide: well below A4, above A3.
    expect(cents(slide.hz, 440)).toBeGreaterThan(150);
    expect(cents(slide.hz, 220)).toBeGreaterThan(30);
    expect(cents(slide.hzLate, 440)).toBeLessThan(30);
    expect(slide.bright).toBeLessThan(retrigger.bright * 0.8);
  }, 150000);

  it('retriggers a plain note that follows a slide note', async () => {
    const r = await glide(type, file, 'afterslide');
    const retrigger = await glide(type, file, 'retrigger');
    expect(cents(r.hz3!, 329.63)).toBeLessThan(30);
    expect(r.bright3!).toBeGreaterThan(retrigger.bright * 0.8);
  }, 150000);
});

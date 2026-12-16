/**
 * TD-3 hammer on the Aggressor 3o3 DF (Buzz3o3DF): a legato note with the pitch
 * snapped, not glided, and the envelope not restarted. The Devil Fish DSP had
 * only a glide (10 ms at the fastest) and a retrigger; DEViLBOX added a hammer
 * path behind tval.slide 2 in 303_devilfish.cpp. Runs the real worklet + WASM.
 */
import { describe, it, expect } from 'vitest';
import { runBuzzChild, lastJsonLine, CPU_BUDGET_S } from './fixtures/runBuzzChild';
import { BUZZMACHINE_INFO, BuzzmachineType } from '../BuzzmachineEngine';

async function legato(how: 'hammer' | 'retrigger') {
  const info = BUZZMACHINE_INFO['OomekAggressorDF' as BuzzmachineType];
  const layout = info.parameters.map((p) => ({ byteOffset: p.byteOffset, size: p.type === 'word' ? 2 : 1, isTrack: p.isTrack ?? false }));
  const r = await runBuzzChild(['OomekAggressorDF', 'Oomek_Aggressor_DF', 'legato', how], { ...process.env, BUZZ_LAYOUT: JSON.stringify(layout) });
  expect(r.hung, `hung (over ${CPU_BUDGET_S} s of CPU)`).toBeNull();
  const line = lastJsonLine(r.stdout);
  expect(line, r.stderr.slice(-400)).toBeTruthy();
  return JSON.parse(line!) as { msgs: string[]; before: number; head: number; bright: number; hz: number };
}

const cents = (hz: number, ref: number) => Math.abs(1200 * Math.log2(hz / ref));

describe('Aggressor 3o3 DF hammer', () => {
  it('snaps to the new pitch at once and keeps the note sounding', async () => {
    const hammer = await legato('hammer');
    const retrigger = await legato('retrigger');
    expect(hammer.msgs).toEqual(['initialized']);
    expect(cents(hammer.hz, 440)).toBeLessThan(10);
    // No filter-envelope re-attack: a retrigger opens the filter (measured 0.134 vs 0.084).
    expect(hammer.bright).toBeLessThan(retrigger.bright * 0.8);
    expect(hammer.head).toBeGreaterThan(hammer.before * 0.5);
  }, 150000);
});

/**
 * Every Buzz synth (generator) plays a note, finite and at the right pitch.
 *
 * The WASM host gave each machine Work() with an interleaved stereo buffer;
 * a generator writes MONO, so the worklet read its samples as L,R pairs:
 * Oomek Aggressor's C4 came out at 128 Hz. The worklet also overwrote the
 * machines' own defaults on the first note (Makk M3 near-silent at -51 dB,
 * Dynamite6 at 4096x gain - 98 % of samples clipped) and hard-clamped the
 * output. Runs each machine through the real worklet in a child process.
 */
import { describe, it, expect } from 'vitest';
import { runBuzzChild, lastJsonLine, CPU_BUDGET_S } from './fixtures/runBuzzChild';
import { BUZZMACHINE_INFO, BuzzmachineType } from '../BuzzmachineEngine';
import { BUZZMACHINE_PRESETS } from '@constants/buzzmachinePresets';

/** [type, file, pitched] - pitched synths must play C4 (261.6 Hz). */
const SYNTHS: [string, string, boolean][] = [
  ['FSMKick', 'FSM_Kick', false], ['FSMKickXP', 'FSM_KickXP', false], ['JeskolaTrilok', 'Jeskola_Trilok', false],
  ['JeskolaNoise', 'Jeskola_Noise', false], ['OomekAggressor', 'Oomek_Aggressor', true], ['OomekAggressorDF', 'Oomek_Aggressor_DF', true],
  ['MadBrain4FM2F', 'MadBrain_4FM2F', false], ['MadBrainDynamite6', 'MadBrain_Dynamite6', true], ['MakkM3', 'Makk_M3', true],
  ['MakkM4', 'Makk_M4', true], ['CyanPhaseDTMF', 'CyanPhase_DTMF', false], ['ElenzilFrequencyBomb', 'Elenzil_FrequencyBomb', true],
];

async function play(type: string, file: string, env: Record<string, string> = {}) {
  const info = BUZZMACHINE_INFO[type as BuzzmachineType];
  const layout = info?.parameters?.map((p) => ({ byteOffset: p.byteOffset, size: p.type === 'word' ? 2 : 1, isTrack: p.isTrack ?? false })) ?? [];
  const r = await runBuzzChild([type, file, 'note'], { ...process.env, BUZZ_LAYOUT: JSON.stringify(layout), ...env });
  expect(r.hung, `${type} hung (over ${CPU_BUDGET_S} s of CPU)`).toBeNull();
  const line = lastJsonLine(r.stdout);
  expect(line, r.stderr.slice(-400)).toBeTruthy();
  return JSON.parse(line!);
}

describe('Buzz synth machines', () => {
  for (const [type, file, pitched] of SYNTHS) {
    it(`${type} plays a note${pitched ? ' at C4' : ''}`, async () => {
      const res = await play(type, file);
      expect(res.msgs).toEqual(['initialized']);
      expect(res.finite).toBe(true);
      expect(res.outRms).toBeGreaterThan(0.01);
      expect(res.clippedFraction).toBeLessThan(0.5);
      if (pitched) expect(Math.abs(12 * Math.log2(res.f0 / 261.63))).toBeLessThan(1);
    }, 150000);
  }
});

/** The 4FM2F takes a note volume of 0 to 64; the host sent the velocity itself, and the level wrapped around in the machine. */
describe('MadBrain 4FM2F note volume', () => {
  it.each(['FM Lead', 'FM Bass', 'FM Pad'])('%s is heard at every velocity and never gets softer for a harder key', async (name) => {
    const { parameters } = BUZZMACHINE_PRESETS[BuzzmachineType.MADBRAIN_4FM2F]![name];
    const levels: number[] = [];
    for (const velocity of [64, 96, 127]) {
      const res = await play('MadBrain4FM2F', 'MadBrain_4FM2F', { BUZZ_PARAMS: JSON.stringify(parameters), BUZZ_SECONDS: '1', BUZZ_VELOCITY: String(velocity) });
      expect(res.finite).toBe(true);
      levels.push(res.rms);
    }
    console.log(`[4FM2F] ${name} ${levels.map((v) => v.toFixed(3)).join(' ')}`);
    expect(levels[0]).toBeGreaterThan(0.005);
    expect(levels[1]).toBeGreaterThanOrEqual(levels[0]);
    expect(levels[2]).toBeGreaterThanOrEqual(levels[1]);
  }, 150000);
});

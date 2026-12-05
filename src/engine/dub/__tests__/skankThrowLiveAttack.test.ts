/**
 * Skank echo throw at the owner's live settings keeps an attack on every repeat
 * (owner 2026-12-05: "the dub echoes are missing the attacks in the echoes it
 * sounds more like washed out reverb").
 *
 * Settings: tapeEcho2, intensity 0.38, rate 333 ms (1/4T), echoMode 1, feedback
 * HPF 400 / LPF 8000, plate madprofessor 0.45, spring knob 0.79, width 1.9.
 *
 * Measured (attack-over-valley: repeat peak minus the floor before it, 2 ms RMS):
 *   before: period 0.182 s (head 1 caps at 177 ms, so 333 ms was clamped and each
 *           repeat landed in the last one's decay); r2..r4 21.5 / 11.9 / 5.6 dB
 *   after:  period 0.332 s (mode moves to the head that reaches the rate; plate
 *           send ducked under the throw like the spring); r2..r4 24.6 / 13.5 / 12.5 dB
 * Echo alone (spring 0, plate 0) at 333 ms: r2..r4 85 / 84 / 79 dB, rise 4 ms.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadDubBus, makeDubBusRig, releaseDubBusRigClock, toDb, RIG_SAMPLE_RATE } from '@/test/audio/dubBusRig';
import type { DubBus } from '@/engine/dub/DubBus';
import type { DubBusSettings } from '@/types/dub';

let tapeEcho2PlayingMode: typeof import('@/engine/dub/DubEchoEngine').tapeEcho2PlayingMode;
let _setSoundingForTest: typeof import('@/engine/audio/signalPresence')._setSoundingForTest;
let DUB_CHARACTER_PRESETS: typeof import('@/types/dub').DUB_CHARACTER_PRESETS;
beforeAll(async () => {
  await loadDubBus();
  ({ _setSoundingForTest } = await import('@/engine/audio/signalPresence'));
  ({ DUB_CHARACTER_PRESETS } = await import('@/types/dub'));
  ({ tapeEcho2PlayingMode } = await import('@/engine/dub/DubEchoEngine'));
}, 400_000);
afterAll(() => releaseDubBusRigClock());

const HIT = 0.5, AMP = 0.3, WIN = 0.002;
async function run(label: string, over: Partial<DubBusSettings>, voice: boolean): Promise<{ period: number; gaps: number[] }> {
  const rig = await makeDubBusRig(3.5);
  const ctx = rig.ctx;
  const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 330;
  const stab = ctx.createGain(); stab.gain.value = 0;
  stab.gain.setValueAtTime(AMP, HIT); stab.gain.setTargetAtTime(0, HIT + 0.01, 0.03);
  osc.connect(stab); stab.connect(rig.node('input')); osc.start(0);
  _setSoundingForTest(true);
  const bus: DubBus = rig.bus;
  const out = await rig.render([
    { at: 0, run: () => bus.setSettings({ ...DUB_CHARACTER_PRESETS.madProfessor.overrides, enabled: true, echoEngine: 'tapeEcho2', echoIntensity: 0.38, echoRateMs: 333, echoSyncDivision: 'off', echoMode: 1, echoFeedbackHpfHz: 400, echoFeedbackLpfHz: 8000, plateStage: 'madprofessor', plateStageMix: 0.45, stereoWidth: 1.9, ...over }) },
    { at: 0.3, run: () => { bus.modulateFeedback(0.2, 3000); if (voice) bus.voiceTapeThrow(3000); } },
  ]);
  const L = out.getChannelData(0), R = out.getChannelData(1);
  const n = Math.round(WIN * RIG_SAMPLE_RATE);
  const env: number[] = [];
  for (let i = 0; i + n <= L.length; i += n) { let s = 0; for (let j = i; j < i + n; j++) s += (L[j] * L[j] + R[j] * R[j]) / 2; env.push(Math.sqrt(s / n)); }
  const mx = Math.max(...env.slice(Math.round(HIT / WIN)));
  let t1 = Math.round((HIT + 0.05) / WIN); while (env[t1] < 0.25 * mx) t1++;
  const peakIn = (lo: number, hi: number) => { let pi = lo; for (let i = lo; i < hi; i++) if (env[i] > env[pi]) pi = i; return pi; };
  const p1 = peakIn(t1, t1 + 40);
  const P0 = t1 - Math.round(HIT / WIN);
  const p2 = peakIn(p1 + Math.round(P0 * 0.6), p1 + Math.round(P0 * 1.4));
  const P = p2 - p1;
  const rows: string[] = [];
  let prev = p1;
  const peaks = [p1];
  for (let k = 2; k <= 6; k++) { const c = prev + P; const pk = peakIn(c - 20, c + 20); peaks.push(pk); prev = pk; }
  const gaps: number[] = [];
  peaks.forEach((pi, k) => {
    const p = env[pi];
    let a = pi; while (env[a - 1] > 0.9 * p) a--; let b = a; while (env[b - 1] > 0.1 * p && b > pi - 60) b--;
    const lo = k === 0 ? Math.round((HIT + 0.1) / WIN) : peaks[k - 1] + Math.round(P * 0.3);
    const valley = Math.min(...env.slice(lo, pi - 2).map((x) => x || 1e-9));
    gaps.push(toDb(p) - toDb(valley));
    rows.push(`r${k + 1} pk ${toDb(p / (AMP / Math.sqrt(3))).toFixed(1)} attack-over-valley ${(toDb(p) - toDb(valley)).toFixed(1)} dB rise ${((pi - b) * WIN * 1000).toFixed(0)}ms`);
  });
  const E = P * WIN;
  console.log(`[atk] ${label} P=${E.toFixed(3)}\n  ${rows.join('\n  ')}`);
  return { period: E, gaps };
}
describe('skank throw at live settings keeps repeat attacks', () => {
  it('picks the tape head that reaches the asked rate', () => {
    expect(tapeEcho2PlayingMode(1, 333)).toBe(2);
    expect(tapeEcho2PlayingMode(1, 150)).toBe(1);
    expect(tapeEcho2PlayingMode(2, 400)).toBe(3);
    expect(tapeEcho2PlayingMode(7, 333)).toBe(7);
  });

  it('repeats at 333 ms with an attack above the previous tail', async () => {
    const { period, gaps } = await run('live voiced (spring knob .79)', { springWet: 0.79 }, true);
    expect(period).toBeGreaterThan(0.313);
    expect(period).toBeLessThan(0.353);
    expect(gaps[1]).toBeGreaterThan(23);
    expect(gaps[2]).toBeGreaterThan(12.5);
    expect(gaps[3]).toBeGreaterThan(10);
  }, 400_000);
});

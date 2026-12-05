/**
 * A skank throw on madProfessor rings out as distinct tape repeats, not a
 * reverb tail.
 *
 * Owner 2026-12-05, rumors riddim, channel 1 pinned skank: "i hear some
 * reverb added at some skanks now but its very discrete not like the skank
 * echoes like tape, more like a reverb tail".
 *
 * Measured in this rig (one 80 ms 330 Hz saw stab into the bus, echo time
 * 560 ms, dB of repeat peak vs the stab, then repeat peak over the gap after):
 *
 *   before  repeats -12.9 -14.5 -21.0 -23.3 -31.8 -34.2, gaps 9.5 8.6 6.2 8.4 dB
 *           (spring after the echo filled every gap; echo wet 0.55)
 *   after   repeats  -8.4 -11.3 -15.8 -20.3 -25.5 -30.8, gaps 22.5 21.6 20.7 19.1 dB
 *           (voiceTapeThrow: spring at 15 % of its knob, echo wet 1; boost 0.20)
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { loadDubBus, makeDubBusRig, releaseDubBusRigClock, toDb, RIG_SAMPLE_RATE } from '@/test/audio/dubBusRig';
import type { DubBus } from '@/engine/dub/DubBus';

// Imported after loadDubBus installs real Web Audio: a static import would load Tone first.
let _setSoundingForTest: typeof import('@/engine/audio/signalPresence')._setSoundingForTest;
let DUB_CHARACTER_PRESETS: typeof import('@/types/dub').DUB_CHARACTER_PRESETS;
let SKANK_THROW_FEEDBACK_BOOST: number;

beforeAll(async () => {
  await loadDubBus();
  ({ _setSoundingForTest } = await import('@/engine/audio/signalPresence'));
  ({ DUB_CHARACTER_PRESETS } = await import('@/types/dub'));
  ({ SKANK_THROW_FEEDBACK_BOOST } = await import('@/engine/dub/moves/skankEchoThrow'));
}, 400_000);
afterAll(() => releaseDubBusRigClock());

const SECONDS = 5;
const HIT = 0.5;
const ECHO_SEC = 0.56;
const AMP = 0.3;
const WIN = 0.01;

/** Repeat peaks (dB vs the stab) and peak-over-gap (dB) for repeats 1..6. */
async function throwRepeats(voice: boolean): Promise<{ peaks: number[]; gaps: number[] }> {
  const rig = await makeDubBusRig(SECONDS);
  const ctx = rig.ctx;
  const osc = ctx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.value = 330;
  const stab = ctx.createGain();
  stab.gain.value = 0;
  stab.gain.setValueAtTime(AMP, HIT);
  stab.gain.setValueAtTime(0, HIT + 0.08);
  osc.connect(stab);
  stab.connect(rig.node('input'));
  osc.start(0);
  _setSoundingForTest(true);
  const bus: DubBus = rig.bus;
  const out = await rig.render([
    { at: 0, run: () => bus.setSettings({ ...DUB_CHARACTER_PRESETS.madProfessor.overrides, enabled: true, echoRateMs: Math.round(ECHO_SEC * 1000) }) },
    { at: 0.3, run: () => {
      bus.modulateFeedback(SKANK_THROW_FEEDBACK_BOOST, 4000);
      if (voice) bus.voiceTapeThrow(4000);
    } },
  ]);
  const L = out.getChannelData(0);
  const R = out.getChannelData(1);
  const n = Math.round(WIN * RIG_SAMPLE_RATE);
  const env: number[] = [];
  for (let i = 0; i + n <= L.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j++) s += (L[j] * L[j] + R[j] * R[j]) / 2;
    env.push(Math.sqrt(s / n));
  }
  const at = (t: number) => env[Math.round(t / WIN)] ?? 0;
  const stabRms = AMP / Math.sqrt(3);
  const peaks: number[] = [];
  const gaps: number[] = [];
  for (let k = 1; k <= 6; k++) {
    const c = HIT + k * ECHO_SEC;
    let p = 0;
    for (let t = c - 0.04; t < c + 0.12; t += WIN) p = Math.max(p, at(t));
    let v = Infinity;
    const m = c + ECHO_SEC / 2;
    for (let t = m - 0.06; t < m + 0.06; t += WIN) v = Math.min(v, at(t));
    peaks.push(toDb(p / stabRms));
    gaps.push(toDb(p) - toDb(v));
  }
  return { peaks, gaps };
}

describe('a skank throw rings out as distinct tape repeats', () => {
  it('without the tape voicing the spring fills the gaps (the reported reverb tail)', async () => {
    const { peaks, gaps } = await throwRepeats(false);
    console.log(`[skank-voice] unvoiced repeats ${peaks.map((d) => d.toFixed(1)).join(' ')} | gaps ${gaps.map((d) => d.toFixed(1)).join(' ')}`);
    expect(Math.min(...gaps.slice(0, 4))).toBeLessThan(12);
  }, 400_000);

  it('voiced: repeat 1 near the stab, four separated repeats, each quieter', async () => {
    const { peaks, gaps } = await throwRepeats(true);
    console.log(`[skank-voice] voiced repeats ${peaks.map((d) => d.toFixed(1)).join(' ')} | gaps ${gaps.map((d) => d.toFixed(1)).join(' ')}`);
    expect(peaks[0], 'repeat 1 buried under the stab').toBeGreaterThan(-10);
    expect(peaks[3], 'repeat 4 gone: the tail dies too fast').toBeGreaterThan(-24);
    for (let k = 1; k < 6; k++) expect(peaks[k], `repeat ${k + 1} louder than repeat ${k}`).toBeLessThan(peaks[k - 1]);
    for (let k = 0; k < 4; k++) expect(gaps[k], `repeat ${k + 1} smeared into the gap after it`).toBeGreaterThan(15);
  }, 400_000);
});

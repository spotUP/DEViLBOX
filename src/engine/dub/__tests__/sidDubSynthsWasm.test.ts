// @vitest-environment node
/**
 * The tuned SID dub sounds, rendered by the shipped GTUltra worklet and WASM through the real SIDDubSynths and
 * GTUltraEngine: a dub note byte is the same pitch on the C64 as on every other chip. GoatTracker's own 0x60 is
 * C-0, two octaves below the dub deck's 0x60, so an unconverted note plays a 16 Hz bass.
 */
import { describe, expect, it, vi } from 'vitest';
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { preprocessEmscriptenJS } from '@/engine/mame/mame-wasm-loader';
import { GTUltraEngine } from '@/engine/gtultra/GTUltraEngine';
import { SID_PEAKS, SIDDubSynths } from '../SIDDubSynths';
import { chipSoundPeak, midiOfNoteByte, type HeldSound, type ShotSound } from '../chipDubSynths';
import { MIN_REFERENCE, SILENT_PROGRAMME_PEAK } from '@/lib/dub/programmeLevel';

const RATE = 48000;
const BLOCK = 128;
const clock = globalThis as unknown as { __workletClock: number };

async function sid(): Promise<{ dub: SIDDubSynths; engine: GTUltraEngine; levels: number[]; render: (seconds: number) => Float32Array }> {
  clock.__workletClock = 0;
  const { proc } = await startWorklet('gtultra', 'GTUltra', (c) => preprocessEmscriptenJS(c, '/gtultra/'), 'GTUltra', true);
  const engine = Object.create(GTUltraEngine.prototype) as GTUltraEngine;
  Object.assign(engine, {
    workletNode: { port: { postMessage: (m: unknown) => { void proc.handleMessage!(m); } } },
    context: { get currentTime() { return clock.__workletClock; } },
  });
  const dub = new SIDDubSynths();
  const levels: number[] = [];
  Object.assign(dub, { engine, _outputGain: { gain: { setTargetAtTime: (v: number) => { levels.push(v); } } } });
  (dub as unknown as { _setupInstruments(): void })._setupInstruments();
  const render = (seconds: number): Float32Array => {
    const blocks = Math.ceil((seconds * RATE) / BLOCK);
    const out = new Float32Array(blocks * BLOCK);
    for (let b = 0; b < blocks; b++) {
      const o = stereoOutputs(5);
      proc.process([], o);
      out.set(o[0][0], b * BLOCK);
      clock.__workletClock += BLOCK / RATE;
    }
    return out;
  };
  return { dub, engine, levels, render };
}

/** Fundamental by autocorrelation, 12 Hz to 2 kHz; 0 for silence. */
function pitch(audio: Float32Array): { hz: number; peak: number } {
  const mean = audio.reduce((a, x) => a + x, 0) / audio.length;
  const x = audio.map((v) => v - mean);
  const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0);
  if (peak < 0.001) return { hz: 0, peak };
  const maxLag = RATE / 12;
  const n = x.length - maxLag;
  const r = new Float64Array(maxLag + 1);
  for (let lag = 0; lag <= maxLag; lag++) for (let i = 0; i < n; i++) r[lag] += x[i] * x[i + lag];
  let lag = 1;
  while (lag < maxLag && r[lag] > 0) lag++;
  const best = r.subarray(lag).reduce((a, v) => Math.max(a, v), 0);
  while (lag < maxLag && !(r[lag] > best * 0.9 && r[lag] >= r[lag + 1])) lag++;
  return { hz: RATE / lag, peak };
}

describe('SID dub sounds play the pitch the other chips play', () => {
  it.each<[string, number, (d: SIDDubSynths) => void]>([
    ['osc bass', 0x60, (d) => { d.startOscBass(); }],
    ['crush bass', 0x60, (d) => { d.startCrushBass(); }],
    ['siren', 0x80, (d) => { d.startSiren(0x80, 0, 1); }],
    ['ping', 0x80, (d) => d.firePing(0x80, 800)],
    ['sub swell', 0x60, (d) => d.fireSubSwell(0x60, 800)],
    ['sub booster', 0x5d, (d) => d.fireSubBooster(0x5d, 800)],
    ['slam thump', 0x5d, (d) => d.fireSlam(800)],
  ])('%s', async (name, noteByte, play) => {
    vi.useFakeTimers(); // the siren re-keys on an interval: it must not fire here
    try {
      const { dub, engine, render } = await sid();
      if (name === 'slam thump') { // without the noise that sounds with it
        const real = engine.playTestNote.bind(engine);
        vi.spyOn(engine, 'playTestNote').mockImplementation((ch, ...rest) => { if (ch === 1) real(ch, ...rest); });
      }
      play(dub);
      const { hz, peak } = pitch(render(0.7).subarray(RATE * 0.15, RATE * 0.6));
      const want = 440 * 2 ** ((midiOfNoteByte(noteByte) - 69) / 12);
      console.log(`[sid-dub] ${name} ${hz.toFixed(2)} Hz, others ${want.toFixed(2)} Hz, peak ${peak.toFixed(3)}`);
      expect(Math.abs(12 * Math.log2(hz / want))).toBeLessThan(1);
    } finally { vi.useRealTimers(); }
  });
});

describe('SID dub sounds are loud enough to hear over a C64 song', () => {
  /** Render while the siren's sweep timer runs. */
  const play = (render: (s: number) => Float32Array, seconds: number): Float32Array[] =>
    Array.from({ length: Math.round(seconds * 20) }, () => { const a = render(0.05); vi.advanceTimersByTime(50); return a; });
  const peakOf = (parts: Float32Array[]): number => parts.reduce((m, a) => a.reduce((x, v) => Math.max(x, Math.abs(v)), m), 0);

  it.each<[HeldSound | ShotSound, (d: SIDDubSynths) => void]>([
    ['siren', (d) => { d.startSiren(); }], ['oscBass', (d) => { d.startOscBass(); }], ['crushBass', (d) => { d.startCrushBass(); }],
    ['ping', (d) => d.firePing(undefined, 200)], ['snare', (d) => d.fireSnare()], ['subSwell', (d) => d.fireSubSwell(undefined, 400)],
    ['radioRiser', (d) => d.fireRadioRiser(1200)], ['subBooster', (d) => d.fireSubBooster(0x5d, 120)], ['slam', (d) => d.fireSlam(250)],
  ])('%s leaves the output at its level against the music', async (sound, fire) => {
    vi.useFakeTimers();
    try {
      const { dub, levels, render } = await sid();
      dub.fireSnare(20); // the chip's volume switches on with a click at its first sound
      render(1.5);
      fire(dub);
      if (sound === 'siren' || sound === 'oscBass' || sound === 'crushBass') play(render, 0.3); // its attack
      const peak = peakOf(play(render, 1.6));
      console.log(`[sid-dub] ${sound} peak ${peak.toFixed(3)}`);
      expect(peak / SID_PEAKS[sound]).toBeGreaterThan(0.8);
      expect(peak / SID_PEAKS[sound]).toBeLessThan(1.25);
      expect(levels.at(-1)! * SID_PEAKS[sound]).toBeCloseTo(chipSoundPeak(sound), 5);
    } finally { vi.useRealTimers(); }
  });

  it('the siren sounds without gaps while it sweeps', async () => {
    vi.useFakeTimers();
    try {
      const { dub, render } = await sid();
      dub.startSiren();
      play(render, 0.2);
      const rms = play(render, 1.5).map((a) => Math.sqrt(a.reduce((x, v) => x + v * v, 0) / a.length));
      expect(Math.min(...rms) / Math.max(...rms)).toBeGreaterThan(0.7);
    } finally { vi.useRealTimers(); }
  });

  it('the slam is as loud as the WebAudio slam, not a quarter of it', () => {
    // slamSpring's own level (DubBus): no music counts as a loud module, presence 0.14 over the peak the move was set at.
    expect(chipSoundPeak('slam')).toBeCloseTo(MIN_REFERENCE.peak * 0.14 / SILENT_PROGRAMME_PEAK, 5);
  });

  it('the bass is as loud as the resonant WebAudio bass', () => {
    expect(chipSoundPeak('oscBass')).toBeGreaterThan(0.2); // no music: 0.05 before the resonance
  });
});

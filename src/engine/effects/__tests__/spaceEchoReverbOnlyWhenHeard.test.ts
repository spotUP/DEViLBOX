/**
 * The Space Echo hears its reverb only in the modes that have one, and a live switch to such a mode brings the tail.
 *
 * Owner, 2026-12-24: "Tail must be there". Modes 1-4 are echo only. The reverb was not fed there (a cost saving from the
 * time it was half of the echo's cost), so a live switch to a reverb mode started it empty. It is fed in every mode now;
 * its worklet rests by itself in silence (reverbConvolvesInOneNode.test.ts, "the reverb processor").
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { installRealWebAudio, realDelay, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
// Tone and the effect are imported after the real Web Audio is installed: a static import loads Tone before it.

const SR = 48000;
const SWITCH_AT = 0.768; // on a render quantum
let Tone: typeof import('tone');
let SpaceEchoEffect: typeof import('@engine/effects/SpaceEchoEffect').SpaceEchoEffect;

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  servePublicToFetch();
  Tone = await import('tone');
  ({ SpaceEchoEffect } = await import('@engine/effects/SpaceEchoEffect'));
}, 300000);
afterEach(() => { vi.restoreAllMocks(); });

type Options = NonNullable<ConstructorParameters<typeof SpaceEchoEffect>[0]>;
interface Inside { input: InstanceType<typeof Tone.Gain>; reverb: InstanceType<typeof Tone.Reverb> }

/** 0.5 s of noise through the echo; `switchTo` changes the mode at SWITCH_AT, while the render runs. */
async function render(options: Options, { switchTo, cutReverb = false }: { switchTo?: number; cutReverb?: boolean } = {}): Promise<Float32Array> {
  const raw = new OfflineAudioContext(2, SR * 2, SR);
  const outer = Tone.getContext();
  const context = new Tone.OfflineContext(raw);
  Tone.setContext(context);
  try {
    // Tone fills its noise cache once; do it before the draws are fixed, so that every render draws the same.
    await new Tone.Reverb({ decay: 0.1 }).ready;
    // The wow rate and the reverb's response are drawn: every render gets the same ones.
    let seed = 7;
    vi.spyOn(Math, 'random').mockImplementation(() => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; });
    const echo = new SpaceEchoEffect({ rate: 300, intensity: 0.3, wet: 1, ...options });
    const { input, reverb } = echo as unknown as Inside;
    await reverb.ready;
    if (cutReverb) input.disconnect(reverb);
    const noise = raw.createBuffer(1, SR / 2, SR);
    noise.getChannelData(0).forEach((_, i, d) => { d[i] = Math.random() - 0.5; });
    vi.restoreAllMocks();
    const source = new AudioBufferSourceNode(raw, { buffer: noise });
    Tone.connect(source, echo);
    Tone.connect(echo, raw.destination);
    source.start();
    if (switchTo !== undefined) {
      void raw.suspend(SWITCH_AT).then(() => {
        // Tone's offline clock stands still in a raw render: the ramp needs the render's own time.
        vi.spyOn(context, 'now').mockReturnValue(raw.currentTime);
        echo.setMode(switchTo);
        return raw.resume();
      });
    }
    await realDelay(20); // the suspend registers asynchronously
    return (await raw.startRendering()).getChannelData(0).slice();
  } finally {
    Tone.setContext(outer);
  }
}

const peak = (x: Float32Array, from: number, to: number) => x.subarray(Math.round(from * SR), Math.round(to * SR)).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('Space Echo reverb', () => {
  it('brings the tail of the sound before a live switch from an echo-only to a reverb mode', async () => {
    // Echo volume 0: only the reverb can sound, and the noise ended 0.27 s before the switch.
    const options = { echoVolume: 0, reverbVolume: 0.8 };
    const switched = await render({ ...options, mode: 4 }, { switchTo: 7 });
    const always = await render({ ...options, mode: 7 });
    expect(peak(switched, 0, SWITCH_AT)).toBe(0); // mode 4 has no reverb
    const from = SWITCH_AT + 0.12; // the reverb gain has opened
    expect(peak(always, from, 1.5)).toBeGreaterThan(1e-3);
    let apart = 0;
    for (let i = Math.round(from * SR); i < switched.length; i++) apart = Math.max(apart, Math.abs(switched[i] - always[i]));
    expect(apart / peak(always, from, 1.5)).toBeLessThan(1e-4);
  }, 120000);

  it('leaves the echo-only modes 1 to 4 as they are, sample for sample', async () => {
    for (const mode of [1, 2, 3, 4]) {
      const fed = await render({ mode });
      const cut = await render({ mode }, { cutReverb: true });
      expect(peak(fed, 0, 2), `mode ${mode}`).toBeGreaterThan(0.01);
      expect(fed.every((v, i) => v === cut[i]), `mode ${mode}`).toBe(true);
    }
  }, 120000);
});

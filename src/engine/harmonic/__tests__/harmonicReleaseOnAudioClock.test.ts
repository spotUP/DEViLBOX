/**
 * A Harmonic Synth voice ends on the audio clock. Its release used to start a wall-clock timer at the call, whatever
 * time the release was for: the timer cut the voice on the running context, and an offline render on a busy machine
 * came out silent (softSynthPresetsDiffer, "Hollow Square", once at load 20). The release also read the gain at the
 * call, so a release scheduled ahead of the note fell from zero and the note ended in a step.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';

const RATE = 48000;
let HarmonicSynth: typeof import('../HarmonicSynth').HarmonicSynth;
let setContext: typeof import('@/utils/audio-context').setDevilboxAudioContext;
let config: typeof import('@/types/instrument').DEFAULT_HARMONIC_SYNTH;

beforeAll(async () => {
  installRealWebAudio();
  ({ HarmonicSynth } = await import('../HarmonicSynth'));
  ({ setDevilboxAudioContext: setContext } = await import('@/utils/audio-context'));
  const { DEFAULT_HARMONIC_SYNTH } = await import('@/types/instrument');
  config = { ...DEFAULT_HARMONIC_SYNTH, envelope: { attack: 10, decay: 100, sustain: 60, release: 100 } };
}, 120_000);
afterEach(() => { vi.useRealTimers(); });

type Synth = import('../HarmonicSynth').HarmonicSynth;
/** One second of what `play` schedules; every wall-clock timer it starts has run out before the render starts. */
async function render(play: (synth: Synth) => void): Promise<(from: number, to: number) => number> {
  const context = new OfflineAudioContext(1, RATE, RATE);
  setContext(context as unknown as AudioContext);
  vi.useFakeTimers();
  const synth = new HarmonicSynth(config);
  synth.output.connect(context.destination);
  play(synth);
  vi.advanceTimersByTime(60_000);
  vi.useRealTimers();
  const audio = (await context.startRendering()).getChannelData(0);
  return (from, to) => Math.max(...audio.slice(from * RATE, to * RATE).map(Math.abs));
}

describe('the release of a Harmonic Synth voice', () => {
  it('scheduled ahead starts at its time, from the level the note has there', async () => {
    const heard = await render((s) => { s.triggerAttack('C4', 0.1, 1); s.triggerRelease('C4', 0.5); });
    const sustain = heard(0.4, 0.5);
    expect(sustain, 'the note is held to its release').toBeGreaterThan(0.05);
    expect(heard(0.54, 0.555) / sustain, 'half way down').toBeGreaterThan(0.4);
    expect(heard(0.54, 0.555) / sustain, 'half way down').toBeLessThan(0.7);
    expect(heard(0.62, 1), 'after the release').toBeLessThan(1e-3);
  });

  it('of a note that is still rising falls from where it is', async () => {
    const slow = { ...config, envelope: { ...config.envelope, attack: 400 } };
    const before = config;
    config = slow;
    try {
      const heard = await render((s) => { s.triggerAttack('C4', 0.1, 1); s.triggerRelease('C4', 0.3); });
      const risen = heard(0.28, 0.3);
      expect(risen).toBeGreaterThan(0.05);
      expect(heard(0.301, 0.32) / risen).toBeLessThan(1.1);
      expect(heard(0.301, 0.32) / risen).toBeGreaterThan(0.8);
    } finally { config = before; }
  });

  it('leaves the note before a scheduled one on the same key alone until then', async () => {
    const heard = await render((s) => { s.triggerAttack('C4', 0.1, 1); s.triggerAttack('C4', 0.5, 1); s.triggerRelease('C4', 0.7); });
    expect(heard(0.4, 0.49)).toBeGreaterThan(0.05);
    expect(heard(0.6, 0.69)).toBeGreaterThan(0.05);
    expect(heard(0.82, 1)).toBeLessThan(1e-3);
  });

  it('at a stop ends a voice whose release is still ahead', async () => {
    const heard = await render((s) => { s.triggerAttack('C4', 0.1, 1); s.triggerRelease('C4', 0.9); s.triggerRelease(undefined, 0.3); });
    expect(heard(0.2, 0.3)).toBeGreaterThan(0.05);
    expect(heard(0.42, 1)).toBeLessThan(1e-3);
  });
});
